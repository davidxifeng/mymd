import type { TextViewBlock, TextViewInline } from "nsh/base";

const REMOTE_OR_SPECIAL_SCHEME = /^(https?:|data:|asset:|file:)/i;

const MIME_BY_EXT: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  bmp: "image/bmp",
  ico: "image/x-icon",
  avif: "image/avif",
  heic: "image/heic",
  tif: "image/tiff",
  tiff: "image/tiff",
};

/** 将 Markdown 中的相对图片路径解析为相对于 vault 根目录的路径；外链/data/asset 等返回 null。 */
export function resolveVaultImagePath(
  notePath: string | undefined,
  rawSrc: string,
): string | null {
  const trimmed = rawSrc.trim();
  if (!trimmed || REMOTE_OR_SPECIAL_SCHEME.test(trimmed)) return null;
  const clean = trimmed.split(/[?#]/, 1)[0];
  if (!clean) return null;
  let decoded = clean;
  try {
    decoded = decodeURIComponent(clean);
  } catch {
    // 非法百分号编码按原样处理
  }
  const normalized = decoded.replace(/\\/g, "/");
  const baseParts = normalized.startsWith("/")
    ? []
    : (notePath ?? "").replace(/\\/g, "/").split("/").slice(0, -1).filter(Boolean);
  const parts = [...baseParts];
  for (const seg of normalized.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") {
      if (parts.length === 0) return null;
      parts.pop();
    } else {
      parts.push(seg);
    }
  }
  return parts.length > 0 ? parts.join("/") : null;
}

export function mimeTypeForImagePath(path: string): string {
  const dot = path.lastIndexOf(".");
  if (dot < 0) return "image/png";
  const ext = path.slice(dot + 1).toLowerCase();
  return MIME_BY_EXT[ext] ?? "image/png";
}

export function bytesToDataUri(bytes: Uint8Array, mime: string): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return `data:${mime};base64,${btoa(binary)}`;
}

function walkInlines(
  inlines: readonly TextViewInline[] | undefined,
  visit: (src: string) => void,
): void {
  if (!inlines) return;
  for (const node of inlines) {
    if (node.type === "image") {
      visit(node.src);
    } else if ("content" in node && Array.isArray(node.content)) {
      walkInlines(node.content, visit);
    }
  }
}

function walkBlock(block: TextViewBlock, visit: (src: string) => void): void {
  switch (block.type) {
    case "paragraph":
    case "heading":
      walkInlines(block.content, visit);
      break;
    case "blockquote":
      for (const child of block.children) walkBlock(child, visit);
      break;
    case "list":
      for (const item of block.items) {
        for (const child of item.children) walkBlock(child, visit);
      }
      break;
    case "table":
      for (const row of block.rows ?? []) {
        for (const cell of row) walkInlines(cell.content, visit);
      }
      break;
  }
}

export function collectRelativeImageSources(
  blocks: readonly TextViewBlock[],
  notePath: string | undefined,
): { rawSrc: string; resolvedPath: string }[] {
  const seen = new Set<string>();
  const out: { rawSrc: string; resolvedPath: string }[] = [];
  const visit = (rawSrc: string) => {
    if (seen.has(rawSrc)) return;
    const resolvedPath = resolveVaultImagePath(notePath, rawSrc);
    if (!resolvedPath) return;
    seen.add(rawSrc);
    out.push({ rawSrc, resolvedPath });
  };
  for (const block of blocks) walkBlock(block, visit);
  return out;
}

function rewriteInlines(
  inlines: readonly TextViewInline[],
  resolvedMap: ReadonlyMap<string, string>,
): TextViewInline[] {
  let changed = false;
  const next = inlines.map((node) => {
    if (node.type === "image") {
      const mapped = resolvedMap.get(node.src);
      if (mapped && mapped !== node.src) {
        changed = true;
        return { ...node, src: mapped };
      }
      return node;
    }
    if ("content" in node && Array.isArray(node.content)) {
      const nextContent = rewriteInlines(node.content, resolvedMap);
      if (nextContent !== node.content) {
        changed = true;
        return { ...node, content: nextContent } as TextViewInline;
      }
    }
    return node;
  });
  return changed ? next : (inlines as TextViewInline[]);
}

function rewriteBlock(
  block: TextViewBlock,
  resolvedMap: ReadonlyMap<string, string>,
): TextViewBlock {
  switch (block.type) {
    case "paragraph":
    case "heading": {
      const nextContent = rewriteInlines(block.content, resolvedMap);
      return nextContent !== block.content ? { ...block, content: nextContent } : block;
    }
    case "blockquote": {
      let changed = false;
      const children = block.children.map((child) => {
        const next = rewriteBlock(child, resolvedMap);
        if (next !== child) changed = true;
        return next;
      });
      return changed ? { ...block, children } : block;
    }
    case "list": {
      let changed = false;
      const items = block.items.map((item) => {
        let itemChanged = false;
        const children = item.children.map((child) => {
          const next = rewriteBlock(child, resolvedMap);
          if (next !== child) itemChanged = true;
          return next;
        });
        if (!itemChanged) return item;
        changed = true;
        return { ...item, children };
      });
      return changed ? { ...block, items } : block;
    }
    case "table": {
      let changed = false;
      const rows = (block.rows ?? []).map((row) =>
        row.map((cell) => {
          const nextContent = rewriteInlines(cell.content, resolvedMap);
          if (nextContent !== cell.content) {
            changed = true;
            return { ...cell, content: nextContent };
          }
          return cell;
        }),
      );
      return changed ? { ...block, rows } : block;
    }
    default:
      return block;
  }
}

export function rewriteBlockImages(
  blocks: readonly TextViewBlock[],
  resolvedMap: ReadonlyMap<string, string>,
): TextViewBlock[] {
  if (resolvedMap.size === 0) return blocks as TextViewBlock[];
  let changed = false;
  const next = blocks.map((block) => {
    const updated = rewriteBlock(block, resolvedMap);
    if (updated !== block) changed = true;
    return updated;
  });
  return changed ? next : (blocks as TextViewBlock[]);
}
