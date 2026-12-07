---
status: active
kind: contract
last_verified: 2026-12-07
version: 0.2
owner: gently
scope: 本机核心能力契约（无服务器形态）的总索引：形态、分册导航、历史变更指针、非功能性
tldr: 本机核心契约按主题分成 8 册（命令 4 册 / 插件 2 册 / 信封与事件 1 册 / 运行时与存储 1 册）。命令与事件以本索引的「分册导航」为入口；81 条命令、9 类事件、26 个错误码的清单在各分册里，变更记录在 archive。
---

# 本机核心能力契约（local core）v0.2

## 分册导航

| § 范围 | 分册 | 内容 |
|---|---|---|
| §0 | 本页 | 形态（无服务器、IPC 边界） |
| §1、§3、§4 | [信封、错误码与事件](envelope-errors-events.md) | `CoreResult` 信封、26 个错误码、9 类事件、多音源策略 |
| §2（system / plugin） | [命令：system 与 plugin](commands-system-plugin.md) | `system`、插件管理与兼容、订阅与仓库、`auth` |
| §2（catalog / library） | [命令：catalog 与 library](commands-catalog-library.md) | 曲库搜索与详情、榜单、歌词、本地库、收藏与歌单 |
| §2（playback 等） | [命令：播放与推荐](commands-playback-recommend.md) | `playback`、`download`、`backup`、`skin`、`recommend` |
| §2（桌面层） | [命令：宿主层与导入来源](commands-host-and-import.md) | 不经 `core_invoke` 的桌面层命令、插件与皮肤的导入来源 |
| §5.1–5.2 | [插件 ABI（包形态与函数）](plugin-abi.md) | 两种包形态、顶层函数声明、能力探测 |
| §5.3–5.4、§6 | [插件权限、兼容与订阅](plugin-permissions-subscriptions.md) | 权限边界、CommonJS 兼容模式、订阅与仓库索引 |
| §7–§9 | [媒体传输、皮肤与存储](media-skin-storage.md) | 回环流代理、皮肤模型、本机存储与缓存 |
| §10–§11 | 本页 | 变更记录指针、非功能性（性能预算） |

改动契约时：先改对应分册，再让 `pnpm check:contract` 校验命令 / 事件 / 错误码三处一致。

## 0. 形态

`gently` 是桌面端软件，**我们不提供服务器**：无账号、无市场后端、无遥测、无 web 端
（`docs/adr/0003-no-server-local-core.md`）。能力一律由 **Rust 本机核心**经 Tauri IPC 暴露：

```
React（UI / store / services）
   │  invoke(command) / listen(event)      ← 无 HTTP、无端口、无 CORS、无 JWT
Rust 本机核心
   ├─ 插件宿主（内嵌 QuickJS + 权限白名单）  ├─ 本地流代理（媒体传输，见 §7）
   ├─ 曲库聚合与缓存                        ├─ 本地库 / 播放史 / 收藏 / 歌单（SQLite）
   ├─ 下载管理                              ├─ 皮肤仓库（惰性 JSON）
   └─ 第三方凭据（OS keyring）
```

> **前端 `src/plugins/**` 不是插件 ABI**：那是浏览器 mock 兜底用的最小接口
> （search + resolveUrl）。插件 ABI 由核心定义，见 §5。


## 10. 与 v0.1 的差异（变更记录）

v0.1 → v0.2 的逐条改动见 [archive/contracts-changelog.md](../archive/contracts-changelog.md)（历史记录，不作当前依据）。

## 11. 非功能性

- **无遥测**：不向任何服务器发送数据；错误只写本地日志。
- **性能预算**：搜索首屏（最快源）< 1s；单源搜索 P95 < 2s；插件调用超时 8s；
  本地 FTS5 检索 P95 < 50ms；扫描 1 万文件 < 10s。
  - **实测口径（R39）**：1000 个 WAV 语料 → 首扫 124 ms（0.12 ms/文件）、重扫 21 ms（大小没变就跳读标签）、
    `local.list{query}` P95 1.11 ms；按此外推 1 万文件首扫 ≈1.2 s（预算 10 s）。
    语料是小 WAV + SSD + 热缓存，属**下界**；测量入口：
    `cargo test -p gently-core --test local_library -- --ignored --nocapture measure`。
  - 搜索/插件超时那三条由插件沙箱的中断与超时逻辑保证（`plugin.runtime_error` / 8s 上限）。
- **兼容**：命令/字段只增不改；删除需先标 deprecated 一个版本。
- **凭据**：只存 OS keyring，SQLite 与日志中永不出现明文。
