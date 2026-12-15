---
status: active
kind: architecture
last_verified: 2026-12-07
owner: gently
scope: 架构分册：数据源插件与多音源、本机核心契约、Tauri / Electron 宿主边界（§4、§11、§12）
tldr: 多音源靠「聚合展示 + 播放期回退」而不是打满所有源；核心契约只有文档 8 册 + src/api/index.ts 两处，命令永不抛异常。两台宿主（Tauri / Electron）共用同一份核心与前端，差异收在 services/host。
---

# 架构：核心与宿主（§4、§11、§12）

> 本册是[架构总览](ARCHITECTURE.md)的分册；`§N` 指原章节号。

## 4. 数据源插件（音乐源）与多音源

```
plugins/types.ts        MusicSourcePlugin：info + qualities + fetchTopLists / fetchTopList / fetchRecommend /
                        search / resolveUrl(track, quality) → ResolvedSource | null
plugins/registry.ts     注册、启用状态（唯一来源）、音源元数据、按 id 取插件
plugins/builtin/
  source-factory.ts     用内置数据造一个「行为真实」的模拟源（可设不可播比例 / 延迟）
  demo-source-info.ts   内置示例源的**元数据**（无 mock 数据依赖，桌面端唯一会进包的部分）
  mock-source.ts        内置示例源：始终可播，作为自动回退兜底
  alternate-sources.ts  模拟源 B / C（各带不同的不可播比例与延迟，纯本机模拟）
  demo-sources.ts       三个演示源的集合，**只被动态 import**
plugins/index.ts        顶层判定 Tauri 宿主：没有宿主才动态注册演示源（`demoSourcesEnabled`）
```

> **开发/生产数据隔离（R53）**：演示源只属于**浏览器预览**。`plugins/index.ts` 在模块顶层
> 判定 `'__TAURI_INTERNALS__' in window`（与 `window.service.isTauri()` 同一条件，**不 import
> services**，避免 plugins↔services 环），只有没有宿主时才 `import('./builtin/demo-sources')`——
> 桌面端产物里 `src/mock/**` 与那份随包测试音频因此不在主包，也不会被加载。
> 服务层一律「**只有没有核心才退回 mock**」（见下），界面不得用演示数据冒充用户数据。

### 要解决的问题

同一首歌在多个音源下都有条目。如果直接平铺展示：**同一个内容出现多次**；
而如果随便挑一个源播放：**该源的这一首可能播不了**。

### 解决方式：聚合展示 + 播放期回退 + 可选分源

```
              ┌── 聚合（aggregate，默认）
视图数据 ─────┤   groupTracks(所有启用源的结果)
              │     → 一首歌一条（GroupedTrack），多音源进入 candidates
              └── 分源（perSource）
                 只请求选中的音源，返回原始条目
                          ↑
        页面音源筛选 SourceFilter（tabs / drawer，样式在设置里选）
```

```
点击播放 → player.start(track)
  candidates = track.candidates（聚合结果）或 [单候选]
  按「优先音源」排序 → 对每个候选：
    quality = pickQuality(candidate.qualities, 期望音质)
    catalogService.resolveUrl(candidate.track, quality, candidate.source)
      ├── 返回 ResolvedSource → 可播放：写入 audioUrl / activeSource / quality
      └── 返回 null（该源此曲不可播）→ 记入 failedSources，继续下一个候选
  全部失败 → 停表并写 playbackError；只有浏览器预览（没有核心）才保留模拟时钟
```

- **媒体元素报错后再问核心一句**（R135）：`markUnplayable` 判死时调 `catalogService.diagnoseUpstream()`，
  核心用回环代理转发时按字节下的判定（`playback.diagnose` → `audio / notAudio / unknown`）把
  「上游回的是错误页」与「解码失败」分开。判定只解释原因，不参与播放决策。
- 候选 qualities 由**核心按各插件清单**带出（`catalog::merge_tracks` / 详情 / 收藏），
  前端再按该源能力降级；清单只是声明，实际档位仍以 `getMediaSource` 返回为准。
- 手动切换：播放条的音源选择器可指定某个候选源（只试该源），失败的源在列表里标记「不可用」。
- **换源**：榜单 / 收藏 / 历史通常只有一个候选；播放失败后用户点「换源」，
  前端按「歌名 + 歌手」走一次现有 `catalog.search`，把其它源合并进候选再解析。
  这是用户动作，不在失败时自动打满所有源。
- 启用/停用：插件管理页的开关会写入注册表，**注册表才是「哪些源参与聚合与回退」的唯一来源**。

### UI 入口

| 位置 | 作用 |
|---|---|
| 播放条「音源」选择器 | 当前在播音源 + 自动回退提示 + 手动切换（含不可用标记） |
| 播放条「音质」选择器 | 当前在播档位 + 选择优先档位（不支持的档位置灰） |
| 页面音源筛选 `SourceFilter` | 排行榜 / 热门推荐 / 搜索结果：「全部音源」或指定源 |
| 设置 → 音源与音质 | 列表展示方式（聚合 / 分源）、筛选样式（横向标签 / 列表抽屉）、优先音源、优先音质 |



## 11. 本机核心契约（无服务器形态）

产品**不提供任何服务器**（见 `docs/adr/0003-no-server-local-core.md`）：无账号、无市场后端、
无遥测、无 web 端。因此不存在 HTTP 边界——能力一律由 **Rust 本机核心**通过 Tauri IPC 暴露：

```
React（UI / store / services）
   │  invoke(command) / listen(event)      ← 无 HTTP、无端口、无 CORS、无 JWT
Rust 本机核心（**已实现**：契约里的 81 条命令 / 9 类事件，`cargo test -p gently-core` 覆盖插件 / 存储 / 播放 / 备份）
   ├─ 插件宿主（内嵌 QuickJS + 权限白名单）与订阅索引缓存
   ├─ 曲库聚合（流式搜索、跨源去重、候选排序、播放回退）与缓存
   ├─ 本地曲库（symphonia 读标签/时长/内嵌封面）+ 封面缓存 + FTS5 检索
   ├─ 回环媒体代理（仅回环、一次性 token、Range 与请求头注入、SSRF 防护；另服务 `/cover/<name>`）
   ├─ 本机库 / 播放史 / 收藏 / 歌单（SQLite + FTS5）
   ├─ 推荐（画像打分，**零出网**）
   ├─ 下载管理（本地文件系统）
   ├─ 皮肤仓库（惰性 JSON 文档 + 令牌白名单校验）
   └─ 第三方凭据（OS keyring，按插件隔离）
```

契约两处，且只有两处：

1. `docs/contracts/local-core-api.md`——规范正文：81 条命令 + 9 类事件、错误码表、
   多音源策略、插件与皮肤模型、本机存储布局、权限边界与资源模型；
2. `src/api/index.ts`——上述契约的前端类型（只有类型，无实现）。

三条硬规则：

1. **命令永不抛异常**：Rust 侧返回信封 `{ok, data|error, traceId}`（不是 `Result`），
   只有 IPC 反序列化失败/panic 才 reject，由前端薄封装转成 `common.internal`；
2. **UI/store 不得直接 `invoke`**：一律经 `src/services/**` 封装（与第 4 条数据门面同源），
   接入时只改这一层；
3. **社区资源按外部输入处理**：插件安装走 `plugin.preview` → 用户确认 → `plugin.import`；
   不执行安装脚本；插件 JS 只在 QuickJS 沙箱内运行，网络限于清单 `hosts`；
   第三方凭据只进 OS keyring，日志与 SQLite 不出现明文。

**事件名的传输约束**：Tauri 只接受字母数字与 `-` `/` `:` `_`，所以事件名一律冒号分段
（`catalog:search:done`），且契约名 = 前端常量（`CORE_EVENTS`）。带点号的名字 `emit` 会静默丢弃
（G02）；现在 Rust 单测、契约守卫与冒烟三层都拦这件事。

**按源路由（核心源 vs 内置演示源）**：桌面上核心里是真正的插件源（`plugin.list` 是权威，
只能由 `catalog.*` 命令执行）；**内置演示源只活在浏览器预览里**（`src/plugins/builtin`，
核心完全不认识，桌面端连注册都不会发生，见上）。`src/services/core.sources.ts` 缓存核心的插件清单
（`rememberCoreSources` + TTL 5s 的 `ensureCoreSources`），`catalogService` 按**源**路由：
核心认识的源走核心；浏览器预览里核心不认识的演示源走本地实现；核心回 `common.not_found` 只当
「核心不认识这个源」（路由表过期/插件刚卸载），退回本地实现而不是报故障
（`searchAll` 的本地那一路额外要求 `demoSourcesEnabled && !coreAvailable()`）。
判定错一次就会出现「界面把正常状态显示成故障」或「用户选了 A 源却拿到演示数据」。

**mock 数据的边界**：mock 只在**没有核心**（浏览器预览）时出现（`libraryService` / `catalogService` /
`recommendService` 按 `coreAvailable()` 分流——插件列表、推荐、专辑/歌单详情、聚合搜索都适用）。
核心可用却读失败时，门面返回空并如实报错，**绝不退回 mock**——
否则用户看到的是示例数据冒充自己的收藏、歌单、本地曲库、下载与推荐，比空列表糟糕得多。
**「一个源都没装」是正常状态，不是故障**：`catalogService.defaultSourceId()` 返回 `null`
（不抛异常）、`getActiveMusicSource()` 返回 `undefined`，界面渲染诚实的空态
（搜索页说「还没有安装任何音源」，设置页说「还没有安装任何插件」），
而不是把 `null` 当异常抛在渲染期（应用没有错误边界，那会整页白屏）。
写入是乐观更新 + 落库，下一次 `load()` 以核心为准。

**桌面端分支怎么测**：冒烟跑在 Node（没有 Tauri），因此 `pnpm smoke` 里用 `withFakeCore()`
临时替换 `window.__TAURI_INTERNALS__`——`invoke`（两种调用形态）、`transformCallback` / `runCallback`
（语义照抄 tauri 的 `scripts/core.js`）与 `plugin:event|listen`，并按 Tauri 的字符集校验事件名。
假宿主因此能**真的推事件**（`host.emit(event, payload)`），下载进度、扫描进度、流式搜索的
partial/done 都在冒烟射程内；订阅过的名字会被断言必须来自 `CORE_EVENTS`。

**插件 ABI**：主形态是**单文件 `.js` + 文件头注释元数据**（前 60 行解析 `@name`/`@id`/`@version`/
`@hosts`/`@credentials` 等），目录包（`plugin.json` + `entry`）降为需要多文件/资源时的高级形态；
ABI 为 9 个顶层函数——`search` / `getMediaSource` 必选，`getTrackInfo` / `getAlbumInfo` /
`getPlaylistInfo` / `getLyric` / `getTopLists` / `getTopList` / `getRecommend` 可选。
**能力探测**：函数不存在即对应命令返回 `common.not_implemented`（UI 隐藏入口），不视为错误。
前端 `src/plugins/**` 只是浏览器 mock 兜底的最小接口，**不是 ABI**。

**订阅分发**：订阅 = 一个 `repository.json`（与 Legado 社区书源仓库规范同构：`name`/`version`/
`updatedAt`/`url` + `sources[]`，字段只增不改），命令 `plugin.subscriptions.list/add/remove/refresh`
+ `plugin.catalog.list`，`ImportSource{kind:'catalog'}` 实现一键安装——**分发不依赖我方服务器**。
R139 起同一入口也接受 MusicFree 风格的 `{desc,plugins:[{name,url,version}]}`（核心归一化成
`sources[]`，fileName 从 URL 派生；列表没有 hosts/sha256，安装后走兼容模式 TOFU 收敛）。
安装仍需 `plugin.preview`：一键安装 + 一个权限摘要确认框（沙箱与同意流程的摩擦不能大到让社区绕开）。

**媒体传输**：必须由核心提供**本地流代理**，因为 WebView 的 `<audio>` 无法设置 `Referer` /
`User-Agent` / `Cookie`（真实音源大量需要），且拖动进度需要 `Range`，本地文件也读不到任意路径。
代理**仅绑定回环地址**、地址带**一次性 token**、转发 `Range`/`206` 并注入源声明的请求头；
`playback.resolve` 的 `streamUrl` 指向代理，`originUrl`/`headers` 只用于排障；对指向内网/回环/
链路本地地址的媒体地址返回 `media.blocked_address`（SSRF 防护）。本地文件播放走这条通道，
替换前端现有的 Blob / `audio/mp4` hack。

相对 HTTP 形态**删掉**的东西：鉴权/JWT、限流、CORS、幂等键、游标分页的跨请求语义、
OpenAPI-over-HTTP 代码生成、Postgres/Redis/BullMQ/Docker。**新增**的必需能力：
本地曲库扫描（含音频元数据探测）、插件导入与同意流程、凭据管理、本机诊断
（`system.status` / 打开日志目录——无遥测意味着问题只能靠本地日志定位）。

未来单一来源：Rust 核心落地后用 `specta`/`tauri-specta` 从 Rust 结构体生成 `src/api` 的类型，
该文件退化为生成产物（M1 出现第一批真实 DTO 时接入）。在此之前它是权威定义。

**命令入口只有一个**：Tauri 的命令名来自 Rust 函数名，无法表达 `plugin.import` 这种点号名字，
而契约名是跨语言 ABI，因此只注册 `core_invoke`（参数 `{command, params}`），
由 `core/src/commands.rs` 按契约名 `match` 路由。已登记未实现 → `common.not_implemented`；
名字未登记 → `common.not_found`（后者是 bug，测试会遍历契约清单确保不出现）。
命令名清单的权威在 `core/src/contract/commands.rs`，由 `pnpm check:contract`
（`scripts/check-commands.mjs`）与文档比对：命令、事件、错误码三处任一漏改都会失败，
其中**事件是四处比对**（[契约事件表](contracts/envelope-errors-events.md) ↔ `core/src/events.rs` 的 `events::ALL` ↔
`src/api/index.ts` 的 `CoreEventMap` ↔ `src/services/core.events.ts` 的 `CORE_EVENTS`）
并额外校验事件名落在 Tauri 接受的字符集内。

**契约之外还有一道「界面可达性」守卫**（`scripts/check-reachability.mjs`）：契约守卫只能证明
「每条命令都有前端封装」，证明不了「用户点得到」——R28 的 `library.local.scan` 就是全链路齐全、
界面却没有入口。这条守卫静态解析三层（`views/components` → `store actions` → `services` → 命令），
把可达性算到不动点，报出「有实现、有封装，但界面走不到」的能力；**store 不算根**
（切片里写了调用只说明 store 有这个能力，没有视图用那个 action 就等于摸不到）。
白名单 `DELIBERATE` 只放产品取舍并写理由，每次运行都会打印，接了界面会提示移除。


## 12. 宿主边界（Tauri / Electron）

- **两个桌面宿主共用同一份渲染层**：`services/host/**` 把命令（`invokeHostEntry`）、
  事件（`listenHostEvent` / `emitHostEvent`）与窗口能力（`HostWindow`）收敛成一组抽象；
  `isHost()` 是「有任一桌面宿主」的唯一判据。`src-tauri` 与 `src-electron` 都只是薄适配层，
  业务逻辑仍然只在 `core` / `pet-core`（单一实现，不因宿主复制）。
- `services/window.service.ts` 封装最小化 / 最大化 / 关闭 / 置顶 / 小窗；
  浏览器环境为安全空操作，Tauri 分支只在 `services/host/window.ts` 里动态
  `import('@tauri-apps/api/window')`。
- **Electron 宿主（`src-electron`）**：
  - 核心走 sidecar：`daemon` crate（`gently-core-daemon`）把同一份 `gently_core::dispatch` /
    `pet_core::dispatch` 以 JSON-Lines over stdio 暴露（**stdout 只走协议**，日志走 stderr）；
    主进程按行收发，`{type:'event'}` 行广播到全部窗口——与 Tauri `emit` 同义。核心是同步的
    SQLite / QuickJS，必须独立进程，不能塞进主进程事件循环。
  - 窗口：开发态四窗口（main / desktop-lyrics / pet / pet-panel）；生产只创建前两个，`includePetWindows` 按开发会话开关；
    坐标全程 DIP（适配层 `scaleFactor()` 固定回报 1，前端「CSS × scaleFactor」换算成为恒等）。
  - 生产形态走自定义标准协议 `gently://app/`（映射 `dist/`，深链接回退 index.html）——
    与 Tauri 的 `tauri://localhost` 同义；开发形态用 Vite（1420）+ `?window=<label>` 路由辅助窗口。
  - 宠物宿主能力：`src-electron/pet-watch.ts` 对应 `src-tauri/src/pet_watch.rs`（60ms 轮询、
    16 向看向、热区点击穿透、走动门控读 `pet.tick` 的 motion），不新增契约。
  - 入口：`pnpm electron:dev`（daemon + Vite + esbuild watch）/ `pnpm electron:start`（打包后的 `dist/`）。
- 后续本地文件、下载落盘、插件运行时等能力同样从 `services/` 进入，视图不直接调用宿主 API。
- **数据目录（R87 / R149）**：根目录由 `core/src/paths.rs::resolve_data_paths` 裁决，
  优先级 `GENTLY_DATA_DIR` 环境变量 > 迁移指针文件 > 安装根标记 `gently-root.json`
  （`<root>/data`）> 便携版（exe 同目录有 `portable.txt` → `<exe>/data`）> 系统默认
  （`app_data_dir`）。发行版首次启动时若 exe 目录可写、默认位置还没有数据库，宿主会写
  `gently-root.json` 把 **exe 所在目录记为安装根**——用户在安装器里选的目录就是 root。
  `src-tauri/src/lib.rs` 只负责把「默认目录 / exe 目录 / 环境变量」三样喂给它。迁移走
  `system.dataDir.move`：拷贝（跳过 cache/logs/SQLite 旁挂文件）→ 数据库副本
  `PRAGMA quick_check` 自检 → 写指针 → **下次启动生效**；旧目录不删。重启由宿主命令
  `app_restart`（`AppHandle::request_restart`）发起，核心不认识「进程」。
- **用户数据备份（R149）**：`backup.export{dir, ui?}` / `backup.import{path}`。导出只打包
  `gently.db`（先 checkpoint WAL）、`pet/pet.db`、`plugins/`、`skins/`、`subscriptions/`、
  `ui.json` 与 `manifest.json`，**不含凭据、缓存、日志与下载媒体**；恢复解压到新目录并通过
  `data-location.json` 切换指针，重启生效，当前数据不被覆盖。契约见 §2 backup（2）。
- **播放通知 / 前台服务（R112–R117，仅 Android）**：链路是
  `services/playbackBanner.service.ts` → 宿主命令 `playback_banner`
  （`active, title, artist, playing, line, position, duration`，`src-tauri/src/lib.rs`）
  → `src-tauri/src/playback.rs` 用一个 Tauri 插件把调用转发给 Kotlin
  （`run_mobile_plugin("update", …)` → `gen/android/.../PlaybackPlugin.kt` → `PlaybackService.kt`）。
  为什么要过宿主这一层：Tauri 的移动端桥只有「Rust → Kotlin」一个方向，而「开始播放」是前端的用户动作；
  播放状态仍以 store 为唯一权威，Kotlin 只负责「保持前台服务 + 显示通知」，不读位置、不计时。
  - `active` = **有没有当前曲目**（决定前台服务起不起），`playing` = **在不在播**（只决定图标与
    `PlaybackState`）——两个值混用会让「一暂停就把 MediaSession 一起关了」（GOTCHAS §60）。
  - 往返：服务用 framework `MediaSession` + `Notification.MediaStyle` 显示三个按钮，用户按下的动作
    （`toggle/next/prev`）**只回传不回放**——`MediaActionBridge` 用 `evaluateJavascript` 调页面里的
    `window.__gentlyMediaAction`，真正改 store 的永远是页面（`installMediaActionHandler`）。
  - 通知栏歌词（R116）同理只是展示：当前行由页面算（`utils/lyrics.ts::currentLyricLine`），
    作为 `line` 参数下来写成通知的第二行与 `MediaMetadata` 的 `DISPLAY_SUBTITLE`；
    前端去重键 `playbackBannerKey()` 把 `line` 算进去，所以**只有换行才推一次** IPC。
  - 进度（R117）也是显示值：`positionMs` / `durationMs` 来自页面快照，服务写进
    `PlaybackState.setState(state, position, speed)`（播放中速度 1× 由系统自己推算，暂停时必须 0）
    与 `METADATA_KEY_DURATION`。前端只订阅 `seekSeq`（位置**跳变**计数）而不订阅 `elapsed`，
    所以正常播放**不需要**每秒推 IPC；`ACTION_SEEK_TO` 刻意没声明（`onSeekTo` 回页面还没接）。
  - 非 Android 平台该插件是空插件、命令是空操作，前端不必分平台。
    原生代码住在 `src-tauri/gen/android/`（这是 Tauri 生成的工程，但**自定义原生代码就放在这里**）。
- **从手机导入音频（R114 / R118，仅 Android）**：`services/import.service.ts` → 宿主命令 `import_audio`
  → `src-tauri/src/importer.rs`（`run_mobile_plugin_async("pickAudio")`）→ Kotlin `ImportPlugin`
  走 SAF `ACTION_OPEN_DOCUMENT` 多选，在后台线程把用户选中的音频**拷进 `<filesDir>/music`**
  （同名不覆盖），返回目录；前端再拿这个目录调核心的 `library.local.scan` 入库。
  好处是零存储权限、不需要读别人的目录；代价是「拷一份」（占双份空间，后续可加清理入口）。
  选择器**不按音频类型过滤**（`*/*` + `audio/*`/`octet-stream`）：系统 MIME 库不认 `.m4s` 这类封装，
  只过滤音频等于把它们灰掉；改由 Kotlin 按扩展名筛，名单与核心的 `AUDIO_EXTENSIONS` 一一对应，
  跳过的数量如实回报（`skipped`）。桌面端该命令如实回错——那边直接填目录扫描。
  副本的**清理**（R119）也过宿主：`imported_dir` 给出 `<filesDir>/music`，前端按路径前缀挑出副本
  （`utils/importNote.ts::importedTracksOf`，拿不到目录就一条都不删），逐条调核心的
  `library.local.remove{deleteFile:true}`——删文件这件事仍然由核心做（它才有「只删音频扩展名」的守卫）。

