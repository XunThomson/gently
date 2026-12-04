---
status: active
kind: state
last_verified: 2026-12-02
owner: gently
scope: 当前迭代状态仪表盘（当前轮 + 最近三轮摘要；逐轮正文在 archive/rounds/）
tldr: 当前 R148：生态适配——LX（洛雪）源按**解析源**接入（沙箱 lx 层 + 能力探测 + musicUrl/lyric，多源按顺序尝试；标准源不进搜索），MusicFree 侧新增了 cheerio 子集与 Parcel default 导出识别，社区 76 个插件实测 72 个可导入（此前 42）；发现页 `/hot` 与沉浸页 `/immersion` 移入开发期计划（`DEV-PLAN.md`），生产构建不注册路由/入口、不产出页面 chunk，本轮不再开发这两页。
---

# STATE

> 只放当前状态 + 最近三轮摘要；逐轮正文在 [R146–R157](archive/rounds/R146-R157.md)，默认不读。当前事实以契约与 gotchas 为准。

## 1. 当前状态

- 桌面端完整：契约 **79 条命令** / 9 类事件全部由本机核心（Rust）实现——SQLite 本机库、插件沙箱、皮肤、下载、订阅；无服务器（ADR 0003）。
- 安卓 P0–P4 已落地并真机验证（9 路由走查，无溢出 / 无报错）；构建用 `pnpm build:android`（debug APK → `release/`，带 SHA256）。
- 宠物 Beta 1.0：独立 crate（`pet-core`）/ 独立库 / 独立窗口；控制面板已拆成独立的 `pet-panel` 窗口（R145）。
- **Electron 宿主（分支 `feat/electron-host`）**：`src-electron` + `daemon` sidecar 与 Tauri 共用同一份核心与渲染层（`services/host/**` 抽象）；四窗口在 `gently://app/` 打包形态下渲染、跨窗口事件与窗口调用、sidecar 命令/事件转发均已实测；`pnpm verify` 已纳入 Electron 类型检查与 sidecar 编译。
- **路径选择（R146）**：桌面 / 移动统一走应用内目录浏览器（`system.browse`），手输折叠为「高级」兜底并逐行校验；下载目录、数据目录迁移、本地扫描、插件目录包都已接入。系统原生对话框仍未接（离线 crate 缓存没有 `tauri-plugin-dialog`），作为后续增强。
- **空间不足兜底（R146）**：表格按容器实测宽度收列（`priority` + `minWidth`），放不下的列值与动作一起进**行尾竖向 ⋯**（`OverflowMenu`）；操作列不再 `flex-wrap`，行高与基线对齐。工具条 / 设置行 / 播放条也按同一原则补齐（换行或省略，不再越界）。
- **沉浸页（R147，开发期页面 / 不进生产）**：`/immersion` 独占窗口、整页 Three.js；歌词仍是唯一常驻 3D 叠层，所有功能项（收藏 / 最近 / 队列 / 歌单 / 本地 / 搜索 + 上一首 / 播放 / 下一首 / 退出）搬进**左下角触发钮唤起的 SAO 系统窗口**：深蓝半透明玻璃 + 青色辉光边框 + 网格 / 扫描线 / 四角括号，左专辑信息、右树形列表（父项展开成歌曲子项），底部四键传输；开合是缩放 + 淡入 + 故障闪烁，悬停 / 点击有辉光与高亮反馈；Esc / X / 再点触发钮都能关。Bloom 只在窗口打开或动画中启用（`needsPost()`），其余走直渲染省 GPU。
- **开发期页面隔离（R148）**：发现页 `/hot` 与沉浸页 `/immersion` 由 `src/config/devPages.ts` 在构建期裁掉（`pnpm build` 默认不含路由 / 菜单 / 歌词页入口 / 页面 chunk；`VITE_DEV_PAGES=1` 才带）；范围、验收与转正清单见 [`DEV-PLAN.md`](DEV-PLAN.md)。
- **LX 解析源（R148）**：沙箱提供 `lx` 兼容层（`on/send/request` + md5 / randomBytes / buffer），`probe` 读 `__lx_meta`，导入按解析源合成 `lx-*` 清单：能力来自全部源 actions 的并集（`musicUrl`→`getMediaSource`、`lyric`→`getLyric`），**只有扩展源声明 search 才有 Search**；音质按 `qualitys` 映集。一个文件多源（如「五源合一」）时 `musicUrl/lyric/search` **按顺序尝试**，第一个成功生效。标准 LX 源不进搜索，UI 标「LX 解析源」。`cargo test --test commonjs` / `--test host` 有单测、端到端解析与多源回退测试。
- **MusicFree 兼容（R148）**：新增 `cheerio` 子集（HTML 片段 + 常见选择器 + 只读方法），并识别 Parcel / esbuild 的 `module.exports.default` 导出面；社区 76 个插件实测 **72 个可导入**（此前 42），剩余 2 个需 `webdav`、2 个源码本身语法错误。`crypto-js` 仍缺 AES / SHA1 / Hmac。
- 发现页只保留 Three.js 黑胶舞台（抽成 `components/vinyl`，与沉浸页共用）；两端歌词页半透明，用户自定义背景可透出。
- 歌词自动搜索默认关闭；开启后按候选源 id + 聚合搜索取第一份真正带词的结果，手动选词仍可覆盖。
- 文档：入口是 [`docs/README.md`](README.md)（事实优先级 + 按任务路由）；gotchas 已拆 7 个领域分册 + 生成索引（`pnpm docs:index`）；`pnpm docs:check` 已进 `pnpm verify`。
- 验证口径：R147 `pnpm verify` **全绿**（文档 / 类型 / Electron 类型 / 冒烟 **642** / 契约 79 条 / 可达性 / 核心单测 / 宿主单测 / sidecar / 宠物独立性），交互用 CDP 逐项实点并截图（`release/screenshots/sao-*.png` / `probe-*.png` / `anim-*.png`）。
- 未完成：后台唤醒重载仍未定位（Tauri #8304，只用 Web Lock + 路由/播放快照 + 隐藏启动屏降低影响，见 G90）。
- 未完成：**MusicFree 垫片**仍缺 AES / SHA1 / Hmac 与 `webdav`（离线 crate 缓存没有对应依赖）；cheerio 只做子集。LX 标准源没有 search，解析源需要「外部平台曲目 id」入口（路线图）；多源选择 UI 未做。

## 2. 最近三轮

| 轮次 | 主题 | 一句话结论 |
|---|---|---|
| [R147](archive/rounds/R146-R157.md#r147) | 沉浸页功能项搬进 3D SAO 系统窗口 | 左下触发钮 + 树形列表 + 传输四键；条件 Bloom；删除竖栏与抽屉；smoke 642。 |
| [R146](archive/rounds/R146-R157.md#r146) | 交互式路径选择、空间不足兜底、整页 3D 沉浸页、lx 调研 | 目录浏览器优先 + 手输折叠；列优先级 + 行尾竖向 ⋯；沉浸页一体化 3D；smoke 643。 |
| [R145](archive/rounds/R134-R145.md#r145) | 发现页合并、歌词页半透明、宠物独立面板、歌词自动搜索 | 只留 Three.js 黑胶 demo；`pet-panel` 独立窗口；自动搜索取第一份带词结果；smoke 623。 |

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

1. **LX 解析接入（可选）**：等「外部提供平台曲目 id」的产品路径（导入带平台 id 的歌单 / 分享码）明确后再做；在那之前保持「识别 + 拒绝 + 说明」，不宣称支持。MusicFree 侧可继续补 AES / SHA1 / Hmac（需要联网加 Rust crate）。
2. 系统原生目录对话框（`tauri-plugin-dialog`）作为增强：联网拉依赖后接到 `PathField`/`DirectoryPicker` 的同一入口，失败仍退回应用内浏览器。
3. 沉浸页 SAO 窗口真机/打包版视觉复核（浅色主题、窄窗口、无封面、长歌词、树形列表滚动、搜索键盘输入）与播放中切歌的封面替换实测；打包版 WebView2/WebKit 的 Bloom 性能实测。
4. 安卓余项：[`ANDROID-PLAN.md`](ANDROID-PLAN.md) §8 的 `ACTION_SEEK_TO` / `POST_NOTIFICATIONS` / 音乐目录导出。
5. 工程债：gotchas 已 94 条（入口 [`gotchas/README.md`](gotchas/README.md)）；截图证据改 seeded 基线；注入式输入验证不了的交互补人工验收清单。
6. Electron 宿主余项：宠物启用状态下的看向 / 热区 / 拖拽与歌词窗拖动走查；打包分发（electron-builder 等）未接入。
