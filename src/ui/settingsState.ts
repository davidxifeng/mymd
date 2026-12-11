import { setColorScheme } from "nsh";
import { appLogo, type AppLogoId } from "./appLogo";
import { renderMode, type RenderMode } from "./documentAppearance";
import { localePref, t, type LocalePref } from "./i18n";
import { themeId, themePreset, type ThemeId } from "./theme";
import { uiFontSize, editorFontSize, fontFamily, fontSize, fontLineHeight } from "./typography";
import { readerWidth, type ReaderWidth } from "./readerWidth";
import type { SettingsTab } from "./SettingsSheet";

export type SettingsState = {
  title: string;
  vaultRoot: string | null;
  tab: SettingsTab;
  theme: ThemeId;
  locale: LocalePref;
  logo: AppLogoId;
  renderMode: RenderMode;
  typography: {
    ui: number;
    editor: number;
    family: string;
    size: number;
    line: number;
    width: ReaderWidth;
  };
};

/** JSON state shared by the two engines; preference writes run in the main engine. */
export function settingsState(vaultRoot: string | null, tab: SettingsTab): SettingsState {
  return {
    title: t("settings.title"),
    vaultRoot,
    tab,
    theme: themeId(),
    locale: localePref(),
    logo: appLogo(),
    renderMode: renderMode(),
    typography: {
      ui: uiFontSize(),
      editor: editorFontSize(),
      family: fontFamily(),
      size: fontSize(),
      line: fontLineHeight(),
      width: readerWidth(),
    },
  };
}

export function applySettingsState(state: SettingsState) {
  themeId.set(state.theme);
  setColorScheme(themePreset(state.theme).mode);
  localePref.set(state.locale);
  appLogo.set(state.logo);
  renderMode.set(state.renderMode);
  uiFontSize.set(state.typography.ui);
  editorFontSize.set(state.typography.editor);
  fontFamily.set(state.typography.family);
  fontSize.set(state.typography.size);
  fontLineHeight.set(state.typography.line);
  readerWidth.set(state.typography.width);
}
