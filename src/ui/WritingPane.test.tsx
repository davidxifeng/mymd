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

test("写作：属性折叠显示，原位编辑可以取消、应用、切换文档", async () => {
  const source = "---\ntitle: 元数据\n---\n\n# Title";
  const app = await writing(source);
  expect(app.shows("id:writing-fallback")).toBe(false);
  expect(app.shows("id:document-editor")).toBe(false);
  expect(app.shows("id:writing-yaml")).toBe(true);
  expect(app.texts()).toContain(source);
  await app.press("id:writing-yaml");
  expect(app.value("id:writing-part-input")).toBe("---\ntitle: 元数据\n---");
  await app.keyboard.press("mod+a");
  await app.type("id:writing-part-input", "---\ntitle: New\n---");
  await app.press("id:writing-cancel");
  expect(app.texts()).toContain(source);
  await app.press("id:writing-yaml");
  await app.keyboard.press("mod+a");
  await app.type("id:writing-part-input", "---\ntitle: New\n---");
  await app.press("id:writing-apply");
  expect(app.texts()).toContain(source.replace("元数据", "New"));
  await app.press("id:switch-document");
  expect(app.shows("id:writing-editor")).toBe(true);
});

test("写作：段落内点击脚注、公式和引用，直接编辑原定义", async () => {
  const raw = "正文[^x]、$x^2$ 和 [甲][a]。\n\n[^x]: 解释\n\n[a]: ./a.md\n";
  const app = await writing(raw);
  let expected = raw;
  for (const [id, before, after] of [
    ["footnoteRef", "解释", "详细说明"], ["formula", "x^2", "x^3"], ["linkRef", "./a.md", "./b.md"],
  ]) {
    // 等上一个浮层退出，再把指针移到实际的行内控件上。
    await app.waitUntil(() => !app.shows("id:writing-part-input"));
    await app.hover("id:writing-" + id);
    await app.wait(300);
    await app.press("id:writing-" + id);
    await app.waitUntil(() => app.value("id:writing-part-input") === before, { timeout: 2500 });
    await app.wait(200);
    await app.keyboard.press("mod+a");
    await app.paste("id:writing-part-input", { text: after });
    expect(app.value("id:writing-part-input")).toBe(after);
    await app.press("id:writing-apply");
    expected = expected.replace(before, after);
    expect(app.texts()).toContain(expected);
  }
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

test("写作：直接输入行内公式、独立公式和注释，不影响接着输入", async () => {
  const app = await writing("");
  await app.type("id:writing-editor", "正文 $x^2$");
  await app.waitUntil(() => app.shows("id:writing-formula"), { timeout: 1500 });
  await app.keyboard.press("enter");
  await app.type("id:writing-editor", "$$a+b$$");
  await app.waitUntil(() => app.shows("id:writing-math"), { timeout: 1500 });
  await app.type("id:writing-editor", "<!-- 记录 -->");
  await app.waitUntil(() => app.shows("id:writing-comment"), { timeout: 1500 });
  await app.type("id:writing-editor", "结尾");
  expect(app.texts()).toContain("正文 $x^2$\n\n$$a+b$$\n\n<!-- 记录 -->\n\n结尾");
});

test("写作：粘贴整篇含属性、脚注与公式的 Markdown 不丢失原定义", async () => {
  const app = await writing("");
  const text = "---\ntitle: 夜晚\n---\n\n# 夜晚\n\n文字 $t$。[^1]\n\n[^1]: 注";
  await app.paste("id:writing-editor", { text });
  await app.waitUntil(() => app.shows("id:writing-yaml"), { timeout: 2500 });
  expect(app.shows("id:writing-footnoteRef")).toBe(true);
  expect(app.texts()).toContain(text);
});

test("写作：公式块实时预览，Esc 取消，完成后可以一次撤销", async () => {
  const source = "开头\n\n$$\nx^2\n$$\n\n结尾";
  const app = await writing(source);
  for (const key of ["escape", "mod+enter"]) {
    await app.press("id:writing-math");
    expect(app.value("id:writing-part-input")).toBe("x^2");
    await app.clear("id:writing-part-input");
    await app.paste("id:writing-part-input", { text: "y^3" });
    expect(app.shows("id:writing-equation")).toBe(true);
    expect(app.texts()).toContain(source.replace("x^2", "y^3"));
    await app.keyboard.press(key);
    expect(app.shows("id:writing-part-input")).toBe(false);
    expect(app.texts()).toContain(key === "escape" ? source : source.replace("x^2", "y^3"));
  }
  await app.press("id:writing-editor >> text:开头");
  await app.keyboard.press("mod+z");
  expect(app.texts()).toContain(source);
});

test("写作：只读文档可查看属性，原位编辑器不能改动内容", async () => {
  const source = "---\ntitle: 只读\n---\n\n正文";
  const app = await writing(source, true);
  await app.press("id:writing-yaml");
  expect(app.value("id:writing-part-input")).toBe("---\ntitle: 只读\n---");
  await app.press("id:writing-part-input");
  expect(app.shows("id:writing-part-input")).toBe(true);
  await app.keyboard.press("mod+a");
  await app.keyboard.press("backspace");
  expect(app.value("id:writing-part-input")).toBe("---\ntitle: 只读\n---");
  await app.press("id:writing-apply");
  expect(app.texts()).toContain(source);
});

test("写作：剪切和粘贴保留行内公式与注释", async () => {
  const app = await writing("");
  await app.type("id:writing-editor", "文字 $t$");
  await app.keyboard.press("enter");
  await app.type("id:writing-editor", "<!-- 记录 -->");
  await app.keyboard.press("mod+a");
  await app.keyboard.press("mod+x");
  expect(app.clipboard()).toContain("$t$");
  expect(app.clipboard()).toContain("<!-- 记录 -->");
  // 测试宿主的剪贴板与系统剪贴板隔离，明确粘贴刚剪切的纯文本。
  await app.paste("id:writing-editor", { text: app.clipboard() });
  await app.waitUntil(() => app.shows("id:writing-formula") && app.shows("id:writing-comment"), { timeout: 1800 });
  expect(app.texts()).toContain("文字 $t$\n\n<!-- 记录 -->");
});

test("写作：嵌入的 HTML 仅在原位显示源码，编辑途中切换视图保留修改", async () => {
  const source = "# 标题\n\n<div>原文</div>\n\n**正文**";
  const app = await writing(source);
  expect(app.shows("id:writing-editor >> text:正文")).toBe(true);
  await app.press("id:writing-html");
  expect(app.value("id:writing-part-input")).toBe("<div>原文</div>");
  await app.clear("id:writing-part-input");
  await app.paste("id:writing-part-input", { text: "<div>新内容</div>" });
  await app.press("id:mode-edit");
  expect(app.texts()).toContain(source.replace("原文", "新内容"));
  await app.press("id:mode-write");
  await app.press("id:writing-html");
  expect(app.value("id:writing-part-input")).toBe("<div>新内容</div>");
});

test("写作：粘贴行内公式不拆开当前段落，代码块里的公式保持文本", async () => {
  const app = await writing("");
  await app.type("id:writing-editor", "前后");
  await app.keyboard.press("left");
  await app.paste("id:writing-editor", { text: "$x$" });
  expect(app.shows("id:writing-formula")).toBe(true);
  expect(app.texts()).toContain("前$x$后");
  await app.keyboard.press("right");
  await app.keyboard.press("enter");
  await app.type("id:writing-editor", "``` ");
  await app.paste("id:writing-editor", { text: "$y$" });
  expect(app.texts()).toContain("前$x$后\n\n```\n$y$\n```");
});
