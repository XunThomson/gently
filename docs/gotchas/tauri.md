---
area: tauri
title: Tauri
when: 事件 / 窗口 / 命令 / ACL
keywords: emit, 事件名, capabilities
last_verified: 2026-11-14
status: active
owner: gently
scope: tauri 领域踩坑（现象/根因/规避/验证）
tldr: 该领域踩坑条目；按触发词检索，勿整册顺读。
---

# Tauri GOTCHAS

<!-- toc:start -->
> 本目录由 `node scripts/docs-index.mjs` 生成，勿手改。

| ID | 结论 | 触发词 |
|---|---|---|
| [G01](#g01) | 无边框窗口四周 8px「没人画」的空洞 | 无边框窗口, 边缘像素错位, 露出下层窗口, 8px 空洞 |
| [G02](#g02) | Tauri 事件名带点号会整条丢失 | 事件名, emit, 点号, 收不到事件 |
| [G03](#g03) | 演示数据只能出现在浏览器预览 | 插件未安装, mock, 假数据, 演示源 |
| [G12](#g12) | 无边框窗口拖动靠 data-tauri-drag-region | 窗口拖不动, data-tauri-drag-region, 拖动区, SeekBar 拖成拖窗口 |
| [G30](#g30) | 新增 Tauri 窗口必须写进 capabilities/default.json | 窗口一片空白, 宠物不渲染, capabilities/default.json, ACL 按窗口授权 |
| [G31](#g31) | 窗口间事件不排队，晚起的窗口会漏掉第一次推送 | 事件漏掉, 跨窗口, emit 不排队, listen 晚于 emit |
| [G99](#g99) | 运行时新建 Tauri 窗口必须与其它窗口共用 additionalBrowserArgs | 0x8007139F, 没有注册类, 组或资源的状态不是执行请求操作的正确状态, WebView2 |
<!-- toc:end -->

<!-- entries:start -->
<a id="g01"></a>
## G01 无边框窗口四周 8px「没人画」的空洞

<!-- gotcha
area: tauri
triggers: 无边框窗口, 边缘像素错位, 露出下层窗口, 8px 空洞, frame_thickness, shadow:false, decorations:false
platform: windows
source: R70
last_verified: 2026-11-14
-->

- 现象：窗口 resize 后边缘像素错位，或边缘露出下层窗口。
- 根因：`decorations:false` 且 `shadow:true`（默认）时，DWM 按 `frame_thickness` 把客户区缩进 8px 画投影；无边框 popup 上 DWM 并不画，这 8px 无人绘制。
- 规避：主窗口设 `"shadow": false`（客户区铺满整窗）；`shadow:false` 下 hit-test 四边完整，resize 不受影响。
- 验证：窗口 rect 起点与首个内容像素重合；从 1000×700 / 1600×950 拉回 900×600，差异像素为 0。
- check: none:视觉验收，人工检查 2026-12-07

<a id="g02"></a>
## G02 Tauri 事件名带点号会整条丢失

<!-- gotcha
area: tauri
triggers: 事件名, emit, 点号, 收不到事件, 静默失败, 流式搜索超时, 下载进度不动, core.events.ts
platform: tauri
source: R27
last_verified: 2026-11-14
-->

- 现象：命令返回 `ok`，但前端永远收不到事件（流式搜索超时、下载进度不动）。
- 根因：Tauri 事件名只接受字母数字与 `- / : _`，点号被拒绝，`emit` 静默失败。
- 规避：事件名一律冒号分段（`catalog:search:done`）；运行时常量在 `src/services/core.events.ts`，契约守卫双向比对。
- 验证：跑 `core/events` 单测 + `check-commands` 字符集检查，带点号的名称应被拒。
- check: script:pnpm check:contract（事件名字符集双向校验）

<a id="g03"></a>
## G03 演示数据只能出现在浏览器预览

<!-- gotcha
area: tauri
triggers: 插件未安装, mock, 假数据, 演示源, withFakeCore, 核心读失败, src/plugins/index.ts
platform: desktop
source: R53
last_verified: 2026-11-14
-->

- 现象：桌面端显示「插件未安装：mock」，或核心读失败却看到假数据。
- 根因：三个演示源无条件注册；插件列表把演示源/占位项合并进核心清单。
- 规避：`src/plugins/index.ts` 只在没有 Tauri 宿主时动态注册演示源；核心存在却读失败时返回空并如实报错，不能拿 mock 冒充用户数据。
- 验证：`withFakeCore()` 下各门面返回空/错误码，冒烟断言核心优先。
- check: none:目前无自动化检查 2026-12-08

<a id="g12"></a>
## G12 无边框窗口拖动靠 data-tauri-drag-region

<!-- gotcha
area: tauri
triggers: 窗口拖不动, data-tauri-drag-region, 拖动区, SeekBar 拖成拖窗口, 迷你播放器, 标题栏, decorations:false
platform: desktop
source: R54
last_verified: 2026-11-14
-->

- 现象：`decorations:false` 后窗口完全拖不动。
- 根因：没有声明拖动区；Tauri 按 mousedown 路径判定，按钮/输入框会阻断，空白区需要属性。
- 规避：标题栏 `data-tauri-drag-region="deep"`；迷你播放器只把拖动区放在顶栏，不要铺满整页，否则 `SeekBar` 的 div 拖拽会变成拖窗口。
- 验证：打包版实测拖动；迷你进度条可拖、顶栏可拖。
- check: none:需真机或人工复现 2026-12-08

<a id="g30"></a>
## G30 新增 Tauri 窗口必须写进 capabilities/default.json

<!-- gotcha
area: tauri
triggers: 窗口一片空白, 宠物不渲染, capabilities/default.json, ACL 按窗口授权, pet.tick 不动, 没有报错, listen 静默失败
platform: tauri
source: R94
last_verified: 2026-11-14
-->

- 现象：`tauri.conf.json` 里加了 `pet` 窗口，能显示、位置也对，但里面一片空白：宠物不渲染、`pet.tick` 不发生（pet.db 时间戳不动），且没有任何报错、没有日志。
- 根因：`capabilities/default.json` 的 `windows` 只列了 `["main", "desktop-lyrics"]`；Tauri 2 的 ACL 按窗口授权，没登记的窗口所有 plugin 命令都被拒绝——`listen/emit`（core:event）、`setPosition/show/hide/outerSize`（core:window）静默失败，前端 `try/catch` 把它吞掉。
- 规避：新窗口一律同时改三处：`tauri.conf.json` 的 `windows`、`capabilities/*.json` 的 `windows`、以及它要用的窗口 API 权限（如 `allow-outer-size` / `allow-is-visible`）；定位时先把窗口临时改成 `"transparent": false` + `"backgroundColor": "#FF3366"` 截图，看到纯色方块说明窗口在画、内容没加载/没跑。
- 验证：`release/screenshots/r94-pet-window.png` 里宠物真的画出来，且 pet.db 时间戳会动。
- check: script:pnpm smoke（新窗口缺 capabilities 会渲染失败）

<a id="g31"></a>
## G31 窗口间事件不排队，晚起的窗口会漏掉第一次推送

<!-- gotcha
area: tauri
triggers: 事件漏掉, 跨窗口, emit 不排队, listen 晚于 emit, gently:pet:ready, 播放快照, 宠物窗口不画
platform: desktop
source: R94
last_verified: 2026-11-14
-->

- 现象：宠物窗口启动时创建（`visible: false`），主窗口挂载时推了一次播放快照，但它执行到 `listen` 时那次推送早已过期，于是永远停在「没启用」的默认载荷上，什么都不画。
- 根因：Tauri 的 `emit` 是「此刻有谁在听就给谁」，没有离线队列（与浏览器 CustomEvent 一样）；宠物窗口是另一个 WebView。
- 规避：握手 + 心跳：窗口起来后 `emit('gently:pet:ready')`，主窗口收到就补发一次；另外每 2s 推一次兜底（桌面歌词同款做法，那边用 1s）。
- 验证：跨窗口这条 `smoke` 覆盖不到；用打包版实图 + 「pet.db 时间戳会动」确认。
- check: none:目前无自动化检查 2026-12-08

<a id="g99"></a>
## G99 运行时新建 Tauri 窗口必须与其它窗口共用 additionalBrowserArgs

<!-- gotcha
area: tauri
triggers: 0x8007139F, 没有注册类, 组或资源的状态不是执行请求操作的正确状态, WebView2, 新建窗口失败, additionalBrowserArgs, pet-dev-panel
platform: windows
source: R150
last_verified: 2026-12-08
-->

- 现象：宠物控制面板/宠物窗口正常，但新建 `pet-dev-panel` 总是失败；Rust 侧日志是 `failed to create webview: WebView2 error: WindowsError(Error { code: HRESULT(0x8007139F), ... })`，前端调用只拿到一个 reject，窗口不出现。
- 根因：Windows WebView2 要求**同一进程内窗口的 `additionalBrowserArgs` 等 WebView 设置一致**。`tauri.conf.json` 里所有窗口都写了同一串性能参数，而运行时新建的窗口（Rust builder / JS `WebviewWindow`）默认用空参数，于是第二个/第三个窗口直接失败。
- 规避：运行时建窗显式传 `.additional_browser_args(...)`，字符串与 `tauri.conf.json` **逐字节一致**（当前为 `--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,CalculateNativeWinOcclusion --disable-background-timer-throttling --disable-backgrounding-occluded-windows --disable-renderer-backgrounding`）；不要只改其中一处。
- 验证：`pet-dev-panel` 窗口能显示并渲染开发面板；日志里不再出现 `0x8007139F`。
- check: none:需真机复现 2026-12-08

<!-- entries:end -->
