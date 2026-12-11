# StoatMD

基于原 StoatMD 项目继续迭代开发的 macOS 本地优先 Markdown 笔记本（自用版本）。笔记以普通 Markdown 文件保存在本地文件夹中。

## 功能

- 使用普通 Markdown 文件，兼容其他编辑器、外部同步/备份工具以及本地或远程 AI Agent 读写。
- 在源码编辑、分栏和专注阅读模式间切换。
- 搜索笔记、浏览可折叠文件树，并在应用内管理文件。
- 提供 20 套主题、排版设置和 4 种界面语言。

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
