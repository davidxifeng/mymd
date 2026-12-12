import { expect, test } from "nsh/test";
import { command, insertText, setNodeAttribute, setTextSelection, toggleMark, undo } from "nsh/base";
import { blockPositions, openWritingDocument, sourceNodes, writingMatches, writingOutline } from "./writingModel";

test("写作：只改一个段落，保留其他块、空行、换行符和列表符号，撤销还原原文", () => {
  const source = "\r\n名字\r\n====\r\n\r\n\r\n中文😀\r\n\r\n* __原样__\r\n* 二\r\n";
  const doc = openWritingDocument(source)!;
  expect(doc.source()).toBe(source);
  const editor = doc.session;
  const start = blockPositions(editor.doc)[1] + 1;
  editor.run(setTextSelection(start, start + 2));
  editor.run(toggleMark("bold"));
  expect(doc.source()).toBe(source.replace("中文", "**中文**"));
  editor.run(undo());
  expect(doc.source()).toBe(source);
  editor.dispose();
});

test("写作：空笔记支持中文输入，表格和任务项保留 GFM 语法", () => {
  const blank = openWritingDocument("")!;
  blank.session.run(insertText("新文档"));
  expect(blank.source()).toBe("新文档");
  blank.session.dispose();
  const source = "- [x] 完成\n- [ ] 待办\n\n|标题|内容|\n|:---:|---:|\n|foo|bar|";
  const doc = openWritingDocument(source)!;
  expect(doc.session.doc.content?.map((b) => b.type)).toEqual(["taskList", "table"]);
  const hit = writingMatches(doc.session.doc, "foo")[0];
  doc.session.run(setTextSelection(hit.from, hit.to));
  doc.session.run(insertText("中"));
  expect(doc.source()).toContain("- [x] 完成\n- [ ] 待办\n\n|");
  expect(doc.source()).toContain("| :---: | ---: |");
  expect(doc.source()).toContain("| 中 | bar |");
  doc.session.dispose();
});

test("写作：插入新段落不改变后续标题、空行和列表的原始写法", () => {
  const tail = "# 标题\n下一行\n\n\n* __原样__\n";
  const doc = openWritingDocument("前后\n\n" + tail)!;
  doc.session.run(setTextSelection(2));
  doc.session.run(command("splitBlock"));
  expect(doc.source()).toBe("前\n\n后\n\n" + tail);
  doc.session.dispose();
});

test("写作：按可见内容跨标记查找，不把查询当作正则", () => {
  const doc = openWritingDocument("# 标题\n\n😀文**字**.\n\n`A.B`")!;
  expect(writingMatches(doc.session.doc, "文字.")).toEqual([{ from: 7, to: 10 }]);
  expect(writingMatches(doc.session.doc, ".").length).toBe(2);
  expect(writingMatches(doc.session.doc, "a.b").length).toBe(1);
  expect(writingMatches(doc.session.doc, ".*").length).toBe(0);
  doc.session.dispose();
});

test("写作：混合文档可以直接修改带公式和引用的段落，保留其余语法", () => {
  const source = "---\r\ntags: [a, b] # 备注\r\n---\r\n\r\n原文 $x^2$ [链接][name] 与脚注[^a]。\r\n\r\n[^a]: 解释\r\n\r\n[name]: a.md\r\n\r\n<!-- 原样 -->\r\n";
  const doc = openWritingDocument(source)!;
  expect(doc.source()).toBe(source);
  const { session } = doc;
  const hit = writingMatches(session.doc, "原文")[0];
  session.run(setTextSelection(hit.from, hit.to));
  session.run(insertText("变化"));
  expect(doc.source()).toBe(source.replace("原文", "变化"));
  session.run(undo());
  expect(doc.source()).toBe(source);
  session.dispose();
});

test("写作：只有文档属性也能继续写正文，未输入时不增加空行", () => {
  const source = "---\ntitle: 例\n---\n";
  const doc = openWritingDocument(source)!;
  expect(doc.source()).toBe(source);
  doc.session.run(setTextSelection(blockPositions(doc.session.doc)[1] + 1));
  doc.session.run(insertText("正文"));
  expect(doc.source()).toBe(source + "\n正文\n");
  doc.session.run(undo());
  expect(doc.source()).toBe(source);
  doc.session.dispose();
});

test("写作：原位修改第二个相同公式保留同段标记、中文、表情和换行", () => {
  const source = "😀 __保留__ $x$  \r\n后一个 $x$。\r\n";
  const doc = openWritingDocument(source)!;
  const { pos } = sourceNodes(doc.session.doc)[1];
  const changed = source.replace("后一个 $x$", "后一个 $x^2$");
  expect(doc.source({ pos, raw: "$x^2$" })).toBe(changed);
  expect(doc.source()).toBe(source);
  doc.session.run(setNodeAttribute(pos, "raw", "$x^2$"));
  expect(doc.source()).toBe(changed);
  doc.session.run(undo());
  expect(doc.source()).toBe(source);
  doc.session.dispose();
});

test("写作：富文本剪贴板还原特殊节点和同段样式", () => {
  const source = "**粗体** $x$ 与脚注[^a]\n\n[^a]: 注";
  const from = openWritingDocument(source)!;
  const to = openWritingDocument("")!;
  expect(to.session.pasteHTML(from.session.getHTML())).toBe(true);
  expect(to.source()).toBe(source);
  expect(sourceNodes(to.session.doc).map(n => n.node.attrs?.kind)).toEqual(["formula", "footnoteRef", "footnote"]);
  from.session.dispose();
  to.session.dispose();
});

test("写作：文档属性和引用定义不影响目录跳转和当前标题", () => {
  const doc = openWritingDocument("---\ntitle: 书\n---\n\n# 一\n\n[a]: a.md\n\n# 二\n\n正文")!;
  const starts = blockPositions(doc.session.doc);
  const outline = writingOutline(doc.session.doc, [{ type: "heading" }, { type: "heading" }, { type: "paragraph" }]);
  expect(outline.jump(0)).toBe(starts[1]);
  expect(outline.jump(1)).toBe(starts[3]);
  expect(outline.at(starts[2])).toBe(0);
  expect(outline.at(starts[4])).toBe(1);
  doc.session.dispose();
});
