---
area: pet
title: 宠物
when: 窗口 / 动画 / 穿透
keywords: 透明窗口, 穿透, 拖不动
last_verified: 2026-11-14
status: active
owner: gently
scope: pet 领域踩坑（现象/根因/规避/验证）
tldr: 该领域踩坑条目；按触发词检索，勿整册顺读。
---

# 宠物 GOTCHAS

<!-- toc:start -->
> 本目录由 `node scripts/docs-index.mjs` 生成，勿手改。

| ID | 结论 | 触发词 |
|---|---|---|
| [G25](#g25) | 内部标记枚举的字段名不会跟着 `rename_all` 变 | serde, rename_all_fields, missing field text_key, pet.json |
| [G26](#g26) | 独立性守卫会把注释里的库名也算违规 | check:pet, 独立性守卫, 禁用标记, store.rs |
| [G27](#g27) | 白底 sprite sheet 直接当图集 = 一个白方块 | sprite, 图集, 白底, 抠图 |
| [G33](#g33) | 像素画按非整数比例缩放会出黑色颗粒 | 像素画, image-rendering: pixelated, 黑色颗粒, 非整数缩放 |
| [G35](#g35) | 「看着鼠标」只能由宿主轮询全局光标 | 看向鼠标, GetCursorPos, pointermove, gently:pet:look |
| [G36](#g36) | 自动点击穿透要按缩放因子折算坐标 | 高 DPI, scale_factor, hit_box, ignore_cursor_events |
| [G37](#g37) | 自动点击穿透必须覆盖每一块可交互区域 | 拖不动, drag-region, hit-areas, ignore_cursor_events |
| [G38](#g38) | 「程序摆放窗口」会被当成用户拖动，污染位置记忆 | 位置记忆, gently:pet-window-pos, onMoved, placePetWindow |
| [G39](#g39) | 拖动期间宿主必须停手：穿透切换会当场掐断拖动 | 拖动卡住, ignore_cursor_events, gently:pet:dragging, poll_once |
| [G42](#g42) | 素材各行角色比例不一致：用 fit 归一，别改图 | fit, 突然变大, 图集, 等比缩放 |
| [G43](#g43) | 拖动必须自己搬窗口，不能用 startDragging() | startDragging, setPosition, WM_NCLBUTTONDOWN, HTCAPTION |
| [G44](#g44) | 改完协议后「注入式鼠标事件拖不动窗口」不再成立 | 注入式输入, mouse_event, SendInput, DPI 感知 |
| [G45](#g45) | 动画切换要有确认期，否则会「闪一下」 | 动画闪烁, SWITCH_DELAY_MS, 确认期, 行为冷却 |
| [G46](#g46) | 「声明了但不生效」的字段比没有字段更坏 | minPetCoreVersion, pet.incompatible, SilentFor, 体积上限 |
| [G47](#g47) | 打断型动画必须「演完一遍」，否则等于没反应 | 打断型动画, interrupt, 确认期, 200–2000ms |
| [G82](#g82) | 宠物「位置重置」不是状态丢失，是锚点只在拖拽结束时存 | 位置重置, rememberPetAnchor, onMoved, 400ms 防抖 |
| [G85](#g85) | 宠物窗口「可见但空窗」：visible 不代表尺寸对 | 空窗, 透明区域, isVisible, petWindowDimensions |
| [G87](#g87) | 宠物 HUD 的透明画布会吃掉主窗口点击 | 点不动, should_ignore_cursor, menu_open, setIgnoreCursorEvents |
<!-- toc:end -->

<!-- entries:start -->
<a id="g25"></a>
## G25 内部标记枚举的字段名不会跟着 `rename_all` 变

<!-- gotcha
area: pet
triggers: serde, rename_all_fields, missing field text_key, pet.json, camelCase, 反序列化, textKey
platform: all
source: R88
last_verified: 2026-11-14
-->

- 现象：`pet.json` 里写 `"then": {"kind": "say", "textKey": "pet.idle"}`，反序列化报 `missing field text_key`，明明整个枚举都标了 `rename_all = "camelCase"`。
- 根因：`#[serde(rename_all = "camelCase", tag = "kind")]` 只改变体名（`playing` / `silentFor`），结构体变体的字段名不受它影响。
- 规避：再加 `rename_all_fields = "camelCase"`（serde ≥ 1.0.181，本机 1.0.229），或对每个字段单独 `#[serde(rename = "textKey")]`；凡是给用户/社区写的 JSON 格式都按 camelCase 锁一次。
- 验证：`cargo test -p pet-core` 通过（`invalid_specs_are_rejected_with_readable_reasons` 也用同一份 JSON）。
- check: test:cargo test -p pet-core

<a id="g26"></a>
## G26 独立性守卫会把注释里的库名也算违规

<!-- gotcha
area: pet
triggers: check:pet, 独立性守卫, 禁用标记, store.rs, 注释, gently_core, tauri::, verify
platform: all
source: R88
last_verified: 2026-11-14
-->

- 现象：`pet-core/src/store.rs` 的文档注释里写了「不要共用 `<音乐库文件名>`」，`pnpm check:pet` 直接失败。
- 根因：守卫按整个文件文本匹配禁用标记（`gently_core` / `tauri::` / 音乐库文件名），注释也在射程内——这是刻意的：一行注释往往是「以后就这么写」的开端。
- 规避：解释「为什么不要耦合」时用「音乐库」这类概念词，不写具体文件名/模块名；确实要在注释里提代码标识符就改写措辞，不要放宽守卫。
- 验证：`pnpm check:pet` 与 `pnpm verify` 的第 6 道检查均通过。
- check: script:pnpm check:pet

<a id="g27"></a>
## G27 白底 sprite sheet 直接当图集 = 一个白方块

<!-- gotcha
area: pet
triggers: sprite, 图集, 白底, 抠图, background-position, VP8L, 透明通道, atlas-matte
platform: desktop
source: R93
last_verified: 2026-11-14
-->

- 现象：宠物包导入成功、面板也显示它出战，但右下角出现的是「一张带底色的矩形图」。
- 根因：图集按原图逐格画（`background-position`），没有任何抠图；用户素材常是白底/黑底 png/webp，透明通道才是「只有角色」的前提，`VP8L` 的 webp 若无 ALPH 块就根本存不下透明。
- 规避：渲染前先判断「这张图有没有透明像素」，没有就用角落底色 + 容差抠成透明（`src/pet/atlas-matte.ts` 的纯函数 + `core-pet.ts` 里一次 canvas 处理，R96 起自动做）；容差 18/通道，全不透明的深色满幅图不抠，规范仍要求作者主动给透明图集（`docs/pet-package.md` §3）。
- 验证：`pnpm smoke` 四条断言（需要去底 / 只清底色像素 / 带 alpha 不动 / 深色不抠）；打包版实图 `release/screenshots/r93-pet-sprite.png` 里角色周围应是页面背景而不是白框。
- check: script:pnpm smoke

<a id="g33"></a>
## G33 像素画按非整数比例缩放会出黑色颗粒

<!-- gotcha
area: pet
triggers: 像素画, image-rendering: pixelated, 黑色颗粒, 非整数缩放, background-size, Math.round, 毛边
platform: desktop
source: R95
last_verified: 2026-11-14
-->

- 现象：宠物精灵在 96px 高（格子 208px，比例 0.46）下渲染，头发与翅膀上出现一圈黑色颗粒/毛边；把同一格从 PNG 里 1:1 裁出来放大看却完全干净。
- 根因：浏览器默认对图片做双线性/多相插值，像素画是硬边高频图，非整数比例下深色描边被采到半个像素上，和透明背景混成灰黑点，透明区残留的白色 RGB 会加重这个现象。
- 规避：整数倍缩放 + 关掉插值——显示高度取格子高的整数分之一（内置是 104px = 208/2）；`.body.sprite` 上 `image-rendering: pixelated`；背景偏移与 `background-size` 全部 `Math.round` 取整。
- 验证：`pnpm smoke` 的「按整数倍缩放 / 偏移取整」两条通过；`release/screenshots/r94-pet-window.png` 放大后无颗粒。
- check: script:pnpm smoke

<a id="g35"></a>
## G35 「看着鼠标」只能由宿主轮询全局光标

<!-- gotcha
area: pet
triggers: 看向鼠标, GetCursorPos, pointermove, gently:pet:look, 全局光标, look_dir, 16 向, emit_to
platform: windows
source: R99
last_verified: 2026-11-14
-->

- 现象：想在宠物里实现「看向鼠标」，但宠物窗口的 `pointermove` 只有在鼠标进到它自己的动态小窗时才有，鼠标在屏幕别处时前端什么都收不到。
- 根因：光标是系统级概念，WebView 只给它所在窗口里的事件，没有跨窗口的全局光标 API。
- 规避：宿主侧每 60ms `GetCursorPos`，用「窗口 `outer_position()` + `inner_size()`」（都是物理像素，与光标同单位）算相对窗口中心的角度，量化成 16 向（0 = 正上、顺时针），只有变化时才 `emit_to("pet", "gently:pet:look", dir)`；核心只做规范与透传（`pet.tick` 的 `look_dir` → `frame.look`），且只在待机时用 look 格。
- 验证：`GENTLY_LOG=debug` 启动后把光标分别放到宠物上方/右侧/左侧/下方，日志依次出现 `dir=0 / 4 / 12 / 8`；`cargo test -p pet-core --test look` 3 项通过。
- check: none:目前无自动化检查 2026-12-08

<a id="g36"></a>
## G36 自动点击穿透要按缩放因子折算坐标

<!-- gotcha
area: pet
triggers: 高 DPI, scale_factor, hit_box, ignore_cursor_events, getBoundingClientRect, 点击偏移, 物理像素
platform: windows
source: R100
last_verified: 2026-11-14
-->

- 现象：想让宠物窗口「只有精灵本体吃点击」，宿主拿光标位置和精灵矩形比，结果在高 DPI 屏幕上判定偏移了半个宠物。
- 根因：光标（`GetCursorPos`）与窗口位置/尺寸是物理像素，而前端量出来的 `getBoundingClientRect()` 是 CSS 像素；150% 缩放下两者差 1.5 倍。
- 规避：宿主侧用 `window.scale_factor()` 把精灵矩形折成物理像素再比，窗口大小同样取 `inner_size()`（物理）；另外要先设一个保守默认（还没收到矩形时当作整窗都是精灵），否则事件晚到时宠物会短暂点不到。
- 验证：`cargo test -p gently` 里的 `hit_box_respects_the_scale_factor`（1.0 / 1.5 两档 + 边界）通过；打包版日志在光标移到精灵外打出 `ignore=true inside=false`，回到精灵上打出 `ignore=false inside=true`。
- check: test:cargo test -p gently

<a id="g37"></a>
## G37 自动点击穿透必须覆盖每一块可交互区域

<!-- gotcha
area: pet
triggers: 拖不动, drag-region, hit-areas, ignore_cursor_events, pointerdown, 玻璃窗口, inside_any
platform: desktop
source: R102
last_verified: 2026-11-14
-->

- 现象：宠物窗口的拖动条「完全拖不动」，点宠物本体也拖不动，窗口像块玻璃。
- 根因：R100 的自动穿透只把精灵本体登记成可交互区域，拖动条不在里面 → 宿主把整窗设成 `ignore_cursor_events(true)` → 拖动条永远收不到 `pointerdown`，`data-tauri-drag-region` 与 `startDragging()` 都不会被触发。
- 规避：可交互区域改成多块矩形列表（`src/pet/hit-areas.ts` 统一登记与去重上报），宿主 `inside_any` 任意一块命中就不穿透，本体按住移动 > 5px 才开始拖并在拖完吞掉那次 `click`；R103 起去掉了拖动条，当前热区是本体 / 悬停状态卡 / 右键菜单，菜单打开时暂停自动穿透、其余透明区仍穿透。
- 验证：光标放到宠物身上 → `inside=true`，放到窗口空白 → `inside=false`，打开菜单后按钮持续可点；注入式 `mouse_event` / `SendInput` 驱动不了系统拖动，所以「拖一下窗口真的跟着走」只能人工确认（见 G44）。
- check: none:目前无自动化检查 2026-12-08

<a id="g38"></a>
## G38 「程序摆放窗口」会被当成用户拖动，污染位置记忆

<!-- gotcha
area: pet
triggers: 位置记忆, gently:pet-window-pos, onMoved, placePetWindow, 启动位置, localStorage, gently:pet-window-placed
platform: desktop
source: R102
last_verified: 2026-11-14
-->

- 现象：宠物偶尔出现在主窗口旁边的奇怪位置，而不是右下角或上次拖到的地方。
- 根因：宠物窗口在创建时会先出现在系统给的默认位置，`onMoved` 立刻把它写进 `gently:pet-window-pos`；等 `placePetWindow` 再摆到右下角时，记忆里已经是那个默认位置了。
- 规避：摆放之后立刻把「这次是程序摆的」记进 `gently:pet-window-placed`；当前已移除高频 `onMoved` 持久化，只在用户拖动结束与窗口隐藏时写位置。
- 验证：重启后宠物稳定出现在上次记住的位置（或右下角），且拖动时观察 localStorage 不再持续写入。
- check: none:目前无自动化检查 2026-12-08

<a id="g39"></a>
## G39 拖动期间宿主必须停手：穿透切换会当场掐断拖动

<!-- gotcha
area: pet
triggers: 拖动卡住, ignore_cursor_events, gently:pet:dragging, poll_once, 穿透切换, 要点两次, pointermove
platform: desktop
source: R104
last_verified: 2026-11-14
-->

- 现象：按住宠物本体拖动，窗口跟着走一两帧就「卡住」，松手后宠物也不响应了（要点两次才活）。
- 根因：宿主 60ms 轮询按光标是否在精灵矩形内决定穿透，系统窗口拖动时窗口位置更新滞后于光标，快速拖动的那几十毫秒里光标已经出了矩形 → `set_ignore_cursor_events(true)` → 下一次 `pointermove` 根本到不了 webview。
- 规避：前端判定「开始拖」时先发 `gently:pet:dragging {dragging:true}`，`startDragging()` 返回后（或窗口失焦）发 `false`；宿主在 `DRAGGING` 为真期间既不切穿透、也不自己走动（`poll_once` 里直接 return）。
- 验证：日志里拖动期间没有 `宠物窗口点击穿透状态切换`，拖完能立刻再点（不用点第二次）。
- check: none:目前无自动化检查 2026-12-08

<a id="g42"></a>
## G42 素材各行角色比例不一致：用 fit 归一，别改图

<!-- gotcha
area: pet
triggers: fit, 突然变大, 图集, 等比缩放, spriteLayer, overflow: hidden, lookRows, 底部对齐
platform: desktop
source: R105
last_verified: 2026-11-14
-->

- 现象：待机 → 跑/跳 时宠物突然变大（内置素材的「跑」那一行比「待机」高 19%，「失败/等待」两行是头部特写、头比别人大 20%）。
- 根因：素材是分几批画的（或 AI 生成），同一张图集里各行角色的实际比例不一致，而渲染层按「整格等高」画，比例差就直接表现成大小跳变。
- 规避：`pet.json` 的 `animations[].fit{scale,offsetX,offsetY}`（见 `docs/pet-package.md` §3.1）做整行等比缩放 + 底部对齐，盒子取所有行里最大的那一格（放大也不裁切，内置实测 0.8–1.08），`lookRows` 不受 `fit` 影响；背景必须挂在格子大小的图层 `.spriteLayer` 上并 `overflow: hidden`，否则会露出图集里相邻格子的像素。
- 验证：切到「跑 / 失败」行截图与待机对比，角色高度应一致；放大图集边缘看背景是否只覆盖当前格（右侧不应多出半个身子）。
- check: none:需真机或人工复现 2026-12-08

<a id="g43"></a>
## G43 拖动必须自己搬窗口，不能用 startDragging()

<!-- gotcha
area: pet
triggers: startDragging, setPosition, WM_NCLBUTTONDOWN, HTCAPTION, devicePixelRatio, 拖动动画, requestAnimationFrame
platform: desktop
source: R105
last_verified: 2026-11-14
-->

- 现象：拖宠物像在拖一个看不见的窗口边框，拖动过程中没法播动画（想加「被拎起来」的动作也没处放）。
- 根因：`getCurrentWindow().startDragging()` 是系统级拖动（`WM_NCLBUTTONDOWN` + `HTCAPTION`），它把事件循环交出去直到松手——JS 在这期间不跑，画面就是冻的。
- 规避：按下时记住「屏幕坐标 + 窗口位置」，`pointermove` 里自己算新位置并用 `setPosition(PhysicalPosition)` 挪窗口（`requestAnimationFrame` 合并，一帧最多一次 IPC），位置按屏幕坐标差 × devicePixelRatio 算而不能用「当前窗口位置 + 增量」（IPC 异步会累积漂移）；同时发 `gently:pet:dragging` 让宿主不切穿透、不自己走动。
- 验证：拖动时动画在播，松手位置与指针 1:1 跟随且偏差不随拖动时长累积；日志中拖动期间没有 `宠物窗口点击穿透状态切换`。
- check: none:目前无自动化检查 2026-12-08

<a id="g44"></a>
## G44 改完协议后「注入式鼠标事件拖不动窗口」不再成立

<!-- gotcha
area: pet
triggers: 注入式输入, mouse_event, SendInput, DPI 感知, SetProcessDpiAwarenessContext, SetWindowPos, 拖了没反应, 自动化验收
platform: windows
source: R105
last_verified: 2026-11-14
-->

- 现象：R102 的结论「注入式输入驱动不了窗口拖动，只能人工确认」已不成立——拖动改成 JS 自己挪窗口后，`mouse_event` + `SetCursorPos` 能完整驱动它，实测指针走 (-120,-72)、窗口跟 (-120,-72)，1:1 跟手。
- 根因：那条旧结论是系统拖动（`startDragging()`）时代的事实；现在窗口位置由 JS `setPosition` 更新，注入事件与真实指针走同一条 `pointermove` 路径。
- 规避：PowerShell 默认 DPI 未感知，枚举出来的窗口矩形是虚拟化的（1.25 倍下差 20%），脚本开头先 `SetProcessDpiAwarenessContext(-4)`；宠物窗口可能正好落在主窗口后面，先用 `SetWindowPos` + `BringWindowToTop` 把它摆到可见位置再操作。
- 验证：跑一次注入式拖动，指针位移与窗口位移应同为 (-120,-72)；未设 DPI 感知时同一坐标点不到宠物本体，表现为「拖了没反应」。
- check: none:目前无自动化检查 2026-12-08

<a id="g45"></a>
## G45 动画切换要有确认期，否则会「闪一下」

<!-- gotcha
area: pet
triggers: 动画闪烁, SWITCH_DELAY_MS, 确认期, 行为冷却, transition.rs, interrupt, 60ms 轮询, 迟滞
platform: desktop
source: R105
last_verified: 2026-11-14
-->

- 现象：走动过程中动画「跑 → 待机 → 跑」闪一帧。
- 根因：走动方向是宿主每 60ms 报一次的值，光标擦过宠物、窗口被挪动都会让某一拍报回 0，核心拿到 0 就立刻切 `idle`，下一拍照旧切回 `run`；另外行为表有冷却，「靠重复触发来计时」不可靠。
- 规避：状态类动画每拍独立算一次「应该是什么」（忽略行为冷却），同一个目标连续满 `SWITCH_DELAY_MS = 160ms` 才切，`play` 带 `"interrupt": true` 的（点击、换歌）当拍就切；宿主侧另加迟滞，光标连续 10 拍（≈0.6s）都在宠物身上才暂停走动。
- 验证：`pet-core/tests/transition.rs` 四项通过（单拍抖动不切、持续状态按确认期切、抖动不重置确认期、`interrupt` 当拍生效）。
- check: none:目前无自动化检查 2026-12-08

<a id="g46"></a>
## G46 「声明了但不生效」的字段比没有字段更坏

<!-- gotcha
area: pet
triggers: minPetCoreVersion, pet.incompatible, SilentFor, 体积上限, 512 KiB, version.rs, silence.rs, 暂不生效
platform: desktop
source: R106
last_verified: 2026-11-14
-->

- 现象：宠物包的 `minPetCoreVersion` 写了也不影响安装；`Condition::SilentFor{ms}` 实现成「没在播就算」，`ms` 形同虚设。
- 根因：两处都是「先把字段接进来、语义留到以后」的半成品——文档写着能力，代码里没有对应行为。
- 规避：要么真做，要么在文档里写「暂不生效」；这一轮做成真的——`version` 必须能解析成 `x.y.z`，`minPetCoreVersion` 高于本机核心报 `pet.incompatible`（界面有本地化文案），静默只累计「没在播」的时间且恢复播放立刻归零，`pet.json` 原文 512 KiB / 图集 8 MiB 都在落库之前检查。
- 验证：`pet-core/tests/version.rs`（6 项）与 `pet-core/tests/silence.rs`（3 项）通过；装一个声明高于核心版本的包，应被 `pet.incompatible` 拒绝并显示本地化文案。
- check: none:目前无自动化检查 2026-12-08

<a id="g47"></a>
## G47 打断型动画必须「演完一遍」，否则等于没反应

<!-- gotcha
area: pet
triggers: 打断型动画, interrupt, 确认期, 200–2000ms, jump, inspect, 抖一下, transition.rs
platform: desktop
source: R106
last_verified: 2026-11-14
-->

- 现象：点了宠物（`jump`）或换歌（`inspect`），画面只抖一下又回到待机。
- 根因：R105 的「160ms 确认期」对所有切换生效，包括刚被 `interrupt` 切过去的反应动作；下一拍状态机算出「现在是待机」，160ms 后就把反应动作覆盖了。
- 规避：`interrupt` 切换时记下「至少演到什么时候」（`frames × frameMs`，夹在 200–2000ms），这段时间里状态机不接管画面；状态类动画仍走 160ms 确认期，两者互不干扰。
- 验证：`pet-core/tests/silence.rs` 的 `zero_milliseconds_...`（当拍切换）与 `pet-core/tests/transition.rs` 的 `interrupt_actions_switch_on_the_same_tick` 通过。
- check: none:目前无自动化检查 2026-12-08

<a id="g82"></a>
## G82 宠物「位置重置」不是状态丢失，是锚点只在拖拽结束时存

<!-- gotcha
area: pet
triggers: 位置重置, rememberPetAnchor, onMoved, 400ms 防抖, showPetWindow, isVisible, pet_watch, 锚点
platform: desktop
source: R144
last_verified: 2026-11-14
-->

- 现象：宠物自己走动后，页面被重载 / 主窗口重开桥，宠物突然回到上次拖拽的位置（甚至另一角）。
- 根因：`rememberPetAnchor` 只在拖拽结束和点「隐藏」时调用，`pet_watch` 走动时直接搬窗口、从不更新锚点；主窗口重载后 `showPetWindow` 又无条件 `placePetWindow`，于是按旧锚点重摆。
- 规避：宠物窗口监听 `win.onMoved`（400ms 防抖）把当前脚底锚点写 localStorage（两个窗口同源），`visibilitychange` 隐藏前再记一次；`showPetWindow` 先 `isVisible()`，已可见就只 `show()`，不再 resize/place。宠物数值本来就在 `pet-core` 的 SQLite（200 tick 落盘），不需要跟着页面走。
- 验证：让宠物自己走一段后重载主窗口，宠物应停在被重载前的位置而不是上次拖拽处；走动过程中 localStorage 的锚点应随 `onMoved` 持续更新。
- check: none:目前无自动化检查 2026-12-08

<a id="g85"></a>
## G85 宠物窗口「可见但空窗」：visible 不代表尺寸对

<!-- gotcha
area: pet
triggers: 空窗, 透明区域, isVisible, petWindowDimensions, 看门狗, 6 秒, 200×160, data-pet-host
platform: desktop
source: R145
last_verified: 2026-11-14
-->

- 现象：设置里宠物开关是开的，宠物窗口也在，但只有一块透明区域（宠物像消失了）。
- 根因：WebView 初始化失败时窗口停在 200×160 的错误页；DPI / 显示器变化后旧尺寸与新内容不匹配；`showPetWindow` 旧实现只要 `isVisible()` 为真就跳过 resize，`show()` 不会把空窗变成正常尺寸。
- 规避：`showPetWindow` 比较 `innerSize` 与 `petWindowDimensions(petBodyForSize(size)) * scale`，不对就重设并重新摆位；最小化先 `unminimize`，再 `setAlwaysOnTop(true)` + `show`。宠物窗口另有 6 秒空窗看门狗：`active=true` 但没有 `[data-pet-host]` 时只重载一次。
- 验证：WebView2 里把宠物窗口手动改成 200×160，再 reload 主窗口，窗口会自动回到 920×937；正常尺寸下 reload 不改变窗口坐标（不再「位置重置」）。
- check: none:需真机或人工复现 2026-12-08

<a id="g87"></a>
## G87 宠物 HUD 的透明画布会吃掉主窗口点击

<!-- gotcha
area: pet
triggers: 点不动, should_ignore_cursor, menu_open, setIgnoreCursorEvents, 透明 HUD, 920×937, HITBOX, 热区
platform: desktop
source: R145
last_verified: 2026-11-14
-->

- 现象：桌面歌词页右上角图标、播放条、标题栏按钮「点不动」；点一下宠物就恢复。
- 根因：宠物窗口是 920×937 的透明 HUD 画布，菜单/卡片打开时 Rust 的 `should_ignore_cursor(locked, menu_open, inside)` 旧逻辑是 `locked || (!menu_open && !inside)`——菜单一开整窗都不穿透，透明区域变成一块盖住主窗口的玻璃。
- 规避：改成 `locked || !inside`，只认真实热区（本体 / 状态卡 / 卡片 / 面板）；`showPetWindow` 显示时先 `setIgnoreCursorEvents(true)`，由 `pet_watch` 按热区放开；`HITBOX` 还没到时只把窗口中心 30% 当本体，不再「整窗可点」。
- 验证：宠物卡片/面板打开时，主窗口标题栏主题按钮、歌词页图标、播放条仍可点。

<!-- entries:end -->
- check: none:目前无自动化检查 2026-12-08
