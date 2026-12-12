import { Text, View, mount, signal } from "nsh";
import { EditorWorkspace } from "./EditorWorkspace";
import { loadSavedScrollMap, saveScrollMap } from "./prefs";
import { scrollEditorToLine, scrollPreviewTo, scrollSyncSnapshot } from "./scrollSync";
import type { ViewMode } from "./Toolbar";
import { applyEditorFontSize } from "./typography";
const section = (i: number) =>
  `## 第 ${i + 1} 节\n\n这一节用来把预览撑高，正文混合中文与 english words，滚动同步时两侧比例应基本一致。\n\n- 第一点 ${i + 1}\n- 第二点 ${i + 1}\n- 第三点 ${i + 1}`;

const DOC = Array.from({ length: 60 }, (_, i) => section(i)).join("\n\n");
const docText = signal(DOC);
const mode = signal<ViewMode>("split");
const visible = signal(0);
const DOC_B = Array.from({ length: 40 }, (_, i) => `## 另一篇 第 ${i + 1} 节\n\n这是第二篇文档的内容。`).join("\n\n");
const docId = signal<string>("doc-a.md");
const scrollMap = signal<Map<string, number>>(new Map());
const ready = signal(false);
let saveTimer: ReturnType<typeof setTimeout> | null = null;

void loadSavedScrollMap("harness-vault").then((loaded) => {
  scrollMap.set(loaded);
  ready.set(true);
});

const dbg = signal("");
setInterval(() => {
  const s = scrollSyncSnapshot();
  dbg.set(
    `SYNC e=${Math.round(s.editorY)} p=${Math.round(s.previewY)} em=${Math.round(s.editorMax)} pm=${Math.round(s.previewMax)} ec=${Math.round(s.editorContentH)} pc=${Math.round(s.previewContentH)} polls=${s.polls} frames=${s.frames} driver=${s.driver} moveHz=${s.moveHz} drives=${s.drives} mv=${s.moves} evh=${Math.round(s.editorViewH)} pvh=${Math.round(s.previewViewH)}`,
  );
}, 100);

/** 供 EditorWorkspace 滚动同步测试挂载：长文档 + 同步快照。 */
function Harness() {
  const activeSource = () => (docId() === "doc-a.md" ? DOC : DOC_B);
  const activePreview = () => (docId() === "doc-a.md" ? docText() : DOC_B);
  return (
    <View style={{ flex: 1, flexDirection: "column" }}>
      <View style={{ flex: 1 }}>
        {ready() ? (
          <EditorWorkspace
            source={activeSource()}
            preview={activePreview()}
            onChange={() => {}}
            mode={mode()}
            onVisibleBlock={(index) => visible.set(index)}
            documentId={docId()}
            initialScrollProgress={scrollMap().get(docId()) ?? 0}
            onScrollProgress={(id, progress) => {
              const next = new Map(scrollMap());
              next.delete(id);
              if (progress > 0) next.set(id, progress);
              scrollMap.set(next);
              if (saveTimer) clearTimeout(saveTimer);
              saveTimer = setTimeout(() => {
                saveTimer = null;
                void saveScrollMap("harness-vault", next);
              }, 80);
            }}
            onRevealEditor={() => {}}
          />
        ) : null}
      </View>
      <View style={{ flexDirection: "row", gap: 12, height: 24 }}>
        <View testID="to-bottom" role="button" onPress={() => scrollPreviewTo(1e7)}>
          <Text>bottom</Text>
        </View>
        <View testID="to-top" role="button" onPress={() => scrollPreviewTo(0)}>
          <Text>top</Text>
        </View>
        <View testID="large-editor" role="button" onPress={() => applyEditorFontSize(22)}>
          <Text>large editor</Text>
        </View>
        <View
          testID="append"
          role="button"
          onPress={() => docText.set(docText() + "\n\n" + section(60))}
        >
          <Text>append</Text>
        </View>
        <View testID="mode-edit" role="button" onPress={() => mode.set("edit")}>
          <Text>edit</Text>
        </View>
        <View testID="mode-split" role="button" onPress={() => mode.set("split")}>
          <Text>split</Text>
        </View>
        <View testID="mode-preview" role="button" onPress={() => mode.set("preview")}>
          <Text>preview</Text>
        </View>
        <View testID="mode-write" role="button" onPress={() => mode.set("write")}>
          <Text>write</Text>
        </View>
        <View testID="jump-writing" role="button" onPress={() => scrollEditorToLine(240, 90)}>
          <Text>{`block-${visible()}`}</Text>
        </View>
        <View testID="switch-doc-b" role="button" onPress={() => docId.set("doc-b.md")}>
          <Text>doc-b</Text>
        </View>
        <View testID="switch-doc-a" role="button" onPress={() => docId.set("doc-a.md")}>
          <Text>doc-a</Text>
        </View>
      </View>
      <Text testID="sync">{dbg()}</Text>
    </View>
  );
}

mount(Harness);
