import { expect, test } from "nsh/test";
import { command, insertText, setTextSelection, toggleMark, undo } from "nsh/base";
import { blockPositions, openWritingDocument, writingMatches } from "./writingModel";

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
  expect(openWritingDocument("正文[^x]\n\n[^x]: 注释")).toBe(null);
});
