---
area: ui
title: UI
when: 布局 / 浮层 / 移动端
keywords: 浮层, fixed, backdrop-filter
last_verified: 2026-11-14
status: active
owner: gently
scope: ui 领域踩坑（现象/根因/规避/验证）
tldr: 该领域踩坑条目；按触发词检索，勿整册顺读。
---

# UI GOTCHAS

<!-- toc:start -->
> 本目录由 `node scripts/docs-index.mjs` 生成，勿手改。

| ID | 结论 | 触发词 |
|---|---|---|
| [G08](#g08) | 内置皮肤必须由代码补 `builtin: true`，不能靠 `presets.json` 自觉 | 删除皮肤, builtin, presets.json, presets.ts |
| [G09](#g09) | 删掉皮肤令牌会让旧皮肤整份导入失败（`skin.token_rejected`） | skin.token_rejected, 皮肤导入失败, RETIRED_COMPONENT_TOKENS, 旧皮肤 |
| [G13](#g13) | `prefers-reduced-motion` 默认让视频背景整块不渲染 | prefers-reduced-motion, 视频背景, BackgroundVideo, data-video-bg |
| [G14](#g14) | 网页壁纸的脚本不能靠 iframe 沙箱断网 | 网页壁纸, iframe, sandbox, CSP |
| [G16](#g16) | `backdrop-filter` 会创建 stacking context，搜索面板被内容盖住 | backdrop-filter, stacking context, z-index, 搜索建议 |
| [G17](#g17) | 播放进度每 250ms 更新：整页订阅 `usePlayerState()` 会在负载时掉帧 | 掉帧, usePlayerState, timeupdate, 歌词页卡 |
| [G18](#g18) | 目录选择器 `webkitdirectory` 不能用 CDP 塞单文件验证 | webkitdirectory, setFileInputFiles, 目录选择, 自动化 |
| [G19](#g19) | 内容/抽屉透明度只改 surface token 的 alpha，别给容器 `opacity` | opacity, 透明度, surface-content, color-mix |
| [G21](#g21) | 异步「按选中项取列表」必须带请求代号，否则标签与内容错位 | 请求代号, seq, 竞态, 标签内容错位 |
| [G53](#g53) | 手机列表不能把桌面列压窄：要换一份两行式列定义 | 手机列表, 表格溢出, mobileTrackColumns, useShellMode |
| [G54](#g54) | `position: fixed` 整屏浮层不能放进带 `backdrop-filter` 的容器 | position: fixed, backdrop-filter, 包含块, 底部面板 |
| [G55](#g55) | 别拿铺满屏幕的 `<button>` 当遮罩：真机既不涂色也不收点击 | 遮罩, modal-scrim, 点外面关不掉, 真机不显示 |
| [G66](#g66) | 背景「加载慢 / 文字糊」的真凶：内置演示视频 + 全屏毛玻璃 | bgc.mp4, 背景加载慢, 文字糊, 字体重叠 |
| [G68](#g68) | 浮层打开时要压住底层按压态：同权重平局与 `:active` 测不出来 | data-overlay, 动画穿模, forcePseudoState, :active |
| [G71](#g71) | 「白屏」不等于「报错」：没有异常的白要主动检测 | 白屏, 无报错, window.onerror, 同色检测 |
| [G72](#g72) | `overflow: hidden` 不是「不能滚」：外壳被滚走就是白屏 | overflow: hidden, 白屏, scrollTop, focusin |
| [G80](#g80) | 歌词页要占满手机内容区：`height: 100%` 不够，得补齐 flex 链 | 歌词页, now-playing, data-immersive, min-height: 0 |
| [G84](#g84) | 底部面板下拉关闭只能绑抓手/标题，不能整块面板捕获 | 下拉关闭, useSwipeDownClose, onPointerDown, 底部面板 |
| [G88](#g88) | 歌词页「返回」不能 `navigate('/')`：会被最近路由快照弹回来 | 歌词页返回, navigate, useNowPlayingBack, 路由快照 |
| [G89](#g89) | StrictMode 复用 canvas 会让 3D demo 整块空白 | StrictMode, canvas, WebGL, forceContextLoss |
| [G92](#g92) | 行操作 `flex-wrap` 会把行高撑歪：空间不足要「收进竖向 ⋯」而不是换行 | 表格错位, ActionsCell, flex-wrap, 行高 |
| [G93](#g93) | 3D 舞台贴真实封面：纹理要 CORS，失败必须保留程序化封面 | 封面, TextureLoader, CORS, WebGL |
| [G95](#g95) | 3D 系统窗口：Raycaster 无视 `visible`，开着时窗口必须先于场景实体被拾取 | Raycaster, visible, 系统窗口, SAO |
<!-- toc:end -->

<!-- entries:start -->
<a id="g08"></a>
## G08 内置皮肤必须由代码补 `builtin: true`，不能靠 `presets.json` 自觉

<!-- gotcha
area: ui
triggers: 删除皮肤, builtin, presets.json, presets.ts, 内置皮肤, 皮肤删不掉
platform: desktop
source: R51
last_verified: 2026-11-14
-->

- 现象：内置皮肤卡片长出「删除皮肤」，点了提示已删除但卡片不动。
- 根因：`presets.json` 从未写 `builtin`，视图守卫 `!item.builtin` 失效；核心又不认识内置预设。
- 规避：`presets.ts` 给所有内置皮肤统一补 `builtin: true`，删除/导出读同一个标记。
- 验证：`pnpm smoke` 断言「内置预设全部带 builtin」；打包版内置卡片无删除入口。
- check: script:pnpm smoke

<a id="g09"></a>
## G09 删掉皮肤令牌会让旧皮肤整份导入失败（`skin.token_rejected`）

<!-- gotcha
area: ui
triggers: skin.token_rejected, 皮肤导入失败, RETIRED_COMPONENT_TOKENS, 旧皮肤, lyrics.activeFontSize, 令牌白名单
platform: desktop
source: R84
last_verified: 2026-11-14
-->

- 现象：旧版本导出/分享的皮肤在新版本导入时报 `skin.token_rejected`。
- 根因：核心用当前 `theme.config.json` 做白名单，任何未知键都让整份皮肤失败；R84 删除了 `lyrics.activeFontSize/activeBg/guideColor/guideWidth`。
- 规避：`core/src/skin.rs` 用有界 `RETIRED_COMPONENT_TOKENS` 白名单，接受但丢弃并给 warning；不能放宽成「未知键都接受」。
- 验证：`retired_lyric_tokens_are_accepted_but_dropped` 通过；旧皮肤可 preview/install 且不含退役键。
- check: none:目前无自动化检查 2026-12-08

<a id="g13"></a>
## G13 `prefers-reduced-motion` 默认让视频背景整块不渲染

<!-- gotcha
area: ui
triggers: prefers-reduced-motion, 视频背景, BackgroundVideo, data-video-bg, 减少动态效果, 没有video标签
platform: desktop
source: R85
last_verified: 2026-11-14
-->

- 现象：设置页显示已导入视频、`localStorage`/IndexedDB 都有数据，但页面没有 `<video>`、`data-video-bg` 也不存在。
- 根因：`BackgroundVideo` 默认尊重系统「减少动态效果」设置，直接返回 `null`，不是导入失败；设置页「减少动态效果 → 仍然播放」可显式覆盖。
- 规避：测试用 DevTools `Emulation.setEmulatedMedia` 把 `prefers-reduced-motion` 设为 `no-preference`，或把设置切到「仍然播放」/检查 `matchMedia(...).matches`。
- 验证：Chrome CDP 注入文件后 `video.src=blob:`、`readyState=4`、`data-video-bg="on"`。
- check: none:目前无自动化检查 2026-12-08

<a id="g14"></a>
## G14 网页壁纸的脚本不能靠 iframe 沙箱断网

<!-- gotcha
area: ui
triggers: 网页壁纸, iframe, sandbox, CSP, script-src, 实体编码, 自我导航
platform: desktop
source: R85
last_verified: 2026-11-14
-->

- 现象：以为 `sandbox` + CSP `connect-src 'none'` 就安全，但网页脚本仍可 `location = 'https://…'` 把 iframe 自己导航到外网，网络请求已经发生。
- 根因：`sandbox` 默认只禁止顶层导航，不禁止 iframe 自我导航；`navigate-to` 不是可依赖的 CSP 指令。
- 规避：只支持静态单文件 HTML/CSS——iframe `sandbox=""`、CSP `script-src 'none'`，并删掉全部 `meta`/`base`（不能只匹配 `http-equiv="refresh"`，实体编码可绕过）；带 JS/多文件的 Web 壁纸需独立 WebView 并在原生层拦导航。
- 验证：冒烟断言包装层同时含 `script-src 'none'`/`connect-src 'none'`，并移除实体编码的 `meta refresh` 与 `base`；导入含 `<script>` 的 HTML 时只显示静态部分。
- check: none:目前无自动化检查 2026-12-08

<a id="g16"></a>
## G16 `backdrop-filter` 会创建 stacking context，搜索面板被内容盖住

<!-- gotcha
area: ui
triggers: backdrop-filter, stacking context, z-index, 搜索建议, 下拉面板, 被盖住, dropdown
platform: desktop
source: R86
last_verified: 2026-11-14
-->

- 现象：搜索建议面板明明有 `z-index: dropdown`，榜单/表格仍画在它上面。
- 根因：标题栏用了 `backdrop-filter` 而成为独立的 stacking context，又没显式 z-index，后绘制的路由内容自然盖过整个标题栏层。
- 规避：标题栏加 `position: relative; z-index: var(--z-dropdown)`；面板 z-index 只在这个上下文内比较，不要给路由内容加更高 z-index 去压回来。
- 验证：打包版搜索「南」，建议面板完整盖住排行榜表格（`r86-search-overlay.png`）。
- check: none:目前无自动化检查 2026-12-08

<a id="g17"></a>
## G17 播放进度每 250ms 更新：整页订阅 `usePlayerState()` 会在负载时掉帧

<!-- gotcha
area: ui
triggers: 掉帧, usePlayerState, timeupdate, 歌词页卡, memo, 重渲染, PlayerSeekBar
platform: desktop
source: R86
last_verified: 2026-11-14
-->

- 现象：电脑负载高时界面掉帧，播放/歌词页尤其明显；只是暂停播放就缓解。
- 根因：`NowPlayingView` 直接 `usePlayerState()`，timeupdate 每次都重渲染整页（封面、标题、工具抽屉、歌词列表）；歌词行也没 memo，300 行全部参与 reconciliation。
- 规避：稳定数据用字段 selector，只让 `NowPlayingLyrics` 订阅 `elapsed/offset`；进度条/时间拆成 `PlayerSeekBar`/`PlayerTime`，歌词行、`SourcePicker`、`QualityPicker` 用 `memo`；背景在窗口失焦时暂停视频但保持挂载。
- 验证：`pnpm typecheck && pnpm smoke` 通过；真实负载下的 FPS/长任务仍需在 WebView2 里单独测，不能拿 headless 的 144fps 当作达标。
- check: none:目前无自动化检查 2026-12-08

<a id="g18"></a>
## G18 目录选择器 `webkitdirectory` 不能用 CDP 塞单文件验证

<!-- gotcha
area: ui
triggers: webkitdirectory, setFileInputFiles, 目录选择, 自动化, 还没有选择目录, webkitRelativePath
platform: desktop
source: R86
last_verified: 2026-11-14
-->

- 现象：用 `DOM.setFileInputFiles` 给 `webkitdirectory` 输入框塞 3 个文件，React 的 `onChange` 不把目录内容交出来，界面仍显示「还没有选择目录」。
- 根因：目录输入框要求一个目录选择结果，不是普通多文件列表，自动化塞单文件路径不等价。
- 规避：手动测试用原生目录选择器；自动化验证内联逻辑时可先临时移除 `webkitdirectory` 再塞多个文件（此时 `webkitRelativePath` 为空，按文件名解析）；打包版的原生目录选择器仍需人工走一次。
- 验证：`r86-wallpaper-assistant.png`；设为背景后 `index-inline.html` 的 iframe `srcdoc` 不含 `<script>`，且 `sandbox=""`。
- check: none:目前无自动化检查 2026-12-08

<a id="g19"></a>
## G19 内容/抽屉透明度只改 surface token 的 alpha，别给容器 `opacity`

<!-- gotcha
area: ui
triggers: opacity, 透明度, surface-content, color-mix, drawerOpacity, 文字变淡, backdrop-filter
platform: desktop
source: R86
last_verified: 2026-11-14
-->

- 现象：想调卡片/外壳透明度就直接给容器 `opacity`，文字、图标、边框一起变淡，违反「不包括字体」的要求。
- 根因：`opacity` 作用于整个渲染子树，它不是背景色属性。
- 规避：`BackgroundVideo` 在背景开启时直接写 `--surface-chrome`/`--surface-content`/`--surface-content-alt`/`--surface-elevated`（`color-mix(in srgb, var(--bg-surface) N%, transparent)`），不要复用主题 token 名（如新增 `--content-surface-opacity` 交 ThemeProvider 注入，切深浅色时会被同名重注入覆盖）。抽屉/浮层用独立的 `--surface-drawer`/`--surface-drawer-blur`（由 `drawerOpacity`/`drawerBlurPx` 驱动），虚化只改 `--surface-blur`/`--surface-drawer-blur`，不要 `filter: blur()`，0 时写 `none`。
- 验证：CDP 把内容透明度调到 20%、虚化 8px、抽屉 70%/4px，再点灯泡切深浅：滑杆值不变，`--surface-content` 仍是 `color-mix(... 20%, ...)`、`--surface-drawer` 仍是 `color-mix(... 70%, ...)`，卡片 alpha .2、搜索建议面板 alpha .7 且 blur 4，文字颜色不变（`r86-content-opacity.png`）。
- check: none:目前无自动化检查 2026-12-08

<a id="g21"></a>
## G21 异步「按选中项取列表」必须带请求代号，否则标签与内容错位

<!-- gotcha
area: ui
triggers: 请求代号, seq, 竞态, 标签内容错位, 迟到响应, 源收藏
platform: all
source: R87
last_verified: 2026-11-14
-->

- 现象：快速点两个 tab / 两个音源，标签停在 B，内容却是 A 的；收藏页「源收藏」稳定复现。
- 根因：响应没有序号，谁后到谁写 state，A 的请求比 B 慢就盖掉 B；另一类「collections effect + load effect」互相触发，会在换源瞬间用上一个源的参数发请求再被下一次覆盖。
- 规避：换源/换分类时先 `++seq` 并清空列表，回包时 `ticket !== seq` 丢弃过期结果；一条链（换源 → 取子列表 → 取第一页）收在一个 effect 里。
- 验证：`pnpm smoke` 的 `fake: 旧分类的迟到响应被丢弃（标签与内容不会错位）`（可控延迟的假宿主）。
- check: script:pnpm smoke

<a id="g53"></a>
## G53 手机列表不能把桌面列压窄：要换一份两行式列定义

<!-- gotcha
area: ui
triggers: 手机列表, 表格溢出, mobileTrackColumns, useShellMode, 360px, 列宽, 空表头
platform: android
source: R109
last_verified: 2026-11-14
-->

- 现象：搜索/本地等表格在真机竖屏（约 360 CSS px）下右侧被裁——标题列挤成省略号，「大小 / 操作」两列直接看不见（`r108-android-search.png`）。
- 根因：`table.config.tsx` 的列宽下限按桌面最小窗口 900、内容区约 612 算；手机没有 612，grid 各列按自己的 `minmax` 下限硬撑 → 溢出。
- 规避：手机上换一份列定义（`mobileTrackColumns`/`mobileColumns`）：主信息(1fr) + 时长 + ⋯，两行式，行内小按钮收进 `⋯ → 底部操作面板`（`components/ui/row-actions`），由 `DataTable` 按 `useShellMode()` 选，视图里不写 `@media`、也不用 `useViewport()`；桌面列定义不许为手机改宽度。
- 验证：`pnpm smoke` 中「桌面 7 列 key 序列」断言仍通过；真机竖屏表格右侧无裁切，空表头在 `data-layout="mobile"` 下隐藏。
- check: script:pnpm smoke

<a id="g54"></a>
## G54 `position: fixed` 整屏浮层不能放进带 `backdrop-filter` 的容器

<!-- gotcha
area: ui
triggers: position: fixed, backdrop-filter, 包含块, 底部面板, inset: 0, MobileShell, 面板位置错
platform: android
source: R109
last_verified: 2026-11-14
-->

- 现象：手机上的底部操作面板从表格行里 `position: fixed` 后，`inset: 0` 只覆盖表格/外壳自己，面板出现在页面中间而不是屏幕底部。
- 根因：`DataTable.container`/`MobileShell.shell` 的 `backdrop-filter` 会为 fixed/absolute 后代建立包含块，把整屏定位吃掉。
- 规避：面板宿主放到外壳外面一层（`MobileShell` 里的 `<RowActionsProvider>` 包住 shell，面板渲染成 shell 的兄弟节点），`position: absolute; inset: 0` 落到 `.app__content`（`position: relative`，整屏）；桌面歌词/宠物的窗口浮层同理不要塞进滚动容器。
- 验证：真机打开行操作面板，面板贴屏幕底部、遮罩覆盖整屏；读计算样式确认面板包含块是 `.app__content` 而非 `.table`。
- check: none:需真机或人工复现 2026-12-08

<a id="g55"></a>
## G55 别拿铺满屏幕的 `<button>` 当遮罩：真机既不涂色也不收点击

<!-- gotcha
area: ui
triggers: 遮罩, modal-scrim, 点外面关不掉, 真机不显示, 底部面板, 导航抽屉, 像素实测
platform: android
source: R109
last_verified: 2026-11-14
-->

- 现象：底部操作面板/导航抽屉的遮罩在浏览器预览正常，装到真机（Android 10）后完全看不见，列表一点没暗；点面板外空白也关不掉（遮罩 `onClick` 不触发）；像素实测 `#FFFFFF` → `#FFFFFF`（浏览器同一份 CSS 是 `#1E1E1E` → `#101010`）。
- 根因：问题在「button + 全屏 + 不涂色」这一组合；token、CSS、`inset: 0` 都正常（`dist` 里能 grep 到 `--modal-scrim`），同一 `background: var(--modal-scrim)` 从 `<button>` 挪到父 `<div>` 立刻生效。
- 规避：遮罩色永远画在容器 `<div>` 上，`<button>` 只当额外的 a11y 取消入口；关闭动作挂在根 `<div>` 的 `onClick`（面板自己 `stopPropagation`），再给一个显式的 ✕；`ConfirmDialog` 的「div 遮罩 + 按钮在弹窗里」结构是真机正常的样本，别先怀疑主题 token。
- 验证：真机打开抽屉/面板后 `adb exec-out screencap` 取样，遮罩区域应接近 `#1E1E1E` 而非 `#FFFFFF`；点面板外空白应关闭。
- check: none:需真机或人工复现 2026-12-08

<a id="g66"></a>
## G66 背景「加载慢 / 文字糊」的真凶：内置演示视频 + 全屏毛玻璃

<!-- gotcha
area: ui
triggers: bgc.mp4, 背景加载慢, 文字糊, 字体重叠, contentBlurPx, surface-blur, virtual:gently-bundled-bg
platform: android
source: R122
last_verified: 2026-11-14
-->

- 现象：真机背景「加载慢」：读 `localStorage['gently:ui'].background` 可见 `asset: null` 且 `kind: 'video'`，组件退回仓库内置演示视频 `src/assets/bgc.mp4`（100 MB+ 测试素材），启动就解码大文件，之后整屏才切成半透明 + 毛玻璃。
- 根因：默认落到内置演示视频；`contentBlurPx` 19px 的 `backdrop-filter` 又盖在会动的视频上，滚动时文字像被压成一片（「字体重叠」）。真机读 `--surface-blur` 可区分是透明度还是毛玻璃的锅（背景激活时 `--surface-chrome` 变成 `color-mix(in srgb, var(--bg-surface) 98%, transparent)`）。
- 规避：手机形态不使用内置演示视频（只认用户导入素材，没素材就不激活背景层）；手机默认 `--surface-blur: none`、内容/抽屉不透明度有 0.92 下限；背景层淡入（`layerIn`）；R123 起改用 `virtual:gently-bundled-bg` 虚拟模块，android 构建直接回 `null`，不拖累安装包与首装时间。
- 验证：真机读 `localStorage['gently:ui'].background` 与 `getComputedStyle` 的 `--surface-blur`/`--surface-chrome`，无导入素材时背景层不应激活；android 包内不再含 `bgc.mp4`。
- check: none:需真机或人工复现 2026-12-08

<a id="g68"></a>
## G68 浮层打开时要压住底层按压态：同权重平局与 `:active` 测不出来

<!-- gotcha
area: ui
triggers: data-overlay, 动画穿模, forcePseudoState, :active, 同权重, transition, 按压高亮
platform: android
source: R133/R134
last_verified: 2026-11-14
-->

- 现象：开抽屉 / 开行操作面板时，底下刚按过的那层还在跑 `:active` 高亮的回退过渡，透过半透明遮罩看着像「两层同时动」。
- 根因：外壳的 `[data-overlay='open'] .content [class*='row']:active` 与表格自己的 `.table[data-layout='mobile'] .row:active` 都是 0,4,0，平局按源码顺序而打包后的顺序不由我们决定（真机实测 `transition: none` 生效、`background-color` 没生效）；全局 `button:active` 又会把抽屉项与面板动作按钮一起压成透明。
- 规避：浮层打开时给 `<html>` 打 `data-overlay="open"`（`hooks/useBackToClose.ts`，抽屉与底部面板共用），只压被浮层盖住的那几层；行的覆盖写进 `DataTable.module.css` 紧挨被压的那条，并用 `html[data-overlay='open']` 提到 0,4,1。
- 验证：真机 CDP `CSS.forcePseudoState{forcedPseudoClasses:['active']}` 后读 computed：抽屉项/面板动作按钮保留 `--bg-active`，顶栏按钮/行/⋯ 透明；`document.getAnimations()` 过滤 `[role="dialog"]` 后浮层外 0 条动画（读值要等过渡结束或看 `transitionProperty`，`:active` 用注入事件测不出来）。
- check: none:需真机或人工复现 2026-12-08

<a id="g71"></a>
## G71 「白屏」不等于「报错」：没有异常的白要主动检测

<!-- gotcha
area: ui
triggers: 白屏, 无报错, window.onerror, 同色检测, 诊断横幅, #root, main 塌陷
platform: android
source: R137
last_verified: 2026-11-14
-->

- 现象：用户报「设置页切一下列表展示方式就白屏」，且**没有任何报错**——错误边界抓不到（React 没抛、`window.onerror` 没触发），只能主动判定「看起来是空的」。
- 根因：三种形态都要认——`#root` 可见文本接近 0；有文字但看不见（抽样文字元素，比对 `color` 与背后第一个不透明 `background-color`，三通道差值 < 24 视为同色，带 `background-image` 的祖先不算）；`main` 高度塌到 < 40px（有 DOM、没布局）。只认「`#root` 为空」会漏掉后两种。
- 规避：命中后不弹模态框（用户可能只是页面在切换），弹一条非模态横幅，给出判定原因 + 诊断快照（路由、视口、`#root`/`main` 的盒子与配色、`localStorage[gently:ui]`）并提供「复制诊断信息」；判定用宽限 + 时长——启动后先给 4 秒、页面隐藏时不判、连续空白 1.8 秒才报。
- 验证：真机上 `document.getElementById('root').style.display='none'` 与注入 `* { color: #fff } + body { background:#fff }` 两条都能触发；正常空态页（`/search`、`/recent`）不误报。
- check: script:pnpm smoke（白屏看门狗断言）

<a id="g72"></a>
## G72 `overflow: hidden` 不是「不能滚」：外壳被滚走就是白屏

<!-- gotcha
area: ui
triggers: overflow: hidden, 白屏, scrollTop, focusin, scrollIntoView, 外壳滚走, 滚不回来
platform: android
source: R137
last_verified: 2026-11-14
-->

- 现象：设置页点「列表展示方式」的选项后整屏变白、没有任何报错、DOM 也还在；真机量到 `main.scrollTop=1647` 的同时 `app.scrollTop=1653`，而 `.app` 只有 889 高（`scrollHeight=3235`），即外壳被滚走、内容被顶到屏幕上方，用户因 `overflow: hidden` 不接受手指滚动而滚不回来。
- 根因：`overflow: hidden` 只表示「不显示滚动条 / 不接受用户滚动」，它仍然是可编程滚动的容器；`element.scrollIntoView()`、以及「点击聚焦了一个隐藏的 `<input type=radio>`」都会让浏览器滚动所有可滚祖先来露出焦点元素；横向同理，长选项撑出 1px 溢出后聚焦让 `scrollLeft` 变 48.5、卡片左边被顶到 -37px。
- 规避：两层都要——外壳/内容区内部的滚动容器必须是唯一能滚的那个，长标签用 `flex-wrap` + `max-width: 100%`，控件不许撑破卡片；给 `.app`（三个外壳都算）挂「滚了就归零」的监听（`scroll` + 捕捉阶段 `focusin`），内容区也把 `scrollLeft` 钳回 0。
- 验证：同样的真实点击后 `app.scrollTop/scrollLeft` 必须始终为 0；`adb exec-out screencap` 的 PNG 大小是最快的判据（纯白 ~15 KB，正常页 200 KB+）。
- check: none:需真机或人工复现 2026-12-08

<a id="g80"></a>
## G80 歌词页要占满手机内容区：`height: 100%` 不够，得补齐 flex 链

<!-- gotcha
area: ui
triggers: 歌词页, now-playing, data-immersive, min-height: 0, pageFade, 高度塌陷, flex
platform: android
source: R143
last_verified: 2026-11-14
-->

- 现象：歌词页改「整页不滚、只有歌词滚」之后，手机上页面高度塌成内容高度，歌词只露几行，或把工具 tabs / 播放条顶出屏幕。
- 根因：`MobileShell` 的 `.content` 是 `flex: 1` + `overflow-y: auto`，下面还有一层带动画的 `.pageFade`（`display: block`、高度 auto），子元素写 `height: 100%` 时父级高度不是确定值，百分比高度按 auto 处理；`overflow: hidden` 只负责裁切，不会把高度算出来。
- 规避：`MobileShell` 在 `/now-playing` 给 `<main>` 打 `data-immersive="true"`，CSS 把 `.content` 改成 `display: flex; flex-direction: column; overflow: hidden`，`.pageFade` 与歌词页各 `flex: 1; min-height: 0`（少了 `min-height: 0`，flex 子项不收缩，内部滚动区会把父级撑开）；同类「整屏舞台 + 内部滚动」视图照这条链检查，不要用 `calc(100vh - 头部 - 播放条)` 硬算。
- 验证：真机进 `/now-playing`，量 `.content`/`.pageFade`/歌词页的 `clientHeight` 应填满内容区且外层 `scrollTop` 为 0，工具 tabs 与播放条仍在屏内。
- check: none:需真机或人工复现 2026-12-08

<a id="g84"></a>
## G84 底部面板下拉关闭只能绑抓手/标题，不能整块面板捕获

<!-- gotcha
area: ui
triggers: 下拉关闭, useSwipeDownClose, onPointerDown, 底部面板, 抓手, 手势冲突, 滚不动
platform: android
source: R145
last_verified: 2026-11-14
-->

- 现象：把 `onPointerDown` 挂在整个 sheet 上做下拉关闭，结果动作列表不能滚、输入框点不到（指针被面板抢走）；R139 的行操作面板已经踩过一次。
- 根因：整块面板捕获指针会把滚动与点按语义一起抹掉，只有抓手/标题这类没有滚动语义的区域才适合起手。
- 规避：抽成 `hooks/useSwipeDownClose`，只绑抓手/标题，按钮/输入/`[role=slider]` 上直接 return，移动超过 4px 才进入拖动、松手超过 80px 关闭；关闭按钮按 R145 要求移出底部面板，关闭只剩下拉、遮罩、系统返回；歌词页「上划打开侧边抽屉」绑在底部控制区空白处与顶栏，底部工具面板仍由按钮打开。
- 验证：真机在动作列表上滑动，列表正常滚动且面板不跟随；抓手上下拉超过 80px 关闭、不足则回弹，输入框与 `[role=slider]` 可正常点按。
- check: none:需真机或人工复现 2026-12-08

<a id="g88"></a>
## G88 歌词页「返回」不能 `navigate('/')`：会被最近路由快照弹回来

<!-- gotcha
area: ui
triggers: 歌词页返回, navigate, useNowPlayingBack, 路由快照, 收起, history.idx
platform: all
source: R145
last_verified: 2026-11-14
-->

- 现象：从路由恢复/深链直接进歌词页，点「收起」或下滑返回没反应，像手势失效。
- 根因：R145 给根路由加了「30 分钟内回最近页面」的快照，`useNowPlayingBack` 在无历史时调 `navigate('/')`，根路由又按快照（正是 `/now-playing`）重定向回来。
- 规避：栈底时直接去具体页面——手机用配置的主页（默认 `/search`），桌面回 `/ranking`；只有 `history.idx > 0` 才 `navigate(-1)`。
- 验证：直接打开 `/now-playing`，点收起 → `/search`（手机）/ `/ranking`（桌面）；正常从列表进入时后退仍回列表。
- check: none:目前无自动化检查 2026-12-08

<a id="g89"></a>
## G89 StrictMode 复用 canvas 会让 3D demo 整块空白

<!-- gotcha
area: ui
triggers: StrictMode, canvas, WebGL, forceContextLoss, WebGLRenderer, data-webgl, Three.js
platform: tauri
source: R145
last_verified: 2026-11-14
-->

- 现象：发现页 Three.js demo 在浏览器正常，桌面 Tauri 里只剩标题/提示与渐变，看不到唱机。
- 根因：`StrictMode` 在开发构建 setup → cleanup → setup，第一次 cleanup 的 `renderer.forceContextLoss()` 把同一个 `<canvas>` 的 context 弄丢，第二次 `new WebGLRenderer` 在 `getShaderPrecisionFormat` 读到 `null`，抛 `Cannot read properties of null (reading 'precision')`，catch 把整块标成 `data-webgl='unavailable'`。
- 规避：effect 里每次 `document.createElement('canvas')` 插到 stage 里、cleanup 移除，不再复用 React 的 canvas；WebGL 初始化失败仍保留 CSS 文案，不白屏。
- 验证：`pnpm tauri dev` 打开发现页 `data-webgl='ready'`，实图有唱机/封套；`pnpm typecheck` 与 smoke 通过。
- check: none:目前无自动化检查 2026-12-08

<a id="g92"></a>
## G92 行操作 `flex-wrap` 会把行高撑歪：空间不足要「收进竖向 ⋯」而不是换行

<!-- gotcha
area: ui
triggers: 表格错位, ActionsCell, flex-wrap, 行高, 空间不足, OverflowMenu, priority, DataTable
platform: desktop
source: R146
last_verified: 2026-11-22
-->

- 现象：窗口变窄后表格里数字与「播放/收藏/下载」垂直错位；操作列一换行，行高从 46 涨到 70+，同一张表行高参差。
- 根因：操作列写了固定下限 + `flex-wrap: wrap`，宽度不够时按钮折行；文字单元格垂直居中，于是与按钮行错开。固定下限之和一旦超过容器，整表横向溢出（老注释里那张「下限合计」的账只是在维护这个死结）。
- 规避：列声明 `priority` + `minWidth`，由 `DataTable` 按**容器实测宽度**裁决可见列 / 内联操作数；放不下的列值（只读）与动作一起进 `OverflowMenu`（**行尾竖向三点**）。操作列 `flex-wrap: nowrap`，每行内联数量一致 → 行高与基线对齐。容器宽度测不到（SSR/首帧）时不做收纳，避免「0 宽 = 全收」。
- 验证：900/1440 两档截图行高一致；`resolveTableLayout` 纯函数断言（宽/窄/无宽度/优先级）。
- check: none:需真机或人工复现 2026-12-08

<a id="g93"></a>
## G93 3D 舞台贴真实封面：纹理要 CORS，失败必须保留程序化封面

<!-- gotcha
area: ui
triggers: 封面, TextureLoader, CORS, WebGL, 沉浸页, VinylStage, canvas
platform: desktop
source: R146
last_verified: 2026-11-22
-->

- 现象：给 Three.js 唱片/封套贴「当前曲目封面」时，本地封面（回环代理）能显示，远端插件封面有的整块变黑或 WebGL 报 `SecurityError`。
- 根因：WebGL 纹理要求同源或带 CORS 头；`<img>` 能显示不代表能上传成纹理。核心回环代理对 `/cover/*` 与媒体流都带 `Access-Control-Allow-Origin: *`（`core/src/media.rs`），所以本地封面没问题；远端图由第三方服务器决定。
- 规避：`TextureLoader` 设 `crossOrigin='anonymous'`，**失败回调里保留程序化封面**（不抛、不留空白）；切换封面只换 `material.map`（不重建场景）；唱片中心标签另画一张「封面 + 边缘压暗 + 中心孔」的合成纹理，避免中轴穿过时看不到孔。
- 验证：浏览器预览用 mock 曲线（无远端图）确认程序化回退；带真实本地封面的桌面端实跑见 `release/screenshots/r146-immersion-unified.png` 同类截图。
- check: none:需真机或人工复现 2026-12-08

<a id="g95"></a>
## G95 3D 系统窗口：Raycaster 无视 `visible`，开着时窗口必须先于场景实体被拾取

<!-- gotcha
area: ui
triggers: Raycaster, visible, 系统窗口, SAO, 拾取顺序, Bloom, EffectComposer, TDZ
platform: desktop
source: R147
last_verified: 2026-12-02
-->

- 现象：窗口没打开时点场景也会命中窗口平面；窗口打开后点列表行，触发的是身后唱机键帽；给窗口加 Bloom 后发现页掉帧；进沉浸页直接 `ReferenceError: Cannot access 'composer' before initialization`（路由错误边界整页黑）。
- 根因：`Raycaster.intersectObjects` **不看 `visible`、也不看材质透明度**，透明窗口平面从创建起就能被命中，且 `hits[0]` 只是最近的命中、不保证是想要的那层；`EffectComposer` 每次 render 都过一遍全屏 pass，静止场景没必要付这份钱；composer 这类延迟初始化变量若在第一次 `resize()` 之后声明，会触发 TDZ。
- 规避：窗口命中加双门卫（`openTarget && progress >= 0.55`，动画过半才可交互）；`pick()` 在 `isOpen()` 时先找窗口命中并直接返回；Bloom 用 `needsPost()` 条件启用（打开 / 动画 / 闪烁才走 composer），其余直渲染（发现页同样）；composer 声明放在第一次 `resize()` 调用之前。
- 验证：CDP 逐行点中收藏 / 搜索 / 播放 / X；`sao-9-hot.png` 确认发现页无 Bloom、`anim-1-open-120ms.png` / `anim-3-close-140ms.png` 确认开合中途的故障闪烁；typecheck + smoke 642 通过。

<!-- entries:end -->
- check: none:目前无自动化检查 2026-12-08
