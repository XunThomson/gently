---
status: active
kind: architecture
last_verified: 2026-12-10
owner: gently
scope: 架构分册：沉浸页、播放条、发现页、桌面歌词、宠物（含控制面板 / 开发面板 / 独立启动）、OAuth、音频链路、i18n、推荐、确认、皮肤（§5 后半、§6–§8、§10）
tldr: 功能页的共性是「舞台 + 叠层 + 兜底」：沉浸页把控制收进 3D 系统窗口，播放条是顶边 SeekBar，宠物与歌词是独立窗口；宠物控制面板是普通窗口，开发面板只在 debug 构建运行时建窗。
---

# 架构：功能页（§5 后半、§6–§8、§10）

> 本册是[架构总览](ARCHITECTURE.md)的分册；`§N` 指原章节号。

## 5. 组件分层（续：页面与功能组件）

### 沉浸页（R147）

`/immersion` 是**按路由**切换的独立外壳（`App` 里 `location.pathname.startsWith('/immersion')`），
不是窗口尺寸形态：它没有侧栏 / 标题栏 / 播放条，所有功能项都在 3D 场景里（左下触发钮 → 系统窗口）。

```
┌──────────────────────────────────────────────────────────────┐
│                                                              │
│   歌词（左侧浮层：透视 6° + 上下渐隐 + 文字投影）             │
│                                        ╭─────────╮           │
│                              ╔═════════╡ 唱片盒  ╞═══════╗   │
│                              ║ SAO 系统窗口  │ 唱盘     ║   │
│                              ╚═══════════════════════════╝   │
│                                                              │
│  ◉ 触发钮（左下角发光圆钮；再点关闭）                          │
└──────────────────────────────────────────────────────────────┘
   整页 = 一块 Three.js 舞台（canvas 铺满 inset:0），歌词与窗口都是 3D 平面
```

- **整页一块舞台**：`VinylStage`（与发现页共用）以 `chrome=false`、`backdrop=false` 铺满视口，
  `composition="right"` 用相机的 `setViewOffset` 把唱盘 + 唱片盒推到画面右侧（左侧留给歌词），
  不移动模型 → 灯光 / 反射 / 阴影关系不变；墙面与地面放大到能覆盖整屏取景。
- **唯一常驻叠层是歌词**（`components/vinyl/overlay.ts`）：Billboard 平面（Canvas 贴图）
  **始终朝向相机**（`quaternion.copy(camera.quaternion)`）且贴在相机前方**固定距离**（6 个世界单位），
  视角旋转/移动时只看到正面、大小不缩放；当前行大而亮、上下渐暗，有翻译时下方小字。
  系统窗口打开时歌词整层压暗到 0（0.12 时仍有字形透过玻璃，像残影）。
- **SAO 系统窗口**（`components/vinyl/systemMenu.ts`）：左下角触发钮（白色发光圆钮，打开后变青色）
  唤起一块 2048×1280 CanvasTexture + ShaderMaterial 的窗口——深蓝半透明玻璃、青色辉光边框、
  细网格 + 扫描线 + 四角括号、标题栏 + 关闭钮；左半专辑信息（封面 / 曲名 / 歌手 / 专辑 / 时间），
  右半树形列表（收藏 / 最近 / 队列 / 歌单 / 本地 / 搜索，父项展开成歌曲子项），底部四键
  （上一首 / 播放暂停 / 下一首 / 退出沉浸页）。开合 = 缩放 + 淡入 + 切片抖动 / RGB 分离的故障闪烁，
  悬停行与按钮提亮、点击有高亮回弹。行命中用 raycast 平面 → uv → 画布矩形查表；
  窗口只在「正在打开且进度 ≥ 0.55」时可点；窗口开着时 `pick()` 一律先返回窗口命中，
  否则会被身后唱机实体键的 hitbox 抢走（Raycaster 无视可见性，见 G95）。
- **Bloom 只在需要时启用**：EffectComposer + UnrealBloomPass 只在 `systemMenu.needsPost()`
  （窗口打开 / 动画 / 闪烁）时走合成器，其余（含发现页 `/hot`）走 `renderer.render` 直渲染省 GPU。
- **交互真相在页面**：`systemOpen` / `playing` / `query` 在视图，3D 只订阅 `SystemData` 并按动作 key
  （`section:*` / `song:*` / `playlist:*` / `search:focus` / `play` / `prev` / `next` / `exit` / `close`）
  回报；搜索是页面里的隐藏 input（聚焦后键入内容画进窗口）；Esc / X / 再点触发钮三条关闭路径。
- **HTML 只作兜底**：Tab 可到达的隐藏按钮（聚焦才显形）、WebGL 失败时的歌词 + 传输条；
  页面 `data-system` 标记驱动遮罩与标题区的淡出（遮罩只剩左上径向，不压暗左下触发钮）。
- **唱片真的会转**：播放时按 33⅓ RPM（3.49 rad/s）旋转 `record`（标签、贴纸、边缘标记都在同一组），
  **不受 `prefers-reduced-motion` 影响**——转动是「正在播放」的核心表达；惯性/视差仍尊重该偏好。
  材质去塑料感：底座降低清漆、提高粗糙度；封套按纸（`roughness 0.95`、无金属反射）；唱片保留清漆光泽。
- **暗色舞台**：歌词 / 窗口 / 遮罩取 `components.immersion` 的 token，不随明暗主题翻转；
  否则浅色主题下浅色歌词会消失在暗房里。
- **封面**：`coverUrl` 换成封套正面 + 唱片中心标签（合成圆形 + 中心孔）；远端封面无 CORS 时
  保留程序化封面（G93）；窗口内的封面同样程序化回退。
- **空间不足**：< 760px 只收缩标题区，舞台保留（功能项都在 3D 里）；WebGL 失败时退回歌词 + HTML 传输条。

### 播放条结构（bottom）

```
┌─ SeekBar（贴顶边，bilibili 式：默认无焦点，悬浮放大并显示焦点；皮肤由
│   playerBar.progressThumbSkin = default | glow | ring 决定）───────────────┐
│  封面  标题 / 歌手·专辑 / 时长·来源   ♡ │ ⏮ ⏯ ⏭  elapsed/duration │ 循环 队列 功能 音量 │
└──────────────────────────────────────────────────────────────────────────┘
        ↑ 队列 / 功能抽屉从播放条上方展开（bottom: 100%）
```

- **歌曲信息**（封面 / 标题 / 歌手 / 专辑 / 时长 / 来源）随播放在播放条展示；
  歌词页是独立的「歌词舞台」（桌面居中 + 右侧功能栏 / 手机全屏控制），
  不再把功能塞回播放条。
- **播放列表抽屉**展示当前曲目与队列，点击即切换（`player.queue` 状态）。
- **功能抽屉**收敛功能性操作：收藏 / 下载 / 加入歌单 / 打开歌词页。

#### 手机播放条（R143 收敛）

```
┌──────────────────────────────────────────────┐
│ SeekBar（贴顶边，触屏上焦点常显）              │
│ 封面 标题/歌手                      ⏮  ⏯  ⏭  │
└──────────────────────────────────────────────┘
```

手机播放条只放四个位置：**主体（点进歌词页）/ 上一首 / 播放暂停 / 下一首**。收藏、下载、
歌单、播放模式、定时关闭、音源音质、队列全部在歌词页的底部操作 / 工具面板里。旧的「更多」
底部抽屉（`MobilePlayerSheet`）已删除——它在 WebView 里打不开，而且窄条里的按钮本来就难点。
在歌词页时外壳顶栏与播放条隐藏（`MobileShell` 的 `data-immersive`），歌词页自带
「收起 + 标题 + 进度 + 传输」；底部主导航保留。

#### 手机导航（R144 定稿）

**左侧抽屉**是手机唯一的主导航（搜索 / 本地 / 下载 / 最近 / 收藏 / 插件 / 主题 / 设置
8 项，`mobileNavItems`）；底部只留常驻播放条。歌词页由页面自己的传输控件取代播放条，
外壳顶栏隐藏，但导航仍是侧边抽屉（横滑/返回可回），**没有底部 tab**。

#### 后台保活与重载恢复（R144）

长时间最小化 / 切后台后，Chromium / WebView2 会冻结甚至**丢弃整个页面**（约 5 分钟），
回来时表现为「软件刷新回首页、状态重置、宠物位置丢失、卡死」。四层处理：

1. **Web Locks 保活**：`main.tsx` 在首帧前持有一个永不完成的 `navigator.locks` 请求
   （`utils/backgroundKeepAlive.ts`）。页面持有未释放的锁时 Chromium 不能冻结/丢弃它。
2. **WebView2 反节流参数**：`tauri.conf.json` 三个窗口统一带
   `--disable-background-timer-throttling --disable-backgrounding-occluded-windows
   --disable-renderer-backgrounding`（并保留 wry 默认的 `--disable-features=...`）。
3. **最后路由恢复**：`App` 把 `pathname+search` 写进 `sessionStorage` 与**带时间戳的
   localStorage 快照**；重载 / 恢复时用 sessionStorage，进程被杀后 30 分钟内重开则用快照
   回到原页，超过时限才按冷启动回首页。见 `utils/lastRoute.ts`。页面隐藏 / `pagehide` 时
   另写一次播放进度（`writeLastPlayback`），重开能接着播。
4. **宠物位置不重置**：宠物窗口在 `win.onMoved` 停稳 400ms 后把脚底锚点写进共享
   localStorage（走动也算），隐藏前再记一次；`showPetWindow` 对**已可见**的窗口不再重摆位。
   宠物数值本身在 `pet-core` 的 SQLite，最多丢 10 秒（200 tick 落盘一次），不会整只重置。

### 发现页 Three.js demo（R145）

`/hot`（发现页）已移除推荐 tab 与推荐列表，只保留一个 Three.js 场景
（`views/hot/components/DiscoverDemo.tsx`，raw three.js，无 R3F）。**手机端不进入该页**：
`MobileShell` 对 `/hot` / `/ranking` 统一重定向回手机主页，避免把桌面推荐/3D 场景套进手机壳。

- 暖色暗房 + 黑胶唱机（转盘/唱片/中轴/唱臂）+ 后景直立的程序化专辑封面；
- 封面纹理用 Canvas 2D 生成（15 条竖色条 + 底部大字），不加载外部版权图片；
- 拖拽在小角度内环绕，指针轻微视差；**不监听 wheel**，页面滚动照常；
- 唱片自转，`prefers-reduced-motion` 时停止；DPR 上限 2；卸载 dispose 所有 GPU 资源。

这个页面是**视觉/技术 demo**，不参与推荐数据与播放；原书架组件仍保留在仓库里但不再挂载。

### 桌面歌词窗口（第二个 WebView）

`tauri.conf.json` 里定义第二个窗口 `desktop-lyrics`（无边框、置顶、跳过任务栏、启动时隐藏），
URL 是 `index.html?window=desktop-lyrics`；`main.tsx` 按 query 决定挂载完整应用还是
`DesktopLyricsApp`，因此**构建产物只有一份**。

- 主窗口工具栏的「桌面歌词」按钮经 `windowService.toggleDesktopLyrics()` 显示/隐藏它；
  首次显示时摆在屏幕底部居中。
- 两个窗口是**独立 JS 上下文**，store 不共享：主窗口用窗口间事件
  `gently:lyrics:update` 推 `{title, artist, line, next, translation, playing, empty, source, themeMode,
  themePresetId, themeScheme, themeVars}`，歌词窗口监听渲染；行变化/播放态变化立即推一次，
  另有 1s 心跳兜底。
- 歌词窗口的关闭按钮隐藏窗口并推 `gently:lyrics:closed`，主窗口据此恢复按钮状态。
- 高亮行判断复用 `activeLyricIndex`（与歌词页同一份实现）；解析后的主题快照随载荷同步
  （独立 WebView 不会自动跟随主窗口的主题切换），窗口不再反向写主题模式。歌词窗口观感字段
  抽成公共控件 `LyricsWindowAppearanceFields`，供设置页与未来 pet 面板复用。
- 事件名用冒号分段（Tauri 字符集约束）；窗口权限在 `capabilities/default.json` 同时授予
  两个窗口（`allow-show` / `allow-hide` / `allow-set-position` / `allow-start-dragging` 等）。

### 桌面宠物（独立置顶小窗，开发名单项）

> R149 起宠物整体在开发名单 `pet` 里：生产构建不注册设置分组、不加载 `PetHost`/宠物窗口 chunk，
> Electron 打包态也不创建 `pet`/`pet-panel` 窗口。打开方式见 `docs/DEV-PLAN.md`。

`src/pet/` 定义 `PetDefinition`（`mount` / `dispose`）与只读的 `PetContext`
（播放快照 + 订阅）；`PetHost` 挂在外壳里——没有注册宠物时渲染 `null`，注册后给一个
覆盖窗口、默认 `pointer-events: none` 的容器由宠物自己挂 DOM。接口边界（纯本地、只读、
无商店、性能预算）见 `docs/adr/0007-versioning-and-pet-extension.md`。

宠物住在独立窗口 `pet`（`index.html?window=pet`，无边框 / 置顶 / 跳过任务栏），
窗口间只通过 `gently:pet:*` 事件同步：主窗口推播放快照，宠物窗口上报可交互区域和
锁定 / 走动状态。位置与几何的约定（`src/utils/petWindowPosition.ts`，纯函数）：

- **本体是唯一被夹进显示器的东西**；窗口是以本体为中心、四边各留一份
  `PET_HUD_RESERVE + PET_HUD_GAP` 的画布（本体在窗口中的位置是常量），本身允许越出屏幕。
  四边等距是必须的：只按脚底对称会让上方留白少一截，上方菜单会被窗口上沿裁掉。
- **HUD 槽位独立摆放**：贴左右边时放到本体内侧，否则优先上方 / 下方；槽位永远整块留在
  屏幕里，也永远不超出窗口画布，面板放不下不会反过来限制宠物能站哪。
- `edgeOverhang` 预留「贴边爬行」的越界距离（默认 0 = 本体整只可见）；宿主走动的边界
  按**本体**算，窗口只做同样的平移。
- **位移能力由动画声明**（R139）：`Frame.motion`（`none/walk/crawl`）来自 `animations[].motion`；
  宿主在 `pet.tick` 后同进程读 `Engine::motion`，`none` 时只发方向、不平移窗口，
  连续 6s 切不到可位移动画就放弃这一趟。旧包不声明 = 全部可走（零回归）。
- **养成账本**存在 `PetProfile.state_json`（xp/次数/连续天数/解锁），等级由只增的 xp 派生；
  不饿时喂食不加好感，每日有收益次数上限。
- **多素材（R150 / pet-core 1.1）**：`PetSpec.assets + animations[].media` 支持 GIF / APNG /
  动态 WebP；一个动画绑定一个文件，`frames=1`、`frameMs=逻辑时长`；sprite 仍是旧兼容路径。
  `pet.assets` 取全部素材，`pet.validate` 纯校验，`pet.export` 写完整包；schema v2 把旧 atlas
  迁移成 sprite asset。非 sprite 的命中区是外接矩形，look 仍只支持 sprite。
- 拖动 / 隐藏持久化的是**本体脚底锚点**（物理像素），不是窗口坐标。
- **宠物设置**是独立 Tauri 窗口（`pet-panel`，无边框 + 自绘标题栏）：标题栏
  `data-tauri-drag-region` 拖动、原生边框缩放、图钉/最小化/关闭；位置与尺寸存 localStorage，
  打开时 `placePetPanel` 判可见再夹回屏幕。R151 起页面容器是 `Page`，只做配置
  （当前宠物 / 尺寸 / 游走 / 锁定 / 窗口位置 / 隐藏），不读 growth、不调 interact/tick；
  Pet 2.0（运行时、设置、Studio）属开发态 `pet`：生产前端不注册/不产出，宿主仅在 debug/dev 建宠物窗口；`pet-core` 仍随二进制编译。
- **Pet Studio**（`pet-dev-panel`）只在 debug 构建由宿主在 setup 阶段创建隐藏窗口
  （原生标题栏；**必须显式带与 `tauri.conf.json` 各窗口相同的 `additionalBrowserArgs`**，
  否则 Windows WebView2 新建窗口报 `0x8007139F`，见 G99）。页面容器是 `Page`，内容是可视化编辑器：
  任意素材库 / 动画列表 / 条件-动作行为，图集布局与 fit；不预设动画名或交互槽位。
  2D 视口按 frameMs 实时播放，叠加网格 / alpha 命中框 / 选中框；拖本体改 fit.offset，
  角柄改 fit.scale，滚轮缩放、中键平移。
  生产构建里宠物窗口建窗代码被 `cfg(debug_assertions)` 排除，前端入口与 chunk 被
  `pet` 摇掉。
- **单独启动**：`pnpm pet:dev` 用 `src-tauri/tauri.pet.conf.json` 覆盖窗口表，只创建
  `pet` 与 `pet-panel`；宠物窗口带 `standalone=1` 自己进入启用态，不依赖主窗口与设置开关。

### 第三方授权（OAuth 2.0，端点由插件声明）

「用某站的收藏夹」= 用户装一个声明了该站授权端点的插件；应用**不内置任何第三方地址**
（ADR-0005 / ADR-0008）。

```
插件清单 @oauth（authorize / token / client / scopes / pkce / port）
  ↓
UI：插件管理 →「第三方授权」卡片
  ↓ auth.begin{pluginId}
核心 core/src/oauth.rs：绑 127.0.0.1:<随机口> 等回调 + 生成 state / PKCE(S256)
  ↓ 返回 {authorizeUrl, redirectUri, state, expiresAt}
前端 services/core.oauth.ts → fileService.openExternal（系统浏览器）
  ↓ 用户在授权页同意 → 302 到 http://127.0.0.1:<port>/callback?code=&state=
核心：校验 state → POST 换令牌 → 写 CredentialStore（键 `__oauth_token`）→ 推 `auth:changed`
  ↓
插件沙箱：oauth.getAccessToken()（过期就地续期）；命令层没有读令牌的出口
```

- **令牌不出核心**：`auth.status` 只回「是否已授权 / 过期时间 / scope」；凭据库的 `__` 前缀是
  宿主保留键，`credentials.get` 对插件一律返回 `undefined`。
- **回调只在本机**：`state` 不匹配 → 400 且不换令牌；等待上限 180s，端口与线程随后释放。
- **端点仍在白名单内**：授权/令牌域名必须写进插件 `@hosts`、只允许 HTTPS（回环 `127.0.0.1` 例外）。
- 机密客户端（client_secret）不支持；刷新令牌走 `refresh_token` 授权，不重开浏览器。

### 音频播放链路

```
view → store.player.play(track)
     → 歌词：services.libraryService.loadLyrics(track)
              **只有核心认识的插件源才问核心**（`isCoreSource`）：本地文件与内置演示源都没有
              插件，问了只会拿到 `not_found` 并在日志留下误导人的「插件未安装：local」；
              桌面端插件源：catalog.lyrics（核心 → 插件 getLyric）只交原文 →
                     utils/lyrics.ts 解析成行（LRC / 纯文本 / 译文对齐）
              浏览器：mock 生成，形状一致
     → 音源：services.catalogService.resolveUrl(track) → 桌面端 playback.resolve 返回
              **回环流代理**地址（http://127.0.0.1:<port>/m/<token>）；
              插件未安装时退回内置示例源（仅用于验证播放链路）
     → hooks/useAudioEngine：把 store 状态接到 services/audio.service.ts 的 <audio>
     → <audio> timeupdate → store.player.setProgress(elapsed, duration)
     → <audio> ended → store.player.next() → 结算本次播放（playback.report）
     → 音源不可用（播放失败 / 无地址）→ store.player.markUnplayable()
       → hooks/usePlayerEngine 接管，用模拟时钟推进进度
```

`player.playable` 是唯一开关：有真实音源时进度由音频引擎回写，没有时用回退时钟，
UI 无需关心差别。

**`Content-Type` 由代理决定，前端不做 Blob hack**：上游用 `application/octet-stream`
（或干脆不给）下发音频时，代理按**地址扩展名**补一个类型（`.m4s` → `audio/mp4`）；
上游给出具体类型时一律照抄。于是 `<audio>` 的 `src` 永远是代理 URL，不需要
「抓成 Blob 再强制 `audio/mp4`」那条路径（R11 删除）。


## 6. i18n

`src/i18n/locales/{zh,en}.json`，命名空间：
`app / nav / common / search / toolbar / sidebar / player / column / quality / source /
recommend / confirm / skin / errors / page.<页面>`。
组件内不出现中文字面量；冒烟测试校验「键集合一致」、「无死键」、「每个错误码都有 zh/en 文案」。

**错误文案走错误码，不解析 `message`**：契约把 `CoreError.message` 定义为**面向开发者**的说明
（会带字段名、上游原文、`details` 这类内部词），因此界面统一经
`src/i18n/errors.ts` 的 `errorText(t, error)`：按 `errors.<code 点号换下划线>` 取本地化文案，
查不到才退回 `message`（这样英文界面里不会混进中文，也不会冒出「sha256」之类的词）。
事件同理——`download:error` 事件带 `code`，下载页据此显示失败原因（`DownloadTask.errorCode`）。

## 7. 个性化推荐

```
本机数据（播放历史 + 收藏 + 本地曲库 + 自建歌单）
   ↓ core/src/recommend.rs（**唯一一份实现**）
口味画像：标签权重 + 歌手权重（播放次数取对数、12h 半衰期衰减、收藏加权）
   ↓ rank_tracks / rank_albums / rank_playlists
候选池（本机曲库 / 专辑 / 自建歌单）按命中强度排序
   ↓ 理由生成
可解释推荐理由：artist（因为你听过 X）/ tag（因为你喜欢某标签）/ trending（回落）
   ↓ recommend.home 命令 → services/recommend.service（桌面端）/ mock 预置数据（浏览器）
推荐页三个区块：单曲 / 专辑 / 歌单，每条都带 ReasonChip
```

- **打分算法只在核心一份**：`core/src/recommend.rs`（含 7 项单测）；前端的
  `src/utils/recommend.ts` 已随服务层切换**删除**，浏览器预览改用 `src/mock/recommend.mock.ts`
  的预置数据（形状与核心返回一致，视图不分支）；
- `recommend.home` **零外部请求**（ADR-0005：用户动作之前不发起任何外部请求）；
  **源侧推荐**是另一条显式命令 `catalog.recommend{source}`（插件自己的 `getRecommend`），
  在推荐页单列一栏「来自当前音源」，**按源路由**（核心认识的源走核心，内置演示源走本地实现）；
- **推荐反馈由界面显式上报**（`recommend.feedback`，append-only 落库、下次打分消费）：
  - 推荐卡片上的「不感兴趣」= `skip` + `progress: 0`（契约里唯一的显式负反馈动作）；
  - 播放器在**切歌 / 停止 / 播完**时按进度报 `skip`（`< 0.5`）或 `complete`（`≥ 0.9`）——
    核心的画像只消费播放次数与时间（不看 `playedSec`），不报的话「听 5 秒就切」与「完整听完」没有区别；
  - **暂停不算倾向**（去接个电话不该压低这首歌的权重），因此反馈单独用 `feedbackPlayId` 去重，
    与历史那条 `reportedPlayId` 分开。

## 7.1 播放历史：谁在写

```
播放（player.start / toggle / stop / 曲终切歌）
   ↓ services.reportPlay（playback.report）
实际播成的音源 + 真实播放秒数 + completed + 曲目快照
   ↓ core/src/library.rs（与 library.history.push **同一份实现**）
play_history 表 → 最近播放视图 / 推荐画像输入
```

- 前端**只有这一条**写历史的路径：`library.history.push` 是核心侧原语，由 `playback.report` 复用；
  两处都写会让同一首歌的播放次数被记两次（store 里的 `recordPlay` 因此只做乐观 UI）；
- 上报时机是「放完 / 被切走 / 暂停 / 停止」，因此记的是**真实听过多久**，不是开始播就记 0 秒。

## 8. 防误操作：二次确认

```
组件 → useConfirm()({titleKey, descKey, descParams, tone, onConfirm})
   ├── ui.confirmDestructive === true（默认）→ dialog 切片挂起请求
   │      → ConfirmHost 渲染 ConfirmDialog（Esc 取消 / Enter 确认 / 聚焦取消按钮 / Tab 环）
   │      → resolveConfirm() 执行 onConfirm
   └── false → 直接执行 onConfirm（用户显式关闭了提示）
```

已接入：删除歌单（侧边栏 / 歌单页）、卸载音源插件、清空播放列表、清空播放记录、
清理已完成下载、移除本地音乐、移除下载任务、删除皮肤。


## 10. 主题皮肤（复杂定制）

皮肤 = `presets.json` 的一个条目，可覆盖**任意令牌组**
（palette / scheme / layers / typography / radius / spacing / shadow / motion / zIndex / components），
未声明的字段继承 `theme.config.json`：

- 内置 11 套：配色类（暮光紫 / 深海蓝 / 青柠 / 樱花 / 暖阳 / 石墨）、
  密度类（紧凑 / 宽适）、复杂类（圆润 = 大圆角 + 柔和阴影 + 慢动效；
  锐利 = 小圆角 + 无阴影 + 快动效；高对比 = 更强边框字重 + 更大字号）；
- 用户导入：主题页「导入皮肤」读取 JSON → **桌面端由核心校验**（`skin.preview` 的结构 +
  **令牌键名白名单**，再看 `skin.install` 落盘）→ `installSkin`（立即应用）；
  「导出当前皮肤」优先用核心落盘的原文（`skin.export`）；自定义皮肤可删除（走二次确认）；
- 浏览器预览（无核心）退回 `src/theme/presets.ts` 的本地宽松解析 + store 持久化——
  两条路径返回**同一形状**（`SkinImportOutcome`），视图不分支；真机上一律以核心为准；
- 导入只做校验、不执行任何代码；解析失败给出具体原因，被拒的令牌键名**逐条列出**
  （`skin.token_rejected`，见[皮肤模型](contracts/media-skin-storage.md)）。
- **主题 CSS**：`css`（theme.css 合并）+ `data-theme-*` 钩子，过滤后注入；详见 [DESIGN-SYSTEM.md](DESIGN-SYSTEM.md)。
- **主题包（R87）**：皮肤 JSON 可带 `background:{kind:"video"|"web", file?, options?}`——
  背景属于皮肤，用户导入一套主题就该连背景一起得到。`file` 只是包内**纯文件名**（带路径一律拒绝，
  核心把它当作 `META_FIELDS` 里的元数据校验并原样存下）；素材本身留在用户机器上，由前端以
  `skin:<皮肤 id>` 存进 IndexedDB，切到该主题时自动应用（`hooks/useSkinBackground`）。
  自定义主题项页仍可微调背景自身的构图/不透明度；表面层级由 `layers` 与「层级」分组管理，系统级「减少动态效果时是否仍然播放」仍在设置页。

