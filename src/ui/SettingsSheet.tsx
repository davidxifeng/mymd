import { uiTextSize, uiLineHeight, uiControlHeight } from "./typography";
import { Image, List, Scroll, Text, View, cleanup, effect, keymap, signal } from "nsh";
import { Button, Input, Popover, Radio, RadioGroup, TextView } from "nsh/base";
import { titleBar } from "nsh/desktop";
import { WINDOW_BAR_HEIGHT } from "./Toolbar";
import { APP_LOGOS, applyAppLogo, appLogo, logoAsset } from "./appLogo";
import { Icon, type IconName } from "./Icon";
import { applyRenderMode, renderMode, type RenderMode } from "./documentAppearance";
import { controlFocusStyle, controlHoverStyle, controlPressStyle, chromeColors, motion, segmentStyle } from "./chrome";
import { previewTextStyles } from "./EditorWorkspace";
import { localePref, setLocalePref, t, type LocalePref } from "./i18n";
import { saveLocale } from "./prefs";
import { applyReaderWidth, readerWidth, type ReaderWidth } from "./readerWidth";
import { THEMES, applyTheme, colors, themeId, type ThemePreset } from "./theme";
import {
  FONT_SIZE_MAX,
  FONT_SIZE_MIN,
  UI_FONT_SIZE_MIN,
  UI_FONT_SIZE_MAX,
  EDITOR_FONT_SIZE_MIN,
  EDITOR_FONT_SIZE_MAX,
  LINE_HEIGHT_MAX,
  LINE_HEIGHT_MIN,
  LINE_HEIGHT_STEP,
  applyFontFamily,
  applyFontLineHeight,
  applyFontSize,
  applyUiFontSize,
  applyEditorFontSize,
  uiFontSize,
  editorFontSize,
  fontFamily,
  fontLineHeight,
  fontSize,
  isDefaultTypography,
  loadSystemFonts,
  loadSystemFontsAsync,
  documentFontFamily,
  resetTypography,
  systemFontLabel,
  systemFonts,
} from "./typography";

export type SettingsTab = "appearance" | "font";

type Props = {
  open: boolean;
  tab: SettingsTab;
  onTab: (tab: SettingsTab) => void;
  onClose: () => void;
};

const TABS: { id: SettingsTab; labelKey: string; icon: IconName }[] = [
  { id: "appearance", labelKey: "settings.appearance", icon: "palette" },
  { id: "font", labelKey: "settings.font", icon: "text-t" },
];

/** 语言名用各自的写法，只有「跟随系统」随界面翻译。 */
const LOCALES: { id: LocalePref; label: string; key?: string }[] = [
  { id: "system", label: "", key: "settings.locale.system" },
  { id: "en", label: "English" },
  { id: "zh", label: "简体中文" },
  { id: "zh-Hant", label: "繁體中文" },
  { id: "ja", label: "日本語" },
  { id: "ko", label: "한국어" },
  { id: "de", label: "Deutsch" },
  { id: "fr", label: "Français" },
  { id: "es", label: "Español" },
];

const SETTINGS_SIDEBAR_WIDTH = 188;
const CONTENT_MAX_WIDTH = 760;
const THEME_CARD_WIDTH = 168;
const LOGO_CARD_WIDTH = 168;

function localeName(id: LocalePref): string {
  const item = LOCALES.find((row) => row.id === id);
  if (!item) return String(id);
  return item.key ? t(item.key) : item.label;
}

function RenderModePicker() {
  const modes: RenderMode[] = ["color", "monochrome"];
  return (
    <RadioGroup
      style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}
    >
      <Each of={modes}>
        {(row) => {
          const mode = row();
          const selected = () => renderMode() === mode;
          return (
            <Radio
              testID={`render-mode-${mode}`}
              accessibilityLabel={t(`settings.renderMode.${mode}`)}
              checked={selected()}
              onChange={() => applyRenderMode(mode)}
              style={{
                width: LOGO_CARD_WIDTH,
                height: uiControlHeight(64),
                flexDirection: "row",
                gap: 10,
                paddingHorizontal: 10,
                borderRadius: 9,
                borderWidth: 1,
                borderColor: selected() ? colors().accent : colors().thread,
                backgroundColor: selected() ? colors().accentSoft : colors().list,
                alignItems: "center",
              }}
              hoverStyle={controlHoverStyle()}
              focusStyle={controlFocusStyle()}
              activeStyle={controlPressStyle()}
            >
              <View style={{ width: 40, height: 40, alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                <Icon name={mode === "color" ? "palette" : "text-t"} color={mode === "color" ? colors().accent : colors().ink} size={26} />
              </View>
              <Text style={{ flex: 1, minWidth: 0, fontSize: uiTextSize(12.5), fontWeight: selected() ? "600" : "500", color: colors().ink }}>
                {t(`settings.renderMode.${mode}`)}
              </Text>
              <View style={{ width: 13, flexShrink: 0 }}>
                <If when={selected()}>
                  <Icon name="check" color={colors().accent} size={13} />
                </If>
              </View>
            </Radio>
          );
        }}
      </Each>
    </RadioGroup>
  );
}

/** macOS 系统设置式分组表单：外圈可选组标题，里面是圆角卡片与发丝分隔的行。 */
function FormGroup(props: { label?: string; children: any }) {
  return (
    <View style={{ gap: 6 }}>
      {props.label ? (
        <Text
          style={{
            fontSize: uiTextSize(11.5),
            fontWeight: "600",
            color: colors().ink3,
            marginLeft: 4,
          }}
        >
          {props.label}
        </Text>
      ) : null}
      <View
        style={{
          backgroundColor: colors().list,
          borderRadius: 10,
          borderWidth: 1,
          borderColor: colors().thread,
          overflow: "hidden",
        }}
      >
        {props.children}
      </View>
    </View>
  );
}

function FormRow(props: { label: string; detail?: string; last?: boolean; children: any }) {
  return (
    <View
      style={{
        minHeight: uiControlHeight(44),
        paddingHorizontal: 14,
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        borderBottomWidth: props.last ? 0 : 1,
        borderBottomColor: colors().thread,
      }}
    >
      <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
        <Text style={{ fontSize: uiTextSize(13), color: colors().ink, numberOfLines: 1 }}>
          {props.label}
        </Text>
        {props.detail ? (
          <Text style={{ fontSize: uiTextSize(11.5), color: colors().ink3, numberOfLines: 1 }}>
            {props.detail}
          </Text>
        ) : null}
      </View>
      {props.children}
    </View>
  );
}

function ReaderWidthSegments() {
  const modes: ReaderWidth[] = ["comfortable", "full"];
  return (
    <RadioGroup
      style={{
        flexDirection: "row",
        backgroundColor: colors().searchBg,
        borderRadius: 7,
        padding: 2,
        gap: 2,
      }}
    >
      <Each of={modes}>
        {(row) => {
          const mode = row();
          const selected = () => readerWidth() === mode;
          return (
            <Radio
              testID={`reader-width-${mode}`}
              accessibilityLabel={t(`settings.readerWidth.${mode}`)}
              checked={selected()}
              onChange={() => { void applyReaderWidth(mode); }}
              style={{
                height: uiControlHeight(24),
                paddingHorizontal: 10,
                borderRadius: 5,
                alignItems: "center",
                justifyContent: "center",
                ...segmentStyle(selected()),
              }}
            >
              <Text style={{ fontSize: uiTextSize(12), fontWeight: selected() ? "600" : "500", color: colors().ink }}>
                {t(`settings.readerWidth.${mode}`)}
              </Text>
            </Radio>
          );
        }}
      </Each>
    </RadioGroup>
  );
}

const LIGHT_THEMES = THEMES.filter((theme) => theme.mode === "light");
const DARK_THEMES = THEMES.filter((theme) => theme.mode === "dark");

function ThemeCard(props: { item: ThemePreset }) {
  const on = () => themeId() === props.item.id;
  const ink = props.item.mode === "dark" ? "#F4F6F8" : "#20242A";
  const idleEdge = props.item.mode === "dark" ? "rgba(255,255,255,0.14)" : "rgba(0,0,0,0.12)";
  return (
    <View
      role="button"
      testID={`theme-${props.item.id}`}
      accessibilityLabel={props.item.name}
      onPress={() => {
        applyTheme(props.item.id);
        // 图标有浅色 / 暗色两版，主题明暗变化后同步 Dock 图标。
        applyAppLogo(appLogo());
      }}
      hoverStyle={{ opacity: 0.92 }}
      focusStyle={controlFocusStyle()}
      activeStyle={{ opacity: 0.8 }}
      style={{
        width: THEME_CARD_WIDTH,
        height: uiControlHeight(44),
        flexDirection: "row",
        alignItems: "center",
        gap: 9,
        paddingHorizontal: 10,
        borderRadius: 9,
        borderWidth: on() ? 2 : 1,
        borderColor: on() ? colors().accent : idleEdge,
        backgroundColor: props.item.swatches[0],
        ...motion,
      }}
    >
      <View style={{ flexDirection: "row", gap: 3, flexShrink: 0 }}>
        <Each of={props.item.swatches}>
          {(swatch) => <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: swatch(), borderWidth: 1, borderColor: props.item.mode === "dark" ? "rgba(255,255,255,0.28)" : "rgba(0,0,0,0.12)" }} />}
        </Each>
      </View>
      <Text
        style={{
          fontSize: uiTextSize(12.5),
          fontWeight: on() ? "600" : "560",
          letterSpacing: -0.12,
          color: ink,
          flex: 1,
          minWidth: 0,
          numberOfLines: 1,
        }}
      >
        {props.item.name}
      </Text>
      <If when={on()}>
        <Icon name="check" color={ink} size={12} />
      </If>
    </View>
  );
}

function LogoCard(props: { item: (typeof APP_LOGOS)[number] }) {
  const on = () => appLogo() === props.item.id;
  return (
    <View
      role="button"
      testID={`logo-${props.item.id}`}
      accessibilityLabel={t(props.item.nameKey)}
      onPress={() => applyAppLogo(props.item.id)}
      hoverStyle={on() ? { backgroundColor: colors().accentSoft } : controlHoverStyle()}
      focusStyle={controlFocusStyle()}
      activeStyle={controlPressStyle()}
      style={{
        width: LOGO_CARD_WIDTH,
        height: uiControlHeight(64),
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        paddingHorizontal: 10,
        borderRadius: 9,
        borderWidth: 1,
        borderColor: on() ? colors().accent : colors().thread,
        backgroundColor: on() ? colors().accentSoft : colors().list,
        ...motion,
      }}
    >
      <Image
        src={logoAsset(props.item)}
        style={{ width: 40, height: 40, borderRadius: 9, objectFit: "contain" }}
      />
      <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
        <Text
          style={{
            fontSize: uiTextSize(12.5),
            fontWeight: "560",
            letterSpacing: -0.12,
            color: colors().ink,
            numberOfLines: 1,
          }}
        >
          {t(props.item.nameKey)}
        </Text>
        <If when={props.item.id === "thread"}>
          <Text style={{ fontSize: uiTextSize(11.5), color: colors().ink3, numberOfLines: 1 }}>
            {t("settings.logo.default")}
          </Text>
        </If>
      </View>
      <If when={on()}>
        <Icon name="check" color={colors().accent} size={13} />
      </If>
    </View>
  );
}

function Stepper(props: {
  testID: string;
  value: string;
  disabledDec: boolean;
  disabledInc: boolean;
  onDec: () => void;
  onInc: () => void;
}) {
  const arrow = () => ({
    width: 30,
    height: uiControlHeight(30),
    alignItems: "center" as const,
    justifyContent: "center" as const,
  });
  return (
    <View
      testID={props.testID}
      style={{
        flexDirection: "row",
        alignItems: "center",
        height: uiControlHeight(32),
        borderRadius: 7,
        borderWidth: 1,
        borderColor: colors().thread,
        backgroundColor: colors().list,
        overflow: "hidden",
      }}
    >
      <Button
        testID={`${props.testID}-dec`}
        accessibilityLabel={t("settings.font.decrease")}
        disabled={props.disabledDec}
        disabledStyle={{ opacity: 0.4 }}
        onPress={props.onDec}
        style={arrow()}
        hoverStyle={controlHoverStyle()}
        focusStyle={controlFocusStyle()}
        activeStyle={controlPressStyle()}
      >
        <Text style={{ fontSize: uiTextSize(15), color: colors().ink2 }}>−</Text>
      </Button>
      <View
        style={{
          width: 52,
          height: uiControlHeight(30),
          alignItems: "center",
          justifyContent: "center",
          borderLeftWidth: 1,
          borderRightWidth: 1,
          borderColor: colors().thread,
        }}
      >
        <Text
          testID={`${props.testID}-value`}
          style={{ fontSize: uiTextSize(13), fontWeight: "560", color: colors().ink }}
        >
          {props.value}
        </Text>
      </View>
      <Button
        testID={`${props.testID}-inc`}
        accessibilityLabel={t("settings.font.increase")}
        disabled={props.disabledInc}
        disabledStyle={{ opacity: 0.4 }}
        onPress={props.onInc}
        style={arrow()}
        hoverStyle={controlHoverStyle()}
        focusStyle={controlFocusStyle()}
        activeStyle={controlPressStyle()}
      >
        <Text style={{ fontSize: uiTextSize(15), color: colors().ink2 }}>+</Text>
      </Button>
    </View>
  );
}

/** 字体下拉：触发条 + 搜索 + 系统字体列表。 */
function FontPicker() {
  const menuOpen = signal(false);
  const query = signal("");

  /** 先过滤再交给虚拟化列表，避免每次输入都遍历并渲染全部系统字体。 */
  const visibleFonts = () => {
    const q = query().trim().toLowerCase();
    const all = systemFonts();
    return q === "" ? all : all.filter((name) => name.toLowerCase().includes(q));
  };

  const defaultSelected = () => fontFamily() === "";
  // 行高 32 + 行距 2，最多露出 7 行多一点，超出后列表内部滚动。
  const listHeight = () => Math.min(238, Math.max(34, visibleFonts().length * (uiControlHeight(32) + 2)));

  return (
    <Popover
      open={menuOpen()}
      onOpenChange={({ open }) => menuOpen.set(open)}
      onOpen={() => {
        query.set("");
        loadSystemFonts();
      }}
      placement="bottom"
      align="start"
      offset={6}
      popupStyle={{
        width: 300,
        padding: 8,
        gap: 6,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: colors().thread,
        backgroundColor: colors().editor,
      }}
      trigger={
        <View
          role="button"
          testID="font-select"
          accessibilityLabel={t("settings.font.family")}
          hoverStyle={controlHoverStyle()}
          focusStyle={controlFocusStyle()}
          activeStyle={controlPressStyle()}
          style={{
            height: uiControlHeight(32),
            paddingHorizontal: 10,
            borderRadius: 7,
            borderWidth: 1,
            borderColor: colors().thread,
            backgroundColor: colors().list,
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
            ...motion,
          }}
        >
          <Text
            style={{
              flex: 1,
              fontSize: uiTextSize(13),
              fontWeight: "500",
              color: colors().ink,
              fontFamily: documentFontFamily(),
              numberOfLines: 1,
            }}
          >
            {documentFontFamily() ?? systemFontLabel()}
          </Text>
          <Icon name="caret-down" color={colors().ink3} size={14} />
        </View>
      }
    >
      <View style={{ gap: 6 }}>
        <Input
          testID="font-search"
          value={query()}
          onChange={({ value }) => query.set(value)}
          placeholder={t("settings.font.search")}
          autoFocus
          style={{
            height: uiControlHeight(30),
            paddingHorizontal: 8,
            borderRadius: 6,
            borderWidth: 1,
            borderColor: colors().thread,
            backgroundColor: colors().list,
            fontSize: uiTextSize(13),
            color: colors().ink,
          }}
        />
        <View
          role="button"
          testID="font-option-default"
          onPress={() => {
            applyFontFamily("");
            menuOpen.set(false);
          }}
          style={{
            height: uiControlHeight(32),
            paddingHorizontal: 8,
            borderRadius: 6,
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
            backgroundColor: defaultSelected() ? colors().accentSoft : "transparent",
          }}
        >
          <Text
            style={{
              flex: 1,
              fontSize: uiTextSize(13),
              color: defaultSelected() ? colors().accent : colors().ink,
              numberOfLines: 1,
            }}
          >
            {t("settings.font.defaultOption", { font: systemFontLabel() })}
          </Text>
          <If when={defaultSelected()}>
            <Icon name="check" color={colors().accent} size={13} />
          </If>
        </View>
        <List
          testID="font-options"
          style={{ height: listHeight() }}
          estimatedItemSize={uiControlHeight(32) + 2}
          contentStyle={{ paddingVertical: 0 }}
          each={visibleFonts()}
          keyExtractor={(name) => name}
          empty={
            <Text style={{ fontSize: uiTextSize(12), color: colors().ink3, padding: 8 }}>
              {t("settings.font.empty")}
            </Text>
          }
        >
          {(name) => {
            // 行会被复用给别的字体，所有取值都必须走 name()，不能捕获成常量。
            const selected = () => fontFamily() === name();
            return (
              <View
                role="button"
                testID="font-option"
                onPress={() => {
                  applyFontFamily(name());
                  menuOpen.set(false);
                }}
                style={{
                  height: uiControlHeight(32),
                  paddingHorizontal: 8,
                  borderRadius: 6,
                  marginBottom: 2,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 8,
                  backgroundColor: selected() ? colors().accentSoft : "transparent",
                }}
              >
                <Text
                  style={{
                    flex: 1,
                    fontSize: uiTextSize(13),
                    color: selected() ? colors().accent : colors().ink,
                    fontFamily: name(),
                    numberOfLines: 1,
                  }}
                >
                  {name()}
                </Text>
                <If when={selected()}>
                  <Icon name="check" color={colors().accent} size={13} />
                </If>
              </View>
            );
          }}
        </List>
      </View>
    </Popover>
  );
}

function LocalePicker() {
  const menuOpen = signal(false);

  return (
    <Popover
      open={menuOpen()}
      onOpenChange={({ open }) => menuOpen.set(open)}
      placement="bottom"
      align="start"
      offset={6}
      popupStyle={{
        width: 240,
        padding: 6,
        gap: 2,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: colors().thread,
        backgroundColor: colors().editor,
      }}
      trigger={
        <View
          role="button"
          testID="locale-select"
          accessibilityLabel={t("settings.locale")}
          hoverStyle={controlHoverStyle()}
          focusStyle={controlFocusStyle()}
          activeStyle={controlPressStyle()}
          style={{
            height: uiControlHeight(32),
            paddingHorizontal: 10,
            borderRadius: 7,
            borderWidth: 1,
            borderColor: colors().thread,
            backgroundColor: colors().list,
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
            ...motion,
          }}
        >
          <Text
            style={{ flex: 1, fontSize: uiTextSize(13), fontWeight: "500", color: colors().ink, numberOfLines: 1 }}
          >
            {localeName(localePref())}
          </Text>
          <Icon name="caret-down" color={colors().ink3} size={14} />
        </View>
      }
    >
      <View testID="locale-options" style={{ gap: 2 }}>
        <Each of={LOCALES}>
          {(row) => {
            const item = row();
            const selected = () => localePref() === item.id;
            return (
              <View
                role="button"
                testID={`locale-${item.id}`}
                onPress={() => {
                  setLocalePref(item.id);
                  void saveLocale(item.id);
                  menuOpen.set(false);
                }}
                style={{
                  height: uiControlHeight(30),
                  paddingHorizontal: 8,
                  borderRadius: 6,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 8,
                  backgroundColor: selected() ? colors().accentSoft : "transparent",
                }}
              >
                <Text
                  style={{
                    flex: 1,
                    fontSize: uiTextSize(13),
                    color: selected() ? colors().accent : colors().ink,
                    numberOfLines: 1,
                  }}
                >
                  {item.key ? t(item.key) : item.label}
                </Text>
                <If when={selected()}>
                  <Icon name="check" color={colors().accent} size={13} />
                </If>
              </View>
            );
          }}
        </Each>
      </View>
    </Popover>
  );
}

/** 独立设置窗口的内容；标题栏、窗口按钮与调整大小由 AppKit 管理。 */
export function SettingsSheet(props: Props) {
  const close = () => {
    props.onClose();
  };
  const formatLineHeight = () => String(Number(fontLineHeight().toFixed(2)));

  effect(() => {
    if (props.tab === "font") void loadSystemFontsAsync();
  });

  effect(() => {
    if (!props.open) return;
    const offEscape = keymap.bind("escape", close);
    const offClose = keymap.bind("mod+w", close);
    cleanup(() => {
      offEscape();
      offClose();
    });
  });

  return (
    <If when={props.open}>
      <View
        testID="settings-window"
        accessibilityLabel={t("settings.title")}
        style={{ flex: 1, flexDirection: "column", minHeight: 0, backgroundColor: colors().paper }}
      >
        <View
          testID="settings-window-bar"
          desktop={{ windowDrag: true }}
          style={{
            height: Math.max(titleBar().height, WINDOW_BAR_HEIGHT),
            flexShrink: 0,
            flexDirection: "row",
            alignItems: "center",
            backgroundColor: colors().sidebar,
            backgroundImage: chromeColors().shellFinish,
          }}
        >
          <View style={{ width: titleBar().left + 8, flexShrink: 0 }} />
          <View style={{ flex: 1, minWidth: 0, alignItems: "center", justifyContent: "center" }}>
            <Text style={{ fontSize: uiTextSize(13), fontWeight: "600", color: colors().ink2, numberOfLines: 1 }}>{t("settings.title")}</Text>
          </View>
          <View style={{ width: titleBar().left + 8, flexShrink: 0 }} />
        </View>
        <View style={{ flex: 1, flexDirection: "row", minHeight: 0 }}>
        <View
          style={{
            width: SETTINGS_SIDEBAR_WIDTH,
            flexShrink: 0,
            backgroundColor: colors().sidebar,
            borderRightWidth: 1,
            borderRightColor: colors().thread,
            paddingTop: 12,
            paddingBottom: 12,
            paddingHorizontal: 10,
            gap: 2,
          }}
        >
          <Each of={TABS}>
            {(tab) => {
              const item = tab();
              const on = () => props.tab === item.id;
              return (
                <View
                  role="button"
                  testID={`settings-tab-${item.id}`}
                  onPress={() => props.onTab(item.id)}
                  hoverStyle={on() ? { backgroundColor: chromeColors().selection } : controlHoverStyle()}
                  focusStyle={controlFocusStyle()}
                  activeStyle={controlPressStyle()}
                  style={{
                    height: uiControlHeight(32),
                    borderRadius: 7,
                    paddingHorizontal: 10,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 8,
                    backgroundColor: on() ? chromeColors().selection : "transparent",
                    ...motion,
                  }}
                >
                  <Icon
                    name={item.icon}
                    color={on() ? colors().accent : colors().ink2}
                    size={15}
                  />
                  <Text
                    style={{
                      fontSize: uiTextSize(13),
                      fontWeight: "500",
                      color: colors().ink,
                    }}
                  >
                    {t(item.labelKey)}
                  </Text>
                </View>
              );
            }}
          </Each>
        </View>

        <Scroll
          style={{ flex: 1 }}
          contentStyle={{ paddingHorizontal: 28, paddingTop: 24, paddingBottom: 32 }}
        >
          <View style={{ gap: 22, width: "100%", maxWidth: CONTENT_MAX_WIDTH }}>
            <If when={props.tab === "appearance"}>
              <View style={{ gap: 20 }}>
                <View style={{ gap: 4 }}>
                  <Text style={{ fontSize: uiTextSize(17), fontWeight: "600", color: colors().ink }}>
                    {t("settings.appearance")}
                  </Text>
                  <Text style={{ fontSize: uiTextSize(12.5), color: colors().ink2, lineHeight: uiLineHeight(18) }}>
                    {t("settings.theme.desc")}
                  </Text>
                </View>

                <FormGroup>
                  <FormRow label={t("settings.locale")} last>
                    <View style={{ width: 220 }}>
                      <LocalePicker />
                    </View>
                  </FormRow>
                </FormGroup>

                <View style={{ gap: 8 }}>
                  <Text style={{ fontSize: uiTextSize(14), fontWeight: "600", color: colors().ink }}>
                    {t("settings.renderMode")}
                  </Text>
                  <RenderModePicker />
                  <Text style={{ fontSize: uiTextSize(12.5), color: colors().ink2, lineHeight: uiLineHeight(18) }}>
                    {t("settings.renderMode.desc")}
                  </Text>
                </View>

                <View style={{ gap: 10 }}>
                  <Text
                    style={{
                      fontSize: uiTextSize(14),
                      fontWeight: "600",
                      letterSpacing: -0.14,
                      color: colors().ink,
                    }}
                  >
                    {t("settings.theme")}
                  </Text>
                  <View style={{ gap: 6 }}>
                    <Text style={{ fontSize: uiTextSize(11.5), fontWeight: "600", color: colors().ink3 }}>
                      {t("settings.theme.light")}
                    </Text>
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                      <Each of={LIGHT_THEMES}>
                        {(row) => <ThemeCard item={row()} />}
                      </Each>
                    </View>
                  </View>
                  <View style={{ gap: 6, marginTop: 4 }}>
                    <Text style={{ fontSize: uiTextSize(11.5), fontWeight: "600", color: colors().ink3 }}>
                      {t("settings.theme.dark")}
                    </Text>
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                      <Each of={DARK_THEMES}>
                        {(row) => <ThemeCard item={row()} />}
                      </Each>
                    </View>
                  </View>
                </View>

                <View style={{ gap: 4 }}>
                  <Text
                    style={{
                      fontSize: uiTextSize(14),
                      fontWeight: "600",
                      letterSpacing: -0.14,
                      color: colors().ink,
                    }}
                  >
                    {t("settings.logo")}
                  </Text>
                  <Text style={{ fontSize: uiTextSize(12.5), color: colors().ink2, lineHeight: uiLineHeight(18) }}>
                    {t("settings.logo.desc")}
                  </Text>
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
                    <Each of={APP_LOGOS}>
                      {(row) => <LogoCard item={row()} />}
                    </Each>
                  </View>
                </View>
              </View>
            </If>

            <If when={props.tab === "font"}>
              <View style={{ gap: 16 }}>
                <View style={{ gap: 4 }}>
                  <Text style={{ fontSize: uiTextSize(17), fontWeight: "600", color: colors().ink }}>
                    {t("settings.font")}
                  </Text>
                  <Text style={{ fontSize: uiTextSize(12.5), color: colors().ink2, lineHeight: uiLineHeight(18) }}>
                    {t("settings.font.desc")}
                  </Text>
                </View>

                {/* 预览卡用真实阅读样式渲染，字体 / 字号 / 行高改动即时可见。 */}
                <View
                  style={{
                    backgroundColor: colors().preview,
                    borderRadius: 10,
                    borderWidth: 1,
                    borderColor: colors().thread,
                    paddingHorizontal: 24,
                    paddingVertical: 20,
                    gap: 12,
                  }}
                >
                  <Text style={{ fontSize: uiTextSize(11), fontWeight: "600", color: colors().ink3 }}>
                    {t("settings.font.previewLabel")}
                  </Text>
                  <TextView
                    document={{
                      blocks: [
                        { type: "heading", level: 2, content: [{ type: "text", text: t("app.name") }] },
                        { type: "paragraph", content: [{ type: "text", text: t("settings.font.preview") }] },
                      ],
                    }}
                    styles={previewTextStyles()}
                  />
                </View>

                <FormGroup label={t("settings.font.reading")}>
                  <FormRow label={t("settings.font.family")}>
                    <View style={{ width: 220 }}>
                      <FontPicker />
                    </View>
                  </FormRow>
                  <FormRow label={t("settings.font.size")}>
                    <Stepper
                      testID="font-size"
                      value={String(fontSize())}
                      disabledDec={fontSize() <= FONT_SIZE_MIN}
                      disabledInc={fontSize() >= FONT_SIZE_MAX}
                      onDec={() => applyFontSize(fontSize() - 1)}
                      onInc={() => applyFontSize(fontSize() + 1)}
                    />
                  </FormRow>
                  <FormRow label={t("settings.font.lineHeight")}>
                    <Stepper
                      testID="font-line"
                      value={formatLineHeight()}
                      disabledDec={fontLineHeight() <= LINE_HEIGHT_MIN}
                      disabledInc={fontLineHeight() >= LINE_HEIGHT_MAX}
                      onDec={() => applyFontLineHeight(fontLineHeight() - LINE_HEIGHT_STEP)}
                      onInc={() => applyFontLineHeight(fontLineHeight() + LINE_HEIGHT_STEP)}
                    />
                  </FormRow>
                  <FormRow
                    label={t("settings.readerWidth.title")}
                    detail={t(`settings.readerWidth.${readerWidth()}.desc`)}
                    last
                  >
                    <ReaderWidthSegments />
                  </FormRow>
                </FormGroup>

                <FormGroup>
                  <FormRow label={t("settings.font.editorSize")}>
                    <Stepper
                      testID="editor-font-size"
                      value={String(editorFontSize())}
                      disabledDec={editorFontSize() <= EDITOR_FONT_SIZE_MIN}
                      disabledInc={editorFontSize() >= EDITOR_FONT_SIZE_MAX}
                      onDec={() => applyEditorFontSize(editorFontSize() - 1)}
                      onInc={() => applyEditorFontSize(editorFontSize() + 1)}
                    />
                  </FormRow>
                  <FormRow label={t("settings.font.interfaceSize")} last>
                    <Stepper
                      testID="ui-font-size"
                      value={String(uiFontSize())}
                      disabledDec={uiFontSize() <= UI_FONT_SIZE_MIN}
                      disabledInc={uiFontSize() >= UI_FONT_SIZE_MAX}
                      onDec={() => applyUiFontSize(uiFontSize() - 1)}
                      onInc={() => applyUiFontSize(uiFontSize() + 1)}
                    />
                  </FormRow>
                </FormGroup>

                <Button
                  testID="font-reset"
                  accessibilityLabel={t("settings.font.reset")}
                  disabled={isDefaultTypography()}
                  disabledStyle={{ opacity: 0.4 }}
                  onPress={resetTypography}
                  style={{
                    alignSelf: "flex-end",
                    height: uiControlHeight(26),
                    paddingHorizontal: 4,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                  hoverStyle={{ opacity: 0.7 }}
                  activeStyle={{ opacity: 0.5 }}
                >
                  <Text style={{ fontSize: uiTextSize(13), color: colors().accent }}>
                    {t("settings.font.reset")}
                  </Text>
                </Button>
              </View>
            </If>

          </View>
        </Scroll>
        </View>
      </View>
    </If>
  );
}
