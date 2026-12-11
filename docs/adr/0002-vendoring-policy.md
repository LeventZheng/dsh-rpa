# 第三方代码副本政策：vendor dsh-pilot 的 PS1，独立插件、隔离管理

- **Status**: accepted
- **Date**: 2026-12-11
- **来源**: grill-with-docs 第 2 轮（用户 m00947）

## 背景

MVP 需要「按下/释放分离、可配间隔、任意拖拽时长、中途停止」，dsh-pilot 0.7.7 的 PS1 执行脚本做不到前三项（注入层是 `mouse_event`/`keybd_event`，动作协议无 down/up，拖拽固定 24×18ms），但它的脚本事无巨细地处理了焦点、UIPI、DPI、剪贴板恢复、UIA 密码框判定等 Win32 细节，重写成本高。

## 决定

1. **dsh-rpa 是独立插件**：不依赖 dsh-pilot 的安装、运行、私有通信协议（`desktop-worker.ps1` 的 base64 行协议）或工具接口（`desktop_control`/`desktop_sequence`/`screen_view`）。用户卸载 pilot 后 dsh-rpa 必须照常工作。
2. **允许复制并修改副本**：把需要的 PS1 复制进本仓库（计划目录 `scripts/vendor/`），并按本插件需求修改（如注入层换 `SendInput`、动作协议加 down/up）。
3. **不碰上游**：不修改 dsh-pilot 的上游仓库，不修改本机 profile 里已安装的包。
4. **许可合规**：保留上游 LICENSE、文件头版权声明；记录来源仓库与 tag（`https://github.com/momasiku/dsh-pilot`，`v0.7.7`）、文件清单与逐文件改动记录（`scripts/vendor/PATCHES.md`）。
5. **目录隔离**：复用的第三方代码只放 `scripts/vendor/`，与自研代码物理隔离；自研代码不 import 该目录之外的 pilot 代码。
6. **不承诺跟随上游**：上游修复按需人工比对引入，不做自动同步；来源版本一旦锁定，升级是新决策。
7. **选择性 vendor**：具体复用哪几个脚本，留到 POC 与实现讨论后确定，避免整包搬运（当前候选：`_dsh-win32.ps1` 的 P/Invoke 声明、`_dsh-uia.ps1` 的密码框判定、`_dsh-capture.ps1` 的截屏；`_dsh-action.ps1` 预计只作参考重写）。

## 后果

- 因为不依赖 pilot，工具命名统一 `rpa_` 前缀，热键不得占用 pilot 使用的 Esc。
- 因为副本可改，改动必须记进 `PATCHES.md`，否则下一次引入上游修复会丢失本地修改。
- 因为不跟随上游，vendored 文件需要在本仓库内有测试覆盖（否则本地修改会悄悄腐化）。
