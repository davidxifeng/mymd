import { Text, View, cleanup, computed, effect, keymap, signal, type InputRef } from "nsh";
import {
  Button, Input, Popover, TextView, setNodeAttribute,
  type RichExtension, type RichNodeViewProps,
} from "nsh/base";
import { chromeColors, controlFocusStyle, controlHoverStyle, controlPressStyle } from "./chrome";
import { documentColors } from "./documentAppearance";
import { Icon } from "./Icon";
import { t } from "./i18n";
import { kamiMonoFamily } from "./kami";
import { colors } from "./theme";
import { fontSize, systemFonts, uiTextSize } from "./typography";
import { openWritingDocument, sourceNodes, type WritingDocument } from "./writingModel";

type Options = {
  width: () => number;
  readOnly: () => boolean;
  onChange: (value: string) => void;
};

type Part = { kind: string; raw: string; id: string; label: string };
type Target = { pos: number; part: Part };
type Edit = { original: Target; prefix: string; suffix: string; body: string };
const isMath = (kind: string) => kind === "math" || kind === "formula";
const isMeta = (kind: string) => kind === "yaml" || kind === "toml";
const mono = () => kamiMonoFamily(systemFonts());

/** 只把正文交给输入框。原来的分隔符、标识、缩进和换行保持不变。 */
function unpack(part: Part) {
  const { raw, kind } = part;
  let match: RegExpExecArray | null = null;
  if (isMath(kind)) match = /^(\s*\$+[ \t]*(?:\r?\n)?)([\s\S]*?)((?:\r?\n)?[ \t]*\$+\s*)$/.exec(raw);
  if (kind === "comment") match = /^(\s*<!--[ \t]*)([\s\S]*?)([ \t]*-->\s*)$/.exec(raw);
  if (kind === "footnote" || kind === "definition") match = /^(\s*\[[^\n]+?\]:[ \t]*)([\s\S]*?)()$/.exec(raw);
  if (match) return { prefix: match[1], body: match[2], suffix: match[3] };
  return { prefix: "", body: raw, suffix: "" };
}

function formula(tex: string, inline = false) {
  return (
    <View style={{ pointerEvents: "none", ...(inline ? {} : { width: "100%" }) }}>
      <TextView
        testID="writing-equation"
        selectable={false}
        document={{ blocks: [inline
          ? { type: "paragraph", content: [{ type: "math", tex }] }
          : { type: "math", tex }] }}
        styles={{
          paragraph: { fontSize: fontSize(), color: colors().ink, marginVertical: 0 },
          math: { color: colors().ink }, mathBlock: { color: colors().ink, marginVertical: 4 },
        }}
      />
    </View>
  );
}

function PartField(props: {
  inputRef: (ref: InputRef | null) => void; title: string; kind: string; value: string; onInput: (value: string) => void;
  onClose: (commit: boolean) => void; readOnly: boolean; inline: boolean;
}) {
  const height = signal(62);
  const focused = signal(false);
  let composing = false;
  effect(() => {
    if (!focused()) return;
    cleanup(keymap.bind({
      escape: () => { if (!composing) props.onClose(false); },
      "mod+enter": () => { if (!composing) props.onClose(true); },
    }, { when: "always", overFocused: true }));
  });
  const action = (done: boolean) => (
    <Button
      testID={done ? "writing-apply" : "writing-cancel"}
      focusable={false}
      onPress={() => props.onClose(done)}
      style={{ paddingHorizontal: 9, paddingVertical: 4, borderRadius: 5,
        backgroundColor: done ? colors().accentSoft : "transparent" }}
      hoverStyle={controlHoverStyle()} activeStyle={controlPressStyle()}
    >
      <Text style={{ fontSize: uiTextSize(12), color: done ? colors().accent : colors().ink2 }}>
        {t(done ? "common.done" : "common.cancel")}
      </Text>
    </Button>
  );
  return (
    <View testID="writing-part-editor" style={{ gap: 8, padding: 12, borderRadius: 9, backgroundColor: colors().codeBg }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
        <Text style={{ numberOfLines: 1, flex: 1, fontSize: uiTextSize(12), color: colors().ink2 }}>{props.title}</Text>
        {!props.readOnly && action(false)}
        {action(true)}
      </View>
      <Input
        testID="writing-part-input"
        ref={props.inputRef}
        accessibilityLabel={props.title}
        multiline
        readonly={props.readOnly}
        autoFocus={!props.inline && !props.readOnly}
        autoCorrect={false}
        autoCapitalize="none"
        value={props.value}
        onContentSizeChange={({ size }) => height.set(Math.min(280, Math.max(50, size.height + 18)))}
        onFocus={() => focused.set(true)}
        onBlur={() => focused.set(false)}
        onCompositionChange={e => { composing = e.composing; }}
        onChange={({ value }) => props.onInput(value)}
        style={{ height: height(), width: "100%", fontFamily: mono(), fontSize: uiTextSize(14),
          padding: 8, color: colors().ink, backgroundColor: colors().editor, borderRadius: 6,
          borderWidth: 1, borderColor: focused() ? colors().accent : colors().thread }}
      />
      {isMath(props.kind) ? formula(props.value.trim() ? props.value : "\\,") : null}
    </View>
  );
}

function caption(part: Part) {
  const { kind, id } = part;
  if (isMeta(kind)) return t("writing.properties") + " · " + kind.toUpperCase();
  if (isMath(kind)) return t("writing.math") + " · LaTeX";
  if (kind === "html") return "HTML";
  if (kind === "mermaid") return "Mermaid";
  if (kind === "footnote" || kind === "definition") return t("writing." + kind) + " · " + id;
  if (kind === "code") return t("writing.codeBlock");
  return kind === "comment" ? t("writing.comment") : t("writing.raw");
}

/** 每个文档共享引用索引与当前编辑项。正文、脚注和浮层共用一份富文本撤销历史。 */
export function openWritingNote(source: string, image: RichExtension, options: Options): WritingDocument | null {
  const revision = signal(0);
  let active: { inline: boolean; close: (commit: boolean) => void } | null = null;
  const render = (view: RichNodeViewProps) => {
    let input: InputRef | null = null;
    const inline = view.node.type === "sourceInline";
    const attrs = () => view.node.attrs as Part;
    const kind = attrs().kind;
    const isFootnote = kind === "footnoteRef";
    const isLink = kind === "linkRef" || kind === "imageRef";
    const target = (): Target => {
      const part = attrs();
      if (isFootnote || isLink) {
        const key = (isFootnote ? "footnote:" : "definition:") + part.id;
        const def = index().definitions.get(key);
        if (def) return def;
      }
      return { part, pos: view.getPos() ?? -1 };
    };
    const edit = signal<Edit | null>(null);
    const value = signal("");
    const raw = (state: Edit) => {
      const nl = state.original.part.raw.includes("\r\n") ? "\r\n" : "\n";
      return state.prefix + value().replace(/\r?\n/g, nl) + state.suffix;
    };
    const close = (commit: boolean) => {
      const state = edit();
      if (!state || !doc) return;
      if (active?.close === close) active = null;
      edit.set(null);
      const { part, pos } = state.original;
      if (options.readOnly() || value() === state.body) return;
      if (commit && pos >= 0 && raw(state) !== part.raw) {
        doc.session.run(setNodeAttribute(pos, "raw", raw(state)));
      }
      options.onChange(doc.source());
    };
    const open = () => {
      if (edit()) return;
      active?.close(true);
      const original = target();
      const fields = unpack(original.part);
      value.set(fields.body);
      edit.set({ ...fields, original });
      active = { inline, close };
    };
    cleanup(() => { if (active?.close === close) active = null; });
    const field = (state: Edit) => (
      <PartField
        inputRef={ref => { input = ref; }}
        inline={inline}
        title={caption(state.original.part)}
        kind={state.original.part.kind}
        readOnly={options.readOnly()}
        value={value()}
        onClose={close}
        onInput={next => {
          const state = edit();
          if (!doc || !state || options.readOnly()) return;
          value.set(next);
          options.onChange(doc.source({ pos: state.original.pos, raw: raw(state) }));
        }}
      />
    );
    const noteNumber = () => index().numbers.get(attrs().id) ?? attrs().id;
    const preview = () => unpack(target().part).body;
    const inlineContent = () => {
      if (kind === "formula") return formula(unpack(attrs()).body, true);
      return (
        <Text style={{
          fontSize: isFootnote ? uiTextSize(11) : fontSize(), color: isLink ? documentColors().link : isFootnote ? colors().accent : colors().ink2,
          fontFamily: isLink || isFootnote ? undefined : mono(),
        }}>{isFootnote ? String(noteNumber()) : isLink ? attrs().label || attrs().id : kind === "comment" ? "⋯" : attrs().raw}</Text>
      );
    };
    if (inline) {
      return (
        <Popover
          open={!!edit()}
          onOpen={() => { if (!options.readOnly()) input?.focus(); }}
          onOpenChange={({ open: show, reason }) => {
            if (show) open();
            else close(reason !== "cancel");
          }}
          popupStyle={{ width: Math.max(220, Math.min(390, options.width())), padding: 0,
            borderRadius: 9, backgroundColor: colors().codeBg, boxShadow: chromeColors().panelShadow }}
          trigger={
            <Button
              testID={"writing-" + kind}
              accessibilityLabel={caption(target().part)}
              tooltip={edit() || !isFootnote ? null : <Text style={{ numberOfLines: 6, maxWidth: 340, backgroundColor: colors().paper, padding: 8, color: colors().ink }}>{preview()}</Text>}
              style={{ paddingHorizontal: isFootnote ? 4 : 1, borderRadius: 4,
                backgroundColor: isFootnote ? colors().accentSoft : "transparent" }}
              hoverStyle={controlHoverStyle()} focusStyle={controlFocusStyle()}
            >{inlineContent()}</Button>
          }
        >{edit() ? field(edit()!) : null}</Popover>
      );
    }

    const blockContent = () => {
      if (kind === "math") return formula(unpack(attrs()).body);
      if (isMeta(kind)) {
        const count = attrs().raw.split("\n").filter(line => /^[^\s#-][^:=]*[:=]/.test(line)).length;
        return (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
            <Icon name="caret-right" size={13} color={colors().ink3} />
            <Text style={{ fontSize: uiTextSize(13), color: colors().ink2 }}>{t("writing.properties")}</Text>
            <Text style={{ fontSize: uiTextSize(12), color: colors().ink3 }}>{count ? t("writing.fields", { count }) : kind.toUpperCase()}</Text>
          </View>
        );
      }
      if (kind === "footnote" || kind === "definition" || kind === "comment") {
        return (
          <View style={{ flexDirection: "row", alignItems: "baseline", gap: 8 }}>
            <Text style={{ color: colors().accent, fontSize: uiTextSize(13) }}>
              {kind === "footnote" ? String(noteNumber()) + "." : kind === "comment" ? t("writing.comment") : "[" + attrs().id + "]"}
            </Text>
            <Text style={{ numberOfLines: 3, flex: 1, fontSize: uiTextSize(13), color: colors().ink2 }}>{unpack(attrs()).body}</Text>
          </View>
        );
      }
      return (
        <View style={{ width: "100%", gap: 5, padding: 12, borderRadius: 7, backgroundColor: colors().codeBg }}>
          <Text style={{ fontSize: uiTextSize(12), color: colors().ink2 }}>{caption(attrs())}</Text>
          <Text style={{ numberOfLines: 8, fontFamily: mono(), fontSize: uiTextSize(13), color: colors().ink }}>{attrs().raw}</Text>
        </View>
      );
    };
    return (
      <View style={{ width: Math.max(1, options.width()), paddingVertical: 5 }}>
        {edit() ? field(edit()!) : (
          <Button
            testID={"writing-" + kind}
            accessibilityLabel={caption(attrs())}
            style={{ width: "100%", paddingVertical: 5, borderRadius: 6, alignItems: "flex-start" }}
            hoverStyle={controlHoverStyle()} focusStyle={controlFocusStyle()} onPress={open}
          >{blockContent()}</Button>
        )}
      </View>
    );
  };
  const doc: WritingDocument | null = openWritingDocument(source, image, render);
  if (!doc) return null;
  const index = computed(() => {
    revision();
    const definitions = new Map<string, Target>();
    const numbers = new Map<string, number>();
    if (doc) for (const { pos, node } of sourceNodes(doc.session.doc)) {
      const part = node.attrs as Part;
      if (part.kind === "footnoteRef" && !numbers.has(part.id)) numbers.set(part.id, numbers.size + 1);
      if (part.kind === "footnote" || part.kind === "definition") {
        const key = part.kind + ":" + part.id;
        if (!definitions.has(key)) definitions.set(key, { pos, part });
      }
    }
    return { definitions, numbers };
  });

  doc.refreshParts = () => revision.set(doc.session.revision);
  // 弹层自己处理外部点击。打开时正文会短暂收到焦点，不能据此提前关掉弹层。
  doc.finishPart = () => { if (active && !active.inline) active.close(true); };
  return doc;
}
