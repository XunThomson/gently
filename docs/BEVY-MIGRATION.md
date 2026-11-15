---
status: experiment
last_verified: 2026-11-15
owner: gently
scope: UI 框架从 React 迁到 Bevy（Rust 原生 UI）的分阶段计划、切片证据与取舍
token_budget: 1900
tldr: 可行，但**不能一把梭**。Bevy 0.20 已经有系统字体/CJK、IME 文本输入、widget 集、滚动与 picking，足以做桌面 UI；缺的是虚拟列表、backdrop blur、视频/WebGL 页面和 Android 宿主链。策略是「并行宿主 + 契约不变 + 桌面优先」：`ui-bevy/` 独立 workspace 直接调 `gently_core::dispatch`（与 `core_invoke` 同一条路），React 壳一行不动、`pnpm verify` 不受影响，直到桌面端对等再决定切换。本次交付 = 可运行切片（顶栏/侧边栏/本地音乐/最近播放/主题/中英/CJK）+ 本计划；R1–R6 未完成，不冒充完成。
---

# Bevy UI 迁移计划

> 分支 `experiment/bevy-ui`（自 `master@f182f28` 切出）。
> 本文是**唯一**的迁移计划；`docs/adr/0011-bevy-ui-host.md` 只记决策与备选。

## 1. 结论先行

| 问题 | 结论 |
|---|---|
| 能不能迁？ | **桌面端能**。数据层几乎零改动（契约分发是纯 Rust 函数），难点全在 UI 与播放/移动端宿主。 |
| 这次做完没有？ | **没有**。这次是可运行切片 + 计划。全量对等还差 8 个视图、播放链路、写操作、移动端。 |
| 现在切主干吗？ | **不切**。React 壳保留到 R6；`master` 一行不动，`ui-bevy/` 可整目录删除。 |
| 最大的未知是什么？ | 不是渲染，是 **IME 文本输入**、**桌面无障碍**、**播放引擎归属**这三件事（§6）。 |

## 2. 边界：为什么放进独立 workspace

```
gently/                     根 workspace（交付关卡：pnpm verify → cargo test -p gently-core / pet-core / gently）
├── core/                   gently-core：契约 + 存储 + 插件宿主（不依赖 tauri）
├── pet-core/               pet-core：宠物引擎（不依赖 tauri）
├── src-tauri/              Tauri 宿主（薄适配：core_invoke / pet_invoke）
├── src/                    React 前端（283 个文件 / 约 3.6 万行 TS/TSX）
└── ui-bevy/                独立 workspace（自带 [workspace]，本文件的主角）
    └── src/{main,shell,theme,i18n,core_bridge}.rs
```

`ui-bevy/` **不进根 workspace**，理由是可验证的：

1. `scripts/verify.mjs` 的「核心单测 / 宠物单测 / 宿主单测」默认带 `--offline`。Bevy 依赖树（`cargo tree` 数百个 crate）
   一旦成为根 workspace 成员，离线模式需要它的 registry 索引，没网/没缓存时 `pnpm verify` 直接红。
2. 每次 verify 会多解析整棵 Bevy 依赖图，交付关卡变慢且与 UI 实验无关。
3. 跨工作区路径依赖（`gently-core = { path = "../core" }`）是 cargo 支持的用法，核心代码不需要改一行。

**代价**：`ui-bevy` 的构建不吃根 workspace 的 `[patch.crates-io]`（`rquickjs-sys` 的 Android 绑定补丁）。
桌面端不受影响；一旦 Bevy 端要出 Android 包，这条要重新解决（§7 的 R6 前置条件）。

## 3. 数据：为什么几乎没有迁移成本

`src-tauri` 只做一个薄适配（`src-tauri/src/lib.rs`）：

```rust
invoke('core_invoke', { command, params })  →  gently_core::dispatch(&core, command, params)  →  信封 {ok,data|error,traceId}
```

`dispatch` 是普通 Rust 函数，参数 `serde_json::Value`，返回 `CoreResult<Value>`。所以 Bevy 宿主**不需要 IPC、不需要新命令、
不需要改契约**——切片里的 `core_bridge.rs` 就是按 Tauri 宿主的装配顺序建 `CoreContext`，然后直接调 `dispatch`：

```rust
let (paths, _) = paths::resolve_data_paths(&default_base, None, env_override.as_deref());
let mut core = CoreContext::new(paths)
    .with_events(Arc::new(NullEventSink))
    .with_credentials(gently_core::plugin::open_store());
core = core.with_store(Store::open(&db_path)?);

let data = dispatch(&core, "library.local.list", json!({ "limit": 200 }))?;
```

两个已知债（R1 收）：

| 债 | 现状 | 收法 |
|---|---|---|
| 数据目录裁决重复 | `core_bridge::default_data_dir()` 硬编码 `%APPDATA%\com.xun.gently`（Tauri 的 `app_data_dir`） | 把「默认目录 + exe 目录 + 环境变量」的取法提成 `gently-core` 或新 `host` crate 的纯函数，两个宿主共用 |
| 不能增量刷新 | `CoreContext` 含 `rusqlite::Connection`（`Send` 但不 `Sync`），不能直接当 Bevy Resource；切片只在启动读一次快照 | 给核心加「请求通道」（线程 + mpsc），Bevy 侧用 `MessageReader` 消费；R4 的播放链路同样需要 |

## 4. 样式与文案：同一份来源

| 维度 | React 侧 | Bevy 侧（本次已落地） |
|---|---|---|
| 颜色/尺寸 | `theme.config.json` → CSS 变量 | `theme::Theme` 运行时解析同一份 JSON（`include_str!`），组件只声明角色 `RoleBg("surface")` / `RoleFg("textPrimary")` |
| 明暗 | `data-theme` 切变量 | `UiTheme.mode` + `apply_theme`（只在变化时重算） |
| 文案 | `src/i18n/locales/{zh,en}.json` | `i18n::Strings` 运行时解析同一份 JSON，键名与 `{{count}}` 占位符完全一致 |
| 状态 | `src/store/` 切片 | 未迁移（切片只有两个真实视图，无状态副本）；R4 起按需给 store 建模 |

这是**有意为之的硬约束**：迁移期间只允许一份主题、一份文案。Bevy 侧不许出现颜色字面量或中文字符串。

## 5. 阶段计划

每个阶段都有可验收的退出条件；没到条件不算完成。

| 阶段 | 内容 | 退出条件 | 预估 |
|---|---|---|---|
| **R0（本次）** | 独立 workspace；`CoreContext` 装配；`library.local.list` / `library.history.list` 两个真实视图；主题角色 + 明暗切换；i18n 中英切换；系统 CJK 字体；滚动面板 | `cargo run -p gently-ui-bevy` 起窗、显示本机真实曲目、Ctrl+D / Ctrl+L 生效；`pnpm typecheck && pnpm smoke` 与 `pnpm verify` 均无变化 | 已完成 |
| **R1** | 宿主基础：数据目录裁决提取；core 事件 → Bevy（`Message`）桥；命令调用移出主线程；错误/降级 UI（DB 打不开、插件运行时不可用）；窗口图标与打包脚本 | 拔掉数据库仍能起窗并显示原因；事件能驱动界面增量刷新；`cargo run` 不再阻塞渲染帧 | 3–5 天 |
| **R2** | 设计系统：`Button/TextInput/Dialog/Menu/Tooltip/Table/EmptyState/Toast` 的 Bevy 组件；焦点与 Tab 导航（`TabNavigationPlugin`）；**虚拟列表**（万级曲目）；i18n 通读一遍（复数/插值/长文案换行）；CJK 字体打包（OFL 子集 + 回退链） | `/ui-kit` 的等价页在 Bevy 侧可点；1 万行列表滚动保持 60fps；断网/无字体机器上中文仍可读 | 5–8 天 |
| **R3** | 只读视图：排行 / 发现 / 下载 / 本地 / 插件 / 最近 / 收藏 / 歌单 + 搜索（含 IME 输入） | 8 个视图都能从侧栏走到并显示真实数据；搜索可用拼音输入中文并出结果 | 8–12 天 |
| **R3.5** | **视频背景**（用户决定保留）：`video` 模块，openh264 解 H.264 + 降级纯色；发现页按决定移除 | ✅ 解码/上屏已验证（§5.6）；剩余：模糊压暗、封面兜底、CPU 量化 | 4–6 天 |
| **R4** | 播放链路：新建宿主无关的 [`playback-core`](adr/0012-media-pipeline.md)（symphonia + cpal + 状态机），再接 `playback.resolve` / `report`、本地与远程流、进度/音量/seek、队列、定时关闭、歌词解析与滚动、桌面歌词窗口 | 能完整播完一首本地曲目与一首插件曲目；歌词随进度滚动；播放心跳与事件正确 | 10–14 天 |
| **R5** | 写操作：下载、插件导入/启用、订阅、皮肤、设置、本地扫描、导入；危险操作确认（`useConfirm` 的等价物） | 每类写操作都有界面入口且成功/失败都有反馈；危险操作二次确认 | 6–10 天 |
| **R6** | 收口：切换入口（构建开关 / 双 exe）、CI 与 `verify` 改造、打包体积与图标、文档与迁移记录；决定 React 壳去留 | 打包产物能跑完桌面主路径；`verify` 覆盖新宿主；React 壳按决定下线或保留 | 3–5 天 |

合计：**桌面端对等约 5–8 周**（单人、含验证），不含移动端与「视频/Three.js」类页面的重写。

### 5.1 R0 落地记录（本次实测）

```bash
# 首次构建：Bevy 依赖树约 900 个 crate，分钟级；之后增量 8–80 秒
CARGO_HTTP_MULTIPLEXING=false cargo build --manifest-path ui-bevy/Cargo.toml

# 运行：指向**数据目录副本**，不要直接指主目录（Store::open 会做迁移写入，主程序可能正在跑）
GENTLY_DATA_DIR=%TEMP%\gently-bevy-demo cargo run --manifest-path ui-bevy/Cargo.toml
```

- **本机踩到的坑**：cargo 在 `Updating crates.io index` 阶段会卡死（连接已建立、零进度）。
  `CARGO_HTTP_MULTIPLEXING=false` 后恢复。这条已写进本文，避免下一个人再等二十分钟。
- **证据**（本地 `release/screenshots/`，`release/` 不入库）：`bevy-recent-dark.png` / `bevy-recent-light.png` /
  `bevy-recent-en.png` / `bevy-local-empty.png`。
- **数据是真的**：截图里的「共 3 首 / 最近播放」来自核心 `library.history.list` 的真实结果
  （库里 `local_tracks=0`、`play_history=41` 行，去重后 3 首；「本地音乐」因此显示空的真实状态）。
- **实测发现并修掉的两个真问题**：
  1. 不开 `complex_script_segmentation`：每段中文都打 `No segmentation model for complex script: Chinese/Japanese`，
     且中文不按字断行。已在 `Cargo.toml` 打开该特性（代价：ICU 断行数据进二进制，体积与编译时间略增）。
  2. 语言切换最初漏了播放条（`player.notPlaying` 与三个传输按钮没有标记）→ 先用 `PlayerTitle` / `TransportKey` 补，
     R1 统一成 `I18nText(key)`。**这类「漏掉一个没标记的 Text」是迁移期的典型 bug**，R2 的组件化要收掉它。
- **截图方式**：`CopyFromScreen`（`PrintWindow` 对 wgpu 合成窗口不可靠，会拿到黑图/上一帧）；
  临时脚本放在 `%TEMP%`，不进仓库。


### 5.2 R1 落地记录（本次）

- **不阻塞首帧**：建 `CoreContext`（打开 SQLite）与两次查询都移到工作线程，界面先出来，
  状态 `Loading → Ready | Failed`。
- **不静默失败**：失败时副标题显示 `—`、红色横幅显示真实原因（命令名 + 错误码 + 说明），
  列表不再用「还没有内容」掩盖读取失败。实测：把 `GENTLY_DATA_DIR` 指到一个文件下面，
  窗口正常启动并显示「数据目录不可用：当文件已存在时，无法创建该文件。(os error 183)」。
- **可刷新**：顶栏「刷新」请求重读。实测：从外部删掉历史记录后点刷新，标题从「共 3 首」变「共 1 首」，
  列表同步重建（`despawn_children` + 重新 spawn）。
- **i18n 标记统一**：所有「内容是一段文案键」的文本改用 `I18nText(key)`，语言切换时统一重取，
  不再逐个打补丁（R0 漏过一次播放条）。
- 证据：`release/screenshots/bevy-r1-{loaded,refresh-after,error}.png`（本地，`release/` 不入库）。

### 5.3 R2 落地记录（本次：搜索链路）

- 顶栏加 **搜索框**（Bevy `TextInput` + `EditableText` + `TabIndex`），回车提交、Esc 清空；
  查询走契约里已有的 `library.local.list{query}`——**不新增命令**。
- 实测：输入 `Summer` → 「搜索结果 · 共 1 首」；粘贴 `测试` → 「共 1 首 · 测试曲目一」；
  Esc 同时清掉输入框与结果。
- **实测发现**：只开 `bevy_clipboard` 时 Ctrl+V 读的是进程内空剪贴板（粘贴完全无效），
  必须同时开 `system_clipboard`（arboard）。已写进 `Cargo.toml` 注释——不写的话下一个人会以为是自己按错了。
- 造数据用 `ui-bevy/examples/seed.rs`（走核心 `library.local.scan`）：三首 2 秒 WAV 扫进演示库，
  **不是假数据**，列表里的标题/时长都来自核心。
- **仍未验证：IME 组合输入**（拼音候选窗）。Bevy 的 `TextInput` 已实现
  `Ime::Preedit` / `Ime::Commit`（见 `bevy_ui_widgets/src/text_input.rs`），组合过程无法用脚本模拟：
  必须人工用中文输入法打一次「测试」，确认候选窗跟随光标、上屏文字进输入框。这是 R2 的退出条件。
- 第三个真实视图：**设置 → 本机核心诊断**（`system.status`）。显示核心版本、平台、数据库就绪状态、
  条目统计、数据目录、凭据落点；文案全部复用 `page.setting.diag*`，中英切换实测。
  这条视图证明外壳能承载非列表形态的页面，且不需要为迁移新造文案。

### 5.4 R2 落地记录（虚拟列表）

- 列表改成**固定行池 + 手动偏移**：`VirtualList`（32 行池）+ `sync_pools`（`RepaintKey` 不变就整帧跳过）
  + `scroll_virtual_list`（滚轮只改偏移）。
- 实测（303 首）：滚动后显示第 59–70 行；滚到底**精确停在最后一行 303**（没有空白区）；
  搜索后行池按新数据重排。
- 为什么不用原生 `Overflow::scroll_y`：行池需要「可见起点」，而原生滚动要先撑一个
  总高度几万像素的 phantom 节点；手动偏移更可控，也避开「滚动条要自己画」这件事。
  **代价**：暂时没有滚动条、键盘翻页（PgUp/PgDn/Home/End）与触控板惯性——这是 R2 收尾项。
- 行池 32 行 ≈ 一屏 15 行 + 缓冲；303 首与 10 万首的节点数与内存相同。

### 5.5 R3 首批视图（收藏 / 插件 / 下载）

- 面板收敛成 `PanelKind` + `PanelView`：导航下标 → 面板一一对应，`sync_content` 用**一次**查询切显隐，
  不再是为每个面板各写一个 marker 组件（原来三个，现在五类面板共用一套）。
- 新增三个真实视图（全部走契约命令，零新命令）：
  - **我的收藏** `library.favorites.list`（复用行池；1 条真实收藏）
  - **插件管理** `plugin.list`（返回数组而非分页信封；2 个真实插件，显示名称/版本/启用态）
  - **下载管理** `download.list`（空任务 → 产品自己的「暂无下载任务」文案；副标题按产品保持空）
- 取舍：曲库类走**行池**（可到万级），插件/下载走**直接重建**（数量少、字段不同）。
  两种模式并存是有意的，不是漏做——统一抽象会让「三种数据形状」被硬塞进同一个模板。
- 现状：7 个侧栏入口里 **6 个是真的**；只剩「排行榜」（需要音源插件 + 网络）未迁移。

### 5.6 R3.5 视频背景（解码 + 上屏，已验证）

- **解码**：`openh264 0.9` + `mp4 0.14` 解仓库自带的 `src/assets/bgc.mp4`
  （H.264 · 2160×1212 · 1800 帧）：SPS/PPS 解析、连续帧解码、YUV→RGBA 全部实测通过。
- **上屏**：解码线程按 25fps 出帧 → 最近邻缩到 640 宽 → Bevy `Image` → 全屏 `ImageNode` 垫在最底层；
  表面按角色加透明度（`app` 0.55 / `subtle` 0.80 / `surface` 0.90），**文字与边框不动**。
- **实测**：连续两张截图 hash 不同 → 视频确实在播放；界面文字仍可读（截图 `bevy-r35-video.png`）。
- **降级**：打不开/不是 H.264/解码出错 → 只记一条 warn，背景退回纯色，**不弹错、不阻塞界面**。
- 尚未做（R3.5 余项）：模糊与压暗（产品的 `backdropBlur`/`backdropScrim`）、失败时的封面兜底、
  播放控制、CPU 占用测量（2160p→640 的最近邻转换在 20 核机器上未见掉帧，但没做量化）。

### 5.7 R4 起步：`playback-core`（引擎已跑通，未接界面）

- 新 crate `playback-core/`（独立 workspace，理由同 §2）：symphonia 解码 → 线性重采样/声道映射 →
  cpal 输出；位置由「已呈现帧数 / 设备采样率」算，不依赖任何 UI 计时器。
- 线程模型：解码线程填约 1 秒的有界队列，音频回调取样本、空了补静音；seek 通过共享请求位交给解码线程，
  队列同时清空（避免 seek 后听到旧声音）。
- 验证：**7 项无设备单测**（时长、seek 后剩余时长、坏输入报错、重采样长度/跨块连续性、声道复制）全过；
  **真机播放 3 秒 WAV**，位置 0.31 → 3.00s 按真实时间推进，结尾状态 `Finished`。
- 踩到的坑（写下来省下一次）：symphonia 0.5 的 `AudioBufferRef::make_equivalent` **只给容量、不拷贝样本**，
  必须 `AudioBuffer::<f32>::new(capacity, spec)` + `buffer.convert(&mut dest)`——否则「解码成功但 0 个样本」。
- 尚未做：接 Bevy 播放条（标题/进度/播放暂停）、队列与上一首/下一首、远程流（插件 URL）、音量、设备切换、
  无缝衔接。也**没有**加入根 workspace——等 R4 验收再接 `pnpm verify`，避免 cpal 依赖树破坏离线关卡。

### 5.8 R4 播放条接通（点歌 → 播放 → 暂停，已验证）

- `playback-core` 的引擎跑在独立线程里（`player` 模块），Bevy 只读原子快照——
  这样 `cpal::Stream` 不必是 `Send + Sync`，设备打开也不会卡渲染帧。
- 点列表行 → 拿 `TrackRow.path` → 交给播放线程；播放条显示标题、`位置 / 时长`、
  播放/暂停按钮，顶边进度条按比例走。
- 实测（`Long Test 30s.wav`，304 首曲库）：点行后播放条变「Long Test 30s · 0:05 / 0:30 · 暂停」，
  进度条约 17%；点「暂停」后位置冻结在 0:17、按钮变「播放」。
- 尚未做：上一首/下一首（需要队列）、点进度条 seek、音量、插件曲目（要走 `playback.resolve`，
  没有本地路径）、无缝衔接。

### 5.9 R4 队列 / 上一首下一首 / 点进度条跳转（已验证）

- **队列**：点列表行时，把「当前列表里有本地路径的曲目」整张放进队列，从点击位置开始播。
  播放条的上一首/下一首走队列；**自然播完自动下一首**，到队尾停在 `Finished`（循环/随机模式未做）。
- **点进度条 seek**：命中区 20px（视觉条仍 3px），点哪跳哪。
- **踩到的坑**：`RelativeCursorPosition.normalized` 是 **-0.5..0.5**（-0.5 左缘、0.5 右缘），
  不是 0..1。第一版按 0..1 换算，表现是「点哪里都跳回 0 秒」——看起来像「seek 没生效」，
  实际是每次都 seek 到 0。换算成 `(x + 0.5) * duration` 才对。
- 实测（三首 10/20/30 秒的曲目）：Gamma 30s → 点「下一首」→ Beta 20s（`2/307`）→
  点进度条 71% → 跳到 14.24s（界面 `0:18 / 0:20`，进度条约 90%）→ Beta 播完自动到 Alpha 10s（`3/307`）。
- 未做：循环/随机、音量、拖动 seek（现在只有点击）、插件曲目（`playback.resolve`）、无缝衔接。

### 5.10 R5 起步：通用写通道 + 确认弹窗（已验证）

- **通用写通道**：worker 增加 `Request::Invoke { command, params }`——派发任意契约命令，
  成功后再重读快照。界面因此不用为每个写操作各写一套「请求 + 手动刷新」。
- **确认弹窗**：遮罩 + 面板 + 取消/确定，挂在根节点最上层，默认隐藏；文案复用 `confirm.*`。
  这是 React 侧 `useConfirm()` 的等价物，危险操作**必须先经过它**（AGENTS 硬约束）。
- **首个写操作**：「最近播放」页头出现「清空记录」→ 弹确认 → 确定后调 `library.history.clear`，
  完成后自动重读。实测：1 首 → 0 首、列表变空状态、弹窗关闭。
- 未做：其它写操作（下载/插件/扫描/移除曲目/设置项）、逐行操作菜单、写失败的 Toast（现在失败走顶部错误横幅）。

### 5.11 R5：本地扫描（已验证）

- 本地音乐页头加「扫描本地目录」：路径输入框（`TextInput`）+「开始扫描」按钮，回车等价于点按钮；
  提交走 `library.local.scan{dirs:[path], recursive:true}`（通用写通道），完成后自动重读。
- 实测：粘贴 `%TEMP%\gently-scan-target` → 点「开始扫描」→ 曲库 `307 → 309`，
  列表顶部出现「扫描新增 B / 扫描新增 A」（时长 0:06 / 0:05），没有重启应用。
- 为什么用输入框而不是原生文件对话框：Bevy 侧没有现成的目录选择器（要引 `rfd`），
  而产品本来就支持「填目录路径扫描」；路径输入框 + 粘贴是等价路径，也顺带验证了剪贴板。
- 下一批写操作：移除曲目（行内操作 + 确认 + `library.local.remove`）、下载暂停/移除、插件导入/启用。

### 5.12 R5：移除曲目（行内操作 + 参数化确认，已验证）

- 行池每行多一个「×」按钮（**只在本地音乐页显示**：最近播放/收藏里可能是插件曲目，
  `library.local.remove` 对它们没有意义）。点它只弹确认，不触发播放。
- 确认弹窗按曲目参数化：标题 `confirm.removeLocalTitle`、描述把曲名填进
  `confirm.removeLocalDesc` 的 `{{name}}`。
- 确定后走通用写通道调 `library.local.remove{id, deleteFile:false}`，完成后自动重读。
- 实测：`309 → 308`，「扫描新增 B」那一行消失，**磁盘文件仍在**（`Test-Path` 为 True），
  与确认文案里「不会删除磁盘文件」一致。
- 曲目 id 现在从契约的 `Track.id` 解析（之前只存了标题/歌手/时长/路径）。

### 5.13 R5：插件启用/禁用（已验证）

- 插件列表每行的状态从纯文本改成**可点的开关**（`已启用` / `已禁用`），点击调
  `plugin.setEnabled{id, enabled: !current}`，完成后自动重读，行状态跟着变。
- 开关组件自带 `PluginToggle { id, enabled }`：观察者只读它，不需要在闭包里捕获数据
  （观察者是系统，不能捕获局部变量）。
- 实测：点第一个插件（B 站音频音源）→ 界面变「已禁用」；查 SQLite `plugin_state`
  确认 `bili-audio.enabled = 0`（不是只改了界面）。再点一次可恢复。

### 5.14 R5：收藏 / 取消收藏（行内开关，已验证）

- 每行多一个心形开关（同「×」一样只在本地音乐页显示）：`♡` 空心 / `♥` 实心（品牌色）。
- 点击调 `library.favorites.set{ref:{id, source:"local"}, favorite, track:{…}}`；
  是否已收藏**从快照推导**（`favorites` 列表按 id 匹配），组件不存状态，避免两份真相。
- 实测：收藏「Gamma 30s」→「我的收藏」`1 → 2` 首且 Gamma 在列；再点取消 → 回到 1 首；
  SQLite `favorites` 同步出现/移除 `local:C:/…/Gamma 30s.wav`。
- 两个坑（都写进代码注释）：
  1. 操作格必须 `flex_shrink: 0`：否则长标题会把 24px 的动作格压扁，点击落到整行（变成「点收藏反而开始播放」）；
  2. 心形文字在**按钮的子实体**上：往按钮实体写 `Text` 是无效的（按钮没有 Text 组件），
     表现是「收藏成功但图标不变」——现在 `PoolRow` 额外记住 `heart_text` 实体。

### 5.15 R2 收尾：滚动条 + 键盘翻页（已验证）

- **滚动条**：列表右缘一条 6px 细条 + 滑块；滑块高度 ∝ 视口/内容、位置 ∝ 偏移；
  内容不足一屏时整条隐藏（本地 308 首时可见）。
- **键盘滚动**：`PgUp/PgDn` 约一屏（0.9×视口）、`↑/↓` 一行、`Home/End` 到两端；
  输入框有焦点时不抢键（否则在搜索框里按 Home 会跳列表）。
- 偏移计算抽成纯函数 `next_offset(current, command, viewport, len)`，带 3 项单测
  （翻屏后夹到底、行上/Home 夹到顶、短列表停 0）——**这部分是机器验证的**。
- **测试工具的限制（写清楚，免得下次误判）**：脚本用 `SendKeys` 合成按键时，
  PgDn/Home/↑ 会被 winit 识别成**小键盘键**（Numpad3/7/2），因为合成事件没带 extended 标志；
  用 SendInput 补 extended 标志又完全收不到。所以键盘路径目前只有单测 + 真人可用性，
  **不能用脚本断言**——这不是实现问题。鼠标滚轮验证正常：滚动后列表到 59–70 行、滑块下移。
- 未做：焦点环（键盘 Tab 到按钮时的可见描边）——a11y 门槛的最后一项。

### 5.16 R2 收尾：焦点环（a11y 门槛最后一项，已验证）

- 可交互控件统一带 `Outline`（默认 0 宽、透明）；[`sync_focus`] 把当前 `InputFocus` 的控件描成
  2px 品牌色，其余清零。用 `Outline` 而不是改 `border`：不占布局，描边不会让控件跳动。
- Tab 顺序：顶栏 `TabGroup(0)`（搜索 0 / 刷新 1 / 中英 2 / 明暗 3）、播放条 `TabGroup(1)`
  （上一首 0 / 播放 1 / 下一首 2）、侧边栏 `TabGroup(2)`（导航项按上标顺序）。
- 实测：连按 3 次 Tab，焦点落在「English」芯片并出现品牌色圆角描边（截图 `bevy-r2-focus-3.png`）。
- 顺手修的一个框架约束：Update 里链式系统元组超过 **20 个**就编译不过（Bevy 的 tuple 上限），
  已拆成两组（第二组 `.after(sync_content)`）。

### 5.17 R4 余项：播放模式 + 音量（已验证）

- **播放模式**：顺序 / 列表循环 / 单曲循环 / 随机，播放条一个按钮循环切换（文案用
  `player.repeatOff/repeatAll/repeatOne/shuffleOn`）。自然播完按模式决定：
  单曲重播 / 随机下一首 / 列表回绕 / 顺序到队尾停；手动上一首/下一首也尊重随机。
  随机用进程内 xorshift（不引 `rand`），并避免连续重复当前曲。
- **音量**：增益放在**音频回调**里（`playback-core` 的 `Shared.volume` 用 f32 位模式存原子，
  不加锁）；播放条音量条点击设定 0..1，与进度条同一套 `RelativeCursorPosition` 换算。
- 实测：连点模式按钮两次 →「列表循环」→「单曲循环」；点音量条约 40% → 填充到 40%。
- 未做：音量持久化（还没进设置存储）、静音快捷键、插件曲目。

### 5.18 全屏播放页（歌词页，已验证）

- 结构：全窗口 overlay（`Screen { now_playing }` 控制显隐），点播放条封面进入、点「返回」退出；
  内容是封面占位、大标题/歌手、大号进度条（与播放条共用 `SeekHit` 的点击换算）、传输按钮、歌词区。
- **不透明底**：新加 `RoleBgOpaque` 角色。视频背景让常规面板半透明，全屏页必须挡住后面的列表，
  否则文字会与列表叠在一起（第一版就是这样，截图里能看到列表透出来）。
- 歌词区只显示 `page.nowPlaying.noLyrics`：**本地 WAV 没有内嵌歌词**，不假装有歌词；
  真歌词要等插件曲目接 `catalog.lyrics`。
- 实测：点封面进入 → 「Gamma 30s」+ 进度条约 23% → 点进度条 70% 处跳到 `0:22 / 0:30` → 点「返回」回到曲库。

## 6. 缺口清单（这些是真实风险，不是待办美化）
| 缺口 | 影响 | 方案 |
|---|---|---|
| **IME / 文本输入** | 文本输入、粘贴、中文查询已通（§5.3）；**拼音组合与候选窗**仍未人工验证 | 人工冒烟：中文输入法打「测试」→ 候选窗跟随光标 → 上屏进输入框 → 回车出结果。不达标就**停在 R2**，不进入 R3 |
| **无障碍** | WebView 有成熟 a11y 树；Bevy 的 accesskit 支持较新，屏幕阅读器覆盖未知 | **已定（最佳长期方案）：a11y 从 R2 起是硬门槛**。`bevy_window` 已带 `bevy_a11y`（accesskit），widget 自带 `AccessibilityNode`；R2 要求「纯键盘可达 + 焦点态可见 + UIA 树可读」，验收不过不进入 R3 |
| **虚拟列表** | Bevy 没有内建虚拟化；1 万首曲目全量建节点会卡 | ✅ 已落地（行池 + 手动滚动，§5.4）；滚动条 / 键盘翻页 / 惯性滚动留到 R2 收尾 |
| **backdrop blur / 半透明磨砂** | 主题里有 `surfaceBlurPx` / `backdropBlur`，Bevy 无内建背景模糊 | 要么用 `bevy_ui_material` 写 shader（成本高、移动端更贵），要么降级为纯色/透明度。**需要产品决策** |
| **视频背景（保留）** | Bevy 没有视频解码；`<video>` 不能复用 | ✅ 解码 + 上屏已验证（§5.6，openh264 解 H.264）；剩余：模糊/压暗、封面兜底、CPU 量化 |
| **发现页（移除）** | Three.js demo 无法迁移 | **已定：移除**。R3 删掉侧栏入口与 `page.discoverDemo` 文案，不移植 3D 场景 |
| **Android** | Tauri 的 Android 链路（SAF 导入、前台服务、通知栏歌词、PlaybackState）是 Kotlin 插件，Bevy 宿主无法复用 | **用户：待定**。R6 前不碰；跟随 = 重写原生桥（第二个平台项目）。`playback-core` 的设计已按「可被 Android 复用」预留 |
| **打包与体积** | Bevy 静态链接，exe 约 40–60 MB；好处是不再依赖 WebView2 运行时 | R6 量一次真实体积再决定是否做成默认 |
| **调试体验** | 没有 DevTools / 元素检查；布局问题只能靠计数与截图 | 靠 `ui_debug` 特性 + 截图流程补；接受 |

## 7. 视图映射（13 个产品视图 + 2 个特殊宿主）

| 视图 | 依赖的核心命令 | Bevy 可行性 | 备注 |
|---|---|---|---|
| 本地音乐 | `library.local.*` | ✅ 已迁移 | 扫描入口属 R5 |
| 最近播放 | `library.history.*` | ✅ 已迁移 | 清空属 R5（危险操作） |
| 收藏 / 歌单集合 | `library.favorites.*` / `playlists.*` | ✅ 收藏已迁移（§5.5）；歌单集合未做 | R3 余项 |
| 排行 / 热门 | `catalog.topLists` / `topList` / `recommend.home` | ⚠️ 需要已启用音源 + 网络；未迁移 | R3 余项 |
| 搜索 | `catalog.search`（流式事件） / `library.local.list{query}` | ⚠️ 本地搜索已通（§5.3）；全音源搜索仍需事件桥 + IME 人工验证 | R3 |
| 下载 | `download.*` | ✅ 列表已迁移（§5.5）；下载/暂停/清理属 R5 | R5 |
| 插件管理 | `plugin.*` | ✅ 列表已迁移（§5.5）；导入/启用/排序属 R5 | R5 |
| 主题市场 | `skin.*` | ✅ | 预设缩略图，R3 |
| 设置 | `system.*` | ✅ 诊断视图已迁移；数据目录迁移/重启应用属 R5 | R5 |
| 播放页 / 歌词 | `catalog.lyrics*` + 播放链路 | ⚠️ | 歌词滚动 + 桌面歌词独立窗口，R4 |
| 发现（Three.js demo） | — | ❌ 移除 | 用户已定：不迁移；R3 删除侧栏入口与相关文案 |
| 宠物窗口 | `pet.*` | ✅ 但**不建议** | 宠物是独立引擎 + 透明置顶窗，Bevy 可以做，但会与桌面宠物的「点击穿透/看向光标」重新对一遍；不阻塞 UI 迁移 |
| 移动端外壳 | — | ❌ | 不在本次范围 |

## 8. 回滚

| 层级 | 回滚动作 | 影响面 |
|---|---|---|
| 整目录 | `rm -rf ui-bevy` + 删本文与 ADR 0011 | 零：根 workspace、React、契约、打包都不引用它 |
| 阶段 | 每阶段一个提交；R6 之前主干不合并 | 零 |
| 若已切默认 | 构建开关回退到 Tauri 入口（R6 会保留开关） | 需保留旧入口一个版本 |

**红线**：R0–R5 期间不允许删 React 侧任何视图或服务层——否则「可回滚」不成立。同一算法只允许一份实现，
迁移时**先搬后删**（与 AGENTS §3.15 一致）。

## 9. 验证

- 本次切片：`cargo run --manifest-path ui-bevy/Cargo.toml` 起窗 + 截图（浅/深各一张）。
- 交付关卡不变：`pnpm typecheck && pnpm smoke`、`pnpm verify` 必须仍全绿（React 侧零改动）。
- 每阶段新增的守卫（建议）：
  1. `check:bevy`：`cargo check -p gently-ui-bevy --offline` 只在有缓存时跑（不进 `verify` 默认关卡）；
  2. 文案/主题守卫复用现有脚本：Bevy 侧不允许出现 `#rrggbb` 字面量与中文（扫 `ui-bevy/src/*.rs`）；
  3. 截图基线：R2 起用固定种子数据 + 固定窗口尺寸出对比图。

## 10. 决策记录

| 议题 | 决定 | 落点 |
|---|---|---|
| 视频背景 | **保留** | [ADR 0012](adr/0012-media-pipeline.md) D2，R3.5 |
| Three.js 发现页 | **移除** | R3 删入口与文案 |
| 播放引擎 | **独立 `playback-core` crate**（不放进 Bevy、不留在 WebView） | [ADR 0012](adr/0012-media-pipeline.md) D1，R4 |
| 无障碍 | **R2 起是硬门槛**：纯键盘可达 + 焦点可见 + UIA 树可读（`bevy_a11y` 随 `bevy_window` 已在） | R2 验收条件 |
| Android | **待定**（R6 前不碰） | §6 缺口表 |

已无待决项；Android 一旦要跟随，单独开一份评估（原生桥工作量≈第二个平台项目）。
