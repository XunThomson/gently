---
area: windows
title: Windows
when: 构建 / 权限 / WebView2
keywords: 拒绝访问, Low, WebView2
last_verified: 2026-11-14
status: active
owner: gently
scope: windows 领域踩坑（现象/根因/规避/验证）
tldr: 该领域踩坑条目；按触发词检索，勿整册顺读。
---

# Windows GOTCHAS

<!-- toc:start -->
> 本目录由 `node scripts/docs-index.mjs` 生成，勿手改。

| ID | 结论 | 触发词 |
|---|---|---|
| [G32](#g32) | 透明窗口用 PrintWindow 截图是全黑的 | PrintWindow, PW_RENDERFULLCONTENT, 截图全黑, 透明窗口 |
| [G34](#g34) | 截图脚本点不到控件时先把窗口设成 TOPMOST | SetForegroundWindow, 抢不到前台, 点不到控件, TOPMOST |
| [G49](#g49) | 受限会话里命令没输出、HTTPS 全失败不等于环境坏了 | 拒绝访问, StandardErrorEncoding, SEC_E_NO_CREDENTIALS, curl: (35) |
| [G75](#g75) | 桌面 tauri dev 没有任何窗口：先怀疑 WebView2 会话 | tauri dev, 没有窗口, FailedToReceiveMessage, msedgewebview2.exe |
| [G76](#g76) | Windows 管理员也写不进去：先查文件完整性级别，不是 ACL | Access is denied, Failed to write to output file, esbuild.exe, Low Mandatory Level |
| [G77](#g77) | Tauri setup 的 os error 5：WebView2 数据目录与降权 | os error 5, 拒绝访问, Failed to setup app, WebView2 数据目录 |
| [G78](#g78) | Low 完整性进程会让 WebView2 起不来，日志也不落盘 | WebView2 初始化失败, Low Mandatory Level, S-1-16-4096, 日志不落盘 |
| [G81](#g81) | 最小化几分钟后「软件自己刷新了」：WebView 会冻结/丢弃后台页面 | 软件自己刷新了, background throttling, freeze, discard |
| [G90](#g90) | Windows 唤醒后 WebView 前端被 Chromium 重载（外部根因） | 唤醒后重载, state 归零, Chromium 重载, tauri issues 8304 |
| [G91](#g91) | Alt+Tab 每次 visible 都无条件 unminimize 会惊动 WebView2 | Alt+Tab, unminimize, visibilitychange, WebView2 重载 |
| [G96](#g96) | IDE 编辑后 Alt+Tab 回窗：黑屏 + 启动 loading（0×0 被当成 regular / 重载启动屏被藏掉） | Alt+Tab, 黑屏, loading, 启动屏 |
| [G98](#g98) | 本地曲目 id 变成 `local:/?/D:/…`：`\\?\` 被折叠坏了，点播放必失败 | 本地音乐无法播放, local:/?/, \\?\, 路径前缀 |
<!-- toc:end -->

<!-- entries:start -->
<a id="g32"></a>
## G32 透明窗口用 PrintWindow 截图是全黑的

<!-- gotcha
area: windows
triggers: PrintWindow, PW_RENDERFULLCONTENT, 截图全黑, 透明窗口, Graphics.CopyFromScreen, 宠物窗口截图, DirectComposition
platform: windows
source: R94
last_verified: 2026-11-14
-->

- 现象：想单独截宠物窗口，`PrintWindow(PW_RENDERFULLCONTENT)` 得到一张纯黑 200×200。
- 根因：WebView2 走 DirectComposition，`PrintWindow` 拿不到合成结果；透明窗口更没有可画的背景。
- 规避：截整屏（`Graphics.CopyFromScreen`）再裁窗口矩形；或临时给窗口加不透明背景色再截。
- 验证：整屏截图里能明确看到宠物窗口压在别的应用上面。

<a id="g34"></a>
## G34 截图脚本点不到控件时先把窗口设成 TOPMOST

<!-- gotcha
area: windows
triggers: SetForegroundWindow, 抢不到前台, 点不到控件, TOPMOST, SetWindowPos, HWND_NOTOPMOST, capture-window.ps1
platform: windows
source: R97
last_verified: 2026-11-14
-->

- 现象：`SetForegroundWindow` + 窗口内坐标点击时控件毫无反应（`capture-window.ps1` 会警告「没能把窗口抢回前台」），同一脚本早先能用。
- 根因：前台被别的应用（浏览器）占着，Windows 只允许前台进程抢焦点，`SetForegroundWindow` 对非前台进程只是「请求」，被静默忽略后点击落到上层窗口。
- 规避：点击前用 `SetWindowPos(hwnd, HWND_TOPMOST, …, SWP_NOMOVE|SWP_NOSIZE|SWP_SHOWWINDOW)` 把窗口提到最上层，截完 `HWND_NOTOPMOST` 还原；比 `SetForegroundWindow` 可靠且不动别的应用。
- 验证：同一坐标 `click:1057,27` 能稳定打开设置页（`r97-pet-preview.png`）。

<a id="g49"></a>
## G49 受限会话里命令没输出、HTTPS 全失败不等于环境坏了

<!-- gotcha
area: windows
triggers: 拒绝访问, StandardErrorEncoding, SEC_E_NO_CREDENTIALS, curl: (35), piped stdio, rustup target list, java -version, HTTPS 全失败
platform: windows
source: R107
last_verified: 2026-11-14
-->

- 现象：被沙箱代理的 pwsh 会话里，`rustup target list`、`java -version` 的输出捕获失败（`StandardErrorEncoding is only supported when standard error is redirected` / `拒绝访问`），所有 HTTPS 请求报 `curl: (35) schannel: AcquireCredentialsHandle failed: SEC_E_NO_CREDENTIALS`。
- 根因：沙箱禁止 piped stdio（拿不到子进程 stdout/stderr）与凭据/TLS 访问，是会话限制，不是机器状态。
- 规避：必须捕获时用 `Start-Process -RedirectStandardOutput <文件>`；判断装没装优先看文件事实（`toolchains/<tc>/lib/rustlib/<triple>`、`$NDK_HOME\...\llvm-ar.exe`）；网络只信 TCP 连通性与 `web_fetch`，逐端点 HTTP 码留给普通终端复测。
- 验证：`scripts/android-env.ps1` 把这两类降级成 WAIT 而不是 MISS。

<a id="g75"></a>
## G75 桌面 tauri dev 没有任何窗口：先怀疑 WebView2 会话

<!-- gotcha
area: windows
triggers: tauri dev, 没有窗口, FailedToReceiveMessage, msedgewebview2.exe, WebView2 会话, startup_guard.rs, Stop-Process, EBWebView
platform: windows
source: R140
last_verified: 2026-11-14
-->

- 现象：`setup` 全部跑完（凭据 / SQLite / 宠物核心就绪）但桌面上没有窗口，无 panic、无报错弹窗；`get_webview_window("main")` 返回 `Some`，但 `main.is_visible()` 为 `false`、`outer_size()/outer_position()` 报 `Runtime(FailedToReceiveMessage)`，窗口对象存在而 OS 窗口从未创建。
- 根因：`EnumWindows` 里只有 `ConsoleWindowClass` 和 Tao 的 `Tao Thread Event Target`，进程里没有 `msedgewebview2.exe` 子进程；换 WebView2 profile 只成功过一次，之后同一 Windows 会话再卡住，说明是 WebView2 运行时/会话状态（Edge 更新 + 反复 `Stop-Process` 杀 `gently.exe`），不是 Tauri 配置。同类「窗口不出现」也可能是 Low 完整性级别造成的，先看日志里的「进程完整性级别」与 `scripts/check-integrity.ps1`，见 [G78](#g78)。
- 规避：关掉所有 `gently.exe` 后重启 Windows（或注销再登录）；仍失败就修复 WebView2 Runtime，或把 `%LOCALAPPDATA%\com.xun.gently\EBWebView` 改名备份让它重建（丢界面设置/背景素材，曲库在 `%APPDATA%\com.xun.gently` 不受影响）；`src-tauri/src/startup_guard.rs` 会在 12 秒后弹原生 MessageBox 说明上述步骤。独立的构建坑：VS 2026（MSVC 14.51）编 rquickjs/ring 的 C 文件报 `c1.dll: 未能将命令行放入调试记录中 (D8050)`，根 `Cargo.toml` 的 `[profile.dev] debug = 0` 已规避，要调试 Rust 时改回 `debug = 2`。
- 验证：`EnumWindows` 能看到 `Tauri Window`，任务管理器里有 `msedgewebview2.exe` 子进程，`main.is_visible()` 为 `true`。
- check: script:pwsh -File scripts/check-integrity.ps1（WebView2 会话）

<a id="g76"></a>
## G76 Windows 管理员也写不进去：先查文件完整性级别，不是 ACL

<!-- gotcha
area: windows
triggers: Access is denied, Failed to write to output file, esbuild.exe, Low Mandatory Level, icacls, 管理员也写不进去, MIC
platform: windows
source: R141
last_verified: 2026-11-14
-->

- 现象：`pnpm dev` / `pnpm tauri dev` 构建报 `Failed to write to output file: ... Access is denied`，而用管理员终端在同一个 `.vite` 目录手动写文件却成功。
- 根因：`esbuild.exe` 的文件完整性级别是 `Mandatory Label\Low Mandatory Level`；Windows MIC 规定 Low IL 进程不能写 Medium IL 及以上对象，即使 DACL 给了完全控制，esbuild 继承低完整性令牌后仍被内核挡住，与是否管理员无关。
- 规避：高完整性终端执行 `icacls "<…>\@esbuild\win32-x64\esbuild.exe" /setintegritylevel Medium` 后重跑；清理重装依赖无效，因为 pnpm 建硬链接/覆盖文件不会清除已有 MIC 标签；同一机制也会落在 `gently.exe` / `WebView2Loader.dll` 上（见 [G78](#g78)），只修 `esbuild.exe` 不够。
- 验证：`icacls` 显示 `Medium Mandatory Level`、`Low` 消失（父目录没有 Low 说明标签直接落在文件上，不是继承），Vite 能正常写 `.vite`，dev 启动不再报错。

<a id="g77"></a>
## G77 Tauri setup 的 os error 5：WebView2 数据目录与降权

<!-- gotcha
area: windows
triggers: os error 5, 拒绝访问, Failed to setup app, WebView2 数据目录, LOCALAPPDATA, data_directory, 管理员保护, Program Files
platform: windows
source: R141
last_verified: 2026-11-14
-->

- 现象：Windows 上启动即 `Failed to setup app: 拒绝访问 (os error 5)`，还没走到窗口显示。
- 根因：Windows「管理员保护」场景下进程拿到的 `%LOCALAPPDATA%` 是临时管理员账户的路径，Tauri 拿它当 WebView2 数据目录，而 WebView2 会主动降权为普通用户，降权后无权访问该目录；它与前端 `Access is denied`（见 [G76](#g76)）是两条独立链路，分开排查。
- 规避：优先在 `setup` 里用 `WebviewWindowBuilder::data_directory()` 指向降权后仍可写的路径（如 `%PROGRAMDATA%\gently\webview` 或当前用户目录，窗口改到 `setup` 里建才能先定数据目录）；把项目移出 `Program Files`；不需要时用普通权限启动。
- 验证：`setup` 日志里能看到实际数据目录、当前用户与一次目录写测试结果，启动不再停在 `os error 5` 并能显示窗口。

<a id="g78"></a>
## G78 Low 完整性进程会让 WebView2 起不来，日志也不落盘

<!-- gotcha
area: windows
triggers: WebView2 初始化失败, Low Mandatory Level, S-1-16-4096, 日志不落盘, EBWebView, TOKEN_MANDATORY_POLICY_NEW_PROCESS_MIN, check-integrity.ps1, 主窗口 12 秒内仍不可见
platform: windows
source: R142
last_verified: 2026-11-14
-->

- 现象：`tauri dev` 启动后终端停在 `宠物核心就绪`，12 秒后报 `主窗口 12 秒内仍不可见：WebView2 初始化失败`，`EBWebView` 目录时间不更新、`%APPDATA%\com.xun.gently\logs` 没有当天日志、`gently.db` 也不更新。现场证据：`whoami /groups` 是 `Mandatory Label\Low Mandatory Level`，`icacls "src-tauri\target\debug\gently.exe"` 也是 `Low Mandatory Level:(NW)`，运行中进程令牌是 `S-1-16-4096`，`tasklist /fi "imagename eq msedgewebview2.exe"` 为空。
- 根因：标准登录令牌带 `TOKEN_MANDATORY_POLICY_NEW_PROCESS_MIN`，新进程 IL 取「父进程 IL」与「exe 文件 IL」的较小值，所以从 Medium 终端启动的 Low `gently.exe` 仍是 Low；MIC 规定 Low 进程不能写 Medium 对象，而 `%LOCALAPPDATA%\com.xun.gently\EBWebView` 与 `%APPDATA%\...` 都是 Medium，WebView2 因此无法初始化、日志也无法落盘。
- 规避：必须从「以管理员身份运行」的 PowerShell（High IL）先关闭所有 `gently.exe`，跑 `pwsh -File scripts/check-integrity.ps1 -Fix`（等价 `icacls "<仓库路径>" /setintegritylevel "(OI)(CI)Medium" /T`），再从普通 PowerShell（不是 DSH/受限终端）启动。只修 `esbuild.exe` 不够：根目录/构建产物/交付物要一起修，否则问题只是从 Vite 转移到 WebView2。编辑完成后再修复，或把项目复制到普通用户目录构建/运行，不要长期用管理员权限跑播放器。
- 验证：`icacls` 与 `whoami /groups` 显示 Medium，进程令牌 `S-1-16-8192`（日志 `进程完整性级别 integrity="Medium" rid=Some(8192)`）、出现 `msedgewebview2.exe`、`EBWebView` 时间更新、`logs` 出现当天文件、主窗口 12 秒内可见（R142 复测见 `release/screenshots/r142-desktop.png`）。

<a id="g81"></a>
## G81 最小化几分钟后「软件自己刷新了」：WebView 会冻结/丢弃后台页面

<!-- gotcha
area: windows
triggers: 软件自己刷新了, background throttling, freeze, discard, navigator.locks, gently:background-keepalive, backgroundThrottling, 路由回首页
platform: desktop
source: R144
last_verified: 2026-11-14
-->

- 现象：窗口放后台或最小化一段时间再回来，页面重新加载、路由回首页、播放与宠物位置状态重置，严重时界面卡住；不是应用自己调了 `location.reload()`。
- 根因：Chromium / WebView2 的 background throttling 会在页面隐藏约 5 分钟后 freeze 甚至 discard 整个页面，Tauri 的 `backgroundThrottling` 配置在 Windows / Android 上不生效。
- 规避：`utils/backgroundKeepAlive.ts` 首帧前 `navigator.locks.request('gently:background-keepalive', () => new Promise(() => {}))` 持锁阻止冻结/丢弃（老 WebView 静默跳过）；`tauri.conf.json` 三个窗口带 `--disable-background-timer-throttling --disable-backgrounding-occluded-windows --disable-renderer-backgrounding`，并保留 wry 默认的 `--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection`。恢复兜底：`sessionStorage` 记最后路由 + 启动标记（冷启动仍回首页）、宠物 `onMoved` 停稳后落盘锚点且 `showPetWindow` 对已可见窗口不重摆位、播放进度走 `gently:last-playback`（R113）。
- 验证：`navigator.locks.query()` 里能看到 `gently:background-keepalive`；最小化 ≥10 分钟回来路由、播放条、宠物位置都在，不再出现首页闪一下。
- check: none:外部根因（Chromium discard），无法自动化 2026-12-07

<a id="g90"></a>
## G90 Windows 唤醒后 WebView 前端被 Chromium 重载（外部根因）

<!-- gotcha
area: windows
triggers: 唤醒后重载, state 归零, Chromium 重载, tauri issues 8304, backgroundKeepAlive.ts, boot-splash, 睡眠唤醒, 任务栏恢复
platform: windows
source: R145
last_verified: 2026-11-14
-->

- 现象：Windows 11 上后台一段时间（睡眠/唤醒、任务栏恢复）后回到应用，前端 state 归零、看着像重启，但 Rust 侧进程与数据库没有重启（Tauri issue https://github.com/tauri-apps/tauri/issues/8304）。
- 根因：这是 Chromium/WebView2 在唤醒/恢复时的页面重载，不是 React 状态层能阻止的；应用层只能让重载可恢复、不可见。
- 规避：`utils/backgroundKeepAlive.ts` 首帧前持 Web Lock；`utils/lastRoute.ts` / `lastPlayback.ts` 恢复最后页面与暂停态播放；`index.html` 检测同会话 reload 直接隐藏 `#boot-splash`；`wakeMainWindow` 只 `unminimize + setFocus`，不再 `show()`。
- 验证：最小化 2 分钟、被其他窗口遮挡 20 秒均未复现；真正的睡眠/唤醒仍需用户现场日志才能继续定位。

<a id="g91"></a>
## G91 Alt+Tab 每次 visible 都无条件 unminimize 会惊动 WebView2

<!-- gotcha
area: windows
triggers: Alt+Tab, unminimize, visibilitychange, WebView2 重载, wakeMainWindow, isMinimized
platform: windows
source: R146
last_verified: 2026-11-14
-->

- 现象：用户切到 IDE/浏览器再切回，程序重载成启动状态；本地最小化/遮挡测试却复现不了。
- 根因：候选是 `wakeMainWindow()` 在每次 `visibilitychange=visible` 都调用 `unminimize()`，Tauri 把它翻译成一次窗口 restore，部分 WebView2 组合下会重新挂载控制器。
- 规避：先 `isMinimized()`，只有确实最小化才 `unminimize()`，其余只 `setFocus()`；同一套窗口恢复仍保留路由 / 暂停态播放 / 隐藏 reload 启动屏。
- 验证：Notepad 切走 2s 再切回，页面 marker 不变；真正睡眠唤醒仍无法本地复现。

<a id="g96"></a>
## G96 IDE 编辑后 Alt+Tab 回窗：黑屏 + 启动 loading（0×0 被当成 regular / 重载启动屏被藏掉）

<!-- gotcha
area: windows
triggers: Alt+Tab, 黑屏, loading, 启动屏, 0x0, innerWidth, shell mode, backgroundThrottling
platform: windows
source: R149
last_verified: 2026-12-05
-->

- 现象：在 IDE 里输入几秒后按 Alt+Tab 回到 Gently，整窗黑一帧到数秒并像重新启动；Tauri 与 Electron 都能复现，但 Rust 进程没有重启。
- 根因：三条叠加。①恢复瞬间 `window.innerWidth/innerHeight` 可能为 0×0，`useShellMode` 把它当 `regular`，真实尺寸（mini/regular）到位后整棵外壳**再重建一次**，与 WebView 合成层恢复撞车；②同会话重载时 `index.html` 用 `html.is-resuming #boot-splash{display:none}` 把启动屏藏掉，React 还没挂上时页面只剩 WebView 的黑色合成面；③`body` 有 `background-color` 过渡，而主题变量是 JS 后注入的，重载时 `transparent → #121212` 会形成 alpha 渐变（日志 `bodyBg` 0.016→1），就是「有外壳但没背景」的那几帧。
- 规避：`resolveStableShellMode()` 在尺寸不可用时**沿用上一次稳定形态**（sessionStorage 记一份，重载后接上）；`is-resuming` 时启动屏不再画图标遮罩，但 `body` 从**第一帧**就有不透明主题底且关闭背景过渡（`html.is-resuming:not([data-window]) body`）；启动屏淡出后移除 `is-resuming`，恢复用户主题。Electron 主窗口 `backgroundThrottling:false` + 非透明 `backgroundColor`；`visibilitychange` 只在「可见且没有焦点」时 `wakeMainWindow()`，Alt+Tab 已经拿到焦点就不再 `setFocus` 惊动 WebView2。
- 验证：打包版 Alt+Tab 往返（浅/深主题各一次）；`resolveStableShellMode('mini',0,0)==='mini'` 冒烟断言；生产 `dist` 不再产出 Pet/VinylStage chunk（另见 G94）。
- 诊断：Electron dev（`localhost:1420`）里出现 `navType=reload` 先看 `[vite] beforeFullReload`——改源码会整页重载，不是 Alt+Tab；打包版没有 HMR，才是真实现场。
- 注意：这不能阻止 Chromium 自己 discard 页面（G90/G81 的外部根因），但能让「恢复/重载」不再表现为黑屏，并把重建次数压到 0。

<a id="g98"></a>
## G98 本地曲目 id 变成 `local:/?/D:/…`：`\\?\` 被折叠坏了，点播放必失败

<!-- gotcha
area: windows
triggers: 本地音乐无法播放, local:/?/, \\?\, 路径前缀, 目录选择器, 扫描, local_tracks, 播放解析
platform: windows
source: R149
last_verified: 2026-12-05
-->

- 现象：本地曲目能列出，但点播放一定失败；核心日志/数据库里 `local_tracks.path = /?/D:/path/to/Music/…`，`id = local:/?/D:/…`；历史 ref 却是正常的 `local:D:/…`，于是最近播放还可能多一条。
- 根因：Windows 的 `canonicalize()` 返回 `\\?\D:\…`；`normalize_source_path_str()` 把 `\` 换成 `/` 得到 `//?/D:/…`，再把连续 `/` 折叠成 `/?/D:/…`。目录选择器把 `\\?\` 原样回填，扫描按这个字符串入库，文件实际打不开。
- 规避：新增 `paths::strip_windows_verbatim()`，`normalize_source_path_str()` 先剥 `\\?\` / `//?/` / 旧 `/?/D:`；`fsbrowse` 的 `analyze/display` 返回前也剥掉 verbatim 前缀；`Store::open` 调用 `repair_local_paths()` 修旧行（冲突时删重复行）。
- 验证：`strips_windows_verbatim_before_collapsing_slashes`、`repairs_legacy_verbatim_collapsed_paths` 单测；用真实 `%APPDATA%` 库副本跑 daemon，修复后 `playback.resolve` 返回 `audio/mp4` 回环地址，打包版点本地曲目 0:05/4:30 实听。

<!-- entries:end -->
