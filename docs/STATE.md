---
status: active
kind: state
last_verified: 2026-12-10
owner: gently
scope: 当前迭代状态仪表盘（当前状态 + 最近三轮摘要 + 下一步；逐轮正文在 archive/rounds/）
tldr: 桌面端与安卓均已落地；当前在 Electron 宿主分支收口，开发期页面已隔离出生产。未完成：后台唤醒重载（外部根因）、MusicFree 垫片缺 AES/SHA1/Hmac、安卓 §8 余项。
---

# STATE

> 只放当前状态 + 最近三轮摘要；逐轮正文在 [archive/rounds/](archive/rounds/README.md)，默认不读。事实以契约与 gotchas 为准。

## 1. 当前状态

- **桌面端完整**：契约 81 条命令 / 9 类事件全部由本机核心（Rust）实现——SQLite 本机库、插件沙箱（QuickJS）、皮肤、下载、订阅、用户数据备份（`backup.export/import`）；无服务器（ADR 0003）。
- **安卓 P0–P4 已落地并真机验证**（9 路由走查无溢出/无报错）；构建 `pnpm build:android`（debug APK → `release/`，带 SHA256）。
- **Electron 宿主**：`src-electron` + `daemon` sidecar 与 Tauri 共用同一份核心与渲染层（`services/host/**` 抽象）；`pnpm verify` 已纳入 Electron 类型检查与 sidecar 编译。原先的 `feat/electron-host` 分支已并入 `master`。
- **开发内容隔离**：`src/config/devFeatures.ts` 是唯一名单（`hot` / `immersion` / `pet`），构建期常量裁掉路由/菜单/设置分组/窗口/chunk；生产实测无 Pet/VinylStage chunk。
- **宠物**：独立 crate / 独立库 / 独立窗口。普通设置 `pet-panel` 是**产品能力**（`petProductEnabled`，用户开关默认关闭），R151 起用 `Page` 只做配置；Studio（`pet-dev`）是 `petDev` 开发名单，Basic/Advanced 双模式，仅 Tauri debug 构建；`pnpm pet:dev` 可单独启动。R150 媒体层：`pet-core 1.1.0` + schema v2，支持 GIF/APNG/动态 WebP、`pet.assets/validate/export`，sprite 零迁移。
- **路径与安装根**：桌面默认走系统目录对话框（Tauri `IFileOpenDialog` / Electron `dialog`），自制 IDEA 选择器保留为 `VITE_CUSTOM_PICKER=1` 分支；`gently-root.json` 让「安装目录 = root」。
- **登录与设置页**：登录收成一张卡（OAuth2 优先 / 内置浏览器 Cookie / 二维码）；设置页左侧分组导航 + 右侧单列卡片，窄窗口换横向 chips。
- **调试与观测**：`utils/debugLog.ts` 记录 boot/DOM/Profiler/focus/命令与宿主事件（脱敏 + 耗时 + traceId），设置页「关于与诊断」可复制/下载；核心侧 `GENTLY_DEBUG=1` 打开 tracing。
- **验证口径**：R150 `pnpm verify` 全绿（文档 / 类型 / Electron 类型 / 冒烟 644 / 契约 / 可达性 / 核心单测 / 宠物独立性 / 宿主单测 / sidecar）。
- **文档治理门禁**：`pnpm verify:docs`（基线已清空，新增即失败）已并入 `pnpm verify`；债务与移除条件见 [`HANDOFF.md`](HANDOFF.md) §3。
- **未完成**：①后台唤醒重载仍未定位（Tauri #8304，用 Web Lock + 路由/播放快照 + 隐藏启动屏降低影响，见 G81）；②MusicFree 垫片缺 AES/SHA1/Hmac 与 `webdav`，cheerio 只做子集；③LX 标准源没有 search，「外部平台曲目 id」入口未做。

## 2. 最近三轮

| 轮次 | 主题 | 一句话结论 |
|---|---|---|
| R151 | 宠物设置/Studio 分层 | `pet-panel` 改 `Page` 纯设置并转入产品能力；`pet-dev` 改 `Page` + Basic/Advanced；产品/开发 flag 拆分；GIF/APNG/WebP 草稿 |
| [R150](archive/rounds/R146-R157.md#r150) | 宠物面板窗口化 / 开发面板 / 独立启动 | `pet-panel` 可拖动/缩放/最小化/关闭/置顶并记忆几何，失焦不收起；debug 开发面板可看真实状态并调 `pet.tick` 条件；`pnpm pet:dev` 只启动宠物 |
| R149 | 产品化收口 | 设置页固定标签列 + 内容上限、下载目录不撑宽、播放顺序单项、IDEA 选择器 + 系统对话框、登录单卡、`devFeatures` 把宠物移出生产、`gently-root.json`、备份/恢复；smoke 643 |

## 3. 仍然有效的坑

- 完整索引见 [`gotchas/README.md`](gotchas/README.md)，按 `AGENTS.md` §0 分层加载。
- 事件名点号 → G02；新窗口 capabilities → G30；安卓出包 custom-protocol → G74；播不出声先看代理 → G56；白屏主动检测 → G71。
- 行操作换行撑歪行高 → G92；3D 贴真实封面要 CORS → G93；Alt+Tab 回窗黑屏 → G81；解析失败旧音频还在响 → G97；本地 ref 的 `/`·`\` 变体要归一 → G98。

## 4. 下一步

1. **Electron 宿主收口**：宠物启用状态下的看向/热区/拖拽与歌词窗拖动走查；打包分发（electron-builder 等）未接入。
2. **沉浸页复核**：浅色主题 / 窄窗口 / 无封面 / 长歌词 / 树形列表滚动 / 搜索键盘输入；打包版 WebView2/WebKit 的 Bloom 性能实测。
3. **安卓余项**：[`ANDROID-PLAN.md`](ANDROID-PLAN.md) §8 的 `ACTION_SEEK_TO` / `POST_NOTIFICATIONS` / 音乐目录导出。
4. **工程债**：gotchas 存量条目补 `check:`（新条强制）；截图证据改 seeded 基线；注入式输入验证不了的交互补人工验收清单。
