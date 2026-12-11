import { Storage, cleanup, effect, signal, type Accessor } from "nsh";
import { SettingsWindow } from "stoatmd/native";
import { restoreAppLogo } from "./appLogo";
import { restoreRenderMode } from "./documentAppearance";
import { restoreLocale, t } from "./i18n";
import { settingsState } from "./settingsState";
import { restoreTheme } from "./theme";
import { restoreTypography } from "./typography";
import { persistReaderWidth } from "./readerWidth";
import type { SettingsTab } from "./SettingsSheet";

type Request = { kind: "preference"; key: string; value: string };

type Options = {
  vaultRoot: Accessor<string | null>;
};

/** Dispatches secondary-window preference writes in the main engine. */
export function createSettingsRequestHandler(options: Options) {
  const execute = async (request: Request): Promise<unknown> => {
    if (request.kind === "preference") {
      if (!request.key.startsWith("prefs.")) throw new Error("Invalid preference key");
      await Storage.setItem(request.key, request.value);
      if (request.key === "prefs.theme") await restoreTheme();
      else if (request.key === "prefs.locale") await restoreLocale();
      else if (request.key === "prefs.appLogo") await restoreAppLogo();
      else if (request.key === "prefs.renderMode") await restoreRenderMode();
      else if (request.key === "prefs.readerWidth") await persistReaderWidth(options.vaultRoot(), request.value);
      else await restoreTypography();
      return null;
    }
    return null;
  };

  return { execute };
}

export function createSettingsWindow(options: Options) {
  const tab = signal<SettingsTab>("appearance");
  const open = signal(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const { execute } = createSettingsRequestHandler(options);
  const snapshot = () => JSON.stringify(settingsState(options.vaultRoot(), tab()));
  const drain = () => {
    for (const request of SettingsWindow.takeRequests()) {
      void Promise.resolve().then(() => execute(JSON.parse(request.data) as Request)).then(
        (value) => SettingsWindow.reply(request.id, JSON.stringify(value ?? null), null),
        (error) => SettingsWindow.reply(request.id, "null", String(error)),
      );
    }
    if (open() && !SettingsWindow.isOpen()) {
      open.set(false);
    }
    timer = open() ? setTimeout(drain, 50) : undefined;
  };

  effect(() => {
    if (open()) SettingsWindow.publish(snapshot());
  });
  cleanup(() => { clearTimeout(timer); SettingsWindow.close(); });

  return {
    open(next: SettingsTab) {
      tab.set(next);
      SettingsWindow.open(t("settings.title"), snapshot());
      open.set(true);
      clearTimeout(timer);
      timer = setTimeout(drain, 50);
    },
  };
}
