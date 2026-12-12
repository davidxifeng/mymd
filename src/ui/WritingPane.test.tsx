import { expect, open, test } from "nsh/test";

async function writing(note: string, readOnly = false) {
  const app = await open("./EditorWorkspace.harness.tsx", {
    platform: "macos", width: 1000, height: 850, host: { params: { note, readOnly, locale: "en" } },
  });
  await app.press("id:mode-write");
  return app;
}

test("写作：在单栏直接输入 Markdown，立即切回源码也不丢内容", async () => {
  const app = await writing("");
  expect(app.shows("id:writing-editor")).toBe(true);
  expect(app.shows("id:pane-preview")).toBe(false);
  expect(app.shows("id:document-editor")).toBe(false);
  await app.type("id:writing-editor", "# Title");
  await app.keyboard.press("enter");
  await app.type("id:writing-editor", "中文**重点**");
  expect(app.shows("id:writing-editor >> text:中文重点")).toBe(true);
  expect(app.texts()).toContain("# Title\n\n中文**重点**");
  await app.press("id:mode-edit");
  expect(app.shows("id:document-editor >> text:# Title")).toBe(true);
  await app.press("id:mode-write");
  expect(app.shows("id:writing-editor >> text:Title")).toBe(true);
  expect(app.shows("id:writing-editor >> text:中文重点")).toBe(true);
});

test("写作：文内搜索留在写作模式，支持跳转、关闭和换文", async () => {
  const app = await writing("# hi\n\nhi HI");
  await app.keyboard.press("mod+f");
  await app.type("id:document-find-input", "hi");
  expect(app.shows("id:writing-editor")).toBe(true);
  expect(app.texts()).toContain("1 of 3");
  await app.keyboard.press("enter");
  expect(app.texts()).toContain("2 of 3");
  await app.press("id:switch-document");
  expect(app.texts()).toContain("1 of 1");
  await app.press("id:document-find-close");
  expect(app.shows("id:document-find")).toBe(false);
  expect(app.shows("id:writing-editor >> text:hi in another file")).toBe(true);
});

test("写作：有不支持的语法时提示并在源码中编辑，保留原文", async () => {
  const source = "---\ntitle: 元数据\n---\n\n# Title";
  const app = await writing(source);
  expect(app.shows("id:writing-fallback")).toBe(true);
  expect(app.shows("id:document-editor")).toBe(true);
  expect(app.shows("id:writing-editor")).toBe(false);
  expect(app.texts()).toContain(source);
  await app.press("id:switch-document");
  expect(app.shows("id:writing-editor")).toBe(true);
});

test("写作：选中正文使用浮动工具栏，支持撤销和重做", async () => {
  const app = await writing("");
  await app.type("id:writing-editor", "正文");
  await app.keyboard.press("shift+left");
  await app.keyboard.press("shift+left");
  await app.waitUntil(() => app.shows("id:writing-bold"));
  await app.press("id:writing-bold");
  expect(app.texts()).toContain("**正文**");
  await app.keyboard.press("mod+z");
  expect(app.texts()).not.toContain("**正文**");
  await app.keyboard.press("mod+shift+z");
  expect(app.texts()).toContain("**正文**");
});

test("写作：只读笔记可以查找，不能用退格键修改", async () => {
  const app = await writing("保持原样", true);
  await app.keyboard.press("mod+f");
  await app.type("id:document-find-input", "原样");
  await app.press("id:document-find-close");
  await app.keyboard.press("backspace");
  expect(app.shows("id:writing-editor >> text:保持原样")).toBe(true);
  expect(app.shows("id:writing-bold")).toBe(false);
});

test("写作：勾选任务会更新 Markdown，查找支持正文当前选区", async () => {
  const app = await writing("- [ ] 准备\n- [x] 完成");
  await app.press("id:writing-editor >> role:checkbox >> nth=0");
  await app.waitUntil(() => app.texts().includes("- [x] 准备\n- [x] 完成"), { timeout: 2500 });
  await app.type("id:writing-editor", "test");
  await app.keyboard.press("shift+left");
  await app.keyboard.press("shift+left");
  await app.keyboard.press("mod+f");
  await app.waitUntil(() => app.value("id:document-find-input") === "st", { timeout: 2500 });
  expect(app.texts()).toContain("1 of 1");
});
