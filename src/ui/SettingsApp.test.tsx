import { expect, open, test } from "nsh/test";
import type { SettingsState } from "./settingsState";

const state: SettingsState = {
  title: "设置", vaultRoot: "/tmp/stoatmd-test-vault", tab: "appearance",
  theme: "merino-light", locale: "zh", logo: "thread", renderMode: "color",
  typography: { ui: 14, editor: 15, family: "system", size: 16, line: 1.55, width: "comfortable" },
};
const options = {
  width: 820, height: 640, locale: "zh-CN",
  host: { params: { settingsWindow: true, state }, handlers: { settings: { ok: true, value: null } } },
};

test("独立设置：偏好写入通过主窗口通道提交", async () => {
  const app = await open("../../App.tsx", options);
  await app.press("id:render-mode-monochrome");
  expect(app.host.calls()).toEqual([
    { name: "settings", data: { kind: "preference", key: "prefs.renderMode", value: "monochrome" } },
  ]);
  expect(app.storage()["prefs.renderMode"]).toBe(undefined);

  await app.press("id:settings-tab-font");
  await app.press("id:ui-font-size-inc");
  expect(app.host.calls()[1]).toEqual({
    name: "settings", data: { kind: "preference", key: "prefs.uiFontSize", value: "15" },
  });
});

test("独立设置：主窗口状态更新保留当前页面，重新打开切换到请求页面", async () => {
  const app = await open("../../App.tsx", options);
  await app.press("id:settings-tab-font");
  const updated = { ...state, typography: { ...state.typography, ui: 17, editor: 19 } };
  await app.host.send("state", updated);
  expect(app.shows("id:ui-font-size >> text:17")).toBe(true);
  expect(app.shows("id:editor-font-size >> text:19")).toBe(true);
  await app.host.send("visibility", false);
  expect(app.shows("id:settings-window")).toBe(false);
  await app.host.send("open", updated);
  expect(app.shows("id:render-mode-color")).toBe(true);
  expect(app.shows("id:ui-font-size")).toBe(false);
});

test("独立设置：主窗口更新文稿配色即时同步", async () => {
  const app = await open("../../App.tsx", options);
  await app.host.send("state", { ...state, renderMode: "monochrome" });
  expect(app.spanStyle("id:render-mode-monochrome >> text:单色渲染").fontWeight).toBe(600);
});
