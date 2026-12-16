---
status: active
kind: architecture
last_verified: 2026-12-14
owner: gently
scope: 架构分册：主题与样式元数据、集中式状态、外壳与歌词页（§2、§3、§5 前半）
tldr: 样式元数据只有 theme.config.json / presets.json / app.config.ts 三处；主题解析成 CSS 变量，组件只写 var(--token)。状态集中在 store 切片，视图只订阅 selector。外壳按窗口尺寸分形态，歌词页只做歌词。
---

# 架构：界面（§2、§3、§5 前半）

> 本册是[架构总览](ARCHITECTURE.md)的分册；`§N` 指原章节号。

## 2. 主题与样式元数据

**三个配置文件的唯一分工**（索引见 `src/config/README.md`）：

| 文件 | 内容 | 生效时机 |
|---|---|---|
| `src/config/theme/theme.config.json` | 全部**样式元数据**：palette / scheme / **layers** / typography / radius / spacing / shadow / motion / zIndex + 31 个组件组度量 | 运行时（注入 CSS 变量） |
| `src/config/theme/presets.json` | 主题市场预设：可覆盖 palette / scheme / **layers** / components（密度与布局） | 运行时（切换预设立即生效） |
| `src/config/app.config.ts` | **行为与规模**：窗口、播放器步长、列表条数、下载引擎、mock 规模与延迟 | 构建期 |

```
theme.config.json          presets.json                app.config.ts
   ├── palette                ├── palette（覆盖）           ├── window
   ├── scheme.light|dark      ├── scheme（覆盖）            ├── player（步长/阈值）
   ├── typography             ├── components（密度覆盖）    ├── list（条数上限）
   ├── radius / spacing       └── swatches（预览色块）      ├── download / lyrics
   ├── shadow / motion                                     ├── mock（数据规模）
   ├── zIndex                                              └── latency
   └── components（31 组）
        ↓  resolveAppearance({mode, scheme, presetId, customSkins})  ← 唯一解析入口（按组浅合并，未声明字段继承）
        ↓  buildCssVars(config, scheme)
   CSS 变量（--table-row-min-height、--lyrics-font-size、--desktop-lyrics-line-font-size …）
        ↓  ThemeProvider / applyInitialTheme() / 独立歌词窗口桥接
   <html style="--…"> + data-theme + data-preset + color-scheme
```

规则：

- CSS Module 只写 `var(--token)`，**不写字面量颜色/尺寸**。
- 需要新的可见样式 → 先在 `theme.config.json` 加字段，再在 `tokens.ts` 映射，再消费（步骤见 `src/config/README.md`）。
- 组件 token 支持 `{text.primary}` / `{brand.soft}` / `{status.danger}` / `{scrim}` 形式的语义引用，由 `resolveTokenRef` 解析。
- 深浅色不写 `@media (prefers-color-scheme)`，由 provider 换 scheme 并重写变量。
- **外壳读取解析后的主题**（`useTheme().config`），因此密度预设能改变标题栏 / 侧边栏 / 播放条尺寸。
- 主题解析只走 `resolveAppearance`：ThemeProvider、首屏初始注入与独立歌词窗口拿到同一份 scheme/config；导入预设时同步核心激活标记，切换皮肤时背景由 `App` 的全局 `useSkinBackground` 统一应用。

### 两个入口，职责不重叠

| 入口 | 图标 | 作用 | 状态 |
|---|---|---|---|
| 明暗背景 | 灯泡 | light ⇄ dark 一键切换 | `ui.themeMode` |
| 主题市场 | 调色板 → `/theme` | 浏览/应用/导入/导出主题包；`/theme/customize` 编辑背景、歌词窗口等 | `ui.themePresetId` |

`ui.themeMode` 与 `ui.themePresetId` 通过 `store/persist.ts` 落到 localStorage，
`applyInitialTheme()` 在 React 挂载前读取并注入，避免首屏闪烁。主题模式回到设置；主题市场负责主题包，`/theme/customize` 负责背景、歌词窗口与层级/组件细节，设置页其余内容只保留与主题无关的行为、数据与系统设置。主题页的浅/深色预览是临时状态，不写 `ui.themeMode`，离开页面即恢复。

### 动态背景与「玻璃化」外壳

`components/background` 把 `src/assets/bgc.mp4` 以 `object-fit: cover` 铺满整个视图，
并在**首帧就绪后**才在 `<html>` 上打 `data-video-bg="on"`（失败时保持不透明）。
背景读取统一走 `services/backgroundMedia.service.ts`：按 id 缓存 Blob/HTML、合并 in-flight 读取、
用展示租约保护在用条目并做有界 LRU；主窗口 `main.tsx` 启动时预取当前素材，同 id 写入/删除会失效缓存。
组件按表面层级消费变量（`theme.config.json` 的 `layers`：canvas / chrome / content / overlay / modal）：

```css
:root {
  --surface-chrome: var(--bg-surface);       /* 外壳默认不透明 */
  --surface-content: var(--bg-surface);      /* 内容表面：卡片 / 搜索框 / 标签 */
  --surface-content-alt: var(--bg-surface-alt);
  --surface-elevated: var(--bg-elevated);    /* 抬升/模态层 */
  --surface-drawer: var(--bg-elevated);      /* 抽屉 / 浮层 */
  --surface-chrome-blur: none;
  --surface-content-blur: none;
  --surface-elevated-blur: none;
  --surface-drawer-blur: none;
}
```

因此「是否开启动态背景」只是变量切换，组件无需条件分支。
动态背景素材自身的不透明度 / 模糊 / 遮罩仍由 `components.background`（opacity / blurPx / scrim）配置，
并在 `prefers-reduced-motion: reduce` 下自动关闭视频。
外壳（标题栏 / 侧栏 / 播放条）走 `--surface-chrome*`；页面卡片与内容表面（Section / 表格 / 搜索框 / 标签 /
主题卡片）走 `--surface-content*`；抽屉/浮层（SourcePicker / SourceFilter 菜单、播放队列 Panel、搜索建议、
收藏夹选择器、歌词工具抽屉）走 `--surface-drawer*`；抬升/模态表面走 `--surface-elevated*`。
每层独立：`overlay` 不继承 `content` 的不透明度，浮层不会被卡片透明度连带。
只有表面背景变化，文字/图标保持清晰。

**层级覆盖**：`theme.config.json.layers` 存默认（每层 opacity / blurPx）；主题包可在自己的 `layers` 中覆盖；
`/theme/customize` 的「层级」分组只把用户改过的值存进 `ui.themeLayers`（localStorage），并优先于主题默认。
`BackgroundVideo` 在背景激活时用 `resolveLayers()` 解析后再写上述 `--surface-*` 变量
（`color-mix` 只改 alpha，`blurPx=0` 写 `none`）。手机默认仍把外壳/内容压到 35%、显式调整后上限 50%，
迷你外壳下限 92%，手机/迷你外壳关闭虚化；这些约束集中在 `src/theme/layers.ts`，不散落在组件里。

**主题 CSS**：主题包可带 CSS 与栅格图片（`ThemeSkin.css` / `assets`；导入时与 `theme.css` 合并），由 CSS 运行时过滤后用
adopted stylesheet 注入，图片经 IndexedDB 对象 URL 填入 CSS 变量；组件只暴露稳定 `data-theme-*` 钩子。
安全边界、性能选择与首批覆盖见 [DESIGN-SYSTEM.md](DESIGN-SYSTEM.md)。

**用户视频 / 静态网页（P1）**：自定义主题项页的 `ThemeBackgroundPanel` 让用户通过 WebView 文件选择器导入
mp4 / webm / m4v / ogg；`backgroundService` 校验类型与大小后把 Blob 存 IndexedDB，
localStorage 只保存元数据、展示参数和预设。`kind` 选择视频或网页：视频缺省回退内置 `bgc.mp4`，
网页只接受**单文件静态 HTML/CSS**，同样存 IndexedDB 的 `pages` store。
`BackgroundVideo` 的优先级是「用户选择的视频 / 网页 → 内置 `bgc.mp4` → 不渲染」；播放速度、填充方式、
背景自身不透明度、虚化是**每个用户预设**，其中 opacity / blur 为 `null` 时继续跟随主题 token。
`prefers-reduced-motion` 默认阻止背景，但设置页提供「仍然播放」显式覆盖；
背景开启时各表面层按 `layers` 配置变半透明（默认 chrome/content/overlay 0.66，modal 0.92），
让背景铺满外壳与内容区，同时浮层保持自己的可读性。
外部 Share JSON 只映射已知展示键，未知键保留在 `unmapped` 并提示。
网页的包装层在 `utils/backgroundWeb.ts`：去掉全部 `meta` / `base`（含实体编码的 `meta refresh`），注入
`default-src 'none'` / `script-src 'none'` / `connect-src 'none'` 的 CSP，iframe 用空 `sandbox`；
只允许内联 CSS 与 `data:/blob:` 资源，脚本和外链都不执行。**带 JS 的网页壁纸仍不做**：
iframe 沙箱挡不住脚本自我导航到外网，需要独立 WebView + 导航拦截；
`.pkg/.tex` 解析、RePKG 等外部工具同样不做。

**壁纸准备助手（R86）**：`src/views/theme/components/wallpaper-assistant.tsx` 让用户通过
`<input webkitdirectory>` 选择静态网页目录，`utils/wallpaperInline.ts` 在浏览器内
把本机 CSS/图片/字体内联成 data URI；脚本、iframe/object/embed/form、`meta`/`base`、
外部资源、`srcset`、`@import` 全部移除。结果可直接交给 `backgroundService.saveWeb`
存进 IndexedDB，或下载单文件 HTML。没有新增核心命令，也没有扫描用户没有选择的目录；
Scene 只给“导出/录屏成视频”的指引，不解析 `.pkg`。

### 播放进度与合成开销

- 进度由音频 `timeupdate` 回写（约 4Hz）；`NowPlayingView` 只订阅曲目/播放态，
  `NowPlayingLyrics` 单独订阅 `elapsed/lyricsOffset`；播放条的进度条与时间拆成
  `PlayerSeekBar` / `PlayerTime`，避免整条播放条随进度重渲染。
- 歌词行用 `memo`；`SourcePicker` / `QualityPicker` 也用 `memo`，父级进度更新不带着它们重渲染。
- 动态背景在窗口失焦 / 最小化时**暂停视频但保持挂载**（恢复焦点自动继续）；
  静态网页 iframe 不卸载，壁纸不会因为切出窗口而消失。窗口真正 hidden 时由 WebView 停止绘制。
- 各层表面透明度/虚化由 `layers`（主题默认）→ `ui.themeLayers`（用户覆盖）解析；
  `BackgroundVideo` 在背景开启时直接写 `--surface-chrome`、`--surface-content`、
  `--surface-content-alt`、`--surface-elevated`、`--surface-drawer`（均为 `color-mix`），
  以及 `--surface-chrome-blur` / `--surface-content-blur` / `--surface-elevated-blur` / `--surface-drawer-blur`；
  它们只改变表面背景，**文字/图标仍不透明、不模糊**，虚化 0 直接 `none` 以省 GPU。
  覆盖范围：标题栏/侧栏/播放条走 chrome；卡片/表格/搜索框/标签走 content；
  菜单、面板、搜索建议、收藏夹选择器、歌词工具抽屉走 overlay；抬升浮动表面走 modal。
  **不要把这些动态值做成 ThemeProvider 注入的 token**：切深浅色时 ThemeProvider 会重注入 token，
  同名变量会把用户值覆盖掉（实测会表现为内容透明度/虚化重置）。
- 背景未开启时所有表面不透明，`--surface-*-blur` 都是 `none`；`backdrop-filter` 的消费方
  （`--surface-chrome-blur` / `--surface-content-blur` / `--surface-elevated-blur` / `--surface-drawer-blur`）
  在背景激活时会拿到真实值。高负载下的毛玻璃/视频策略仍需真实 WebView2 性能数据再调。

## 3. 集中式状态

`src/store/`，零依赖，基于 React 18+ 的 `useSyncExternalStore`。

```
createStore<T>()                 顶层浅合并 + 浅比较通知
slices/ui.slice.ts               themeMode / themePresetId / scheme / collapsedGroups / searchQuery
slices/player.slice.ts           current / queue / playing / elapsed / duration / repeat / volume / lyrics
slices/ranking.slice.ts          chart / period / date / weekStart / expanded / rows / loading
slices/download.slice.ts         tasks / loaded（含 add 入队）
slices/plugin.slice.ts           list / loaded
slices/library.slice.ts          local / recent / query / loaded
slices/collection.slice.ts       favorites / playlists / loaded
index.ts                         组合 store、导出 useActions / useSelect / useXxxState
persist.ts                       themeMode + themePresetId 落 localStorage
```

约定：

- **切片只通过 `ctx.getActions()` 交互**，不互相 import。
- 组件用 selector 订阅最小切片；`actions` 对象引用恒定，无需订阅。
- 派生数据在 selector 或 `utils` 中计算；state 只存事实。
- 播放进度这类高频变更只让订阅它的组件（`PlayerBar` / 歌曲详情）重渲染；
  其他组件订阅派生字符串（如 `"title|artist"`、`current?.id`）而非整个 `player` 切片。
- 副作用（定时器 / 原生窗口 / 文件系统）隔离在 `src/hooks` 与 `src/services`。

### 列表交互的统一约定

`src/hooks/useTrackActions.ts` 是所有曲目列表的行操作与行点击的唯一来源：

- 行点击 → `player.playOrToggle(track, queue)`：**点当前曲目 = 播放/暂停，点其他曲目 = 切歌**；
- 行操作 → 播放 / 收藏（随收藏状态切换文案）/ 下载（可选）/ 视图特有的额外操作；
- `useCurrentTrackId()` 用于给正在播放的行加高亮（`DataTable.activeRowKey`）。


## 5. 组件分层

```
components/
  layout/   SplitLayout（泛型分割）+ TMBLayout / LMRLayout + axis 描述符
  ui/       page / data-table(+cells+layout) / overflow-menu / path-field
            / directory-picker / search-box / radio-group / button
            / empty-state / section-header / lyrics / icon
  vinyl/    VinylStage：Three.js 黑胶舞台（发现页卡片 + 沉浸页整页共用）
  shell/    background（动态背景）/
            title-bar（Logo + SearchBox + Toolbar）/
            sidebar /
            player-bar（SeekBar + 播放列表抽屉 + 功能抽屉）
views/
  <page>/index.tsx            页面
  <page>/components/*         该页面私有组件（如 ranking 的 TopListNav 分类树 / ChartList 列表）
  immersion/                  沉浸页（整页舞台 + 歌词叠层 + 3D SAO 系统窗口）
  download/{downloading,downloaded}/index.tsx   子路由页面
```

- **UI 扩展点统一走 `src/design` 的 Slot 注册表**：主窗口根元素渲染 `root`，内置贡献（如 `ConfirmHost`）与新增扩展都通过 `register()` 填槽；当前槽位 `shell.overlays` / `shell.titlebar.actions` / `settings.sections`。`children` 声明即授权，设置页锚点由注册项的 `meta.titleKey` 生成；裸交互 HTML 与直连内部组件会被 `pnpm check:ui` 拦截。规则和迁移边界见 [DESIGN-SYSTEM.md](DESIGN-SYSTEM.md)。
- 通用组件不含业务数据，数据与文案由调用方注入。
- 列表列定义集中在 `src/config/table.config.tsx`，视图只做组合。
- **空间不足的兜底是组件级能力**（R146）：`DataTable` 用容器实测宽度（`useElementWidth`）+ 纯函数
  `resolveTableLayout` 决定可见列与内联操作数；`OverflowMenu` 是通用「行尾竖向 ⋯」浮层；
  路径输入用 `PathField`（系统目录对话框 + 折叠手输）；`DirectoryPicker` 是
  `VITE_CUSTOM_PICKER=1`/无原生实现时的应用内分支，默认不进入主流程。
- 视图统一用 `<Page>` 提供标题 / 副标题 / 工具条，保证间距规格一致。
- **一个页面可以覆盖形状相同的多个对象**：`views/collection` 用 `/collection/:kind/:source/:id`
  同时承载源侧专辑与精选歌单（`catalog.album` / `catalog.playlist`）——它们都是
  「一组曲目 + 一点元数据」，复制成两个页面只会让改动要改两遍。
- **封面统一走 `utils/cover.ts`**：核心给图片地址、mock 给渐变、核心对推荐结果给空串，
  三条路径收口成一个 `coverStyle()`，避免「把 URL 当渐变用」或留透明块。
  消费点包括播放条 / 歌词页 / 榜单 / 收藏卡片 / 相似推荐，以及**业务列表标题列的缩略图**
  （`table.config.tsx` 的 `titleColumn`，尺寸来自 `components.table` 的 token）。
- **本地文件的内嵌封面**（R37）：扫描时把文件里的图片落进 `<data>/cache/covers/<hash>.<ext>`
  （文件名 = 源路径 SHA-256 前 16 字节，分隔符归一成 `/`），`library.local.list` 给一个
  回环地址 `http://127.0.0.1:<port>/cover/<name>`，由媒体代理按字节回放（只服务该目录、名字必须合规）。
  因此本地曲目的封面与插件封面在界面里**同形**：都是图片地址，没有就走渐变。


### 路由与入口

| 路径 | 视图 | 入口 |
|---|---|---|
| `/ranking` `/hot` `/download/*` `/local` `/plugin` `/recent` | 主菜单页面 | 侧边栏主菜单（由路由 meta 派生） |
| `/favorites` | 我的收藏 | 侧边栏「我的收藏」 |
| `/playlist/:id` | 歌单详情 | 侧边栏歌单项 |
| `/search?q=` | 搜索结果 | 顶栏搜索提交（URL 即状态，可分享 / 刷新） |
| `/now-playing` | 歌词页（桌面：居中歌词 + 右上角图标栏；手机：全屏歌词 + 底部操作/进度/传输） | 播放条封面 / 曲名 / 手机播放条主体 |
| `/immersion` | 沉浸页（整页 Three.js 舞台 + 歌词叠层 + 左下触发钮唤起的 3D SAO 系统窗口） | 歌词页右上角黑胶图标 |
| `/theme` | 主题市场 | 工具栏调色板按钮 |
| `/theme/customize` | 自定义主题项（归属主题市场） | 主题市场入口 |
| `/setting` | 设置 | **仅**工具栏齿轮（侧边栏不再重复提供） |

`hideInMenu: true` 的路由不会进入主菜单；冒烟测试对此有断言守护。

### 响应式外壳（窗口尺寸 → 形态；沉浸页按路由）

窗口尺寸由 `hooks/useShellMode.ts` 订阅（`useSyncExternalStore`，首帧按 1180×760 兜底），
阈值是**行为配置**，放在 `appConfig.window.breakpoints`，不写进 CSS：

| 形态 | 条件 | 外壳 |
|---|---|---|
| `regular` | 宽 ≥ 480 且高 ≥ 480 | 侧栏 232（窄于 960 时收成 64 图标栏）+ 标题栏 + 播放条，即下方「播放条结构」 |
| `mini` | 宽 < 480 或高 < 480 | 整个外壳替换为 `MiniPlayer`：封面 / 标题 / 上一首·播放·下一首 / 进度 / 歌词，右上角「展开 / 最小化 / 关闭」；展开调用 `windowService.restoreFromMini()`（恢复 1180×760、取消置顶、窗口居中） |
| `mobile` | 平台 = 手机（不看尺寸） | 手机外壳（左侧导航抽屉 + 单栏内容 + 常驻播放条） |
| `immersion` | **路由** `/immersion` | 独立外壳：无侧栏 / 标题栏 / 播放条，整页交给沉浸页自己 |

- 旧的 `compact` **外壳形态**已移除；但 480–960 仍需要图标栏才能放下内容，因此
  `hooks/useCompactLayout.ts` 只切换**布局密度**（侧栏 64、标题栏收品牌文字），
  不改变路由 / 外壳类型 / 迷你判定（R149）。更宽时由各组件自己的「空间不足兜底」消化
  （表格收列、工具条收纳、省略号）。
- 恢复窗口时 `innerWidth` 可能短暂为 0×0：`resolveStableShellMode` 沿用上一形态，
  避免整棵外壳重建（G81）。
- `tauri.conf.json` 主窗口最小尺寸 **360×260**，用户可以直接把窗口拖进迷你模式；
- 浏览器预览没有原生窗口可 resize，迷你模式的「展开」退回一个本地 `forceRegular` 开关，
  窗口尺寸一旦再变化就重新按断点判定；
- 迷你播放器复用播放条的 `SeekBar`（皮肤跟随主题）与歌词的紧凑模式（`<Lyrics compact/>`），
  不另写一套进度条 / 歌词渲染。

### 歌词页与跟随滚动

`/now-playing` 在 R144 拆成**两份独立布局**（`desktop.tsx` / `mobile.tsx` + 各自 CSS），
只共用「歌词区 + 工具内容 + store 动作」：

```
桌面（regular / compact）                                手机（mobile）
┌──────────────────────────────────────────────┐      ┌───────────────────────────┐
│ ← 返回  封面 标题/歌手                  ♪ ☾  │      │ ⌄ 收起     标题 / 歌手      │
│                                              │      ├───────────────────────────┤
│                                              │      │                           │
│              歌词（居中，占满高度）           │      │      歌词（居中，占满）     │
│                                              │      │                           │
│                                              │      ├───────────────────────────┤
│                                              │      │  ♡   ↻   ◉   …            │
└──────────────────────────────────────────────┘      │  0:05 ────●──── 4:05       │
   ↑ 右侧面板（只放歌词工具）                          │      ⏮    ⏯    ⏭           │
                                                       └───────────────────────────┘
```

- **歌词居中**：`Lyrics` 新增 `centered`（`data-align='center'`）；桌面歌词窗口仍保持
  左对齐（两处语境不同，不强行统一）。
- **无封面背景**：两端歌词页都不再用封面做整页背影；页面改为半透明主题色 + 轻模糊，用户自定义动态背景可以透出。桌面顶栏
  仍有一枚 44px 缩略图（信息，不是背景）。
- **桌面功能栏**：右上角竖排保留 **歌词工具 / 更多功能 / 定时关闭** 三项；
  「更多」面板里放歌曲操作（收藏 / 下载 / 加入歌单）与队列，避免 6 个图标挤一排，
  也不丢功能；不带文字，说明走 `title` 与 `aria-label`；
  点击在右侧展开对应面板，再点收起，Esc / 点舞台 / 关闭按钮都能收。
- **手机功能**：底部图标行只放 **收藏 / 播放顺序 / 音质 / 更多** → 进度 → 传输；
  「更多」打开底部工具面板（播放 / 音质 / 歌词 / 队列），下载 / 歌单 / 定时都在面板里。
  底部控制区上划可打开**左侧导航抽屉**；工具面板由「更多 / 音质」按钮打开，面板下拉关闭（无 ✕）。
- **歌词自动搜索（默认关）**：设置 → 歌词组打开后，当前源无词时按候选源曲目 id 依次取
  第一份可用歌词；没有就保持「暂无歌词」。开关立即对当前曲目生效（`ensureLyrics(true)`）。
- **歌词不再是「卡片」**：没有底色 / 边框，靠行距、字重与上下渐隐建立层次；歌词列自己滚动，
  页面本身不滚（手机由 `MobileShell` 的 `data-immersive` 把内容区改成 flex 容器）。
- **冷启动恢复的曲目**只恢复曲目与进度（不恢复歌词，避免启动就联网）：歌词页打开时
  `player.ensureLyrics()` 补一次；正常播放则由 `play()` 自己发起，不会重复打源。

跟随滚动不再用 `scrollIntoView({behavior:'smooth'})`，而是 `Lyrics` 自己的缓动：

- 目标位置 = 当前整行（含译文）在视口中居中，算法在 `utils/lyricsScroll.ts`（纯函数，冒烟覆盖）；
- 每帧向目标靠近 22%，距离 ≤ 1px 直接落位（避免亚像素尾帧写满每一帧）；
- 用户滚轮 / 触摸 / 拖动滚动条时**暂停跟随 4 秒**，读完再从停下的位置滑回当前行；
- 窗口尺寸变化由 `ResizeObserver` 触发一次无动画居中；换歌 / 换歌词回到顶部。

迷你播放器不复用这份滚动列表：它只显示「上一 / 当前 / 下一」三行（`MiniLyrics` +
`miniLyricSlots`），当前行固定中间，首尾用空槽占位；长歌词也不会创建整份 DOM。

