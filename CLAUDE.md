# StoatMD 项目约定

## 界面：能用官方组件就用官方组件

**凡是能用框架/系统提供的官方组件的，就用官方组件，不要自己手绘复刻，除非有明确的特殊情况。**

nsh 里对应的系统件：

| 平台 | 官方组件 | 用途 |
|------|----------|------|
| macOS | `nsh/desktop` 的 `Window` / `titleBar()` / `Menu` | 窗口、红绿灯区域与高度、系统菜单栏与右键菜单 |
| macOS | `nsh/base` 的 `Dialog` / `AlertDialog` | 原生/受控模态弹窗 |

组件清单以 `.nsh/types/nsh/*.d.ts` 的注释为准，改界面前先翻一遍——里面会写清哪些是系统件、哪些是自绘。

**确实必须自绘时**，代码注释要写清三件事：官方组件为什么不行、怎么验证的（截图 / 测试 / nsh 版本）。不要拿未经验证的结论当理由。

## 验证

- 提交前：`nsh check` + `nsh test` + `cargo test --workspace`
- macOS 宿主实测：`nsh test --target macos App.test.tsx`
- macOS 发版：`scripts/macos_release.py` 打包、Developer ID 签名与公证。
