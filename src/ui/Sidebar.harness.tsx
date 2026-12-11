import { Text, View, mount, signal } from "nsh";
import { Sidebar } from "./Sidebar";
import { librarySearch } from "./librarySearch";
import type { FolderNode, NoteItem } from "./vaultModel";

const FOLDERS: FolderNode[] = [
  { id: "", name: "", path: "", depth: 0 },
  { id: "Diary", name: "日记", path: "Diary", depth: 1 },
  { id: "Projects", name: "项目", path: "Projects", depth: 1 },
  { id: "Projects/Stoat", name: "水獭", path: "Projects/Stoat", depth: 2 },
];

const LATER: NoteItem[] = [
  { id: "Diary/今天.md", path: "Diary/今天.md", title: "今天", mtimeMs: 1 },
  { id: "Projects/Stoat/计划.md", path: "Projects/Stoat/计划.md", title: "计划", mtimeMs: 2 },
  { id: "root.md", path: "root.md", title: "根级笔记", mtimeMs: 3 },
];

/** 文件树、搜索、折叠与同步脚标的最小挂载入口。 */
function Harness() {
  const notes = signal<NoteItem[]>([]);
  const collapsed = signal<string[]>([]);
  const query = signal("");
  const search = librarySearch(() => ({
    searchContent: async (q: string) => notes().filter((n) =>
      n.id !== "root.md" && "#读书笔记".includes(q),
    ).map((n) => n.id),
  }), query, notes);
  const selected = signal("");
  const folder = signal("");
  const newNote = signal(false);
  const vaultOpen = signal(false);
  const menuNote = signal("");
  return (
    <View style={{ flex: 1, flexDirection: "column" }}>
      <View style={{ height: 420, width: 260 }}>
        <Sidebar
          folders={FOLDERS}
          notes={notes()}
          selectedNoteId={selected()}
          folderId={folder()}
          collapsed={collapsed()}
          query={query()}
          contentMatches={search.matches()}
          searchPending={search.pending()}
          searchError={search.error()}
          onQuery={(q) => query.set(q)}
          onSelectNote={(id) => selected.set(id)}
          onSelectFolder={(id) => folder.set(id)}
          onToggleFolder={(id) =>
            collapsed.update((ids) =>
              ids.includes(id) ? ids.filter((v) => v !== id) : [...ids, id],
            )
          }
          onNoteMenu={(id) => menuNote.set(id)}
          onOpenVault={() => vaultOpen.set(true)}
          onNewNote={() => newNote.set(true)}
          vaultRoot="/notes/我的库"
        />
      </View>
      <View role="button" testID="feed" onPress={() => notes.set(LATER)}>
        <Text>feed</Text>
      </View>
      <Text testID="selected-value">{selected()}</Text>
      <Text testID="folder-value">{folder()}</Text>
      <Text testID="new-value">{newNote() ? "new-open" : "new-closed"}</Text>
      <Text testID="vault-value">{vaultOpen() ? "vault-open" : "vault-closed"}</Text>
      <Text testID="menu-value">{menuNote()}</Text>
    </View>
  );
}

mount(Harness);
