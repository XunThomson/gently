# AGENTS.md — gently

> Agent 唯一入口。目标、阅读顺序、完成标准、红线。
> 详细规范见 `docs/`；遇到报错/改不熟悉的模块，先按 §0 分层检索，不要全量读。

## 0. 文档检索协议（先读索引，不先读全文）

> 不是排错、而是接手任务 / 改结构：先读 [`docs/README.md`](docs/README.md) 的地图，再按「先读」表选 1–2 份。
>
> 遇到报错、或改不熟悉的模块，按三层加载，不要一次读全部分册：

1. 先读 [`docs/gotchas/README.md`](docs/gotchas/README.md) 选领域（最多 2 个分册）。
2. 进分册先看顶部目录（或 `rg -n "^## G" docs/gotchas/<area>.md` 列出条目）；只读命中条目，不要整册顺读。
3. 用日志/错误关键词检索：`rg -n -i "关键词1|关键词2" docs/gotchas`（无 `rg` 时用 `Select-String -Path docs/gotchas/*.md -Pattern "关键词1|关键词2"`）；命中后只读该条 `GNN`。
4. 需要证据（当时为什么这么做、实测读数）才读 `docs/archive/rounds/`，默认不读。
5. 引用写 `GNN`（不是轮次号）；轮次只作为条目的 `source` 证据索引。
6. 新增坑：写对应分册并带 `triggers/source/last_verified`；复核过的条目把 `last_verified` 改成今天；跑 `pnpm docs:index && pnpm docs:check`。

高频 10 条（完整路由见 L1；不要手改本段）：

<!-- docs:hot:start -->
- [G02](docs/gotchas/tauri.md#g02) Tauri 事件名带点号会整条丢失
- [G30](docs/gotchas/tauri.md#g30) 新增 Tauri 窗口必须写进 capabilities/default.json
- [G74](docs/gotchas/android.md#g74) 安卓 `tauri android build --debug` 默认仍是 dev 包：reload 后白屏
- [G01](docs/gotchas/tauri.md#g01) 无边框窗口四周 8px「没人画」的空洞
- [G04](docs/gotchas/playback.md#g04) 播放失败不能只置 `playable:false`
- [G56](docs/gotchas/playback.md#g56) 「播不出声」先看代理回了什么：上游常用 HTTP 200 + HTML 错误页冒充媒体
- [G57](docs/gotchas/playback.md#g57) 安卓上 `play()` 可能既不成功也不报错：谁 await 它谁永久卡住
- [G71](docs/gotchas/ui.md#g71) 「白屏」不等于「报错」：没有异常的白要主动检测
- [G75](docs/gotchas/windows.md#g75) 桌面 tauri dev 没有任何窗口：先怀疑 WebView2 会话
- [G81](docs/gotchas/windows.md#g81) 最小化几分钟后「软件自己刷新了」：WebView 会冻结/丢弃后台页面
<!-- docs:hot:end -->

## 1. 产品目标

`gently` 是一个 Tauri / Electron + React 19 + TypeScript + Vite 桌面音乐播放器。

- 形态：极简、数据密集、低动画；信息集中、传递高效。
- **不提供任何服务器**：无账号体系、无市场后端、无遥测（见 `docs/adr/0003-no-server-local-core.md`）。
  能力一律以**本机核心的 Tauri 命令/事件**提供；社区资源（插件/皮肤）靠用户自行 clone、
  下载或分享文件后**通用导入**。
- 当前阶段：**桌面端已完整**——本机核心（Rust）实现了契约里的全部 81 条命令：插件沙箱（内嵌 QuickJS +
  清单声明的权限白名单）、SQLite 本机库、本地曲库与内嵌封面、回环媒体代理、推荐、皮肤、下载、订阅。
  浏览器预览（`pnpm dev`，没有 Tauri 宿主）仍退回 `src/mock/**` 的假数据，**只用于看界面**；
  桌面端一律以核心为准（对外交付物见 `release/`，逐轮证据见 `docs/STATE.md`）。
- 技术栈锁定：React 19 / Vite 7 / TypeScript 5.8 / CSS Modules + 主题 token / Tailwind（仅限 `tw:` 前缀且视觉固定的组件）。

## 2. 目录阅读顺序

| 顺序 | 路径 | 作用 |
|---|---|---|
| 1 | `src/config/theme/theme.config.json` | **全部 UI 样式元数据**（颜色/尺寸/字体/圆角/动效/组件度量） |
| 2 | `src/theme/` | 把主题配置解析为 CSS 变量并注入 |
| 3 | `src/store/` | 集中式状态（切片 state + actions + selector hooks） |
| 4 | `src/services/` | 数据门面（曲库 / 本地库 / 窗口能力）——接入时只改这里 |
| 5 | `src/plugins/` | 音乐源插件契约与注册表 |
| 6 | `src/components/` | `layout` 布局容器、`ui` 通用组件、`shell` 应用外壳 |
| 7 | `src/views/` | 页面（含各自私有组件） |
| 8 | `docs/contracts/local-core-api.md` | **本机核心契约**：命令/事件清单、错误码、插件与皮肤模型（宠物契约并列在 `docs/contracts/pet-core-api.md`） |
| 9 | `src/api/index.ts` | 上述契约的前端类型（只有类型，无实现） |
| 10 | `docs/ARCHITECTURE.md`、`docs/ROADMAP.md`、`docs/gotchas/README.md` | 架构与数据流；开发计划（M0–M5）；非显然的坑与规避（按 §0 分层加载） |
| 11 | `docs/DESIGN-REUSE.md`、`docs/ANDROID-INFRA-ASSESSMENT.md`、`docs/ANDROID-PLAN.md`、`docs/ANDROID-STORAGE.md`、`docs/adr/` | 可沿用的概念（做新平台/新模块前读）；安卓适配评估；**安卓执行计划（P0 逐步命令 + 验收）**；安卓存储（数据在哪 / 能否不拷贝 / 删除保护）；架构决策记录（宠物见 ADR 0010） |

> 上表是**代码结构**顺序，不是文档全量阅读顺序。文档入口是 [`docs/README.md`](docs/README.md)：先看地图选 1–2 份；`archive/` 默认不读。

## 3. 硬约束（改代码前必读）

1. **样式元数据唯一来源**是 `theme.config.json`（主题市场预设见 `presets.json`）。新增可见样式先加 token，再在 CSS Module 里 `var(--token)`。
2. **禁止在组件里硬编码**颜色、尺寸、圆角、时长；文案一律走 `src/i18n/locales/*.json`。
3. **Tailwind 仅用于「视觉稳定且不需要主题动态定制」的组件**，且必须带 `tw:` 前缀。其余用 CSS Module + token。
4. **组件化**：一个文件一个职责；视图私有组件放 `views/<page>/components/`，通用组件放 `components/ui/`。
5. **数据源只通过 `services/` 访问**；`views` / `store` 不得直接依赖具体 plugin 实现。
6. **业务列表的列定义**放 `src/config/table.config.tsx`，视图只做组合。
7. **列表行操作 / 行点击**统一走 `src/hooks/useTrackActions.ts`（点当前曲目 = 播放暂停，点其他 = 切歌）。
8. **两个主题入口职责不可合并**：灯泡 = 明暗背景，调色板 = 主题市场；设置只在右上角提供，不进侧边栏。
9. **歌曲信息在播放条展示**：歌词页（`/now-playing`）以歌词为唯一主角。桌面是右上角**竖排 icon 功能栏**（无文字）+ 右侧面板；手机是**底部操作图标 + 进度 + 上一首/播放/下一首**，更多设置从底部面板弹出。**手机播放条只保留上一首 / 播放暂停 / 下一首**（点主体进歌词页），不再放「更多」抽屉；新增功能先考虑歌词页，不硬塞进窄条。触屏按压反馈用组件自己的 `:active`，不依赖 WebView 默认 tap highlight。
10. **进度条是播放条顶边的 SeekBar**：默认不显示焦点，悬浮 / 拖拽才显示；焦点皮肤由 `playerBar.progressThumbSkin` 配置。
11. **危险操作必须走 `useConfirm()`**（删除 / 清空 / 卸载类），不要直接调用 action；弹窗由 App 里的 `ConfirmHost` 统一渲染。
12. **不引入服务器依赖**：不加 HTTP 服务、账号体系、遥测上报、Docker/数据库服务；所有「后端」能力都必须是本机核心的 Tauri 命令或事件。
13. **契约只有一处**：规范在 `docs/contracts/local-core-api.md`，类型在 `src/api/index.ts`。新增命令先登记契约，再由 `src/services/**` 封装；**UI/store 不得直接 `invoke`**（与第 5 条同源）。事件名一律**冒号分段**（`catalog:search:done`），运行时常量在 `src/services/core.events.ts`：Tauri 只接受字母数字与 `- / : _`，带点号的名字 `emit` 会报错且**事件整条丢失**（命令照常返回，极难发现）。
14. **把社区资源当外部输入处理**：插件安装必须 `plugin.preview` → 用户确认；不执行安装脚本；插件 JS 只在 QuickJS 沙箱内运行，网络限于清单 `hosts`；第三方凭据只进 OS 凭据库（Windows 已接入系统凭据管理器，不可用时降级为进程内存储并由 `system.status.credentialsBackend` 如实上报），日志与 SQLite 中不得出现明文。这是**边界与能力声明**，不是对插件作者的判断。
15. **单一职责**：前端只做 UI 与渲染；数据处理与算法（聚合去重、推荐打分、持久化、播放解析）归本机核心。**同一算法只允许一份实现**——迁移时先搬后删，禁止长期双份。
16. **对第三方资源保持中立**（`docs/adr/0005-neutral-third-party.md`）：不内置/不推荐/不预置任何第三方音源或资源入口（订阅列表、插件仓库、示例链接都不预置）；导入必须由用户主动提供来源；**用户动作之前不发起任何外部请求**；代码、注释、文档、i18n、示例数据里不得出现具体第三方音源地址（`example.com` 与 `127.0.0.1` 占位除外）；UI 不得用「官方/推荐/精选」措辞指向第三方资源。
17. **桌面与移动是两套布局**：外壳与歌词页按平台分文件（如 `desktop.tsx` / `mobile.tsx` + 独立 CSS），共用的只有与布局无关的组件与 store 动作；不要用一个组件里的 `isMobile` 条件把两端挤在一起。手机导航**统一在左侧抽屉**（8 个入口，含搜索 / 本地 / 收藏 / 设置），不另加底部 tab；底部只留常驻播放条（歌词页由页面自己的传输控件让播放条让位）。
18. **空间不足必须有兜底，优先展示高优先级信息**：列表 / 表格用 `ColumnDef.priority` + `minWidth` 交给 `DataTable` 裁决，放不下的列值与动作收进**行尾竖向 ⋯**（`OverflowMenu`）；操作列不得 `flex-wrap`（换行会把行高撑歪，见 G92）。其它组件（工具条 / 设置行 / 播放条 / 抽屉）按同一原则：先省略或收纳，不横向溢出、不裁掉高优先级内容。**整页 3D 场景（沉浸页）**的浮层同理：窄窗口先收舞台、保内容。
19. **开发内容不进生产**：所有开发期功能登记在 `src/config/devFeatures.ts`（当前：`hot` / `immersion` / `pet`）。生产构建不注册路由、不出菜单/设置入口、不创建窗口、不产出对应 chunk（`VITE_DEV_FEATURES` 或 `VITE_DEV_PET=1` 才带）；**新开发内容必须先加进名单**。不要为了截图把默认改开。页面验收与转正按 [`docs/DEV-PLAN.md`](docs/DEV-PLAN.md)；转正前不算交付功能，不要在其上继续加业务。

## 4. 每类操作的完成标准

| 操作 | 完成标准 |
|---|---|
| 改 UI / 加视图 | `tsc --noEmit` 通过；文案有 zh+en；无硬编码样式；**用 `pnpm ui:capture` 截一张打包版实图确认**（浅色 + 深色；能点就点一遍真实路径） |
| 改样式 / 加 token | 同步更新 `theme.config.json` 与消费方 CSS；浅色 + 深色都可读 |
| 改状态 | 只改 `src/store/**`；视图通过 selector hooks 订阅，不新增组件内 state 副本 |
| 加音乐源 | 在 `src/plugins/` 新增实现并注册；不得改动 `services/catalog.service.ts` 的调用方 |
| 替换 mock | 只改 `src/services/**` 或 `src/mock/**`；UI 与 store 不动 |
| 加 / 改本机命令 | 先登记 `docs/contracts/local-core-api.md` 与 `src/api/index.ts`，再由 `services/` 封装；`pnpm typecheck && pnpm smoke` 通过。**并且要有界面入口**——「命令有前端封装」不等于用户能用（R28 的教训：`library.local.scan` 全链路都在，界面却没有扫描按钮） |
| 结构调整 | 同步更新 `docs/ARCHITECTURE.md` 与 `docs/STATE.md` |
| 加冒烟断言 | 能用纯函数断言的先抽纯函数（浏览器里跑不到的分支）；桌面端分支用 `withFakeCore()` 假宿主，用完恢复现场；**事件分支用假宿主的 `host.emit()`**（按 Tauri 语义投递，并按 Tauri 的字符集校验事件名） |
| 读核心数据 | 只有**没有核心**（浏览器预览）才退回 mock；核心在却读失败时返回空并如实报错，**不能拿 mock 冒充用户数据** |

## 5. 命令

```bash
pnpm typecheck   # tsc --noEmit（只读）
pnpm typecheck:electron  # Electron 主进程 / 预加载类型（独立 tsconfig）
pnpm smoke       # 冒烟测试：状态层断言 + 全部组件可渲染 + i18n/CSS token 守卫 + 假宿主下的桌面端分支（643 项）
pnpm check:contract  # 契约守卫：文档 ↔ Rust 命令/事件清单 ↔ 前端服务层与事件常量（含事件名字符集，双向）
pnpm check:reachability  # 界面可达性守卫：每条契约能力是否真能从界面走到（有封装却没人调用 → 失败）
pnpm check:pet    # 宠物域：独立性（无 gently-core / 无 tauri / 无仓内相对依赖）+ 契约表 ↔ 清单
pnpm docs:index  # 从条目元数据生成三层索引（README 路由、分册目录、AGENTS 高频段）
pnpm docs:check  # 文档守卫：元数据/地图/条目/链接/锚点/预算/漂移/真实日志检索
pnpm verify      # 一次跑完：docs:check + typecheck（含 Electron）+ smoke + 契约 + 可达性 + cargo test（两个 core + 宿主 + sidecar）+ check:pet
GENTLY_DEBUG=1 pnpm tauri dev   # 核心 tracing 打开 debug；前端日志在设置页「关于与诊断」复制（重载后仍在）
pnpm dev / pnpm build  # 开发 / 构建（tsc && vite build）
pnpm tauri dev   # Tauri 桌面端
pnpm electron:dev   # Electron 宿主开发：构建 sidecar + Vite(1420) + esbuild watch + electron
pnpm electron:build # 打包主进程 / 预加载 → dist-electron/（esbuild，CJS）；electron:start 运行生产形态
pnpm package:portable          # 离线打包便携版 zip（release/，含 SHA256）；只出 exe 用 pnpm tauri build --no-bundle
pnpm build:android             # 安卓一键构建（debug APK → release/，含 SHA256）；-Check 只检查环境
                               # 参数直接追加：pnpm build:android -Release / -SkipWeb / -Target universal
pnpm ui:capture -- -Launch -AssertRendered -Output release/screenshots/boot.png -Kill
                               # （仅 Windows）截屏/驱动打包版：-Steps "click:x,y;paste:文本;wheel:-600"
node scripts/android-cdp.mjs ping|eval|tap|shot|net
                               # 真机 WebView 的 CDP 驱动（debug 包）：求值 / 按文本点中心点 / 截整屏 / 收网络事件
pwsh -File scripts/pet-window.ps1 -Drag -Output release/screenshots/pet.png
                               # （仅 Windows）驱动宠物窗口：-Drag 注入拖动 / -Walk 等它自己走 / 截图
pwsh -File scripts/check-integrity.ps1 [-Fix]
                               # 检查/修复 Windows 完整性标签；WebView2 起不来、日志不落盘时先跑
```

离线构建约定：crate 缓存只放一处，由 `CARGO_HOME` 指向（本机路径写在 shell 环境变量里，**仓库不记录**）；
把它设好之后 `pnpm verify` 默认给 cargo 加 `--offline`，联网时用 `GENTLY_CARGO_ONLINE=1 pnpm verify`。

改动状态层 / 主题 / 插件后，**必须**跑 `pnpm typecheck && pnpm smoke`；
交付前跑 `pnpm verify`。

## 6. 红线

- 不静默假设；不确定先问。
- 不做无关重构；不新增未要求的抽象或依赖。
- 不删除未接入的历史草案（已归档在 `docs/archive/`）。
- 不把 mock 数据写进组件；不留 `TODO` 代替实现。
- 不引入重量级依赖；引入前先确认是否能用现有工具解决。
- 改动 `theme.config.json` 的 token 名必须全仓搜索旧名，避免出现失效变量。
- 勤 git commit，确保可回滚







