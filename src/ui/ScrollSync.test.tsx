import { expect, open, test } from "nsh/test";

type Snap = {
  e: number;
  p: number;
  em: number;
  pm: number;
  ec: number;
  pc: number;
  polls: number;
  frames: number;
  driver: string;
  moveHz: number;
  drives: number;
  moves: number;
};

function snap(app: { texts: () => string[] }): Snap {
  const line = app.texts().find((t) => t.startsWith("SYNC")) ?? "";
  const num = (k: string) => Number(new RegExp(`${k}=(-?\\d+)`).exec(line)?.[1] ?? NaN);
  const str = (k: string) => new RegExp(`${k}=(\\w+)`).exec(line)?.[1] ?? "";
  return {
    e: num("e"),
    p: num("p"),
    em: num("em"),
    pm: num("pm"),
    ec: num("ec"),
    pc: num("pc"),
    polls: num("polls"),
    frames: num("frames"),
    driver: str("driver"),
    moveHz: num("moveHz"),
    drives: num("drives"),
    moves: num("mv"),
  };
}

test("ScrollSync：编辑区滚动应带动预览，预览滚动应带动编辑区", async () => {
  const app = await open("./ScrollSync.harness.tsx", { width: 1200, height: 800, platform: "macos" });
  await app.wait(600);
  const start = snap(app);
  console.log("start", JSON.stringify(start));
  expect(start.em).toBeGreaterThan(0);
  expect(start.pm).toBeGreaterThan(0);
  expect(start.ec).toBeGreaterThan(start.em);

  await app.hover("id:pane-editor");
  const t0 = Date.now();
  const before = snap(app);
  await app.scroll("id:pane-editor", 900);
  await app.wait(350);
  const elapsed = Date.now() - t0;
  const after = snap(app);
  const pollHz = Math.round(((after.polls - before.polls) / elapsed) * 1000);
  const frameHz = Math.round(((after.frames - before.frames) / elapsed) * 1000);
  const moves = after.moves - before.moves;
  const drives = after.drives - before.drives;
  console.log("sync rate", { pollHz, frameHz, moveHz: after.moveHz, moves, drives });

  // 编辑区每一次位移都要在同一帧驱动预览，一次不漏（宿主降频时位移次数会变少）
  expect(moves).toBeGreaterThan(0);
  expect(drives).toBeGreaterThanOrEqual(Math.floor(moves * 0.95));

  expect(after.e).toBeGreaterThan(200);
  expect(after.p).toBeGreaterThan(0);
  expect(Math.abs(after.e / after.em - after.p / after.pm)).toBeLessThan(0.02);

  await app.scroll("id:pane-preview", 700);
  await app.waitUntil(() => {
    const s = snap(app);
    return s.p > after.p + 100 && s.e > after.e + 100;
  }, { timeout: 15000 });
  const afterPreview = snap(app);
  console.log("after preview scroll", JSON.stringify(afterPreview));
  expect(Math.abs(afterPreview.e / afterPreview.em - afterPreview.p / afterPreview.pm)).toBeLessThan(0.02);
});

/** 等两侧都真正到底（宿主降频时 List 行高收敛要更久）。 */
async function waitBottom(app: { texts: () => string[]; waitUntil: (fn: () => boolean, o?: { timeout?: number }) => Promise<void> }) {
  await app.waitUntil(() => {
    const s = snap(app);
    return s.pm > 0 && s.p >= s.pm - 5 && s.e >= s.em - 5;
  }, { timeout: 15000 });
}

test("ScrollSync：滚到底部两侧都应停住且不再回弹", async () => {
  const app = await open("./ScrollSync.harness.tsx", { width: 1200, height: 800, platform: "macos" });
  await app.wait(600);
  await app.press("id:to-bottom");
  await waitBottom(app);
  const bottom = snap(app);
  console.log("editor bottom", JSON.stringify(bottom));

  // 等到连续 300ms 偏移不再变化，再验证不回弹
  let last = NaN;
  let stableSince = 0;
  await app.waitUntil(() => {
    const s = snap(app);
    if (Number.isFinite(last) && Math.abs(s.p - last) < 1) {
      if (!stableSince) stableSince = Date.now();
    } else {
      last = s.p;
      stableSince = 0;
    }
    return stableSince > 0 && Date.now() - stableSince > 300;
  }, { timeout: 15000 });
  const settled = snap(app);
  await app.wait(400);
  const later = snap(app);
  console.log("settled", JSON.stringify(settled), "later", JSON.stringify(later));
  expect(Math.abs(later.e - settled.e)).toBeLessThan(3);
  expect(Math.abs(later.p - settled.p)).toBeLessThan(3);

  await app.press("id:to-top");
  await app.waitUntil(() => {
    const s = snap(app);
    return s.p < 5 && s.e < 5;
  }, { timeout: 15000 });
  const top = snap(app);
  console.log("preview top", JSON.stringify(top));
});

test("ScrollSync：预览追加内容后应保留滚动位置并更新内容高度", async () => {
  const app = await open("./ScrollSync.harness.tsx", { width: 1200, height: 800, platform: "macos" });
  await app.wait(600);
  await app.press("id:to-bottom");
  await waitBottom(app);
  const before = snap(app);

  await app.press("id:append");
  await app.waitUntil(() => {
    const s = snap(app);
    if (s.pm <= 0 || s.em <= 0) return false;
    return Math.abs(s.pc - before.pc) > 20 && s.p > 500 && Math.abs(s.p / s.pm - s.e / s.em) < 0.02;
  }, { timeout: 15000 });
  const after = snap(app);
  console.log("after append", JSON.stringify(after));
  expect(after.p).toBeGreaterThan(500);
});

test("ScrollSync：编辑字号放大后重新测量，双栏仍能同步到底", async () => {
  const app = await open("./ScrollSync.harness.tsx", { width: 1200, height: 800, platform: "macos" });
  await app.waitUntil(() => snap(app).em > 0 && snap(app).pm > 0);
  const before = snap(app);
  await app.press("id:large-editor");
  await app.waitUntil(() => snap(app).ec > before.ec * 1.25);
  await app.press("id:to-bottom");
  await waitBottom(app);
  const after = snap(app);
  expect(after.em).toBeGreaterThan(before.em);
  expect(Math.abs(after.e / after.em - after.p / after.pm)).toBeLessThan(0.02);
});

test("ScrollSync：切换分栏、预览与源码模式应保留并同步滚动位置", async () => {
  const app = await open("./ScrollSync.harness.tsx", { width: 1200, height: 800, platform: "macos" });
  await app.waitUntil(() => snap(app).em > 0 && snap(app).pm > 0);

  await app.hover("id:pane-editor");
  await app.scroll("id:pane-editor", 1400);
  await app.waitUntil(() => snap(app).e > 800 && snap(app).p > 1000, { timeout: 10000 });
  const inSplit = snap(app);
  const splitRatio = inSplit.e / inSplit.em;

  await app.press("id:mode-preview");
  await app.waitUntil(() => {
    const s = snap(app);
    return s.pm > 0 && s.p > 800 && Math.abs(s.p / s.pm - splitRatio) < 0.05;
  }, { timeout: 10000 });

  await app.scroll("id:pane-preview", 1200);
  await app.waitUntil(() => snap(app).p > inSplit.p + 500, { timeout: 10000 });
  const inPreview = snap(app);
  const previewRatio = inPreview.p / inPreview.pm;

  await app.press("id:mode-edit");
  await app.waitUntil(() => {
    const s = snap(app);
    return s.em > 0 && s.e > inSplit.e + 200 && Math.abs(s.e / s.em - previewRatio) < 0.05;
  }, { timeout: 10000 });

  await app.press("id:mode-split");
  await app.waitUntil(() => {
    const s = snap(app);
    return s.em > 0 && s.pm > 0 && Math.abs(s.e / s.em - previewRatio) < 0.05 && Math.abs(s.p / s.pm - previewRatio) < 0.05;
  }, { timeout: 10000 });
});

test("ScrollSync：笔记滚动位置持久记忆，切换笔记与重启后自动恢复", async () => {
  const app = await open("./ScrollSync.harness.tsx", { width: 1200, height: 800, platform: "macos" });
  await app.waitUntil(() => snap(app).em > 0 && snap(app).pm > 0);

  await app.hover("id:pane-editor");
  await app.scroll("id:pane-editor", 1800);
  await app.waitUntil(() => snap(app).e > 1000 && snap(app).p > 1200, { timeout: 10000 });
  await app.waitUntil(() => (app.storage()["vault.scroll:harness-vault"] ?? "").includes("doc-a.md"), { timeout: 5000 });
  const savedSnap = snap(app);
  const savedRatio = savedSnap.e / savedSnap.em;

  await app.press("id:switch-doc-b");
  await app.waitUntil(() => snap(app).e === 0 && snap(app).p === 0, { timeout: 10000 });

  await app.press("id:switch-doc-a");
  await app.waitUntil(() => {
    const s = snap(app);
    return s.em > 0 && s.pm > 0 && Math.abs(s.e / s.em - savedRatio) < 0.05 && Math.abs(s.p / s.pm - savedRatio) < 0.05;
  }, { timeout: 10000 });

  const again = await open("./ScrollSync.harness.tsx", {
    width: 1200,
    height: 800,
    platform: "macos",
    storage: app.storage(),
  });
  await again.waitUntil(() => {
    const s = snap(again);
    return s.em > 0 && s.pm > 0 && s.e > 1000 && Math.abs(s.e / s.em - savedRatio) < 0.05 && Math.abs(s.p / s.pm - savedRatio) < 0.05;
  }, { timeout: 10000 });
});

test("写作：沿用滚动进度，按目录跳到指定块，切回源码保留进度", async () => {
  const app = await open("./ScrollSync.harness.tsx", { width: 1200, height: 800, platform: "macos" });
  const visible = () => Number(app.texts().find((v) => v.startsWith("block-"))?.slice(6));
  await app.waitUntil(() => snap(app).em > 0);
  await app.hover("id:pane-editor");
  await app.scroll("id:pane-editor", 1400);
  await app.waitUntil(() => snap(app).e > 800);
  await app.press("id:mode-write");
  await app.waitUntil(() => visible() > 3 && visible() < 60);
  await app.press("id:jump-writing");
  await app.waitUntil(() => Math.abs(visible() - 90) <= 2);
  await app.press("id:mode-edit");
  await app.waitUntil(() => Math.abs(snap(app).e / snap(app).em - 0.5) < 0.1);
});
