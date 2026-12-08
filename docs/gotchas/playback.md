---
area: playback
title: 播放
when: 无声 / 进度 / 恢复
keywords: 没声音, play() 卡住, 302
last_verified: 2026-11-14
status: active
owner: gently
scope: playback 领域踩坑（现象/根因/规避/验证）
tldr: 该领域踩坑条目；按触发词检索，勿整册顺读。
---

# 播放 GOTCHAS

<!-- toc:start -->
> 本目录由 `node scripts/docs-index.mjs` 生成，勿手改。

| ID | 结论 | 触发词 |
|---|---|---|
| [G04](#g04) | 播放失败不能只置 `playable:false` | 没声音, 进度在走, playable:false, playbackError |
| [G05](#g05) | 网易云 `803` 可能只回游客令牌 | 803, MUSIC_U, MUSIC_A_T, 游客令牌 |
| [G06](#g06) | 二维码确认窗口只有约 2 秒 | 二维码, 扫码, 803, catalog.loginWeb |
| [G07](#g07) | 媒体代理不跟随 302 会被 WebView 当混合内容拦掉 | 302, 混合内容, 媒体代理, 没声音 |
| [G10](#g10) | `track.id` 已经带源前缀，别再拼一次 | track.id, 双前缀, 歌词丢失, rawTrackIdOf |
| [G11](#g11) | 本地扫描：`.m4s`、路径归一化、ID3 链式元数据 | 扫描为0, m4s, 路径归一化, ID3 |
| [G15](#g15) | 候选 `qualities` 不能写死成 standard | qualities, preferredQuality, 无法播放, pickQuality |
| [G20](#g20) | 插件导入后「要重启才生效」 | 重启才生效, plugin.reload, 已导入, 插件列表 |
| [G22](#g22) | 休眠回来放不了：媒体元素状态 + 流地址 TTL | 休眠, 没声音, 30分钟, TTL |
| [G56](#g56) | 「播不出声」先看代理回了什么：上游常用 HTTP 200 + HTML 错误页冒充媒体 | 播不出声, DEMUXER_ERROR_COULD_NOT_OPEN, text/html, 200 |
| [G57](#g57) | 安卓上 `play()` 可能既不成功也不报错：谁 await 它谁永久卡住 | 熄屏播放, play() 卡住, 2.8分钟, 进度不动 |
| [G59](#g59) | 手机上的 store 会被整页重载清空：播放状态必须落盘 | 空播放条, 整页重载, localStorage, last-playback |
| [G60](#g60) | 前台服务的 active 不等于 playing：一暂停就把通知和 MediaSession 一起关了 | 耳机键, 通知消失, stopService, MediaSession |
| [G61](#g61) | 通知栏歌词：只在页面算一行，别把时间轴搬进原生 | 通知栏歌词, DISPLAY_SUBTITLE, metadata size=3, dumpsys |
| [G62](#g62) | 给通知/锁屏喂进度：时长是异步到的、位置跳变要算跳变 | position=-1, METADATA_KEY_DURATION, 进度条, seekSeq |
| [G94](#g94) | 「LX 源」没有 search：别把它当可搜索音源 | LX, 洛雪, 自定义源, 兼容模式 |
| [G97](#g97) | 当前曲目解析失败时，上一首的 `<audio>` 还在响：进度和 UI 一起错位 | 本地音乐无法播放, 音频不同步, 最近播放重复, 进度条还在走 |
<!-- toc:end -->

<!-- entries:start -->
<a id="g04"></a>
## G04 播放失败不能只置 `playable:false`

<!-- gotcha
area: playback
triggers: 没声音, 进度在走, playable:false, playbackError, 无法播放, 重试, noSource, playbackFailure.ts
platform: all
source: R71
last_verified: 2026-11-14
-->

- 现象：播放条显示在播、进度在走，但完全没声音，也没有任何提示。
- 根因：解析失败/媒体报错只把 `playable` 置 false，`playing` 仍 true，回退时钟继续推进。
- 规避：失败即停表，写入 `playbackError`（`noSource` / `media` + 已试源）；播放条与迷你播放器共用 `utils/playbackFailure.ts` 显示原因与重试入口。
- 验证：store 的失败 / 重试 / 换源断言；`player-bar: 播放失败时显示「无法播放」与「重试」`，迷你播放器同源。
- check: script:pnpm smoke（播放失败必须停旧音频）

<a id="g05"></a>
## G05 网易云 `803` 可能只回游客令牌

<!-- gotcha
area: playback
triggers: 803, MUSIC_U, MUSIC_A_T, 游客令牌, 收藏为空, 已配置, 8821, 扫码登录
platform: desktop
source: R81/R82
last_verified: 2026-11-14
-->

- 现象：登录显示成功、「已配置」，但收藏/用户信息永远空。
- 根因：`interface.music.163.com` + `type=3` 的 803 只下发 `MUSIC_A_T`（25 个），没有 `MUSIC_U`；游客令牌不是登录态。
- 规避：只认 `MUSIC_U`；只拿到游客令牌就抛错不写凭据；8821 先按「已扫码」、约 12 秒后才判过期。
- 验证：离线夹具区分「803 带 `MUSIC_U`」与「只有 `MUSIC_A_T`」，前者才写凭据；真实账号需用户自己登录，代码里不预置凭据。
- check: none:目前无自动化检查 2026-12-08

<a id="g06"></a>
## G06 二维码确认窗口只有约 2 秒

<!-- gotcha
area: playback
triggers: 二维码, 扫码, 803, catalog.loginWeb, Cookie, 登录窗口, 2秒
platform: desktop
source: R81/R83
last_verified: 2026-11-14
-->

- 现象：扫码成功但轮询来不及拿到 803。
- 根因：服务端二维码确认窗口约 2 秒，人工操作很难抢在轮询周期内。
- 规避：二维码只作尽力而为入口；主路径是「打开登录页窗口 + 自动读 webview 会话」（`catalog.loginWeb`），不模仿第三方登录接口、不绕过风控。
- 验证：本机回环探针可在 700ms 内读到 Cookie；真实站点登录需用户手动完成一次。
- check: none:需真机或人工复现 2026-12-08

<a id="g07"></a>
## G07 媒体代理不跟随 302 会被 WebView 当混合内容拦掉

<!-- gotcha
area: playback
triggers: 302, 混合内容, 媒体代理, 没声音, redirects, Range, tauri://, CDN
platform: tauri
source: R82
last_verified: 2026-11-14
-->

- 现象：播放条在走、没有声音；日志显示上游 302。
- 根因：代理 `redirects(0)` 把 302 原样交给 `tauri://` 页面，页面跟随到 `http CDN` 属混合内容。
- 规避：代理自己跟随（≤3 跳）并转发 Range；只服务回环 token + 白名单目录。
- 验证：起两台本地 HTTP 服务的 302 回归测试；真实源收藏曲目从卡 0:00 变为正常播放。
- check: none:目前无自动化检查 2026-12-08

<a id="g10"></a>
## G10 `track.id` 已经带源前缀，别再拼一次

<!-- gotcha
area: playback
triggers: track.id, 双前缀, 歌词丢失, rawTrackIdOf, lyricsSyncCache, source:rawId, 手动歌词
platform: all
source: R68
last_verified: 2026-11-14
-->

- 现象：手动挑过歌词后，重播取不到那份词，静默退回源歌词。
- 根因：核心给的 `track.id` 已是 `source:rawId`，再拼 `lyrics:<source>:<id>` 就成双前缀。
- 规避：统一走 `utils/lyricsSyncCache.ts` 的 `rawTrackIdOf` / `appliedLyricsRef`；取词引用只拼一次。
- 验证：冒烟的歌词来路 / 完整引用断言；打包版切歌再回仍保留手动来路。
- check: none:需真机或人工复现 2026-12-08

<a id="g11"></a>
## G11 本地扫描：`.m4s`、路径归一化、ID3 链式元数据

<!-- gotcha
area: playback
triggers: 扫描为0, m4s, 路径归一化, ID3, 封面, symphonia, 重复分隔符, ignored
platform: all
source: R37/R53
last_verified: 2026-11-14
-->

- 现象：目录有文件却扫描为 0；同一文件收成两行；mp3 标签/封面读不到。
- 根因：白名单漏 `.m4s`；Windows 路径分隔符与重复分隔符未归一化；symphonia 的 ID3v2 在链式元数据里。
- 规避：补 `m4s/m4b/m4r` + `ignored` 统计；路径归一化只留一份实现；mp3 同时读链式元数据。
- 验证：扫描夹具（mp3/flac/无封面/m4s/重复分隔符）+ 1000 文件性能测试。
- check: none:目前无自动化检查 2026-12-08

<a id="g15"></a>
## G15 候选 `qualities` 不能写死成 standard

<!-- gotcha
area: playback
triggers: qualities, preferredQuality, 无法播放, pickQuality, merge_tracks, PluginHost, 音质降级, standard
platform: all
source: R86
last_verified: 2026-11-14
-->

- 现象：清单声明 `@qualities high,standard`，播放/下载却始终按 standard 问插件；只实现 standard 的插件在默认 `preferredQuality=high` 时返回 null，整首歌显示「无法播放」。
- 根因：核心 `merge_tracks` / `catalog_detail` / 收藏快照曾把 `qualities` 固定成 `["standard"]`；前端又直接用全局 preferredQuality，没有按源降级。
- 规避：候选 qualities 必须来自插件清单（`PluginHost::qualities`），前端用 `pickQuality(candidate.qualities, preferredQuality)` 取该源实际支持的档位；清单只代表声明能力，单曲能否拿到以 `getMediaSource` / `ResolvedMedia.quality` 为准。
- 验证：核心 merge 测试断言候选保留 `["high","standard"]`；冒烟断言 `pickQuality(['standard'], 'high') === 'standard'`。
- check: none:目前无自动化检查 2026-12-08

<a id="g20"></a>
## G20 插件导入后「要重启才生效」

<!-- gotcha
area: playback
triggers: 重启才生效, plugin.reload, 已导入, 插件列表, invalidateCoreSources, PluginActions, loaded 守卫, plugin.list
platform: all
source: R87
last_verified: 2026-11-14
-->

- 现象：导入插件成功，但插件页表格、音源筛选、播放条音源选择器都还是旧清单；搜索结果像是没装这个源。
- 根因：`PluginActions.load()` 有 `loaded` 守卫（启动时读过一次就再也不读）；导入面板又自己 `plugin.list` 了一份「已导入」，装完只刷新它自己那份；`core.sources` 的按源路由缓存也还认为这个 id「不属于核心」。
- 规避：任何改变插件集合的动作（导入 / 订阅安装 / 启停 / 卸载 / 改优先级）之后必须调 `plugin.reload()`（强制重读 + `invalidateCoreSources()`）；列表只留 store 那一份，视图不要各自 `plugin.list`。
- 验证：`smoke` 的 `fake: plugin.reload() 立刻读到新导入的插件（不需要重启）`。
- check: none:目前无自动化检查 2026-12-08

<a id="g22"></a>
## G22 休眠回来放不了：媒体元素状态 + 流地址 TTL

<!-- gotcha
area: playback
triggers: 休眠, 没声音, 30分钟, TTL, recoverPlayback, audioEngine, 播放中, pageshow
platform: desktop
source: R87
last_verified: 2026-11-14
-->

- 现象：电脑睡一觉回来，界面还显示「播放中」但没有声音；点播放/暂停没用，只能重播。
- 根因：① 系统掐断媒体元素（`paused` 变 true 或元素进 error 态），`audioUrl` 没变 → 没有 effect 重跑；② 回环流代理 token 只有 **30 分钟** TTL、上游直链更短，旧地址必然失效；③ `audioEngine.load()` 对同地址直接 return，error 态永远修不回来。
- 规避：`audioEngine.load()` 在 `error` 存在时不跳过；`resume()`/`reload()`/`hadError()` + 在 focus / visibilitychange / pageshow / 5s 心跳上做恢复；恢复失败且是错误态 → `recoverPlayback()`（重新解析、**保留进度**）；媒体报错时另给同一批源**一次**自动重解析机会（按 `playId` 限次）。
- 验证：`smoke` 的 `store: 休眠回来媒体报错会先自动重新解析并接着播（进度不丢）` 与 `自动重解析也只给一次` 两条。
- check: none:目前无自动化检查 2026-12-08

<a id="g56"></a>
## G56 「播不出声」先看代理回了什么：上游常用 HTTP 200 + HTML 错误页冒充媒体

<!-- gotcha
area: playback
triggers: 播不出声, DEMUXER_ERROR_COULD_NOT_OPEN, text/html, 200, MEDIA_ELEMENT_ERROR, 错误页, notAudio, playback.diagnose
platform: android
source: R110
last_verified: 2026-11-14
-->

- 现象：真机点播放后播放条出现、进度在走但没声音；logcat 是 `DEMUXER_ERROR_COULD_NOT_OPEN: FFmpegDemuxer: open context failed` + `MEDIA_ELEMENT_ERROR: Network error`，按「解码 / Content-Type 问题」查多久都没用。
- 根因：上游 CDN 用 **HTTP 200 + 网页「找不到」页**（约 10 万字节）回应早已失效的媒体地址，代理日志是 `媒体响应 status=200 content_type="text/html;charset=utf8" sniffed="(unknown)"`；媒体元素只给 `MediaError.code = 4`，拿不到服务端原因，判断必须在核心做。
- 规避：代理嗅探首字节决定 `Content-Type`（fMP4 / ID3 / fLaC / OggS / RIFF-WAVE / ADTS / webm），认不出就记 WARN「上游返回的不是可识别的音频（多半是错误页 / 需要登录 / 需要请求头）」；R135 起 `playback.diagnose{ref}` 给 `verdict: audio / notAudio / unknown`，`notAudio` 的文案是「音源返回的不是音频（可能是错误页 / 需要登录 / 链接已失效）」。三条边界：只看字节（上游 `Content-Type` 不算数）；认不出的二进制与非 2xx 不下结论；新的 `playback.resolve` 会清掉旧判定。
- 验证：取证口径与源无关——`adb push` 一段音频进应用私有目录（`run-as com.gently cp music/`），在「本地音乐 → 扫描本地目录」里扫它，点播放后看 `媒体响应（本地文件） status=206`，再用 `scripts/android-cdp.mjs eval` 读 `[role=slider]` 的 `aria-valuenow/aria-valuemax`（实测 38/271 → 44/271 说明真的在播）。
- check: test:core/tests/e2e_chain.rs（代理返回 HTML 时如实报错）

<a id="g57"></a>
## G57 安卓上 `play()` 可能既不成功也不报错：谁 await 它谁永久卡住

<!-- gotcha
area: playback
triggers: 熄屏播放, play() 卡住, 2.8分钟, 进度不动, tryPlay, markInterrupted, Promise, 卡死
platform: android
source: R111
last_verified: 2026-11-14
-->

- 现象：手机熄屏放歌约 2.8 分钟后声音停了；解锁回前台界面一直显示「播放中」但进度不动，点什么都不动（只能杀进程重来），而 `pidof` 一直在、`ActivityRecord` 也还在栈顶。
- 根因：媒体管道被系统掐掉后，`HTMLMediaElement.play()` 返回的 Promise **既不 resolve 也不 reject**；旧恢复逻辑 `await el.play()` 永远不往下走，看门狗拿不到结论，于是没有重载、没有换源、没有停表。
- 规避：任何 `play()` 都要带超时（`audio.service.ts` 的 `tryPlay()`，3 秒，三种结局 `ok / rejected / timeout`）；超时不能当「这个源坏了」（会白换一轮源），应先重载一次 → 仍不行让 store 重新解析 → 还不行 `markInterrupted` 如实停表（文案「播放被系统中断（点播放继续）」，点播放走 `retryPlayback`）。
- 验证：判断「是不是真的在播」别信界面，用 `node scripts/android-cdp.mjs eval` 读 `[role=slider]` 的 `aria-valuenow`，连着两次一样就是没在播；恢复后应给出「播放被系统中断（点播放继续）」而不是永久「播放中」。
- check: none:需真机 WebView 复现，人工验收 2026-12-07

<a id="g59"></a>
## G59 手机上的 store 会被整页重载清空：播放状态必须落盘

<!-- gotcha
area: playback
triggers: 空播放条, 整页重载, localStorage, last-playback, 从0开始, recoverPlayback, seek, WebView 回收
platform: android
source: R113
last_verified: 2026-11-14
-->

- 现象：安卓回收 WebView 渲染进程后页面重新加载，内存里的 store 全部归零，用户切回来看到**空播放条**（`pidof` 没变，别以为是进程死了）。
- 根因：上次在放什么、放到哪只存在内存 store 里，页面一重载就丢。
- 规避：`utils/lastPlayback.ts` 把「上次在放什么 + 放到哪」写进 `localStorage`（`gently:last-playback`），启动时恢复成**暂停态**（自动出声违反自动播放策略）；恢复出来的状态没有 `audioUrl`，所以 `toggle()` 必须区分「有地址的暂停」与「没地址的暂停」，后者先 `recoverPlayback()`（重新解析、保留进度）；写盘要节流（`setProgress` 里每 10 秒落一次，换歌 / 暂停用 `force`，`stop()` 清掉）；恢复时用 `candidatesOf(track)` 补一条候选，`seek()` 走 `ensure()` 把定位挂到 `loadedmetadata`（否则恢复后点播放从 0 开始）。不要持久化队列（可能上千条、来源随时变）。
- 验证：真机复测 `150/271` → 冷启动 `restored=150` → 点播放 `156/271`（接着放，不是从 0 开始）。
- check: none:需真机或人工复现 2026-12-08

<a id="g60"></a>
## G60 前台服务的 active 不等于 playing：一暂停就把通知和 MediaSession 一起关了

<!-- gotcha
area: playback
triggers: 耳机键, 通知消失, stopService, MediaSession, active, playing, dumpsys media_session, 媒体键
platform: android
source: R115
last_verified: 2026-11-14
-->

- 现象：通知栏的 ⏸ 按下去能暂停，但之后再按 ⏯ / 耳机键就没反应了——通知消失，`dumpsys media_session` 里也没有我们的会话了。
- 根因：前端把两个概念当成一个值传下去（`syncPlaybackBanner(playing, …)`），于是暂停 = `active=false` → Kotlin `stopService()` → 前台服务退出 → `MediaSession.release()`。
- 规避：**`active` = 有没有当前曲目**（决定服务起不起），**`playing` = 在不在播**（只决定按钮图标与 `PlaybackState`），暂停时服务必须留着；传输动作由原生 `evaluateJavascript("window.__gentlyMediaAction('toggle')")` 回到页面的 `toggle/next/prev`（原生不拥有播放状态，别走 Tauri 插件事件那条单向管道）；MediaSession 用 framework 的 `android.media.session`（API 21+）+ `Notification.MediaStyle`，不引 `androidx.media`。
- 验证：`adb shell input keyevent 127`（暂停）/`126`（播放）/`87`（下一首）/`88`（上一首），暂停后 `dumpsys media_session` 仍要有 `Media button session is com.xun.gently/gently-playback` 且 `state=PlaybackState {state=2 …}`（2=PAUSED，3=PLAYING），再读页面 `[role=slider]` 的 `aria-valuenow` 对照。
- check: none:需真机或人工复现 2026-12-08

<a id="g61"></a>
## G61 通知栏歌词：只在页面算一行，别把时间轴搬进原生

<!-- gotcha
area: playback
triggers: 通知栏歌词, DISPLAY_SUBTITLE, metadata size=3, dumpsys, screencap, playbackBannerKey, 锁屏, 去重键
platform: android
source: R116
last_verified: 2026-11-14
-->

- 现象：通知栏看不到歌词行，或拿 `dumpsys media_session` 的第三项去判断「字幕没生效」，怎么查都不对。
- 根因：歌词行由页面算（`currentLyricLine(lines, elapsed)`，没命中就空串），一行文字作为 `playback_banner` 的第 5 个参数下去，Kotlin 侧只做 `setContentText(if (line.isNotBlank()) line else artist)` + `MediaMetadata` 的 `METADATA_KEY_DISPLAY_SUBTITLE`；原生一旦存时间轴，「播到哪」就有两处真相。
- 规避：推送频率靠去重键管，`playbackBannerKey()` 把 `line` 也算进去，所以只有**换行**才推一次；播放进度那种每 250ms 的更新绝不能直接打到原生（跨进程 IPC + 重建通知，发热且闪）。
- 验证：判据是通知面板实体截图（系统界面必须 `adb exec-out screencap -p > x.png`，`node scripts/android-cdp.mjs shot` 只有 WebView 画面；`cmd statusbar expand-notifications` 之后等 1~2 秒再截）+ `dumpsys media_session` 的 `metadata: size=3`（三个 key 都在）；注意 `description=标题, 歌手, null` 的第三项是 ALBUM，恒为 null，不是 `DISPLAY_SUBTITLE`。
- check: none:需真机或人工复现 2026-12-08

<a id="g62"></a>
## G62 给通知/锁屏喂进度：时长是异步到的、位置跳变要算跳变

<!-- gotcha
area: playback
triggers: position=-1, METADATA_KEY_DURATION, 进度条, seekSeq, loadedmetadata, PlaybackState, ACTION_SEEK_TO, 锁屏
platform: android
source: R117
last_verified: 2026-11-14
-->

- 现象：`dumpsys media_session` 里 `metadata: size=3`（没有 `METADATA_KEY_DURATION`）、`position=-1`，看起来像「代码没跑」，其实跑过了、只是拿到的 `duration` 是 0。
- 根因：`duration` 是异步到手的事实——曲目铺上界面时常是 0（列表显示 `0:00`），要等媒体元素 `loadedmetadata` 才回写；位置还会自己跳（恢复上次曲目时先报一次 `0`、再跳到续播点 `seek(231)`），只认「用户 seek」就会一直停在 0。
- 规避：同步通知的 effect 必须把 `duration` 放进依赖（只依赖换歌 / 播放暂停 / 换歌词行，原生侧会停在「时长未知 → 不画进度条」）；`setProgress` 里也要判**大跨度跳变**（> 2 秒算，正常 250ms～1s 的小步不算），`seekSeq` 因此是「位置跳变计数」；三处必须一致——`position` 用页面快照、`speed` 播放时 1f **暂停时必须 0f**、时长未知时 `position` 给 `PLAYBACK_POSITION_UNKNOWN(-1)`；别为「看得见」去声明 `ACTION_SEEK_TO`（某些 ROM 会画出能拖但拖不动的进度条）。
- 验证：本机 ROM（EMUI 10 / Android 10）的通知、控制中心媒体卡、锁屏媒体卡都不画进度条，判据只能读 `dumpsys media_session` 的 `state=PlaybackState {… position=…}`；暂停后 `speed` 应为 `0f`，时长未知时 `position=-1`。
- check: none:目前无自动化检查 2026-12-08

<a id="g94"></a>
## G94 「LX 源」没有 search：别把它当可搜索音源

<!-- gotcha
area: playback
triggers: LX, 洛雪, 自定义源, 兼容模式, search, musicUrl, lx is not defined, MusicFree
platform: desktop
source: R146
last_verified: 2026-12-04
-->

- 现象：把 LX（洛雪）自定义源当 MusicFree 插件导入，预览/安装只得到 `lx is not defined`（顶层第一行就解构 `globalThis.lx`），或者装上了但搜任何关键词都是 0 条。
- 根因：LX 官方自定义源 API **只有 `musicUrl` / `lyric` / `pic`，没有 search**（[官方文档](https://lxmusic.toside.cn/desktop/custom-source)）。LX 的搜索由应用自己实现，源只负责「给定平台曲目 id → 解析播放地址/歌词/封面」。我们的应用没有平台内置搜索，所以 LX 源无法独立产生曲目。
- 规避：R148 起沙箱提供 `lx` 兼容层并按**解析源**导入（`musicUrl`→`getMediaSource`、`lyric`→`getLyric`；**只有扩展源声明了 search 才有 Search 能力**）。标准 LX 源**不会进搜索**，UI 必须标 `LX 解析源`，不得写成「可搜索音源」；要搜歌用 MusicFree 插件。一个文件里的多个源会按声明顺序依次尝试（`tx/wy/kg/kw/mg`），第一个成功的生效；多源选择 UI 仍未做。将来接「平台曲目 id」入口时，仍按「解析增强，不是音源」呈现。
- 验证：`cargo test -p gently-core --test commonjs lx_sources_are_accepted_as_resolve_only`、`lx_probe_exposes_source_metadata`、`lx_extension_source_may_declare_search`；`cargo test -p gently-core --test host lx_source_resolves_media_and_lyric_through_the_host`、`lx_multi_source_tries_in_order_and_unions_capabilities`；契约 §5.4 的 LX 说明与 ADR-0006 的能力边界。
- check: test:cargo test -p gently-core --test commonjs

<a id="g97"></a>
## G97 当前曲目解析失败时，上一首的 `<audio>` 还在响：进度和 UI 一起错位

<!-- gotcha
area: playback
triggers: 本地音乐无法播放, 音频不同步, 最近播放重复, 进度条还在走, audioUrl null, stop, 旧音频
platform: desktop
source: R149
last_verified: 2026-12-05
-->

- 现象：本地曲目解析失败，播放条显示「无法播放 · 重试 · 换源」，但进度条仍按上一首的 4:16 在走；再点另一首时声音已经是新歌，播放条标题还是失败的那首。
- 根因：`audioUrl` 置空只影响 store，`<audio>` 元素里仍保留上一首的 `src` 并继续播放；`timeupdate` 继续把旧歌进度写回当前曲目。UI 与声音因此分叉。
- 规避：`useAudioEngine` 在 `audioUrl` 为空时调用 `audioEngine.stop()`（pause + 移除 src + load），切歌/解析失败/媒体报错都先清旧音频；失败原因用 `PlaybackFailure.localMissing` 单独说明。
- 另一条同源问题：本地历史 ref 的 `\` 与 `/` 两种写法各存一行。核心 `canonical_history_ref()` 在写入与列出时统一，最近播放按规范化 ref 合并。
- 验证：`library.local` 单曲解析失败 + 上一首正在播时，旧音频立即停、进度不再走；`local_history_merges_slash_variants` 单测；打包版点本地/最近播放实听。

<!-- entries:end -->
- check: none:目前无自动化检查 2026-12-08
