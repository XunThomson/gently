---
area: android
title: Android
when: 真机 / WebView / 返回键
keywords: 白屏, reload, 前台服务
last_verified: 2026-11-14
status: active
owner: gently
scope: android 领域踩坑（现象/根因/规避/验证）
tldr: 该领域踩坑条目；按触发词检索，勿整册顺读。
---

# Android GOTCHAS

<!-- toc:start -->
> 本目录由 `node scripts/docs-index.mjs` 生成，勿手改。

| ID | 结论 | 触发词 |
|---|---|---|
| [G48](#g48) | `rquickjs-sys 0.7` 没有 Android 的 FFI 绑定：编译直接失败，且只给一条 warning | rquickjs-sys, aarch64-linux-android, 绑定缺失, couldn't read |
| [G50](#g50) | 移动端只有一个 webview：多窗口配置会让它加载「最后一个」窗口 → 整屏白 | 白屏, 多窗口, tauri.conf.json, window=pet |
| [G51](#g51) | `tauri android dev` 的包不含前端资源：离开 dev server 就是白屏 | dev 包, devUrl, 白屏, 热更新 |
| [G52](#g52) | 安卓取证两件小事：熄屏会截出纯白图；数据目录不是 `files/` | screencap, 纯白图, stayon, mWakefulness |
| [G58](#g58) | 安卓原生代码住在 `gen/android`，且「保活」必须靠前台服务 | gen/android, PlaybackService.kt, 前台服务, foregroundServiceType |
| [G63](#g63) | SAF 的类型过滤会把「系统不认识的音频封装」灰掉；而且 `audio/*` 写进块注释会当场闭合注释 | SAF, ACTION_OPEN_DOCUMENT, m4s, 灰掉 |
| [G64](#g64) | 「点了没反应」先看 `elementFromPoint`：扩大的触屏热区会抢走相邻控件的点击 | elementFromPoint, 热区, 点了没反应, hit area |
| [G65](#g65) | 安卓系统返回要用来「关浮层」；而「每首歌一行」的聚合必须放在核心 | 返回键, popstate, pushState, useBackToClose |
| [G67](#g67) | 左边缘横滑不归应用：手势导航下那一条是**系统返回** | 边缘滑, 手势导航, navigation_mode, input swipe |
| [G69](#g69) | Tauri 移动插件只有 **Rust → Kotlin** 一个方向 | run_mobile_plugin, Kotlin 回调, 导入进度, importProgress |
| [G70](#g70) | 后台播放、抽屉手势与「历史标记」：三条移动端踩坑 | 后台播放, play() 被拒, HwMedia, 抽屉横滑 |
| [G74](#g74) | 安卓 `tauri android build --debug` 默认仍是 dev 包：reload 后白屏 | custom-protocol, devUrl, Failed to fetch dynamically imported module, configChanges |
| [G79](#g79) | 安卓 WebView 的 tap highlight 是一条纯蓝横条，不是布局 Bug | tap highlight, -webkit-tap-highlight-color, 蓝色色带, :active |
| [G83](#g83) | `tauri android build` 先卡「Tauri 包版本不一致」，不是 NDK/签名 | Found version mismatched Tauri packages, @tauri-apps/api, Cargo.lock, build:android |
| [G86](#g86) | Android 杀进程后 sessionStorage 也没了：恢复要落 localStorage | sessionStorage, localStorage, rememberLastRoute, readRecentRoute |
<!-- toc:end -->

<!-- entries:start -->

<a id="g48"></a>
## G48 `rquickjs-sys 0.7` 没有 Android 的 FFI 绑定：编译直接失败，且只给一条 warning

<!-- gotcha
area: android
triggers: rquickjs-sys, aarch64-linux-android, 绑定缺失, couldn't read, bindgen, cargo:warning, Android 编译失败
platform: android
source: R107
last_verified: 2026-11-14
-->

- 现象：`cargo build --target aarch64-linux-android -p gently-core` 报 `error: couldn't read .../rquickjs-sys-0.7.0/src/bindings/aarch64-linux-android.rs`。
- 根因：没开 `bindgen` feature 时该 crate 的 `src/lib.rs` 执行 `include!(concat!("bindings/", bindings_env!("TARGET"), ".rs"))`，而 `src/bindings/` 只带 10 个 target（有 `aarch64-unknown-linux-gnu`、没有 `aarch64-linux-android`）；`build.rs` 对此只打一条 `cargo:warning=rquickjs probably doesn't ship bindings for platform ...`，不中断构建，很容易被当成噪音略过。
- 规避：三选一——复制绑定走 `[patch.crates-io]`、只在 android target 开 `bindgen` feature（需 `libclang` + 联网拉 `bindgen`）、升级 `rquickjs`；**不要**直接改 registry 缓存里的 crate 源码（换机器/换人就不复现）。现按「复制绑定」落地：`vendor/rquickjs-sys/` + 根 `Cargo.toml` 的 `[patch.crates-io]`，来路与撤销方式见 `vendor/rquickjs-sys/VENDORED.md`。
- 验证：`pwsh -File scripts/android-env.ps1` 的「QuickJS 绑定」一行，查 `src/bindings/` 里有没有那个文件；桌面 `cargo test -p gently-core` 只验过桌面，Android ABI 要等 P0-8 真机跑一次插件沙箱才算数。
- check: script:pwsh -File scripts/android-env.ps1

<a id="g50"></a>
## G50 移动端只有一个 webview：多窗口配置会让它加载「最后一个」窗口 → 整屏白

<!-- gotcha
area: android
triggers: 白屏, 多窗口, tauri.conf.json, window=pet, Couldn't find callback id, 移动端, assets/tauri.conf.json
platform: android
source: R107
last_verified: 2026-11-14
-->

- 现象：APK 装好、进程活着、核心日志一切正常（8 条迁移、数据库就绪、宠物就绪），但屏幕**全白**；白屏期间 logcat 的 `Tauri/Console` 会刷 `Couldn't find callback id …`（宠物页在轮询）。
- 根因：`tauri.conf.json` 有三个窗口（`main` / `desktop-lyrics` / `pet`），移动端只起一个 webview，实测加载的是**最后一项** `index.html?window=pet` → `main.tsx` 走 `PetWindowApp` 分支，没有宠物时什么都不画；ACL 与日志都不报错，极具误导性。
- 规避：给移动端单独一份 `src-tauri/tauri.android.conf.json`，`app.windows` **只留 `main`**（数组整体替换）。
- 验证：解包 APK 看 `assets/tauri.conf.json` 的 `windows` 是否只剩一项；`scripts/android-env.ps1` 的「移动端单窗配置」一行会直接判。
- check: none:目前无自动化检查 2026-12-08

<a id="g51"></a>
## G51 `tauri android dev` 的包不含前端资源：离开 dev server 就是白屏

<!-- gotcha
area: android
triggers: dev 包, devUrl, 白屏, 热更新, Port 1420, tauri android dev, 1420 already in use
platform: android
source: R107
last_verified: 2026-11-14
-->

- 现象：把 dev 流程装上的 APK 留在手机上，隔一会儿再打开就是白屏，而核心日志照常写。
- 根因：dev 包只带 `assets/tauri.conf.json`（解包可见 `assets/` 下就这一个文件），页面从 `devUrl`（实测是宿主 LAN IP，如 `http://192.168.x.x:1420/`）加载，dev server 不在就没内容。
- 规避：**验收 UI 用 `pnpm tauri android build --debug -t aarch64 --apk`**（自带 `dist/`），`dev` 只用于热更新开发；另注 `dev` 的 `beforeDevCommand` 独占 1420，上一轮 vite 没退就会 `Port 1420 is already in use`。
- 验证：解包 APK 的 `assets/` 里应有 `dist/` 前端产物而不只是 `tauri.conf.json`；按上面的 build 命令出包安装后断开 dev server 重开，预期不白屏。
- check: none:目前无自动化检查 2026-12-08

<a id="g52"></a>
## G52 安卓取证两件小事：熄屏会截出纯白图；数据目录不是 `files/`

<!-- gotcha
area: android
triggers: screencap, 纯白图, stayon, mWakefulness, /data/user/0/com.xun.gently, run-as, profileInstalled
platform: android
source: R107
last_verified: 2026-11-14
-->

- 现象：`adb exec-out screencap -p` 在设备熄屏时不报错，只给你一张**纯白图**（10 KB 左右）；去 `/data/data/…/files/` 找 `gently.db` 会找不到。
- 根因：熄屏时截到的是空画面；应用数据目录是 **`/data/user/0/com.xun.gently`**（`gently.db`、`logs/`、`pet/`、`plugins/`…），`files/` 下只有 `profileInstalled`；「数据目录：…（来源 …）」那行是 `eprintln!`，只进 logcat、不进日志文件。
- 规避：取证前先 `adb shell svc power stayon true` + `input keyevent KEYCODE_WAKEUP`，截完 `svc power stayon false` 还原；判断是否熄屏看 `dumpsys power` 里的 `mWakefulness=` / `Display Power: state=`。
- 验证：`adb shell dumpsys power` 显示 `mWakefulness=Awake` 后截图应非纯白（不应只有 10 KB 白图）；`adb shell run-as com.xun.gently ls /data/user/0/com.xun.gently` 应能看到 `gently.db`、`logs/`；读日志用 `adb shell run-as com.xun.gently cat logs/gently.log.<日期>`，预期能拿到当天日志。
- check: none:需真机或人工复现 2026-12-08

<a id="g58"></a>
## G58 安卓原生代码住在 `gen/android`，且「保活」必须靠前台服务

<!-- gotcha
area: android
triggers: gen/android, PlaybackService.kt, 前台服务, foregroundServiceType, SecurityException, startForeground, POST_NOTIFICATIONS, dumpsys activity services
platform: android
source: R112
last_verified: 2026-11-14
-->

- 现象：自定义 Service / Plugin / 清单权限写进 `src-tauri/gen/android/` 却以为它是可丢弃的生成目录，就会被覆盖或漏验；后台播放没有前台服务时熄屏后进度停住或整页重载。
- 根因：Tauri CLI 只在缺失时生成 `gen/android/`，之后它就是工程的一部分（R112 的 `PlaybackService.kt` + `PlaybackPlugin.kt` + 清单 `<service>` 与三条权限都加在这里）；`targetSdk = 36` 要求清单必须有 `FOREGROUND_SERVICE_MEDIA_PLAYBACK` 权限与 `<service android:foregroundServiceType="mediaPlayback">`，否则 API 34+ 直接 `SecurityException`。
- 规避：改完原生代码必须 `pnpm tauri android build --debug -t aarch64 --apk` 真机验一次（**它不进 `pnpm verify`**）；`startForegroundService` 之后 **5 秒内**必须 `startForeground(id, notification)`，API 33+ 还要 `POST_NOTIFICATIONS`（不影响保活，只是通知不显示）。Rust ↔ Kotlin 只有「命令」一个方向：`api.register_android_plugin("com.xun.gently", "PlaybackPlugin")` + `PluginHandle::run_mobile_plugin("update", payload)` 调 Kotlin 的 `@Command`（参数类标 `@InvokeArg`），Kotlin 主动通知前端要靠 `Plugin.trigger` + 前端 `Channel`，别指望 `emit` 一个系统事件。
- 验证：`adb shell dumpsys activity services com.xun.gently` 要看到 `isForeground=true foregroundId=…`；再熄屏 4 分钟后读 `aria-valuenow`，没有前台服务时 R111 实测停在 171/226 或整页重载，加了服务后同一测量是 5 → 258（+253 秒）。
- check: none:需真机或人工复现 2026-12-08

<a id="g63"></a>
## G63 SAF 的类型过滤会把「系统不认识的音频封装」灰掉；而且 `audio/*` 写进块注释会当场闭合注释

<!-- gotcha
area: android
triggers: SAF, ACTION_OPEN_DOCUMENT, m4s, 灰掉, EXTRA_MIME_TYPES, application/octet-stream, AUDIO_EXTENSIONS, Expecting an element
platform: android
source: R118
last_verified: 2026-11-14
-->

- 现象：`ACTION_OPEN_DOCUMENT` + `type="audio/*"` 时，`.m4s`（B 站下载的音频，本质是 ISO-MP4/AAC）在选择器里是**灰的**、根本点不了，同一文件改名 `.mp3` 就能选。
- 根因：文件可选性由系统 MIME 库决定，未知封装没有对应 MIME；另外 Kotlin 块注释里出现 `audio/*` 会**提前闭合注释**（`*/` 就是闭合符），报 `Expecting an element` / `Expecting '"'`，而报错行是下一行的 `type = "*/*"`，看着像引号问题。
- 规避：放开过滤（`type="*/*"` + `EXTRA_MIME_TYPES=["audio/*","application/octet-stream"]`，未知封装会落在 `application/octet-stream` 里因此可选），**自己按扩展名筛**：名单要与核心一致（`core/src/local_library.rs::AUDIO_EXTENSIONS` 与 Kotlin 的 `AUDIO_EXTENSIONS` 各一份，加一种要同时改），跳过的非音频文件**必须报数**（`skipped`）；写注释时避免 `*/` 序列（写成「音频类型」或 `audio *`）。
- 验证：把同一个文件复制成 `.m4s` 与 `.mp3` 推到 `/sdcard/Download`，放开过滤后选择器里两个都应可选（`.m4s` 不再灰）；导入后返回的 `skipped` 应与实际跳过的非音频数一致。
- check: none:目前无自动化检查 2026-12-08

<a id="g64"></a>
## G64 「点了没反应」先看 `elementFromPoint`：扩大的触屏热区会抢走相邻控件的点击

<!-- gotcha
area: android
triggers: elementFromPoint, 热区, 点了没反应, hit area, z-index, padding-top, 触屏
platform: android
source: R120
last_verified: 2026-11-14
-->

- 现象：真机上点播放条左侧的「打开播放页」**上半截没反应**、点下半截才对；`document.elementFromPoint(158, 858)` 返回 `DIV|进度`，`(158, 865)` 才返回 `BUTTON|打开播放页`。
- 根因：进度条可见 7px（`y=828..835`），`::before` 热区 32px（`828..860`），按钮从 `y=839` 开始——**32px 的热区把按钮的上 21px 吃掉了**；R109 为了「视觉细、命中区不能细」把热区撑到 32px，且只往播放条内部扩。
- 规避：别在热区里争，改在**布局**上给进度线让出一条带——播放条 `padding-top: var(--space-3)`，热区改成以进度线为中心（`top: -12px; height: 24px`），正好在按钮行开始处收住，代价是最下面 12px 内容区归进度条。别给按钮行加 `z-index`（第一版 `z-index: 3` 把整行热区盖住，进度条一下都拖不动）；另注 `position: absolute; inset: 0` 的覆盖层 `top: 0` 落在容纳块的 **padding box** 上，不继承父级 `padding-top` 的让位，抽屉要自己再补状态栏 30px。
- 验证：真机 CDP 跑 `document.elementFromPoint(158, 858)` 与 `(158, 865)`，预期两个坐标都不再命中进度条、点「打开播放页」上半截也能打开，同时拖进度条仍然生效。
- check: none:需真机或人工复现 2026-12-08

<a id="g65"></a>
## G65 安卓系统返回要用来「关浮层」；而「每首歌一行」的聚合必须放在核心

<!-- gotcha
area: android
triggers: 返回键, popstate, pushState, useBackToClose, ROW_NUMBER, play_history, isMobilePlatform, 最近播放
platform: android
source: R121
last_verified: 2026-11-14
-->

- 现象：安卓用户按返回时想关的是抽屉 / 底部面板，直接退页就错了；「最近播放」若在界面按 id 去重，会同时出现 React `key` 重复、所有同 id 行一起高亮（用户看到的「好几个 a 都是选中态」）、`total` 与分页对不上。
- 根因：WebView 里系统返回就是 `history.back()`；`play_history` 表是「每次播放一行」（统计要用），界面要的却是「每首歌一行」，两边口径不同。
- 规避：浮层打开时 `history.pushState({...history.state, gentlyOverlay: true}, '')`（**同 URL**）再听 `popstate` 关浮层；主动关闭（点空白 / 选了某项）要用 `history.back()` 收掉标记，否则用户的「返回」被白吃一次，`onClose` 用 ref 存最新值、effect 只依赖 `open`（`hooks/useBackToClose.ts`）。聚合放核心，用 `ROW_NUMBER() OVER (PARTITION BY ref ORDER BY played_at DESC, id DESC)` + `COUNT(*) OVER` 一次给出「最近一次 + 累计次数」（SQLite 3.25+ 才有窗口函数，rusqlite 自带的够新）。手机形态要隐藏的桌面专有项（宠物窗口、桌面歌词窗口、网页壁纸助手、本机路径、诊断里的路径与「在文件夹中显示」、发现页相关设置）一律用 `isMobilePlatform()` 判，不要用窗口宽度。
- 验证：真机打开抽屉后按返回键，预期抽屉关闭且页面不退出；连按两次返回预期退到上一页而不是回到桌面；同一首歌在 `play_history` 有多行时，「最近播放」每首歌只一行且 `total` 与行数一致。
- check: none:需真机或人工复现 2026-12-08

<a id="g67"></a>
## G67 左边缘横滑不归应用：手势导航下那一条是**系统返回**

<!-- gotcha
area: android
triggers: 边缘滑, 手势导航, navigation_mode, input swipe, 抽屉, touch-action, PointerEvent, 送到桌面
platform: android
source: R124
last_verified: 2026-11-14
-->

- 现象：给手机外壳加「左边缘横滑拉出抽屉」后，真机 `adb shell input swipe 5 1200 500 1200 250` 直接把应用**送回桌面**（`pidof` 里进程没了、焦点回到 launcher），抽屉一次都没打开。
- 根因：本机是手势导航（`settings get secure navigation_mode` = 100），屏幕左边缘的横滑被系统接管成「返回」，与我们自己的 pointer 监听无关，应用根本没拿到那一下；SPA 返回到根路由后就是退出应用。
- 规避：**别在系统手势边缘实现应用内抽屉**——要么把触发区挪到边缘之外（>20dp，但那已经不是「边缘滑」），要么不做边缘滑、靠工具栏按钮 + 系统返回（返回关浮层见 G65）；与系统不冲突的手势是**底部面板下拉收起**，阈值别贪大（48px 够）且面板上要写 `touch-action: none`（否则浏览器/回弹先吃掉 `pointermove`）。
- 验证：真机 `adb shell input swipe` 从左边缘起手，预期应用不被送到桌面且抽屉不打开；注入 `PointerEvent` 测不出来（系统层根本不会转给你），所以手势类改动没有真机 swipe 证据就不该进主干。
- check: none:需真机或人工复现 2026-12-08

<a id="g69"></a>
## G69 Tauri 移动插件只有 **Rust → Kotlin** 一个方向

<!-- gotcha
area: android
triggers: run_mobile_plugin, Kotlin 回调, 导入进度, importProgress, evaluateJavascript, Channel, 轮询, 假进度
platform: android
source: R136
last_verified: 2026-11-14
-->

- 现象：Kotlin 侧持续发生的事（导入进度、拷贝速度、系统回调流）不能像桌面事件那样 emit 给前端；「没有宿主」时命令返回 0% 的假进度会让界面假装在导入。
- 根因：`plugin_handle.run_mobile_plugin[ _async ](command, args)` 是 Rust 调 Kotlin，`@Command` 都是被 Rust 调进去的，**没有**「Kotlin 主动回调 Rust」的通道。
- 规避：R136 选「原生维护快照 + 前端轮询」——Kotlin 在 companion 里存一份 `Progress` 并暴露 `@Command fun importProgress(invoke)`，Rust 加一条宿主命令转发，前端在长任务期间每 250ms 问一次、`importing` 变 false 就 `clearInterval`，没有宿主时返回 `null`（界面宁可显示「等待选择…」），桌面端这类命令统一回 `{active:false}`。另两条备选：`evaluateJavascript`（`MediaActionBridge` 用的那条）只适合离散动作（播放/暂停/上一首），Tauri `Channel` 要多一层管道、本轮不需要。
- 验证：真机导入一次，预期长任务期间每 250ms 一次 `importProgress`、导入结束立刻停表；桌面端调同一命令预期返回 `{active:false}` 而不是 0。
- check: none:需真机或人工复现 2026-12-08

<a id="g70"></a>
## G70 后台播放、抽屉手势与「历史标记」：三条移动端踩坑

<!-- gotcha
area: android
triggers: 后台播放, play() 被拒, HwMedia, 抽屉横滑, history.back, navigate, :has(), requestAudioFocus
platform: android
source: R137
last_verified: 2026-11-14
-->

- 现象：华为/EMUI 的 WebView 在页面不可见时（activity 进后台 / 息屏）会拦掉 `play()`，logcat 里是 `HwMedia::Play hbs_autoplay_ = 0` + `UpdatePlayState should_be_playing = 0`；后台恢复若复用桌面那套 `resume()`，失败就 `reload()` 每 5 秒一次会把进度清零（实测熄屏 150s 只走了 13s）。
- 根因：元素一旦被系统停掉，**JS 叫不回来**（`settings.mediaPlaybackRequiresUserGesture = false` 也挡不住），能继续播的场景是「元素没被暂停过」；抽屉横滑需要 `.content` 的 `touch-action: pan-y`，否则浏览器先吃掉横向位移、`pointermove` 根本收不到；`useBackToClose` 压的标记会和 `navigate()` 抢历史。
- 规避：后台只做 `nudge()`（裸 `play()`，不重载、不报错），回前台再走正规恢复；**别**给 `PlaybackService` 加 `requestAudioFocus`（Chromium 已持焦点，`dumpsys audio` 里 `AudioFocusDelegate ... gain: GAIN`，再申请会让 WebView 收 `AUDIOFOCUS_LOSS` 并暂停媒体元素，表现是「点播放没反应、进度不动」）。横滑判定要带「起手点离左边 ≥ 48px」、播放条标 `data-drawer-swipe="off"`（进度条自己就是横向拖动），滑动后补的那次 `click` 只吃**紧接的 300ms**（按时间戳判定，别用布尔量，否则会吞掉滑动后的第一次点导航项）。`useBackToClose` 要返回「这次别动历史」的句柄，调用方用 `navigate(path, {replace: 标记存在})` 顶掉标记；WebView 是 Chromium 92、**不支持 `:has()`**，手机形态改表格容器样式得让容器自带 `data-layout`。
- 验证：真机把应用切后台 / 熄屏 150s 后回前台，预期进度前进约 150s 而不是 13s、且不出现整页重载；再从内容区（起手 ≥ 48px）横滑，预期抽屉跟手打开且滑动后第一次点导航项生效。
- check: none:需真机或人工复现 2026-12-08

<a id="g74"></a>
## G74 安卓 `tauri android build --debug` 默认仍是 dev 包：reload 后白屏

<!-- gotcha
area: android
triggers: custom-protocol, devUrl, Failed to fetch dynamically imported module, configChanges, onResume, safe-area-inset, 白屏
platform: android
source: R139
last_verified: 2026-11-14
-->

- 现象：真机上正常用，一旦退后台 / 选文件 / 亮屏回来，页面 reload 后白屏，`adb logcat` 里是 `Failed to fetch dynamically imported module: http://tauri.localhost/src/views/local/index.tsx`。
- 根因：`tauri android build --debug` 默认仍是 dev 包——APK 的 `assets/tauri.conf.json` 只有 `devUrl`，页面脚本是 `/@vite/client` + `/src/main.tsx`（bundled 包应是 `/assets/index-*.js`），不是 Activity 重建。
- 规避：出包必须带 `--features tauri/custom-protocol`：`pnpm tauri android build --debug -t aarch64 --apk -f tauri/custom-protocol`；`AndroidManifest` 的 `configChanges` 要含 `density|fontScale|navigation|layoutDirection`（否则改显示大小/字体/导航方式会重建 Activity，Wry 在 `onCreate` 建 WebView → 整页重载），Wry 的 `onResume` 不要自己 reload、只发 `gently:app:resume` 让页面走已有的恢复逻辑。安全区用 `max(env(...), app.config 兜底)`（新 WebView 的 `env(safe-area-inset-*)` 实测 top 37 / bottom 16 CSS px，旧华为 WebView 92 只给 display cutout），底部播放条必须自己让出 `env(safe-area-inset-bottom)`。
- 验证：装包后页面里只有 `/assets/*.js`，没有 `/@vite/client`、`/src/main.tsx`、`/node_modules/.vite`；再退后台 / 亮屏回来，预期不白屏。
- check: none:需真机构建复现，人工验收 2026-12-07

<a id="g79"></a>
## G79 安卓 WebView 的 tap highlight 是一条纯蓝横条，不是布局 Bug

<!-- gotcha
area: android
triggers: tap highlight, -webkit-tap-highlight-color, 蓝色色带, :active, focus-visible, hover: none, 长按
platform: android
source: R143
last_verified: 2026-11-14
-->

- 现象：真机上长按或点击时，播放器底部 / 进度条位置浮出一条**无圆角、无过渡的纯蓝色横向色带**，松手即消失，看起来像 View 层级错乱或蓝色背景被拉伸；点过的按钮还会留下 `:focus` 描边，像「焦点跑错地方」。
- 根因：那是 Chromium/WebView 的**默认 tap highlight**（`-webkit-tap-highlight-color`），铺在**被点元素自己的 border-box** 上，所以点全宽的进度条 / 播放条就是一条全宽色带；它和主题的 `--brand`（紫色）也不是同一个色值。
- 规避：在 `assets/css/global.css` 的 `html` 上设 `-webkit-tap-highlight-color: transparent`，按压反馈一律用组件自己的 `:active`（不要只给某一个页面关，同一套色带会出现在所有全宽控件上）；在 `@media (hover: none)` 里对 `:focus:not(:focus-visible)` 清掉 outline，键盘导航仍然保留焦点环。
- 验证：真机上点进度条中段并长按，预期进度条只按设计放大、不出现蓝色色带；点 tab / 按钮只看到 `:active` 底色。
- check: none:需真机或人工复现 2026-12-08

<a id="g83"></a>
## G83 `tauri android build` 先卡「Tauri 包版本不一致」，不是 NDK/签名

<!-- gotcha
area: android
triggers: Found version mismatched Tauri packages, @tauri-apps/api, Cargo.lock, build:android, -Check, 版本不一致, 离线
platform: android
source: R144
last_verified: 2026-11-14
-->

- 现象：`pnpm build:android` 环境检查全 OK、前端也构建成功，但 `tauri android build` 第一屏就报 `Found version mismatched Tauri packages`（tauri v2.12.5 : @tauri-apps/api v2.11.1、tauri-plugin-opener v2.7.3 : @tauri-apps/plugin-opener v2.5.5），退出 1。
- 根因：CLI 要求 Rust crate 与 npm 包的 **major/minor 一致**；`Cargo.lock` 被更新到 tauri 2.12.5 时 `package.json` 的 `^2` 仍解析到 2.11.1，桌面端能跑、Android 构建直接被拦。
- 规避：把 JS 对齐到同一 minor（本机可用版本：`@tauri-apps/api@2.12.4`、`@tauri-apps/plugin-opener@2.7.2`，与 Rust 的 2.12.5 / 2.7.3 minor 相同即可）；**不要**反过来把 Rust crate 降到旧 minor（`Cargo.lock` 与 vendored 依赖会一起回退）；注意离线——`pnpm add --offline` 可能因镜像缺某个可选包元数据失败，这一步允许联网装两个小包。
- 验证：`pnpm build:android -Check` 只检查环境、不查这个版本关系，所以要真跑一次 `tauri android build` 到出现 Gradle 编译输出才算过。
- check: none:目前无自动化检查 2026-12-08

<a id="g86"></a>
## G86 Android 杀进程后 sessionStorage 也没了：恢复要落 localStorage

<!-- gotcha
area: android
triggers: sessionStorage, localStorage, rememberLastRoute, readRecentRoute, 冷启动, 30 分钟, pagehide
platform: android
source: R145
last_verified: 2026-11-14
-->

- 现象：只用 sessionStorage 记最后路由时，同会话 reload 能恢复，但 Android 内存紧张时整个 WebView 进程被杀，sessionStorage 一起丢，重开就是冷启动首页。
- 根因：sessionStorage 的生命周期跟着 WebView 渲染进程，进程被杀就一起清空；真正被系统杀进程时无法保证不重载，需要保的是**重载后回到原状态**。
- 规避：`rememberLastRoute` 同时写一份带 `{path, at}` 的 localStorage 快照，`readRecentRoute` 接受 **30 分钟内**的快照，`router` 在非 reload 启动时也用它；`App` 每 20s 刷新一次时间戳，页面隐藏 / `pagehide` 时再写播放进度——代价是关闭应用后 30 分钟内重开会回到最后页面而不是首页。
- 验证：真机让系统回收 WebView 进程后重开应用，预期回到最后页面且播放进度还在；超过 30 分钟重开，预期回到首页。

<!-- entries:end -->
- check: none:需真机或人工复现 2026-12-08
