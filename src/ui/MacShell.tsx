import { uiTextSize, uiLineHeight } from "./typography";
import { Clipboard, Text, View, batch, cleanup, computed, effect, keymap, openUrl, signal } from "nsh";
import { AlertDialog, Button, Dialog, Input, ResizablePanel, ResizablePanelGroup } from "nsh/base";
import { Application, Menu, currentWindow } from "nsh/desktop";
import { StoatMeta, Vault, VaultDialog, type VaultEntryDto } from "stoatmd/native";
import { readerWidth, restoreReaderWidth } from "./readerWidth";
import { ArticleInspector, type InspectorTab } from "./ArticleInspector";
import { articleModel, type OutlineEntry } from "./articleModel";
import { EditorWorkspace } from "./EditorWorkspace";
import { findShortcuts, type FindAction, type FindRequest } from "./findShortcuts";
import { Icon } from "./Icon";
import { librarySearch } from "./librarySearch";
import { locale, t } from "./i18n";
import {
  loadSavedExpandedFolders,
  loadSavedLastNote,
  loadSavedRoot,
  loadSavedScrollMap,
  saveExpandedFolders,
  saveLastNote,
  saveRoot,
  saveScrollMap,
} from "./prefs";
import { scrollEditorToLine, scrollPreviewToIndex } from "./scrollSync";
import type { SettingsTab } from "./SettingsSheet";
import { createSettingsWindow } from "./settingsWindow";
import { checkLatestVersion } from "./macosUpdates";
import { Sidebar } from "./Sidebar";
import { colors, statusColor, themeId } from "./theme";
import { renderMode } from "./documentAppearance";
import { appMenu, applicationShortcuts } from "./appMenu";
import { chromeColors, controlFocusStyle, controlHoverStyle, controlPressStyle, motion } from "./chrome";
import { SIDEBAR_WIDTH, WINDOW_BAR_HEIGHT, WindowBar, type SidebarMode, type ViewMode } from "./Toolbar";
import {
  duplicateNotePath,
  foldersFromEntries,
  nextUntitledPath,
  normalizeVaultPath,
  notesInFolder,
  readNote,
  renamedNotePath,
  resolveVaultLink,
  titleFromName,
  vaultNameFromRoot,
  type FolderNode,
  type NoteItem,
  type OpenedNote,
} from "./vaultModel";

const AUTOSAVE_MS = 700;
const PREVIEW_MS = 250;
const POLL_MS = 1500;
/** 自己写入后这段时间内的 watcher 事件不算外部改动。 */
const SELF_WRITE_MS = 4000;
/** 窄窗口下右栏改为覆盖画布，避免挤压正文。 */
const NARROW_OVERLAY = 920;

/** Mac 两栏壳：左栏文件树 + 内嵌画布（编辑/预览） + 可收起文章栏。 */
export function MacShell() {
  const win = currentWindow();
  win.set({ title: "StoatMD", closeOnPress: false, titleBar: { style: "hidden", height: WINDOW_BAR_HEIGHT } });
  const sidebarMode = signal<SidebarMode>("expanded");
  const sidebarWidth = signal(SIDEBAR_WIDTH);
  const mode = signal<ViewMode>("split");
  const findRequest = signal<FindRequest>({ id: 0, action: "open" });
  const inspectorOpen = signal(false);
  const inspectorTab = signal<InspectorTab>("outline");
  /** 阅读模式视口顶部块，供目录滚动高亮。 */
  const visibleBlock = signal(0);
  const writingFallback = signal(false);
  const windowWidth = signal(0);
  const windowHeight = signal(0);
  const vault = signal<Vault | null>(null);
  const vaultRoot = signal<string | null>(null);
  const folders = signal<FolderNode[]>([]);
  const notes = signal<NoteItem[]>([]);
  const folderId = signal("");
  const selectedNoteId = signal("");
  const query = signal("");
  const search = librarySearch(vault, query, notes);
  const expandedFolders = signal<string[]>([]);
  const collapsed = computed(() => {
    const openSet = new Set(expandedFolders().map(normalizeVaultPath));
    return folders()
      .map((f) => normalizeVaultPath(f.id))
      .filter((id) => id.length > 0 && !openSet.has(id));
  });
  const opened = signal<OpenedNote | null>(null);
  /** 打开笔记时的正文，作为 Editor 的 value；键入期间不再回灌。 */
  const draft = signal("");
  const documentVersion = signal(0);
  /** 延迟同步给 Markdown 预览的正文，避免每次按键重排整篇。 */
  const previewDraft = signal("");
  const status = signal("");
  const bootstrapped = signal(false);
  const conflictOpen = signal(false);
  /** 正在重命名的笔记（null 时弹窗关闭）。 */
  const renamePath = signal<string | null>(null);
  const renameDraft = signal("");
  /** 重命名错误文案 key；空串表示无错误。 */
  const renameError = signal("");
  /** 取消过期的异步 openNote，避免清空列表后旧请求又写回正文。 */
  let openGen = 0;
  /** 取消过期的异步目录扫描，避免慢扫描回写覆盖新库。 */
  let treeGen = 0;
  /** 状态浮标自动消退定时器。 */
  let statusTimer: ReturnType<typeof setTimeout> | null = null;
  const setStatus = (message: string, transient = false) => {
    if (statusTimer) {
      clearTimeout(statusTimer);
      statusTimer = null;
    }
    status.set(message);
    if (transient && message) {
      statusTimer = setTimeout(() => {
        statusTimer = null;
        if (status() === message) status.set("");
      }, 2400);
    }
  };
  /** 编辑器里的最新正文（不等信号）；自动保存与预览都以它为准。 */
  let liveText = "";
  /** 自己写入过的文件，忽略随后 watcher 报回的变更。 */
  const selfWrites = new Map<string, number>();
  /** 各笔记上次的滚动比例（0..1），由当前库加载并防抖回写。 */
  let scrollMap = new Map<string, number>();
  let scrollSaveTimer: ReturnType<typeof setTimeout> | null = null;
  let lastNoteId = "";

  const flushScrollSave = () => {
    if (scrollSaveTimer) {
      clearTimeout(scrollSaveTimer);
      scrollSaveTimer = null;
    }
    const root = vaultRoot();
    if (root) void saveScrollMap(root, scrollMap);
  };

  const recordScrollProgress = (docId: string, progress: number) => {
    const key = normalizeVaultPath(docId);
    if (!key) return;
    scrollMap.delete(key);
    if (progress > 0) scrollMap.set(key, progress);
    if (scrollSaveTimer) clearTimeout(scrollSaveTimer);
    scrollSaveTimer = setTimeout(() => {
      scrollSaveTimer = null;
      const root = vaultRoot();
      if (root) void saveScrollMap(root, scrollMap);
    }, 300);
  };

  const listEntriesAsync = (v: Vault): Promise<VaultEntryDto[]> =>
    typeof v.listRecursiveAsync === "function"
      ? v.listRecursiveAsync("")
      : Promise.resolve(v.listRecursive(""));

  const writeFileAsync = (v: Vault, path: string, content: string, expectedMtimeMs: number | null) =>
    typeof v.writeAsync === "function"
      ? v.writeAsync(path, content, expectedMtimeMs)
      : Promise.resolve(v.write(path, content, expectedMtimeMs));

  /** 文件所在目录（根目录为 `""`）。 */
  const parentOf = (path: string): string => {
    const p = normalizeVaultPath(path);
    const i = p.lastIndexOf("/");
    return i <= 0 ? "" : p.slice(0, i);
  };

  /** 打开/新建笔记后展开它的所有上级文件夹并记住状态。 */
  const expandAncestors = (path: string) => {
    const chain: string[] = [];
    let dir = parentOf(path);
    while (dir) {
      chain.push(dir);
      dir = parentOf(dir);
    }
    if (chain.length === 0) return;
    let changed = false;
    expandedFolders.update((ids) => {
      const next = new Set(ids.map(normalizeVaultPath));
      for (const id of chain) {
        if (!next.has(id)) {
          next.add(id);
          changed = true;
        }
      }
      return changed ? Array.from(next) : ids;
    });
    const root = vaultRoot();
    if (changed && root) void saveExpandedFolders(root, expandedFolders());
  };

  const toggleFolder = (id: string) => {
    const next = normalizeVaultPath(id);
    if (!next) return;
    expandedFolders.update((ids) => {
      const normalized = ids.map(normalizeVaultPath);
      return normalized.includes(next)
        ? normalized.filter((v) => v !== next)
        : [...normalized, next];
    });
    const root = vaultRoot();
    if (root) void saveExpandedFolders(root, expandedFolders());
  };

  const refreshTree = (v: Vault, keepFolder?: string) => {
    const gen = ++treeGen;
    void listEntriesAsync(v)
      .then((entries) => {
        if (gen !== treeGen || vault() !== v) return;
        const nextFolders = foldersFromEntries(entries);
        folders.set(nextFolders);
        const preferred = normalizeVaultPath(keepFolder ?? folderId());
        const exists = !preferred || nextFolders.some((f) => f.id === preferred);
        const nextFolder = exists ? preferred : "";
        folderId.set(nextFolder);
        applyNotes(entries, selectedNoteId(), v);
      })
      .catch((err) => {
        if (gen === treeGen && vault() === v) setStatus(String(err));
      });
  };

  const refreshNotes = (v: Vault, keepNote?: string) => {
    const gen = ++treeGen;
    void listEntriesAsync(v)
      .then((entries) => {
        if (gen !== treeGen || vault() !== v) return;
        applyNotes(entries, keepNote ?? selectedNoteId(), v);
      })
      .catch((err) => {
        if (gen === treeGen && vault() === v) setStatus(String(err));
      });
  };

  const clearEditor = () => {
    // 当前文件夹无笔记：取消进行中的 open，并清空编辑区
    openGen += 1;
    selectedNoteId.set("");
    opened.set(null);
    inspectorOpen.set(false);
    visibleBlock.set(0);
    liveText = "";
    draft.set("");
    cancelPreview();
    previewDraft.set("");
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
  };

  const applyNotes = (entries: VaultEntryDto[], keepNote: string, v: Vault) => {
    // 文件树始终展示全库笔记；folderId 只决定新建笔记落在哪个文件夹
    const nextNotes = notesInFolder(entries);
    notes.set(nextNotes);
    const preferred = normalizeVaultPath(keepNote);
    const hit = nextNotes.find((n) => n.id === preferred);
    if (hit) {
      selectedNoteId.set(hit.id);
      return;
    }
    const preferredLast = lastNoteId ? nextNotes.find((n) => n.id === lastNoteId) : undefined;
    const fallback = preferredLast ?? nextNotes[0];
    if (fallback) {
      void openNote(v, fallback.id, false, false);
      return;
    }
    if (!opened()?.dirty) clearEditor();
  };

  const openNote = async (v: Vault, path: string, skipFlush = false, reveal = true) => {
    const gen = ++openGen;
    // 只有明确选择「重新加载」才允许丢弃冲突的草稿，且不能等待自身的保存任务。
    if (!skipFlush && !(await flushSave())) return;
    if (gen !== openGen) return;
    try {
      const note = await readNote(v, path);
      if (gen !== openGen || v !== vault() || (!skipFlush && opened()?.dirty)) return;
      liveText = note.content;
      cancelPreview();
      batch(() => {
        opened.set(note);
        documentVersion.set(gen);
        visibleBlock.set(0);
        draft.set(note.content);
        previewDraft.set(note.content);
      });
      selectedNoteId.set(note.path);
      folderId.set(parentOf(note.path));
      lastNoteId = note.path;
      void saveLastNote(v.root, note.path);
      if (reveal) expandAncestors(note.path);
      status.set("");
    } catch (err) {
      if (gen !== openGen) return;
      status.set(String(err));
    }
  };

  let previewTimer: ReturnType<typeof setTimeout> | null = null;

  const cancelPreview = () => {
    if (previewTimer) {
      clearTimeout(previewTimer);
      previewTimer = null;
    }
  };

  const schedulePreview = () => {
    cancelPreview();
    previewTimer = setTimeout(() => {
      previewTimer = null;
      previewDraft.set(liveText);
    }, PREVIEW_MS);
  };

  const flushPreview = () => {
    cancelPreview();
    previewDraft.set(liveText);
  };

  const markSelfWrite = (path: string) => {
    selfWrites.set(normalizeVaultPath(path), Date.now() + SELF_WRITE_MS);
  };

  /** 保存后只改这一篇的 mtime 并重排，不再全库扫描。 */
  const patchNoteMtime = (path: string, mtimeMs: number) => {
    const id = normalizeVaultPath(path);
    let hit = false;
    const next = notes().map((n) => {
      if (n.id !== id) return n;
      hit = true;
      return { ...n, mtimeMs };
    });
    if (!hit) return;
    next.sort((a, b) => b.mtimeMs - a.mtimeMs || a.path.localeCompare(b.path));
    notes.set(next);
  };

  const openVaultAt = async (root: string, failOnError = false) => {
    if (!(await flushSave())) return;
    flushScrollSave();
    try {
      const v = Vault.open(root);
      // 在新库可见前同步卸下旧文档，避免偏好加载期间把旧草稿写进新库。
      clearEditor();
      vault.set(v);
      vaultRoot.set(v.root);
      await restoreReaderWidth(v.root);
      await saveRoot(v.root);
      win.set({ title: `StoatMD — ${vaultNameFromRoot(v.root)}` });
      folderId.set("");
      expandedFolders.set(await loadSavedExpandedFolders(v.root));
      scrollMap = await loadSavedScrollMap(v.root);
      lastNoteId = normalizeVaultPath((await loadSavedLastNote(v.root)) ?? "");
      query.set("");
      selfWrites.clear();
      refreshTree(v, "");
      status.set("");
    } catch (err) {
      status.set(String(err));
      if (failOnError) throw err;
    }
  };

  const pickAndOpen = async () => {
    try {
      const picked = await VaultDialog.pickFolder();
      if (picked) await openVaultAt(picked);
    } catch (err) {
      status.set(String(err));
    }
  };

  const selectFolder = (id: string) => {
    // 文件树始终展示全库：选中文件夹只决定新建笔记的目标位置
    folderId.set(normalizeVaultPath(id));
  };

  const selectNote = (id: string) => {
    const v = vault();
    if (!v) return;
    void openNote(v, id);
  };

  const createNote = async () => {
    const v = vault();
    if (!v) return;
    if (!(await flushSave())) return;
    const path = nextUntitledPath(folderId(), notes());
    const body = `# ${titleFromName(path.split("/").pop() || "untitled")}\n\n`;
    try {
      v.create(path, body);
      expandAncestors(path);
      refreshNotes(v, path);
      await openNote(v, path);
    } catch (err) {
      status.set(String(err));
    }
  };

  const closeRename = () => {
    renamePath.set(null);
    renameDraft.set("");
    renameError.set("");
  };

  const beginRename = (id: string) => {
    const path = normalizeVaultPath(id);
    renamePath.set(path);
    renameDraft.set(titleFromName(path.split("/").pop() ?? path));
    renameError.set("");
  };

  const renameErrorKey = (err: unknown): string => {
    const text = String(err);
    if (text.includes("already exists")) return "rename.error.exists";
    if (text.includes("invalid path")) return "rename.error.invalid";
    return "rename.error.failed";
  };

  const confirmRename = async () => {
    const v = vault();
    const from = renamePath();
    if (!v || !from) return;
    const result = renamedNotePath(from, renameDraft());
    if (!result.ok) {
      renameError.set(
        result.error === "empty" ? "rename.error.empty" : "rename.error.invalid",
      );
      return;
    }
    if (result.path === from) {
      closeRename();
      return;
    }
    if (!(await flushSave())) return;
    const wasOpen = opened()?.path === from;
    try {
      v.rename(from, result.path);
      markSelfWrite(from);
      markSelfWrite(result.path);
      if (wasOpen) {
        const cur = opened();
        if (cur) opened.set({ ...cur, path: result.path });
        selectedNoteId.set(result.path);
        folderId.set(parentOf(result.path));
      }
      expandAncestors(result.path);
      refreshTree(v, wasOpen ? result.path : selectedNoteId());
      setStatus(t("rename.done"), true);
      closeRename();
    } catch (err) {
      renameError.set(renameErrorKey(err));
    }
  };

  const duplicateNote = async (v: Vault, id: string) => {
    if (!(await flushSave())) return;
    try {
      const source = v.read(id);
      const target = duplicateNotePath(
        id,
        notes().map((n) => n.id),
        t("context.duplicateSuffix"),
      );
      v.create(target, source.content);
      markSelfWrite(target);
      expandAncestors(target);
      refreshTree(v, selectedNoteId());
      setStatus(t("context.duplicated"), true);
    } catch (err) {
      setStatus(String(err));
    }
  };

  const trashNote = async (v: Vault, id: string) => {
    const path = normalizeVaultPath(id);
    const title =
      notes().find((n) => n.id === path)?.title ??
      titleFromName(path.split("/").pop() ?? path);
    const { action } = await AlertDialog.show({
      title: t("trash.title"),
      description: t("trash.desc", { name: title }),
      actions: [
        { id: "cancel", label: t("common.cancel"), role: "cancel" },
        { id: "trash", label: t("context.trash"), role: "destructive" },
      ],
    });
    if (action !== "trash") return;
    if (!(await flushSave())) return;
    try {
      v.trash(path);
      markSelfWrite(path);
      if (opened()?.path === path) clearEditor();
      refreshTree(v, selectedNoteId());
      setStatus(t("trash.done"), true);
    } catch (err) {
      setStatus(String(err));
    }
  };

  const copyNotePath = async (v: Vault, id: string, relative: boolean) => {
    try {
      const text = relative ? normalizeVaultPath(id) : v.absolute(id);
      await Clipboard.writeText(text);
      setStatus(t(relative ? "context.copiedRelative" : "context.copiedPath"), true);
    } catch (err) {
      setStatus(String(err));
    }
  };

  const revealNote = (v: Vault, id: string) => {
    try {
      v.reveal(id);
    } catch (err) {
      status.set(String(err));
    }
  };

  const showNoteMenu = (id: string, at: { x: number; y: number }) => {
    const v = vault();
    if (!v) return;
    void Menu.popup(
      [
        {
          label: t("context.open"),
          onSelect: () => {
            void openNote(v, id);
          },
        },
        { type: "separator" as const },
        {
          label: t("context.reveal"),
          onSelect: () => revealNote(v, id),
        },
        {
          label: t("context.copyPath"),
          onSelect: () => {
            void copyNotePath(v, id, false);
          },
        },
        {
          label: t("context.copyRelativePath"),
          onSelect: () => {
            void copyNotePath(v, id, true);
          },
        },
        { type: "separator" },
        { label: t("context.rename"), onSelect: () => beginRename(id) },
        {
          label: t("context.duplicate"),
          onSelect: () => {
            void duplicateNote(v, id);
          },
        },
        { type: "separator" as const },
        {
          label: t("context.trash"),
          onSelect: () => {
            void trashNote(v, id);
          },
        },
      ],
      at,
    );
  };

  let saveTimer: ReturnType<typeof setTimeout> | null = null;
  let saving: Promise<boolean> | null = null;

  const scheduleSave = () => {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = null;
      void doSave();
    }, AUTOSAVE_MS);
  };

  const flushSave = async () => {
    if (conflictOpen()) return false;
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    // 复用正在写盘的任务。若写盘期间又有输入，补存最新正文。
    if (saving && !(await saving)) return false;
    await doSave();
    return !saving && !opened()?.dirty && !conflictOpen();
  };

  const doSave = () => {
    if (saving) return saving;
    const v = vault();
    const cur = opened();
    if (!v || !cur?.dirty || conflictOpen()) return;
    saving = writeDraft(v, cur).finally(() => { saving = null; });
    return saving;
  };

  const writeDraft = async (v: Vault, cur: OpenedNote) => {
    const content = liveText;
    setStatus(t("vault.saving"));
    try {
      const result = await writeFileAsync(v, cur.path, content, cur.mtimeMs);
      if (result.conflict) {
        await handleConflict(v, cur.path);
        return !opened()?.dirty;
      } else {
        markSelfWrite(cur.path);
        patchNoteMtime(cur.path, result.mtimeMs);
        setStatus(t("vault.saved"), true);
        // 写盘期间可能已经切到别的笔记：只更新仍打开的那篇
        if (opened()?.path === cur.path) {
          const stillDirty = liveText !== content;
          opened.set({
            ...cur,
            content: liveText,
            mtimeMs: result.mtimeMs,
            dirty: stillDirty,
          });
          if (stillDirty) scheduleSave();
        }
      }
      return true;
    } catch (err) {
      setStatus(String(err));
      return false;
    }
  };

  const handleConflict = async (v: Vault, path: string) => {
    if (conflictOpen()) return;
    conflictOpen.set(true);
    try {
      const { action } = await AlertDialog.show({
        title: t("vault.conflict.title"),
        description: t("vault.conflict.description"),
        actions: [
          { id: "keep", label: t("vault.conflict.keep") },
          { id: "reload", label: t("vault.conflict.reload"), role: "destructive" },
        ],
      });
      if (action === "keep") {
        const content = liveText;
        const result = await writeFileAsync(v, path, content, null);
        if (result.ok) {
          markSelfWrite(path);
          patchNoteMtime(path, result.mtimeMs);
          setStatus(t("vault.saved"), true);
          if (opened()?.path === path) {
            const stillDirty = liveText !== content;
            opened.set({
              path,
              content: liveText,
              mtimeMs: result.mtimeMs,
              createdMs: opened()?.createdMs ?? 0,
              dirty: stillDirty,
            });
            if (stillDirty) scheduleSave();
          }
        }
      } else if (action === "reload") {
        await openNote(v, path, true, false);
        setStatus(t("vault.reloaded"), true);
      }
    } catch (err) {
      setStatus(String(err));
    } finally {
      conflictOpen.set(false);
    }
  };

  // 关闭主窗口和退出应用都要先保存。写入失败或有新编辑时保留窗口。
  let closing = false;
  let quitRequested = false;
  const saveAndClose = async (quit: boolean) => {
    if (conflictOpen()) {
      if (quit) Application.cancelQuitRequest();
      return;
    }
    quitRequested ||= quit;
    if (closing) return;
    closing = true;
    let approved = false;
    try {
      if (!(await flushSave())) return;
      if (quitRequested) {
        Application.quit();
        approved = true;
      } else {
        win.close();
      }
    } finally {
      if (quitRequested && !approved) Application.cancelQuitRequest();
      closing = false;
      quitRequested = false;
    }
  };
  Application.setQuitRequestOptions({ system: true });
  cleanup(win.on("closePress", () => { void saveAndClose(false); }));
  cleanup(Application.on("quitRequest", () => { void saveAndClose(true); }));

  const onDraftChange = (value: string) => {
    const cur = opened();
    if (!cur || value === liveText) return;
    // 读笔记期间输入的文字优先于先前发出的读取请求。
    openGen += 1;
    liveText = value;
    if (!cur.dirty) opened.set({ ...cur, dirty: true });
    scheduleSave();
    schedulePreview();
  };

  const changeMode = (m: ViewMode) => {
    if (m === mode()) return;
    // 切换模式会重建编辑区：先把最新正文同步过去，预览也立即跟上
    batch(() => {
      if (liveText !== draft()) draft.set(liveText);
      flushPreview();
      mode.set(m);
    });
  };

  const cycleSidebar = () => {
    sidebarMode.update((current) => (current === "expanded" ? "hidden" : "expanded"));
  };

  const settingsWindow = createSettingsWindow({ vaultRoot });
  const openSettings = (tab: SettingsTab) => settingsWindow.open(tab);

  const searchEnabled = () => !!opened() && renamePath() === null && !conflictOpen();
  const requestFind = (action: FindAction) => {
    if (searchEnabled()) findRequest.update((request) => ({ id: request.id + 1, action }));
  };

  // 启动：恢复上次库根
  effect(() => {
    if (bootstrapped()) return;
    bootstrapped.set(true);
    void (async () => {
      const saved = await loadSavedRoot();
      if (saved) {
        try {
          await openVaultAt(saved);
        } catch {
          // 路径失效则等待用户重选
        }
      }
    })().catch(err => status.set(String(err)));
  });

  const checkUpdates = () => {
    void (async () => {
      setStatus(t("update.checking"));
      try {
        const result = await checkLatestVersion(await StoatMeta.version());
        if (result === "current") {
          setStatus(t("update.current"), true);
          return;
        }
        setStatus(t("update.available", { version: result }), true);
        const { opened } = await openUrl(
          "https://github.com/richcalls/stoatmd/releases/latest/download/StoatMD-macos.dmg",
        );
        if (!opened) setStatus(t("update.openFailed"));
      } catch {
        setStatus(t("update.failed"));
      }
    })();
  };

  // 应用菜单：只在菜单项实际依赖的状态变化时才重建原生 NSMenu，避免同步阶段抖动反复重绘菜单。
  let lastMenuKey = "";
  const menu = computed<ReturnType<typeof appMenu>>((previous) => {
    const findKeys = findShortcuts();
    const menuState = {
      mode: mode(),
      sidebarVisible: sidebarMode() !== "hidden",
      inspectorOpen: inspectorOpen(),
      noteOpen: opened() !== null,
      theme: themeId(),
      readerWidth: readerWidth(),
      renderMode: renderMode(),
      searchEnabled: searchEnabled(),
      findKeys,
    };
    const key = `${locale()}|${menuState.mode}|${menuState.sidebarVisible}|${menuState.inspectorOpen}|${menuState.noteOpen}|${menuState.theme}|${menuState.readerWidth}|${menuState.renderMode}|${menuState.searchEnabled}`;
    if (previous && key === lastMenuKey) return previous;
    lastMenuKey = key;
    return appMenu(
      menuState,
      {
        openSettings: () => openSettings("appearance"),
        checkUpdates,
        openFolder: () => void pickAndOpen(),
        newNote: () => void createNote(),
        toggleSidebar: () => cycleSidebar(),
        toggleInspector: () => inspectorOpen.set(!inspectorOpen()),
        setMode: (m) => changeMode(m),
        find: requestFind,
      },
    );
  });
  effect(() => {
    const items = menu();
    Menu.setApplicationMenu(items);
    return keymap.bind(applicationShortcuts(items), { when: "always", overFocused: true });
  });

  // 外部改文件：轮询递归监视事件（含子目录）
  effect(() => {
    const id = setInterval(() => {
      const v = vault();
      if (!v || conflictOpen()) return;
      const changes = v.pollChanges();
      if (changes.length === 0) return;
      const now = Date.now();
      for (const [path, until] of selfWrites) {
        if (until <= now) selfWrites.delete(path);
      }
      // 自己刚保存的写入不算外部改动：否则每次自动保存都要全库重扫
      const foreign = changes.filter((c) => {
        const until = selfWrites.get(normalizeVaultPath(c.path));
        return !(until && until > now);
      });
      if (foreign.length === 0) return;
      const cur = opened();
      const folder = folderId();
      const touchesCurrent =
        !!cur &&
        foreign.some(
          (c) =>
            c.path === cur.path ||
            c.path === "" ||
            cur.path.startsWith(c.path + "/") ||
            c.path.startsWith(cur.path),
        );
      // 外部变更才刷新树/列表，保证嵌套目录新增可见
      refreshTree(v, folder);
      if (!cur || !touchesCurrent) return;
      try {
        const diskMtime = v.mtime(cur.path);
        if (diskMtime === cur.mtimeMs) return;
        if (cur.dirty) {
          void handleConflict(v, cur.path);
        } else {
          void openNote(v, cur.path, false, false).then(() => {
            setStatus(t("vault.reloaded"), true);
          });
        }
      } catch {
        // 当前文件可能已被删：树已刷新
      }
    }, POLL_MS);
    cleanup(() => {
      clearInterval(id);
      if (saveTimer) {
        clearTimeout(saveTimer);
        saveTimer = null;
      }
      if (statusTimer) {
        clearTimeout(statusTimer);
        statusTimer = null;
      }
      cancelPreview();
      flushScrollSave();
    });
  });


  const fileName = () => {
    const cur = opened();
    if (!cur) return "—";
    return cur.path.split("/").pop() ?? cur.path;
  };

  const noteTitle = () => (opened() ? titleFromName(fileName()) : "");
  const vaultName = () => vaultNameFromRoot(vaultRoot());
  /** 目录与统计共用同一份（防抖后的）正文快照。 */
  const article = () => articleModel(previewDraft());
  const narrow = () => windowWidth() > 0 && windowWidth() < NARROW_OVERLAY;

  const jumpToHeading = (heading: OutlineEntry) => {
    if (!opened()) return;
    if (mode() === "preview") {
      scrollPreviewToIndex(heading.blockIndex);
      return;
    }
    scrollEditorToLine(heading.line, heading.blockIndex);
  };

  // 文章栏打开时 Escape 收起；有弹窗时不抢占，留给弹窗自己处理
  effect(() => {
    if (!inspectorOpen()) return;
    if (renamePath() !== null || conflictOpen()) return;
    const off = keymap.bind("escape", () => inspectorOpen.set(false));
    cleanup(off);
  });

  const renderInspector = () => (
    <ArticleInspector
      tab={inspectorTab()}
      onTab={(tab) => inspectorTab.set(tab)}
      onClose={() => inspectorOpen.set(false)}
      mode={mode() === "write" && writingFallback() ? "edit" : mode()}
      model={article()}
      createdMs={opened()?.createdMs ?? 0}
      modifiedMs={opened()?.mtimeMs ?? 0}
      path={opened()?.path ?? ""}
      visibleBlock={visibleBlock()}
      onJump={jumpToHeading}
    />
  );

  return (
    <View
      onLayout={({ bounds }) => {
        windowWidth.set(bounds.size.width);
        windowHeight.set(bounds.size.height);
      }}
      style={{
        flex: 1,
        backgroundColor: vault() && sidebarMode() !== "hidden" ? colors().sidebar : colors().paper,
        backgroundImage: vault() && sidebarMode() !== "hidden" ? chromeColors().shellFinish : "none",
        flexDirection: "column",
      }}
    >
      <WindowBar
        showSidebarToggle={!!vault()}
        sidebarOpen={sidebarMode() !== "hidden"}
        onToggleSidebar={cycleSidebar}
        vaultName={vault() ? vaultName() : ""}
        title={noteTitle()}
        dirty={opened()?.dirty ?? false}
        showModes={!!opened()}
        mode={mode()}
        onMode={changeMode}
      />

      <If when={!vault()}>
        <View style={{ flex: 1, flexDirection: "column" }}>
          <View
            style={{
              flex: 1,
              alignItems: "center",
              justifyContent: "center",
              gap: 12,
              padding: 24,
            }}
          >
          <Text style={{ fontSize: uiTextSize(22), fontWeight: "600", color: colors().ink }}>
            {t("app.name")}
          </Text>
          <Text
            style={{
              fontSize: uiTextSize(14),
              color: colors().ink2,
              textAlign: "center",
              maxWidth: 360,
              lineHeight: uiLineHeight(22),
            }}
          >
            {t("vault.empty.hint")}
          </Text>
          <Button
            accessibilityLabel={t("vault.open")}
            hoverStyle={{ opacity: 0.9 }}
            focusStyle={{ ...controlFocusStyle(), outlineOffset: 2 }}
            activeStyle={{ opacity: 0.75 }}
            onPress={() => {
              void pickAndOpen();
            }}
            style={{
              marginTop: 8,
              paddingHorizontal: 16,
              height: 36,
              borderRadius: 8,
              backgroundColor: colors().accent,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text
              style={{ fontSize: uiTextSize(14), fontWeight: "560", color: colors().accentInk }}
            >
              {t("vault.open")}
            </Text>
          </Button>
          <If when={!!status()}>
            <Text style={{ fontSize: uiTextSize(12), color: colors().ink3, marginTop: 8 }}>{status()}</Text>
          </If>
          </View>
        </View>
      </If>

      <If when={!!vault()}>
        <ResizablePanelGroup
          axis="horizontal"
          style={{ flex: 1, minHeight: 0 }}
          // Canvas edge is the visible divider; keep the resizer hit target visually clear.
          handleStyle={{ width: 1, backgroundColor: "transparent" }}
          handleThumbStyle={{ width: 3, borderRadius: 2, backgroundColor: "transparent" }}
          handleAccessibilityLabel="Adjust sidebar width"
          onResize={({ sizes }) => {
            const width = sizes[0];
            if (width !== undefined && Number.isFinite(width)) sidebarWidth.set(width);
          }}
        >
          <ResizablePanel
            size={sidebarWidth()}
            minSize={180}
            maxSize={420}
            visible={sidebarMode() !== "hidden"}
          >
            <View style={{ flex: 1, minWidth: 0 }}>
              <Sidebar
                folders={folders()}
                notes={notes()}
                selectedNoteId={selectedNoteId()}
                folderId={folderId()}
                collapsed={collapsed()}
                query={query()}
                contentMatches={search.matches()}
                searchPending={search.pending()}
                searchError={search.error()}
                currentNote={query().trim() && opened() ? { path: opened()!.path, content: previewDraft() } : undefined}
                onQuery={(q) => query.set(q)}
                onSelectNote={selectNote}
                onSelectFolder={selectFolder}
                onToggleFolder={toggleFolder}
                onNoteMenu={showNoteMenu}
                onOpenVault={() => {
                  void pickAndOpen();
                }}
                onNewNote={() => {
                  void createNote();
                }}
                vaultRoot={vaultRoot()}
              />
            </View>
          </ResizablePanel>

          {/* 工作区左边框兼作分隔线；右、底留白 9px。 */}
          <ResizablePanel minSize={360}>
            <View
              style={{
                flex: 1,
                minWidth: 0,
                paddingLeft: 0,
                // 侧栏隐藏时画布铺满窗口，与窗口栏同色无缝衔接。
                paddingRight: sidebarMode() === "hidden" ? 0 : 9,
                paddingBottom: sidebarMode() === "hidden" ? 0 : 9,
              }}
          >
            <View
              testID="workspace-canvas"
              style={{
                flex: 1,
                minWidth: 0,
                flexDirection: "row",
                overflow: "hidden",
                borderRadius: sidebarMode() === "hidden" ? 0 : 12,
                borderWidth: sidebarMode() === "hidden" ? 0 : 1,
                borderColor: chromeColors().panelEdge,
                boxShadow: sidebarMode() === "hidden" ? "none" : chromeColors().panelShadow,
                backgroundColor: colors().paper,
                position: "relative",
              }}
            >
              <View style={{ flex: 1, minWidth: 0, flexDirection: "column" }}>
                <If when={!!opened()}>
                  <EditorWorkspace
                    source={draft()}
                    preview={previewDraft()}
                    onChange={onDraftChange}
                    mode={mode()}
                    documentId={opened()?.path}
                    documentVersion={documentVersion()}
                    vaultRoot={vaultRoot() ?? undefined}
                    findRequest={findRequest()}
                    searchEnabled={searchEnabled()}
                    onRevealEditor={() => changeMode("split")}
                    onVisibleBlock={(index) => visibleBlock.set(index)}
                    onWritingFallback={(fallback) => writingFallback.set(fallback)}
                    initialScrollProgress={opened() ? (scrollMap.get(normalizeVaultPath(opened()!.path)) ?? 0) : 0}
                    onScrollProgress={recordScrollProgress}
                    onOpenLink={(href) => {
                      const v = vault();
                      if (!v) return;
                      const rel = resolveVaultLink(opened()?.path, href);
                      const fromRoot = resolveVaultLink(undefined, href);
                      const allNotes = notes();
                      const target =
                        (rel && allNotes.find((n) => n.id === normalizeVaultPath(rel.path))) ??
                        (fromRoot && allNotes.find((n) => n.id === normalizeVaultPath(fromRoot.path)));
                      if (target) {
                        void openNote(v, target.id);
                      } else if (rel) {
                        void openNote(v, rel.path);
                      }
                    }}
                  />
                </If>
                <If when={!opened()}>
                  <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 10 }}>
                    <Icon name="file-text" color={colors().ink3} size={28} />
                    <Text style={{ fontSize: uiTextSize(13), color: colors().ink2 }}>
                      {notes().length === 0 ? t("note.empty") : t("note.select")}
                    </Text>
                  </View>
                </If>
              </View>

              <If when={!!status()}>
                <View
                  testID="workspace-status"
                  style={{
                    position: "absolute",
                    right: 16,
                    bottom: 12,
                    zIndex: 12,
                    pointerEvents: "none",
                    paddingHorizontal: 10,
                    paddingVertical: 5,
                    borderRadius: 8,
                    borderWidth: 1,
                    borderColor: chromeColors().panelEdge,
                    backgroundColor: colors().paper,
                    boxShadow: chromeColors().panelShadow,
                  }}
                >
                  <Text style={{ fontSize: uiTextSize(11), color: colors().ink2 }}>
                    {status()}
                  </Text>
                </View>
              </If>

              <If when={!!opened() && inspectorOpen()}>
                <View
                  style={
                    narrow()
                      ? {
                          position: "absolute",
                          top: 0,
                          right: 0,
                          bottom: 0,
                          width: 222,
                          zIndex: 10,
                          boxShadow: "0 10px 30px rgba(0, 0, 0, 0.22)",
                        }
                      : { width: 222, flexShrink: 0 }
                  }
                >
                  {renderInspector()}
                </View>
              </If>

              {/* 目录入口位于正文上方留白内，横排文案兼容各语言；留出滚动条间距与轻边框。 */}
              <If when={!!opened() && !inspectorOpen()}>
                <Button
                  testID="inspector-peek"
                  accessibilityLabel={t("inspector.open")}
                  tooltip={<Text style={{ fontSize: uiTextSize(12) }}>{t("inspector.openHint")}</Text>}
                  onPress={() => inspectorOpen.set(true)}
                  style={{
                    position: "absolute",
                    top: 10,
                    right: 16,
                    height: 28,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 5,
                    paddingHorizontal: 9,
                    borderRadius: 8,
                    borderWidth: 1,
                    borderColor: chromeColors().panelEdge,
                    backgroundColor: colors().paper,
                    boxShadow: chromeColors().panelShadow,
                    ...motion,
                  }}
                  hoverStyle={controlHoverStyle()}
                  focusStyle={controlFocusStyle()}
                  activeStyle={controlPressStyle()}
                >
                  <Icon name="list-tree" color={colors().ink2} size={13} />
                  <Text style={{ fontSize: uiTextSize(11), color: colors().ink2 }}>
                    {t("inspector.open")}
                  </Text>
                </Button>
              </If>
            </View>
            </View>
          </ResizablePanel>
        </ResizablePanelGroup>
      </If>

      <If when={renamePath() !== null}>
        <Dialog
          open
          testID="rename-dialog"
          onOpenChange={({ open }) => {
            if (!open) closeRename();
          }}
          onCancel={closeRename}
          onClose={closeRename}
          closeOnBackdropPress
          closeOnEscape
          animation="fade"
          backdropStyle={{ backgroundColor: "rgba(44,42,38,0.28)" }}
          style={{
            width: 420,
            margin: "auto",
            alignSelf: "center",
            padding: 20,
            gap: 12,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: colors().thread,
            backgroundColor: colors().paper,
            flexDirection: "column",
          }}
        >
          <Text style={{ fontSize: uiTextSize(16), fontWeight: "650", color: colors().ink }}>
            {t("rename.title")}
          </Text>
          <Text style={{ fontSize: uiTextSize(12.5), color: colors().ink2, lineHeight: uiLineHeight(18) }}>
            {t("rename.desc")}
          </Text>
          <View style={{ gap: 6 }}>
            <Text style={{ fontSize: uiTextSize(12), fontWeight: "500", color: colors().ink2 }}>
              {t("rename.label")}
            </Text>
            <Input
              testID="rename-input"
              value={renameDraft()}
              onChange={({ value }) => {
                renameDraft.set(value);
                if (renameError()) renameError.set("");
              }}
              onSubmit={() => {
                void confirmRename();
              }}
              submitBehavior="submit"
              autoFocus
              style={{
                height: 32,
                paddingHorizontal: 10,
                borderRadius: 7,
                borderWidth: 1,
                borderColor: renameError()
                  ? statusColor("danger")
                  : colors().thread,
                backgroundColor: colors().list,
                fontSize: uiTextSize(13),
                color: colors().ink,
              }}
            />
            <If when={renameError() !== ""}>
              <Text
                testID="rename-error"
                style={{ fontSize: uiTextSize(12), color: statusColor("danger") }}
              >
                {t(renameError())}
              </Text>
            </If>
          </View>
          <View
            style={{
              flexDirection: "row",
              justifyContent: "flex-end",
              gap: 8,
              marginTop: 2,
            }}
          >
            <Button
              testID="rename-cancel"
              onPress={closeRename}
              style={{
                height: 30,
                paddingHorizontal: 14,
                borderRadius: 7,
                borderWidth: 1,
                borderColor: colors().thread,
                justifyContent: "center",
              }}
              activeStyle={{ opacity: 0.7 }}
            >
              <Text style={{ fontSize: uiTextSize(13), color: colors().ink2 }}>
                {t("common.cancel")}
              </Text>
            </Button>
            <Button
              testID="rename-confirm"
              onPress={() => {
                void confirmRename();
              }}
              style={{
                height: 30,
                paddingHorizontal: 14,
                borderRadius: 7,
                backgroundColor: colors().accent,
                justifyContent: "center",
              }}
              activeStyle={{ opacity: 0.8 }}
            >
              <Text
                style={{ fontSize: uiTextSize(13), fontWeight: "560", color: colors().accentInk }}
              >
                {t("rename.confirm")}
              </Text>
            </Button>
          </View>
        </Dialog>
      </If>

    </View>
  );
}
