# StoatMD

A local-first Markdown notebook for macOS, built for people and AI agents. StoatMD keeps notes as ordinary Markdown files in a folder you control.

[Website](https://stoatmd.com) · [Releases](https://github.com/richcalls/stoatmd/releases) · [Issues](https://github.com/richcalls/stoatmd/issues) · [简体中文](README.zh-CN.md)

![StoatMD for macOS showing the reader outline beside a full-window note](website/public/assets/mac-reader-outline-full-window.png)

## Features

- Write plain Markdown files that you can open with other editors, external sync tools, and local or remote AI agents.
- Switch between source editing, split view, and a focused reading view.
- Search notes, browse a collapsible folder tree, and manage files from the app.
- Choose from 20 themes, adjust typography, and use the interface in eight languages.

## Build from source

Requirements: macOS, Rust stable, and [nsh CLI 0.9.0](https://nsh.dev).

```sh
git clone https://github.com/richcalls/stoatmd.git
cd stoatmd
curl -fsSL https://nsh.dev/install.sh | NSH_VERSION=v0.9.0 sh
nsh check
nsh test
nsh run --target macos
```

See the [build guide](docs/BUILDING.md) for packaging and release commands.

## License

StoatMD source is available under the [PolyForm Noncommercial 1.0.0 License](LICENSE). Personal use, study, modification, and sharing for noncommercial purposes are permitted under its terms. Commercial use, selling copies, and paid distribution require separate permission from the rights holder. This is a source-available, noncommercial project.

Third-party components and assets retain their own terms; see [Third-Party Notices](THIRD_PARTY_NOTICES.md).

## Contributing and security

Read the [contribution guide](CONTRIBUTING.md) before opening a pull request. Report security issues through the private process in [SECURITY.md](SECURITY.md).

## Project docs

- [Build and personal iOS installation](docs/BUILDING.md)
- [Product overview](docs/product/PRODUCT.md) · [Sync design](docs/product/SYNC.md) · [Maintainer release guide](docs/product/RELEASE.md)
- [Website development](website/README.md)
