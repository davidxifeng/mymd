import { Image, Text, View, cleanup, computed, effect, signal, type TextStyle } from "nsh";
import {
  Button, RichEditor, RichImage, Toolbar, toggleMark, toggleNode,
  type EditorSearchResult, type RichEditorRef, type RichEditorSelection, type RichEditorSession, type RichEditorStyles,
} from "nsh/base";
import { chromeColors, controlHoverStyle, controlPressStyle, iconButtonStyle } from "./chrome";
import { documentColors, renderMode } from "./documentAppearance";
import { t } from "./i18n";
import { kamiMonoFamily } from "./kami";
import { attachWritingScroll, currentScrollProgress, reportWritingProgress } from "./scrollSync";
import { colors } from "./theme";
import { documentFontFamily, fontSize, lineHeightPx, systemFonts, uiTextSize } from "./typography";
import { FIND_PLUGIN, watchWritingInput, writingMatches, writingOutline, type WritingDocument } from "./writingModel";

/** 图片的库内路径只在显示时解析，编辑和复制仍用原始 Markdown 路径。 */
export function writingImage(resolve: (src: string) => string | undefined, availableWidth: () => number) {
  return RichImage.extend({
    addNodeView: () => (props) => {
      const attrs = props.node.attrs;
      const src = resolve(attrs.src);
      const failed = signal(!src);
      const size = signal({ width: 160, height: 90 });
      const scale = () => Math.min(1, Math.max(1, availableWidth()) / size().width);
      return (
        <View>
          {failed() ? (
            <Text style={{ color: colors().ink2 }}>{attrs.alt || attrs.src}</Text>
          ) : (
            <Image
              testID="writing-image"
              src={src}
              accessibilityLabel={attrs.alt}
              onLoad={({ size: natural }) => {
                if (natural.width && natural.height) size.set(natural);
              }}
              onError={() => failed.set(true)}
              style={{ width: size().width * scale(), height: size().height * scale(), objectFit: "contain" }}
            />
          )}
        </View>
      );
    },
  });
}

export type WritingControls = {
  focus: () => void;
  selectedText: () => string;
  moveMatch: (forward: boolean) => void;
};

type Props = {
  document: WritingDocument;
  previewBlocks: { type: string }[];
  readOnly?: boolean;
  maxWidth: number | "100%";
  findOpen: boolean;
  query: string;
  onFindResult: (result: EditorSearchResult) => void;
  onReady: (controls: WritingControls) => () => void;
  onWidth: (width: number) => void;
  onChange: (source: string) => void;
  onVisibleBlock?: (index: number) => void;
  onFocus: (focused: boolean) => void;
};

function writingStyles(): RichEditorStyles {
  const palette = colors();
  const ink = documentColors();
  const size = fontSize();
  const mono = kamiMonoFamily(systemFonts());
  const heading = (scale: number, top: number): TextStyle => ({
    color: ink.heading, fontWeight: "600", fontSize: Math.round(size * scale),
    lineHeight: Math.round(size * scale * 1.35), marginTop: top, marginBottom: 8,
  });
  return {
    content: {
      paddingTop: 38, paddingHorizontal: 24, paddingBottom: 100,
      fontFamily: documentFontFamily(), fontSize: size, lineHeight: lineHeightPx(), color: ink.body,
    },
    caret: { backgroundColor: palette.accent },
    selection: { backgroundColor: palette.accent + "38" },
    bulletMarker: { color: ink.marker },
    orderedMarker: { color: ink.marker },
    taskCheckbox: {
      width: size, height: size, marginRight: 8, marginTop: Math.round((lineHeightPx() - size) / 2),
      borderWidth: 1, borderColor: palette.ink3, borderRadius: 4,
    },
    taskCheckmark: { color: palette.accent, fontWeight: "700", fontSize: Math.round(size * 0.74) },
    nodes: {
      paragraph: { marginBottom: Math.round(size * 0.45) },
      bulletList: { paddingLeft: 22, marginVertical: 4 },
      orderedList: { paddingLeft: 22, marginVertical: 4 },
      taskList: { marginVertical: 4 },
      "heading[level=1]": heading(1.75, 6),
      "heading[level=2]": heading(1.375, 14),
      "heading[level=3]": heading(1.18, 10),
      "heading[level=4]": heading(1.06, 8),
      "heading[level=5]": heading(1, 6),
      "heading[level=6]": { ...heading(0.94, 6), color: palette.ink2 },
      blockquote: {
        color: ink.quote, borderLeftColor: palette.thread, borderLeftWidth: 3,
        paddingLeft: 15, paddingTop: 5, marginVertical: 6,
      },
      codeBlock: {
        fontFamily: mono, fontSize: Math.round(size * 0.88), lineHeight: Math.round(size * 1.45),
        color: ink.body, backgroundColor: ink.codeBackground, padding: 14, borderRadius: 8, marginVertical: 8,
      },
      horizontalRule: { backgroundColor: palette.thread },
      table: { marginVertical: 8 },
      tableHeader: { backgroundColor: palette.codeBg, borderColor: palette.thread, paddingHorizontal: 10, paddingTop: 6 },
      tableCell: { borderColor: palette.thread, paddingHorizontal: 10, paddingTop: 6 },
    },
    marks: {
      bold: { fontWeight: "600" },
      code: { color: ink.code, backgroundColor: ink.codeBackground, fontFamily: mono, fontSize: Math.round(size * 0.9) },
      link: { color: ink.link, textDecorationLine: renderMode() === "color" ? "none" : "underline" },
    },
  };
}

function formatMenu(session: RichEditorSession) {
  const button = (id: string, label: string, style: TextStyle, level?: number) => {
    const selected = level ? session.isActive("heading", { level }) : session.isActive(id);
    return (
      <Button
        testID={`writing-${id}`}
        accessibilityLabel={t(`writing.${id}`)}
        tooltip={<Text>{t(`writing.${id}`)}</Text>}
        selected={selected}
        focusable={false}
        style={{ ...iconButtonStyle, backgroundColor: selected ? colors().accentSoft : "transparent" }}
        hoverStyle={controlHoverStyle()}
        activeStyle={controlPressStyle()}
        onPress={() => {
          session.run(level ? toggleNode("heading", "paragraph", { level }) : toggleMark(id));
          session.focus();
        }}
      >
        <Text style={{ fontSize: uiTextSize(12), color: colors().ink, ...style }}>{label}</Text>
      </Button>
    );
  };
  return (
    <Toolbar
      testID="writing-format"
      style={{
        flexDirection: "row", alignItems: "center", padding: 3, gap: 2,
        backgroundColor: colors().paper, borderRadius: 9, borderWidth: 1,
        borderColor: chromeColors().panelEdge, boxShadow: chromeColors().panelShadow,
      }}
    >
      {button("h1", "H1", { fontWeight: "600" }, 1)}
      {button("h2", "H2", { fontWeight: "600" }, 2)}
      <View style={{ width: 1, height: 16, backgroundColor: colors().thread, marginHorizontal: 2 }} />
      {button("bold", "B", { fontWeight: "800" })}
      {button("italic", "I", { fontStyle: "italic" })}
      {button("strike", "S", { textDecorationLine: "line-through" })}
      {button("code", "<>", { fontFamily: kamiMonoFamily(systemFonts()) })}
    </Toolbar>
  );
}

export function WritingPane(props: Props) {
  const doc = props.document;
  const { session } = doc;
  cleanup(watchWritingInput(session));
  let ref: RichEditorRef | null = null;
  const styles = computed(writingStyles);
  const selection = signal<RichEditorSelection | null>(null);
  const revision = signal(0);
  const bubbleMenu = () => {
    if (!selection() || props.readOnly || props.findOpen) return null;
    revision(); // 切换格式后选区可能没动，仍需更新按钮的选中状态。
    return formatMenu(session);
  };
  const positions = computed(() => {
    revision();
    return writingOutline(session.doc, props.previewBlocks);
  });

  let matches: ReturnType<typeof writingMatches> = [];
  let current = 0;
  const showMatch = (index: number, reveal: boolean) => {
    current = index;
    props.onFindResult({ count: matches.length, current: matches.length ? current : null });
    session.setDecorations(FIND_PLUGIN, matches.map((range, i) => ({
      ...range, kind: "inline", attrs: { class: i === current ? "bg-amber-400 text-black" : "bg-amber-200 text-black" },
    })));
    if (reveal && matches[current]) {
      const { from, to } = matches[current];
      ref?.setSelection(from, to);
      ref?.scrollToPosition(from, { block: "center", animated: false });
    }
  };
  let lastQuery = "";
  effect(() => {
    const query = props.findOpen ? props.query : "";
    if (!query && !lastQuery) return;
    revision();
    const changed = query !== lastQuery;
    lastQuery = query;
    matches = writingMatches(session.doc, query);
    showMatch(changed ? 0 : Math.max(0, Math.min(current, matches.length - 1)), changed);
  });

  cleanup(props.onReady({
    focus: () => session.focus(),
    selectedText: () => {
      const { anchor, head } = session.selection;
      if (anchor == null || head == null || anchor === head) return "";
      return session.textBetween(Math.min(anchor, head), Math.max(anchor, head));
    },
    moveMatch: (forward) => {
      if (matches.length) showMatch((current + (forward ? 1 : -1) + matches.length) % matches.length, true);
    },
  }));
  cleanup(attachWritingScroll((index) => {
    const pos = positions().jump(index);
    if (pos !== undefined) ref?.scrollToPosition(pos, { block: "start", animated: false });
  }));

  let firstScroll = true;
  return (
    <View testID="pane-writing" style={{ flex: 1, minWidth: 0, backgroundColor: colors().editor }}>
      <RichEditor
        ref={(node) => { ref = node; }}
        editor={session}
        testID="writing-editor"
        accessibilityLabel={t("mode.write")}
        editable={!props.readOnly}
        autoFocus={session.isEmpty && !props.readOnly && !props.findOpen}
        style={{ flex: 1, width: "100%", maxWidth: props.maxWidth, alignSelf: "center" }}
        onLayout={({ bounds }) => props.onWidth(bounds.size.width - 48)}
        styles={styles()}
        scrollMargin={{ top: props.findOpen ? 60 : 20, bottom: 28 }}
        onFocus={() => { if (!props.readOnly) doc.finishPart?.(); props.onFocus(true); }}
        onBlur={() => props.onFocus(false)}
        onSelectionChange={({ selection: s }) => selection.set(!s.empty && s.kind === "text" ? s : null)}
        bubbleMenu={bubbleMenu()}
        onChange={({ change }) => {
          doc.refreshParts?.();
          props.onChange(doc.source());
          revision.set(change.revision);
        }}
        onScroll={({ contentSize, size, offset }) => {
          const max = Math.max(0, contentSize.height - size.height);
          if (firstScroll) {
            firstScroll = false;
            const target = currentScrollProgress() * max;
            if (target > 0) {
              ref?.setScrollOffset({ x: 0, y: target });
              return;
            }
          }
          reportWritingProgress(max > 0 ? offset.y / max : 0);
          if (props.onVisibleBlock) {
            const top = session.posAtCoords({ x: 26, y: offset.y + 12 }) ?? 0;
            props.onVisibleBlock(positions().at(top));
          }
        }}
      />
    </View>
  );
}
