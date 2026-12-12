# StoatMD

基于原 StoatMD 项目继续迭代开发的 macOS 本地优先 Markdown 笔记本（自用版本）。笔记以普通 Markdown 文件保存在本地文件夹中。

## 功能

- 使用普通 Markdown 文件，兼容其他编辑器、外部同步/备份工具以及本地或远程 AI Agent 读写。
- 在源码、分栏、阅读和所见即所得的写作模式间切换。
- 搜索笔记、浏览可折叠文件树，并在应用内管理文件。
- 提供 20 套主题、排版设置和 4 种界面语言。

## 写作模式

打开笔记后，点击右上角的铅笔，或按 ⌘4 进入「视图 → 写作」。在行首输入 `# ` 可以创建标题，输入 `**重点**` 可以加粗文字。选中文字后也可以用浮动工具栏设置格式。按 ⌘1 回到源码，⌘2 切换到分栏，⌘3 进入阅读。

写作时，⌘B 用于加粗，⌥⌘B 用于显示或隐藏文件树。编辑结果会自动保存到原 Markdown 文件。切换模式不会改写文件，修改过的段落可能会使用规范化的 Markdown 格式。包含 YAML 元数据、脚注、公式或嵌入 HTML 等无法完整保留的语法时，应用会提示并打开源码编辑器。

## 从源码构建

需要 macOS、Rust stable 和 [nsh CLI 0.9.0](https://nsh.dev)。

```sh
curl -fsSL https://nsh.dev/install.sh | NSH_VERSION=v0.9.0 sh
nsh check
nsh test
nsh run --target macos
```

打包与签名说明见[构建指南](docs/BUILDING.md)。

## 许可

StoatMD 源码采用 [PolyForm Noncommercial 1.0.0](LICENSE) 授权。你可以依照许可条款个人使用、学习、修改和非商业分享。商业使用、售卖副本或收费发行需要权利人另行授权。本项目属于源码公开、非商业授权项目。

第三方组件与素材遵循各自的许可，详见[第三方许可说明](THIRD_PARTY_NOTICES.md)。


## 构建说明

- [构建指南](docs/BUILDING.md)
