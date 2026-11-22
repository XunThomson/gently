---
status: active
kind: state
last_verified: 2026-11-22
owner: gently
scope: 当前迭代状态仪表盘（当前轮 + 最近三轮摘要；逐轮正文在 archive/rounds/）
tldr: 当前 R146：路径选择改为「应用内目录浏览器优先 + 手输折叠兜底」（核心新增 system.browse/pathCheck/pathCreate，契约 79 条）；表格与组件补齐空间不足兜底（列优先级 + 行尾竖向 ⋯）；新增整页 Three.js 沉浸页（左歌词 / 右唱盘，右侧竖向图标栏 + 抽屉）。typecheck / smoke 643 / 契约 / 可达性 / cargo 单测通过；lx 兼容只做了调研，实现待下一轮。
---

# STATE

> 只放当前状态 + 最近三轮摘要；逐轮正文在 [R146–R157](archive/rounds/R146-R157.md)，默认不读。当前事实以契约与 gotchas 为准。

## 1. 当前状态

- 桌面端完整：契约 **79 条命令** / 9 类事件全部由本机核心（Rust）实现——SQLite 本机库、插件沙箱、皮肤、下载、订阅；无服务器（ADR 0003）。
- 安卓 P0–P4 已落地并真机验证（9 路由走查，无溢出 / 无报错）；构建用 `pnpm build:android`（debug APK → `release/`，带 SHA256）。
- 宠物 Beta 1.0：独立 crate（`pet-core`）/ 独立库 / 独立窗口；控制面板已拆成独立的 `pet-panel` 窗口（R145）。
- **路径选择（R146）**：桌面 / 移动统一走应用内目录浏览器（`system.browse`），手输折叠为「高级」兜底并逐行校验；下载目录、数据目录迁移、本地扫描、插件目录包都已接入。系统原生对话框仍未接（离线 crate 缓存没有 `tauri-plugin-dialog`），作为后续增强。
- **空间不足兜底（R146）**：表格按容器实测宽度收列（`priority` + `minWidth`），放不下的列值与动作一起进**行尾竖向 ⋯**（`OverflowMenu`）；操作列不再 `flex-wrap`，行高与基线对齐。工具条 / 设置行 / 播放条也按同一原则补齐（换行或省略，不再越界）。
- **沉浸页（R146）**：`/immersion` 独占窗口、整页 Three.js（唱盘 + 唱片盒，`composition="right"`），左侧歌词浮层带透视/渐隐，右侧竖向图标栏（收藏 / 最近 / 歌单 / 搜索 / 本地 + 退出）；抽屉从竖栏左侧滑出、不改舞台尺寸；歌词页右上角有入口。
- 发现页只保留 Three.js 黑胶舞台（抽成 `components/vinyl`，与沉浸页共用）；两端歌词页半透明，用户自定义背景可透出。
- 歌词自动搜索默认关闭；开启后按候选源 id + 聚合搜索取第一份真正带词的结果，手动选词仍可覆盖。
- 文档：入口是 [`docs/README.md`](README.md)（事实优先级 + 按任务路由）；gotchas 已拆 7 个领域分册 + 生成索引（`pnpm docs:index`）；`pnpm docs:check` 已进 `pnpm verify`。
- 验证口径：`pnpm typecheck` / `pnpm smoke`（**643** 项）/ `pnpm check:contract` / `pnpm check:reachability` / `cargo test -p gently-core --lib` 本轮通过；`pnpm verify` 待本轮收尾统一跑。
- 未完成：后台唤醒重载仍未定位（Tauri #8304，只用 Web Lock + 路由/播放快照 + 隐藏启动屏降低影响，见 G90）。
- 未完成：lx（洛雪）兼容仍是 0（MusicFree 兼容已成型但有垫片缺口，见 `R146` 调研）；带 JS / 多文件网页壁纸仍是 P2（仅桌面）；宠物 M4 暂缓（ADR 0010）。

## 2. 最近三轮

| 轮次 | 主题 | 一句话结论 |
|---|---|---|
| [R146](archive/rounds/R146-R157.md#r146) | 交互式路径选择、空间不足兜底、整页 3D 沉浸页、lx 调研 | 目录浏览器优先 + 手输折叠；列优先级 + 行尾竖向 ⋯；沉浸页一体化 3D；smoke 643。 |
| [R145](archive/rounds/R134-R145.md#r145) | 发现页合并、歌词页半透明、宠物独立面板、歌词自动搜索 | 只留 Three.js 黑胶 demo；`pet-panel` 独立窗口；自动搜索取第一份带词结果；smoke 623。 |
| [R144](archive/rounds/R134-R145.md#r144) | 移动/桌面 UI 隔离、后台重载四层缓解、两端歌词页重排、安卓一键构建 | 歌词页拆 `desktop`/`mobile`，手机导航收进左侧抽屉，`pnpm build:android` 真机构建通过；smoke 619。 |

## 3. 历史轮次

- R01–R83：[`archive/rounds/R01-R83.md`](archive/rounds/R01-R83.md)
- R84–R88：[`archive/rounds/R84-R88.md`](archive/rounds/R84-R88.md)
- R89–R100：[`archive/rounds/R89-R100.md`](archive/rounds/R89-R100.md)
- R101–R117：[`archive/rounds/R101-R117.md`](archive/rounds/R101-R117.md)
- R118–R133：[`archive/rounds/R118-R133.md`](archive/rounds/R118-R133.md)
- R134–R145：[`archive/rounds/R134-R145.md`](archive/rounds/R134-R145.md)

默认不读；查「当时为什么这么做 / 试过什么 / 证据文件叫什么」时再打开。

## 4. 仍然有效的坑

- 完整索引见 [`gotchas/README.md`](gotchas/README.md)，按 §0 分层加载。
- 事件名点号 → G02；新窗口 capabilities → G30；安卓出包 custom-protocol → G74；播不出声先看代理 → G56；白屏主动检测 → G71；
- 表格行操作换行会撑歪行高 → **G92**；3D 贴真实封面要 CORS、失败保留程序化封面 → **G93**。

## 5. 下一步

1. **lx（洛雪）兼容 P0**：`lx` 事件式沙箱（`on/send/request/env/utils.crypto`）、`inited` 多源声明 → 拆清单、`musicUrl/lyric/pic` → 能力映射、音质映射；同时补 MusicFree 垫片缺口（cheerio / qs / big-integer / AES / SHA1 / Hmac）。验收：自造样本 preview → import → search → getMediaSource → getLyric，`check:contract` + smoke + cargo test。
2. 系统原生目录对话框（`tauri-plugin-dialog`）作为增强：联网拉依赖后接到 `PathField`/`DirectoryPicker` 的同一入口，失败仍退回应用内浏览器。
3. 沉浸页真机/打包版视觉复核（浅色主题、窄窗口、无封面、长歌词、抽屉五类内容）与播放中切歌的封面替换实测。
4. 安卓余项：[`ANDROID-PLAN.md`](ANDROID-PLAN.md) §8 的 `ACTION_SEEK_TO` / `POST_NOTIFICATIONS` / 音乐目录导出。
5. 工程债：gotchas 已 93 条（入口 [`gotchas/README.md`](gotchas/README.md)）；截图证据改 seeded 基线；注入式输入验证不了的交互补人工验收清单。
