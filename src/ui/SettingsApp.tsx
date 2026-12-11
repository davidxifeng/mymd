import { host, signal } from "nsh";
import { currentWindow } from "nsh/desktop";
import { SettingsWindow } from "stoatmd/native";
import { SettingsSheet, type SettingsTab } from "./SettingsSheet";
import { applySettingsState, type SettingsState } from "./settingsState";
import { restoreReaderWidth } from "./readerWidth";

/** Secondary window root. The host channel forwards preference writes to the main engine. */
export function SettingsApp() {
  // 隐藏系统标题栏，保留 AppKit 红绿灯，由设置界面绘制统一的浅色标题区域。
  currentWindow().set({ titleBar: { style: "hidden", height: 34 } });
  const initial = host.params.state as unknown as SettingsState;
  const open = signal(true);
  const tab = signal<SettingsTab>(initial.tab);
  applySettingsState(initial);
  const receive = (next: SettingsState) => {
    applySettingsState(next);
    void restoreReaderWidth(next.vaultRoot);
  };
  void restoreReaderWidth(initial.vaultRoot);
  host.on<SettingsState>("state", receive);
  host.on<SettingsState>("open", (next) => {
    tab.set(next.tab);
    open.set(true);
    receive(next);
  });
  host.on<boolean>("visibility", (visible) => open.set(visible));

  return <SettingsSheet
    open={open()}
    tab={tab()}
    onTab={(next) => tab.set(next)}
    onClose={() => SettingsWindow.close()}
  />;
}
