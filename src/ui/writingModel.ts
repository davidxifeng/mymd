import {
  createRichEditor, link, markdown, RichEditorPlugin, StarterKit, TableKit, TextAlign,
  type RichEditorSession, type RichExtension, type RichNodeJSON,
} from "nsh/base";
import { WritingMarkdown } from "stoatmd/native";

export type WritingDocument = {
  session: RichEditorSession;
  source: () => string;
};

export const FIND_PLUGIN = "writingFind";

/** 只启用可保存为 Markdown 的格式。文档打开和切换模式本身不产生编辑。 */
export function openWritingDocument(source: string, image?: RichExtension): WritingDocument | null {
  const parts = WritingMarkdown.splitSource(source);
  if (!parts) return null;
  let session: RichEditorSession;
  try {
    session = createRichEditor({
      content: source,
      format: "markdown",
      extensions: [
        StarterKit.configure({
          typography: false, trailingNode: false, textStyle: false, textAlign: false,
          highlight: false, underline: false, superscript: false, subscript: false,
          image: !image,
        }),
        // GFM 列对齐存放在单元格的段落属性中，保留属性但不提供普通段落对齐快捷键。
        TextAlign.extend({ addKeyboardShortcuts: () => ({}) }),
        ...(image ? [image] : []),
        TableKit.configure({ table: { resizable: false } }),
      ],
      plugins: [markdown(), link({ autolink: false }), new RichEditorPlugin(FIND_PLUGIN)],
    });
  } catch {
    return null;
  }

  const initial = session.doc.content ?? [];
  if (initial.length + 1 !== parts.length) {
    session.dispose();
    return null;
  }
  const newline = source.includes("\r\n") ? "\r\n" : "\n";
  const original = initial.map((node, i) => {
    const raw = parts[i + 1];
    const gap = /(?:\r?\n[ \t]*)+$/.exec(raw)?.[0] ?? "";
    return { key: JSON.stringify(node), type: node.type, text: raw.slice(0, raw.length - gap.length), gap, index: i };
  });
  const byKey = new Map(original.map((block) => [block.key, block]));

  // nsh 的整篇序列化会规范化列表符号、空行、缩进等。以原始块为基准，
  // 撤销后也能恢复字节相同的正文。缓存上一次结果，不在键入时重复序列化已改过的段落。
  let previous = original;
  const serialize = () => {
    const nodes = session.doc.content ?? [];
    const sameLayout = nodes.length === original.length && nodes.every((node, i) => node.type === original[i].type);
    const next = nodes.map((node, i) => {
      const key = JSON.stringify(node);
      if (key === original[i]?.key) return original[i];
      if (key === previous[i]?.key) return previous[i];
      const raw = byKey.get(key);
      if (raw) return raw;
      const text = WritingMarkdown.writeBlock(key).replace(/\r?\n/g, newline);
      return { key, type: node.type, text, gap: "", index: -1 };
    });
    previous = next;
    let result = parts[0];
    for (let i = 0; i < next.length; i++) {
      if (i > 0) {
        // 在其他位置插入或删除段落时，仍保留两个相邻原始块之间的空行。
        const left = next[i - 1];
        const adjacent = left.index >= 0 && next[i].index === left.index + 1;
        result += sameLayout ? original[i - 1].gap : adjacent ? left.gap : newline + newline;
      }
      result += next[i].text;
    }
    return result + (original[original.length - 1]?.gap ?? "");
  };
  return { session, source: serialize };
}

// ProseMirror 的位置按 UTF-16 计数。文本标记不占位置，容器两端各占一位，叶子占一位。
function nodeSize(node: RichNodeJSON): number {
  if (node.type === "text") return node.text?.length ?? 0;
  if (node.type === "hardBreak" || node.type === "image" || node.type === "horizontalRule") return 1;
  return 2 + (node.content ?? []).reduce((size, child) => size + nodeSize(child), 0);
}

export function blockPositions(doc: RichNodeJSON): number[] {
  let pos = 0;
  return (doc.content ?? []).map((block) => {
    const start = pos;
    pos += nodeSize(block);
    return start;
  });
}

/** 在可见正文查找，允许匹配跨越粗体、链接等标记，不跨块或图片。 */
export function writingMatches(doc: RichNodeJSON, query: string) {
  const matches: { from: number; to: number }[] = [];
  if (!query) return matches;
  const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "giu");
  let pos = 0;
  const visit = (node: RichNodeJSON) => {
    if (node.type === "paragraph" || node.type === "heading" || node.type === "codeBlock") {
      const text = (node.content ?? []).map((child) => child.text ?? "\n").join("");
      pos++;
      let hit: RegExpExecArray | null;
      while ((hit = pattern.exec(text)) !== null) {
        const from = pos + hit.index;
        matches.push({ from, to: from + hit[0].length });
      }
      pos += text.length + 1;
    } else if (node.type === "horizontalRule") {
      pos++;
    } else {
      pos++;
      node.content?.forEach(visit);
      pos++;
    }
  };
  doc.content?.forEach(visit);
  return matches;
}
