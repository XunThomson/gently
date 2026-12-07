---
status: active
kind: architecture
last_verified: 2026-10-25
owner: gently
scope: 架构骨架、数据流、扩展点
tldr: 四层结构（theme / store / services+plugins / components+views）；样式元数据集中在 theme.config.json；数据源以 plugin 接入；状态集中在单一 store。
---

# ARCHITECTURE

## 1. 分层与依赖方向

```
views/  components/          ← 只关心展示与用户意图
      ↓
store/                       ← 集中式状态（切片 state + actions）
      ↓
services/                    ← 数据门面（唯一数据入口）
      ↓
plugins/                     ← 音乐源插件契约 + 注册表 + 内置实现
      ↓
mock/                        ← **只在浏览器预览（无 Tauri 宿主）时**兜底；桌面端一律以核心为准

config/theme + theme/        ← 横切：样式元数据 → CSS 变量
i18n/                        ← 横切：全部文案
types/ utils/                ← 横切：领域模型与纯函数
```

依赖方向单向向下；`views` 不直接 import `plugins` / `mock`。

## 2. 主题与样式元数据

**三个配置文件的唯一分工**（索引见 `src/config/README.md`）：

| 文件 | 内容 | 生效时机 |
|---|---|---|
| `src/config/theme/theme.config.json` | 全部**样式元数据**：palette / scheme / typography / radius / spacing / shadow / motion / zIndex + 18 个组件组度量 | 运行时（注入 CSS 变量） |
| `src/config/theme/presets.json` | 主题市场预设：可覆盖 palette / scheme / **components**（密度与布局） | 运行时（切换预设立即生效） |
| `src/config/app.config.ts` | **行为与规模**：窗口、播放器步长、列表条数、下载引擎、mock 规模与延迟 | 构建期 |

```
theme.config.json          presets.json                app.config.ts
   ├── palette                ├── palette（覆盖）           ├── window
   ├── scheme.light|dark      ├── scheme（覆盖）            ├── player（步长/阈值）
   ├── typography             ├── components（密度覆盖）    ├── list（条数上限）
   ├── radius / spacing       └── swatches（预览色块）      ├── download / lyrics
   ├── shadow / motion                                     ├── mock（数据规模）
   ├── zIndex                                              └── latency
   └── components（24 组）
        ↓  resolveTheme(config, presetId)      ← 按组浅合并，未声明字段继承
        ↓  buildCssVars(config, scheme)
   CSS 变量（--table-row-min-height、--lyrics-font-size、--mini-player-cover-size …）
        ↓  ThemeProvider / applyInitialTheme()
   <html style="--…"> + data-theme + data-preset + color-scheme
```

规则：

- CSS Module 只写 `var(--token)`，**不写字面量颜色/尺寸**。
- 需要新的可见样式 → 先在 `theme.config.json` 加字段，再在 `tokens.ts` 映射，再消费（步骤见 `src/config/README.md`）。
- 组件 token 支持 `{text.primary}` / `{brand.soft}` / `{status.danger}` / `{scrim}` 形式的语义引用，由 `resolveTokenRef` 解析。
- 深浅色不写 `@media (prefers-color-scheme)`，由 provider 换 scheme 并重写变量。
- **外壳读取解析后的主题**（`useTheme().config`），因此密度预设能改变标题栏 / 侧边栏 / 播放条尺寸。

### 两个入口，职责不重叠

| 入口 | 图标 | 作用 | 状态 |
|---|---|---|---|
| 明暗背景 | 灯泡 | light ⇄ dark 一键切换 | `ui.themeMode` |
| 主题市场 | 调色板 → `/theme` | 选择配色预设（品牌色 + 可选配色板） | `ui.themePresetId` |

`ui.themeMode` 与 `ui.themePresetId` 通过 `store/persist.ts` 落到 localStorage，
`applyInitialTheme()` 在 React 挂载前读取并注入，避免首屏闪烁。

### 动态背景与「玻璃化」外壳

`components/background` 把 `src/assets/bgc.mp4` 以 `object-fit: cover` 铺满整个视图，
并挂载时在 `<html>` 上打 `data-video-bg="on"`。外壳组件统一消费 `--surface-chrome`：

```css
:root {
  --surface-chrome: var(--bg-surface);       /* 默认不透明 */
  --surface-content: var(--bg-surface);      /* 内容表面：搜索框 / 卡片 / 标签 */
  --surface-content-alt: var(--bg-surface-alt);
  --surface-elevated: var(--bg-elevated);
  --surface-drawer: var(--bg-elevated);      /* 抽屉 / 浮层：菜单 / 面板 / 搜索建议 */
  --surface-blur: none;
  --surface-drawer-blur: none;
}
html[data-video-bg='on'] { --surface-chrome: var(--bg-surface-translucent); }
```

因此「是否开启动态背景」只是 token 切换，组件无需条件分支。
透明度 / 模糊 / 遮罩由 `components.background`（opacity / blurPx / scrim）配置，
并在 `prefers-reduced-motion: reduce` 下自动关闭视频。
内容表面（搜索框、标签、主题卡片及卡片标签）走 `--surface-content*`；
抽屉/浮层（SourcePicker / SourceFilter 菜单、播放队列/功能 Panel、搜索建议、收藏夹选择器、
歌词工具抽屉）走独立的 `--surface-drawer` 与 `--surface-drawer-blur`，两者可在设置页分别调整。
只有表面背景变化，文字/图标保持清晰。

**用户视频 / 静态网页（P1）**：设置页 `BackgroundCard` 让用户通过 WebView 文件选择器导入
mp4 / webm / m4v / ogg；`backgroundService` 校验类型与大小后把 Blob 存 IndexedDB，
localStorage 只保存元数据、展示参数和预设。`kind` 选择视频或网页：视频缺省回退内置 `bgc.mp4`，
网页只接受**单文件静态 HTML/CSS**，同样存 IndexedDB 的 `pages` store。
`BackgroundVideo` 的优先级是「用户选择的视频 / 网页 → 内置 `bgc.mp4` → 不渲染」；播放速度、填充方式、
不透明度、虚化是**每个用户预设**，其中 opacity / blur 为 `null` 时继续跟随主题 token。
`prefers-reduced-motion` 默认阻止背景，但设置页提供「仍然播放」显式覆盖；
背景开启时 `--surface-chrome` 使用更透明的表面（0.66），让背景铺满标题栏 / 侧栏 / 播放条。
外部 Share JSON 只映射已知展示键，未知键保留在 `unmapped` 并提示。
网页的包装层在 `utils/backgroundWeb.ts`：去掉全部 `meta` / `base`（含实体编码的 `meta refresh`），注入
`default-src 'none'` / `script-src 'none'` / `connect-src 'none'` 的 CSP，iframe 用空 `sandbox`；
只允许内联 CSS 与 `data:/blob:` 资源，脚本和外链都不执行。**带 JS 的网页壁纸仍不做**：
iframe 沙箱挡不住脚本自我导航到外网，需要独立 WebView + 导航拦截；
`.pkg/.tex` 解析、RePKG 等外部工具同样不做。

**壁纸准备助手（R86）**：`views/setting/components/wallpaper-assistant.tsx` 让用户通过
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
- 内容表面透明度/虚化由 `background.options.contentOpacity / contentBlurPx`（或主题默认）驱动；
  抽屉/浮层由独立的 `drawerOpacity / drawerBlurPx`（或主题默认）驱动。
  `BackgroundVideo` 在背景开启时直接写 `--surface-chrome`、`--surface-content`、
  `--surface-content-alt`、`--surface-elevated`、`--surface-drawer`（均为 `color-mix`），
  以及 `--surface-blur` / `--surface-drawer-blur`；它们只改变表面背景，
  **文字/图标仍不透明、不模糊**，虚化 0 直接 `none` 以省 GPU。
  覆盖范围：标题栏/侧栏/播放条、搜索框、标签、主题卡片与卡片标签走 content；
  菜单、面板、搜索建议、收藏夹选择器、歌词工具抽屉走 drawer。
  **不要把这些动态值做成 ThemeProvider 注入的 token**：切深浅色时 ThemeProvider 会重注入 token，
  同名变量会把用户值覆盖掉（实测会表现为内容透明度/虚化重置）。
- `backdrop-filter` 只在 `html[data-video-bg='on']` 时启用（`--surface-blur` /
  `--surface-drawer-blur`），无背景时都是 `none`；高负载下的毛玻璃/视频策略仍需真实 WebView2
  性能数据再调。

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
| `/theme` | 主题市场 | 工具栏调色板按钮、设置页 |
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
  避免整棵外壳重建（G96）。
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
  `gently:lyrics:update` 推 `{title, artist, line, next, translation, playing, empty, source, themeMode}`，
  歌词窗口监听渲染；行变化/播放态变化立即推一次，另有 1s 心跳兜底。
- 歌词窗口的关闭按钮隐藏窗口并推 `gently:lyrics:closed`，主窗口据此恢复按钮状态。
- 高亮行判断复用 `activeLyricIndex`（与歌词页同一份实现）；主题模式随载荷同步
  （独立 WebView 不会自动跟随主窗口的主题切换）。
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
- 拖动 / 隐藏持久化的是**本体脚底锚点**（物理像素），不是窗口坐标。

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

## 9. 接口契约

> ⚠️ 本节内容已并入 **§11 本机核心契约**。原先的 HTTP 契约（`src/api/types.ts` +
> `src/api/contract.ts` + `docs/contracts/backend-api.md`，含 `auth` 域、Idempotency-Key、
> 游标分页）随「不提供服务器」的产品定位整体作废，已归档在 `docs/archive/`。

## 10. 主题皮肤（复杂定制）

皮肤 = `presets.json` 的一个条目，可覆盖**任意令牌组**
（palette / scheme / typography / radius / spacing / shadow / motion / zIndex / components），
未声明的字段继承 `theme.config.json`：

- 内置 11 套：配色类（暮光紫 / 深海蓝 / 青柠 / 樱花 / 暖阳 / 石墨）、
  密度类（紧凑 / 宽适）、复杂类（圆润 = 大圆角 + 柔和阴影 + 慢动效；
  锐利 = 小圆角 + 无阴影 + 快动效；高对比 = 更强边框字重 + 更大字号）；
- 用户导入：主题市场「导入皮肤」读取 JSON → **桌面端由核心校验**（`skin.preview` 的结构 +
  **令牌键名白名单**，再看 `skin.install` 落盘）→ `installSkin`（立即应用）；
  「导出当前皮肤」优先用核心落盘的原文（`skin.export`）；自定义皮肤可删除（走二次确认）；
- 浏览器预览（无核心）退回 `src/theme/presets.ts` 的本地宽松解析 + store 持久化——
  两条路径返回**同一形状**（`SkinImportOutcome`），视图不分支；真机上一律以核心为准；
- 导入只做校验、不执行任何代码；解析失败给出具体原因，被拒的令牌键名**逐条列出**
  （`skin.token_rejected`，见[皮肤模型](contracts/media-skin-storage.md)）。
- **主题包（R87）**：皮肤 JSON 可带 `background:{kind:"video"|"web", file?, options?}`——
  背景属于皮肤，用户导入一套主题就该连背景一起得到。`file` 只是包内**纯文件名**（带路径一律拒绝，
  核心把它当作 `META_FIELDS` 里的元数据校验并原样存下）；素材本身留在用户机器上，由前端以
  `skin:<皮肤 id>` 存进 IndexedDB，切到该主题时自动应用（`hooks/useSkinBackground`）。
  设置页的背景参数仍然保留，作为**微调**：皮肤只覆盖它显式给了值的项。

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

**事件名的传输约束**：事件经 Tauri 的事件系统送到前端，而 Tauri 只接受字母数字与 `-` `/` `:` `_`
（`tauri::event::EventName::new`）——**事件名一律冒号分段**（`catalog:search:done`），
名字同时就是契约名与前端常量（`src/services/core.events.ts` 的 `CORE_EVENTS`），不设第二套映射。
踩过的坑：带点号的名字 `emit` 直接报错，`TauriEventSink` 把它降级成一条 `tracing::warn!`
（「事件丢一次不影响命令结果」），于是**桌面上 8 个事件全部丢失**而单测/冒烟全绿——
症状是「流式搜索只能等超时、下载进度永远不动」。现在 Rust 单测、契约守卫（四处比对 + 字符集）、
前端冒烟三层都拦这件事。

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
  - 窗口：`WindowManager` 一一对应四个窗口（main / desktop-lyrics / pet / pet-panel）；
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

## 13. 遗留与归档

`docs/archive/` 保存未接入产品（或已作废）的实现，**不参与构建**：

- `core-draft/`：可视化编辑器的 AOP / modifier / registry 草案（缺类型定义，未接入）。
- `legacy-ui/`：旧版组件目录（table / input / radiobtn / icons / logo / tool / Sidebar / Player / card / section）。
- `legacy-views/`：旧版 `*_view` 页面目录（含未完成的 ranking_view 占位实现）。
- `contracts/backend-api-http.md`：HTTP 服务契约（产品定位改为无服务器后作废，多音源与错误模型被沿用）。
- `server-ts/`：TypeScript 后端骨架（41 个 HTTP 端点 + JWT/幂等/限流/Docker/PG/Redis），
  同上作废；其中「清单唯一目录 + 遍历清单的守卫测试」「统一信封与错误码映射」
  「插件清单的 permissions/credentials 设计」已迁入新契约。

归档原因：目录树按单一职责重组（前三条）；产品形态从「云服务」改为「纯桌面 + 本机核心」（后两条）。
恢复前请先确认与 `docs/adr/0003-no-server-local-core.md` 不冲突。
