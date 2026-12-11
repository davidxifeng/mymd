import { expect, test } from "nsh/test";
import { TextView } from "nsh/base";
import {
  bytesToDataUri,
  collectRelativeImageSources,
  mimeTypeForImagePath,
  resolveVaultImagePath,
  rewriteBlockImages,
} from "./previewImages";

test("resolveVaultImagePath：解析相对路径、上级目录与跳过外链", () => {
  expect(
    resolveVaultImagePath(
      "topics/document-parsing/ocria-nano-1-5/01-translation-zh.md",
      "images/cover.png",
    ),
  ).toBe("topics/document-parsing/ocria-nano-1-5/images/cover.png");

  expect(
    resolveVaultImagePath("topics/a/note.md", "../shared/fig%201.png"),
  ).toBe("topics/shared/fig 1.png");

  expect(resolveVaultImagePath("topics/a/note.md", "/assets/logo.svg")).toBe(
    "assets/logo.svg",
  );
  expect(resolveVaultImagePath("topics/a/note.md", "../../../../outside.png")).toBeNull();
  expect(resolveVaultImagePath("topics/a/note.md", "https://example.com/a.png")).toBeNull();
  expect(resolveVaultImagePath("topics/a/note.md", "data:image/png;base64,AA==")).toBeNull();
  expect(resolveVaultImagePath("topics/a/note.md", "asset:/icon.png")).toBeNull();
});

test("collectRelativeImageSources 与 rewriteBlockImages：提取并重写段落中的相对图片", () => {
  const doc = TextView.parse("![cover](images/cover.png)\n\n![remote](https://example.com/a.png)");
  const notePath = "topics/doc/01.md";
  const rel = collectRelativeImageSources(doc.blocks, notePath);
  expect(rel).toEqual([
    { rawSrc: "images/cover.png", resolvedPath: "topics/doc/images/cover.png" },
  ]);

  const dataUri = bytesToDataUri(new Uint8Array([137, 80, 78, 71]), mimeTypeForImagePath("cover.png"));
  expect(dataUri).toBe("data:image/png;base64,iVBORw==");

  const rewritten = rewriteBlockImages(
    doc.blocks,
    new Map([["images/cover.png", dataUri]]),
  );
  const first = rewritten[0];
  expect(first.type).toBe("paragraph");
  if (first.type === "paragraph") {
    const img = first.content[0];
    expect(img.type).toBe("image");
    if (img.type === "image") expect(img.src).toBe(dataUri);
  }
});
