import {
  createRichEditor, defineExtension, link, markdown, RichEditorPlugin, StarterKit, TableKit, TextAlign,
  type RichEditorSession, type RichExtension, type RichNodeJSON, type RichExtensionConfig,
} from "nsh/base";
import { WritingMarkdown } from "stoatmd/native";

export type WritingDocument = {
  session: RichEditorSession;
  refreshParts?: () => void;
  finishPart?: () => void;
  source: (draft?: SourceDraft) => string;
};

export type SourceDraft = { pos: number; raw: string };
export type SourceView = ReturnType<NonNullable<RichExtensionConfig["addNodeView"]>>;
type PreparedBlock = { text: string; gap: string; node: RichNodeJSON; offsets?: number[] };
type Prepared = { prefix: string; blocks: PreparedBlock[] };

export function prepareWriting(source: string): Prepared | null {
  const value = WritingMarkdown.prepare(source);
  return value ? JSON.parse(value) : null;
}

function sourceExtension(inline: boolean, view?: SourceView) {
  const tag = inline ? "span" : "div";
  return defineExtension({
    name: inline ? "sourceInline" : "sourceBlock",
    node: {
      group: inline ? "inline" : "block", atom: true, inline,
      attrs: { kind: {}, raw: {}, id: { default: "" }, label: { default: "" } },
      renderText: "{raw}",
      toDOM: [tag, {
        "data-markdown": { attr: "raw" }, "data-kind": { attr: "kind" },
        "data-key": { attr: "id" }, "data-label": { attr: "label" },
      }, { attr: "raw" }],
      parseDOM: [{ tag: tag + "[data-markdown][data-kind]", getAttrs: {
        raw: "data-markdown", kind: "data-kind", id: "data-key", label: "data-label",
      } }],
    },
    ...(view ? { addNodeView: () => view } : {}),
  });
}

export const FIND_PLUGIN = "writingFind";

// 文档以不可直接键入的块结尾时，留一行让用户继续写。空行本身不写回磁盘。
function editableContent(parts: Prepared) {
  const nodes = parts.blocks.map(b => b.node);
  if (nodes.at(-1)?.type === "sourceBlock") nodes.push({ type: "paragraph" });
  return nodes;
}

/** 粘贴时也走相同的分块过程。普通文本、代码块和富文本剪贴板继续交给原生编辑器。 */
function sourcePaste(editor: () => RichEditorSession) {
  return new RichEditorPlugin("writingPaste").handlePaste((_, clipboard) => {
    const session = editor();
    if (!session.isEditable || session.isActive("codeBlock") || session.isActive("code")) return false;
    if (clipboard.html) return false;
    const text = clipboard.text;
    if (!/\$|<|\[|^---|^\+\+\+|^```|^~~~/m.test(text)) return false;
    const prepared = prepareWriting(text);
    if (!prepared) return false;
    const nodes = editableContent(prepared);
    if (!sourceNodes({ type: "doc", content: nodes }).length) return false;
    return session.insertContent(nodes);
  });
}

/** 只处理刚在光标前闭合的标记，撤销、选区变化和输入法组合期间不重写正文。 */
export function watchWritingInput(session: RichEditorSession) {
  return session.on("transaction", event => {
    const { origin, docChanged } = event as { origin: string; docChanged: boolean };
    if (!docChanged || (origin !== "user" && origin !== "input") || session.composing || !session.isEditable) return;
    const { anchor, head } = session.selection;
    if (!head || head !== anchor) return;
    const end = session.textBetween(head - 1, head);
    if (end !== "$" && end !== ">" && end !== "]") return;
    const parent = (session.findParentNode("paragraph") ?? session.findParentNode("heading")) as
      { pos: number; start: number; depth: number; node: RichNodeJSON } | null;
    if (!parent) return;
    let at = parent.start;
    for (const child of parent.node.content ?? []) {
      const size = nodeSize(child);
      if (child.text && at < head && head <= at + size && !child.marks?.some(m => m.type === "code")) {
        const text = child.text.slice(0, head - at);
        const match = /(?:^|[^\\$])(\$\$[^$\n]+\$\$|\$[^$\s](?:[^$\n]*[^$\s])?\$|<!--[^\n]*?-->|\[\^[^\]\n]+\]|\[[^\]\n]+\]\[[^\]\n]+\])$/.exec(text);
        if (!match) return;
        const raw = match[1];
        const first = head - raw.length;
        const block = first === parent.start && head === parent.pos + nodeSize(parent.node) - 1 &&
          parent.depth === 1 && parent.node.type === "paragraph" && (raw.startsWith("$$") || raw.startsWith("<"));
        const kind = raw.startsWith("<") ? "comment" : block ? "math" : "formula";
        let attrs: Record<string, string> = { kind, raw };
        if (raw.startsWith("[")) {
          // 引用必须有定义才转换，防止把未写完的定义和普通方括号当成脚注。
          const footnote = raw.startsWith("[^");
          const id = raw.slice(footnote ? 2 : raw.lastIndexOf("[") + 1, -1).trim().toLowerCase();
          if (!sourceNodes(session.doc).some(({ node }) =>
            node.attrs?.kind === (footnote ? "footnote" : "definition") && node.attrs.id === id)) return;
          attrs = { kind: footnote ? "footnoteRef" : "linkRef", raw, id, label: raw.slice(1, raw.indexOf("]")) };
        }
        const nodes: RichNodeJSON[] = block
          ? [{ type: "sourceBlock", attrs }, { type: "paragraph" }]
          : [{ type: "sourceInline", attrs, marks: child.marks }];
        const from = block ? parent.pos : first;
        const caret = from + (block ? 2 : 1);
        session.dispatch({
          steps: [{ stepType: "replace", from, to: block ? head + 1 : head, slice: { content: nodes } }],
          selection: { type: "text", anchor: caret, head: caret },
        });
        return;
      }
      at += size;
    }
  });
}

// 仅编辑行内节点时，在原文对应位置替换，保留同段其他内容的标记、缩进和空格。
function patchInline(block: PreparedBlock, originalKey: string, key: string) {
  const { offsets, text } = block;
  if (!offsets?.length) return;
  const before = sourceNodes(block.node);
  const copy = JSON.parse(key);
  const after = sourceNodes(copy);
  if (before.length !== offsets.length || after.length !== offsets.length) return;
  let start = 0;
  let result = "";
  for (const [i, at] of offsets.entries()) {
    const attrs = after[i].node.attrs!;
    const raw = String(before[i].node.attrs?.raw);
    if (!text.startsWith(raw, at)) return;
    result += text.slice(start, at) + attrs.raw;
    start = at + raw.length;
    attrs.raw = raw;
  }
  if (JSON.stringify(copy) === originalKey) return result + text.slice(start);
}

/** 只启用可保存为 Markdown 的格式。文档打开和切换模式本身不产生编辑。 */
export function openWritingDocument(source: string, image?: RichExtension, view?: SourceView): WritingDocument | null {
  const parts = prepareWriting(source);
  if (!parts) return null;
  const content = editableContent(parts);
  let session: RichEditorSession;
  try {
    session = createRichEditor({
      doc: { type: "doc", content },
      extensions: [
        StarterKit.configure({
          typography: false, trailingNode: false, textStyle: false, textAlign: false,
          highlight: false, underline: false, superscript: false, subscript: false,
          image: !image,
        }),
        // GFM 列对齐存放在单元格的段落属性中，保留属性但不提供普通段落对齐快捷键。
        TextAlign.extend({ addKeyboardShortcuts: () => ({}) }),
        ...(image ? [image] : []),
        sourceExtension(true, view), sourceExtension(false, view),
        TableKit.configure({ table: { resizable: false } }),
      ],
      // 原生 Markdown 剪贴板序列化会丢弃扩展节点。用 renderText 输出原文，HTML 保留格式及节点。
      plugins: [sourcePaste(() => session), markdown({ copyAsMarkdown: false }),
        link({ autolink: false }), new RichEditorPlugin(FIND_PLUGIN)],
    });
  } catch (error) {
    console.warn("Cannot open writing session", String(error));
    return null;
  }

  const initial = session.doc.content ?? [];
  if (initial.length !== content.length) {
    session.dispose();
    return null;
  }
  const newline = source.includes("\r\n") ? "\r\n" : "\n";
  const original = initial.slice(0, parts.blocks.length).map((node, i) => {
    const { text, gap } = parts.blocks[i];
    return { key: JSON.stringify(node), type: node.type, text, gap, index: i };
  });
  const byKey = new Map(original.map((block) => [block.key, block]));

  // nsh 的整篇序列化会规范化列表符号、空行、缩进等。以原始块为基准，
  // 撤销后也能恢复字节相同的正文。缓存上一次结果，不在键入时重复序列化已改过的段落。
  let previous = original;
  const serialize = (draft?: SourceDraft) => {
    const doc = session.doc;
    // 属性编辑器的草稿同步到自动保存，但只在确认时产生一次可撤销的事务。
    if (draft) {
      const target = sourceNodes(doc).find(n => n.pos === draft.pos);
      if (target?.node.attrs) target.node.attrs.raw = draft.raw;
    }
    const nodes = doc.content ?? [];
    if (nodes.at(-2)?.type === "sourceBlock" && nodes.at(-1)?.type === "paragraph" &&
        !nodes.at(-1)?.content?.length) nodes.pop();
    const sameLayout = nodes.length === original.length && nodes.every((node, i) => node.type === original[i].type);
    const next = nodes.map((node, i) => {
      const key = JSON.stringify(node);
      if (key === original[i]?.key) return original[i];
      if (key === previous[i]?.key) return previous[i];
      const raw = byKey.get(key);
      if (raw) return raw;
      const patched = sameLayout ? patchInline(parts.blocks[i], original[i].key, key) : undefined;
      const text = node.type === "sourceBlock" ? String(node.attrs?.raw)
        : patched ?? WritingMarkdown.writeBlock(key).replace(/\r?\n/g, newline);
      return { key, type: node.type, text, gap: "", index: -1 };
    });
    previous = next;
    let result = parts.prefix;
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
  if (isLeaf(node)) return 1;
  return 2 + (node.content ?? []).reduce((size, child) => size + nodeSize(child), 0);
}

const isLeaf = (node: RichNodeJSON) =>
  ["hardBreak", "image", "horizontalRule", "sourceInline", "sourceBlock"].includes(node.type);

export function sourceNodes(doc: RichNodeJSON) {
  const entries: { node: RichNodeJSON; pos: number }[] = [];
  let pos = 0;
  const walk = (node: RichNodeJSON) => {
    if (node.type === "sourceInline" || node.type === "sourceBlock") entries.push({ node, pos });
    if (node.type === "text" || isLeaf(node)) pos += nodeSize(node);
    else {
      pos++;
      node.content?.forEach(walk);
      pos++;
    }
  };
  doc.content?.forEach(walk);
  return entries;
}

export function blockPositions(doc: RichNodeJSON): number[] {
  let pos = 0;
  return (doc.content ?? []).map((block) => {
    const start = pos;
    pos += nodeSize(block);
    return start;
  });
}

/** 目录按预览块编号。属性、脚注和列表在两个视图所占块数不同，用共有的标题定位。 */
export function writingOutline(doc: RichNodeJSON, preview: { type: string }[]) {
  const headings = (blocks: { type: string }[]) =>
    blocks.flatMap((node, i) => node.type === "heading" ? [i] : []);
  const starts = blockPositions(doc);
  const writing = headings(doc.content ?? []);
  const reading = headings(preview);
  const jumps = new Map<number, number>();
  const visible = new Map<number, number>();
  if (writing.length === reading.length) {
    writing.forEach((i, n) => {
      jumps.set(reading[n], starts[i]);
      visible.set(i, reading[n]);
    });
  }
  return {
    jump: (block: number) => jumps.get(block) ?? starts[block],
    at: (pos: number) => {
      let i = 0;
      while (i + 1 < starts.length && starts[i + 1] <= pos) i++;
      if (!visible.size) return i;
      while (i > 0 && !visible.has(i)) i--;
      return visible.get(i) ?? 0;
    },
  };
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
    } else if (isLeaf(node)) {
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
