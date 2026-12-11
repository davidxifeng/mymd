# 自行编译 StoatMD (macOS)

个人可以依照 [PolyForm Noncommercial 1.0.0](../LICENSE) 编译、修改并使用 StoatMD。

## 准备环境

- macOS 与 Xcode Command Line Tools。
- Rust stable（edition 2024）与 Python 3（仅打包脚本使用）。
- nsh CLI **0.9.0**，与 `Cargo.toml` 中的 nsh crates 保持一致。
- 官网开发单独使用 Node.js 22 与 npm。

```sh
git clone https://github.com/richcalls/stoatmd.git
cd stoatmd
curl -fsSL https://nsh.dev/install.sh | NSH_VERSION=v0.9.0 sh
nsh --version
```

首次运行 nsh 会下载类型声明、开发宿主与所需工具。以下命令从仓库根目录执行。

## 开发与运行

```sh
nsh check
nsh test
nsh run --target macos
```

启动后通过「打开文件夹…」选择本地 Markdown 目录，即可编辑与阅读。

生成个人使用的 macOS 应用（ad hoc 签名）：

```sh
nsh package --target macos --out .nsh/local-macos --icon assets/app-logos/thread.png
```

官方 Developer ID 签名与公证流程见 `scripts/macos_release.py` 与 [维护者发布指南](product/RELEASE.md)。

## 验证

```sh
nsh check
nsh test
cargo test --workspace
nsh test --target macos App.test.tsx
python3 -m unittest discover -s scripts -p 'test_macos_release.py'
```
