import { expect, open, test } from "nsh/test";

test("Mac 壳挂载后可见产品名与打开库入口", async () => {
  const app = await open("./App.tsx", { platform: "macos", locale: "zh-CN" });
  expect(app.shows("text:StoatMD")).toBe(true);
  expect(app.shows("text:打开文件夹…")).toBe(true);
});

test("语言默认跟随系统：en-US 显示英文", async () => {
  const app = await open("./App.tsx", { platform: "macos", locale: "en-US" });
  expect(app.shows("text:Open Folder…")).toBe(true);
});

test("语言默认跟随系统：日语 / 繁体中文", async () => {
  const cases: [string, string][] = [
    ["ja-JP", "フォルダを開く…"],
    ["zh-TW", "開啟資料夾…"],
  ];
  for (const [locale, text] of cases) {
    const app = await open("./App.tsx", { platform: "macos", locale });
    expect({ locale, shown: app.shows(`text:${text}`) }).toEqual({ locale, shown: true });
  }
});

test("⌘, 通过原生桥打开设置，主窗口继续可用", async () => {
  const app = await open("./App.tsx", { platform: "macos", width: 1280, height: 800, locale: "zh-CN" });
  await app.keyboard.press("mod+,");
  expect(app.shows("id:settings-window")).toBe(false);
  expect(app.shows("text:打开文件夹…")).toBe(true);
});

test("文件树默认全部折叠，展开/折叠状态按库持久化并在重启后恢复", async () => {
  const opts = {
    platform: "macos" as const,
    width: 1280,
    height: 800,
    locale: "zh-CN",
  };
  const app = await open("./App.tsx", { ...opts, storage: { "vault.root": "docs" } });
  await app.waitUntil(() => app.shows("id:sidebar-row-product") && app.shows("id:sidebar-row-ui-v2"));
  expect(app.shows("id:sidebar-row-product/PRODUCT.md")).toBe(false);
  expect(app.shows("id:sidebar-row-ui-v2/README.md")).toBe(false);

  await app.press("id:sidebar-row-product");
  await app.waitUntil(() => app.shows("id:sidebar-row-product/PRODUCT.md"));
  expect(app.shows("id:sidebar-row-ui-v2/README.md")).toBe(false);

  const again = await open("./App.tsx", { ...opts, storage: app.storage() });
  await again.waitUntil(() => again.shows("id:sidebar-row-product") && again.shows("id:sidebar-row-ui-v2"));
  expect(again.shows("id:sidebar-row-product/PRODUCT.md")).toBe(true);
  expect(again.shows("id:sidebar-row-ui-v2/README.md")).toBe(false);

  await again.press("id:sidebar-row-product");
  await again.waitUntil(() => !again.shows("id:sidebar-row-product/PRODUCT.md"));

  const third = await open("./App.tsx", { ...opts, storage: again.storage() });
  await third.waitUntil(() => third.shows("id:sidebar-row-product") && third.shows("id:sidebar-row-ui-v2"));
  expect(third.shows("id:sidebar-row-product/PRODUCT.md")).toBe(false);
  expect(third.shows("id:sidebar-row-ui-v2/README.md")).toBe(false);
});
