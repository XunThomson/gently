---
status: proposed
last_verified: 2026-11-15
owner: gently
scope: UI 宿主从 Tauri WebView + React 迁到 Bevy（Rust 原生 UI）的边界与切换方式
token_budget: 900
tldr: 采用**并行宿主 + 契约不变 + 桌面优先**的绞杀式迁移：`ui-bevy/` 作为独立 workspace 直接调 `gently_core::dispatch`（与 `core_invoke` 同一条路），React 壳在桌面端对等前一行不动；切换用一个构建开关，而不是一次性替换。不做「一次性重写」——3.6 万行前端 + 播放链路 + Android 宿主链一起重写，等于同时换 UI、播放引擎与移动端，失败时无法定位也无法回滚。
---

# ADR 0011：Bevy UI 宿主（并行迁移，不一次性替换）

## 背景

现行宿主是 Tauri + React 19（283 个文件 / 约 3.6 万行 TS/TSX / 62 个 CSS Module），
数据层已经是「本机核心 + 契约分发」：`src-tauri` 只做薄适配，`gently-core` 不依赖 tauri，
`pet-core` 独立。ADR 0010 已经把「UI 是可替换的宿主」写进边界，这次是第一次真的去换。

诉求是「把 UI 框架换成 Bevy」。Bevy 是 Rust 游戏引擎，它的 UI（`bevy_ui`）是 retained-mode 的
flex 布局，没有 HTML/CSS/DOM——**不是换组件库，是换渲染与输入栈**。

## 决策

1. **并行宿主**：新增 `ui-bevy/`（独立 Cargo workspace，自带 `[workspace]`），Bevy 直接依赖
   `gently-core` 并调用 `dispatch`。命令名、参数、信封、错误码全部沿用契约，**不新增命令、不改契约文档**。
2. **契约与核心零改动**：Bevy 宿主只替换「谁画界面、谁收输入」，核心与宠物引擎不动。
3. **桌面优先**：R0–R5 只做桌面；移动端（Tauri 的 SAF/前台服务/通知栏链路是 Kotlin 插件）不在本次范围。
4. **不切主干直到对等**：`master` 不动，React 壳保留；R6 用构建开关切换，开关保留一个版本。
5. **一份来源**：主题仍读 `theme.config.json`，文案仍读 `src/i18n/locales/*.json`；Bevy 侧不新增第二份。

详细阶段、缺口与回滚见 [`../BEVY-MIGRATION.md`](../BEVY-MIGRATION.md)。

## 备选方案与不选的理由

| 方案 | 不选的理由 |
|---|---|
| 一次性重写 React → Bevy | 3.6 万行 UI + 播放链路 + Android 桥同时换；出问题时无法判断是渲染、数据还是播放；且没有可回滚的中间态。 |
| 保留 Tauri，只把 React 换成某个 Rust UI（egui/iced） | 诉求明确是 Bevy；且 Tauri 的 WebView 仍在，等于两套渲染栈并存，收益反而变小。 |
| 用 `bevy_egui` 嵌进 Tauri 窗口 | 两个事件循环、两套输入焦点，问题最多；且 `bevy_egui` 不是 Bevy UI，后续迁移仍要重写。 |
| 只把「非交互部分」用 Bevy 画（封面/可视化），界面仍 React | 不满足「UI 框架换成 Bevy」，且引入两套坐标与命中测试。 |

## 后果

- 正面：宿主与核心解耦第一次被真正验证；桌面端可去掉 WebView2 运行时依赖；输入/渲染/布局是同一门语言（Rust），
  与核心的类型边界更薄。
- 代价：多一个 workspace 与一棵很重的依赖树（Bevy 首次构建分钟级、体积数十 MB）；开发期失去 DevTools；
  主题里的 blur / 视频背景 / Three.js 需要重写或砍掉（未决）。
- 风险：**IME 文本输入**与**桌面无障碍**是这条路的两个硬门槛；不达标就停在设计系统阶段，不进入视图迁移。
- 迁移期禁令：不得删除 React 侧视图或服务层（否则回滚不成立）；同一算法先搬后删，不允许长期双份。

## 状态

`proposed`。R0 切片（可运行、真实数据、主题/文案/CJK）与 R1（后台读库、失败可见、可刷新）已落地；
R2–R6 未开始。

已定决策（2026-11-15）：

- **视频背景保留** → [ADR 0012](0012-media-pipeline.md) D2，R3.5；
- **Three.js 发现页移除** → R3 删入口与文案；
- **播放引擎独立成 `playback-core`** → [ADR 0012](0012-media-pipeline.md) D1，R4；
- **无障碍是 R2 硬门槛**（纯键盘可达 + 焦点可见 + UIA 树可读）；
- **Android 待定**，R6 前不碰。

