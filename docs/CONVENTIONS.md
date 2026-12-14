---
status: active
kind: reference
last_verified: 2026-12-14
owner: gently
scope: 编码约定全文：样式/状态/契约/目录/平台布局等硬约束、每类操作的完成标准、完整命令表
tldr: AGENTS.md 只放路由与红线；这里是细则。新增约束写这里，并在 AGENTS 留一行指针。
---

# 工程约定（细则）

> 入口与红线见 `AGENTS.md`；本文是"改代码前必读"的全量约束。与代码冲突时以契约为准，并先改文档。

## 1. 硬约束（21 条）

1. **样式元数据唯一来源**是 `src/config/theme/theme.config.json`（主题市场预设见 `presets.json`）。新增可见样式先加 token，再在 CSS Module 里 `var(--token)`。
2. **禁止在组件里硬编码**颜色、尺寸、圆角、时长；文案一律走 `src/i18n/locales/*.json`。
3. **Tailwind 仅用于「视觉稳定且不需要主题动态定制」的组件**，且必须带 `tw:` 前缀。其余用 CSS Module + token。
4. **组件化**：一个文件一个职责；视图私有组件放 `views/<page>/components/`，通用组件放 `components/ui/`。
5. **数据源只通过 `services/` 访问**；`views` / `store` 不得直接依赖具体 plugin 实现。
6. **业务列表的列定义**放 `src/config/table.config.tsx`，视图只做组合。
7. **列表行操作 / 行点击**统一走 `src/hooks/useTrackActions.ts`（点当前曲目 = 播放暂停，点其他 = 切歌）。
8. **两个主题入口职责不可合并**：灯泡 = 明暗背景，调色板 = 主题市场；设置只在右上角提供，不进侧边栏。
9. **歌曲信息在播放条展示**：歌词页（`/now-playing`）以歌词为唯一主角。桌面是右上角竖排 icon 功能栏 + 右侧面板；手机是底部操作图标 + 进度 + 上一首/播放/下一首，更多设置从底部面板弹出。手机播放条只保留上一首/播放暂停/下一首（点主体进歌词页），不硬塞新功能。触屏按压反馈用组件自己的 `:active`，不依赖 WebView 默认 tap highlight。
10. **进度条是播放条顶边的 SeekBar**：默认不显示焦点，悬浮/拖拽才显示；焦点皮肤由 `playerBar.progressThumbSkin` 配置。
11. **危险操作必须走 `useConfirm()`**（删除/清空/卸载类）；弹窗由 `shell.overlays` 槽位的 `ConfirmHost` 统一渲染。
12. **不引入服务器依赖**：不加 HTTP 服务、账号体系、遥测上报、Docker/数据库服务；所有「后端」都必须是本机核心的 Tauri 命令或事件。
13. **契约只有一处**：规范在 `docs/contracts/local-core-api.md`，类型在 `src/api/index.ts`。新增命令先登记契约，再由 `src/services/**` 封装；UI/store 不得直接 `invoke`。事件名一律冒号分段（`catalog:search:done`），运行时常量在 `src/services/core.events.ts`；Tauri 只接受字母数字与 `- / : _`，带点号的名字 `emit` 会报错且**事件整条丢失**（G02）。
14. **把社区资源当外部输入处理**：插件安装必须 `plugin.preview` → 用户确认；不执行安装脚本；插件 JS 只在 QuickJS 沙箱内运行，网络限于清单 `hosts`；第三方凭据只进 OS 凭据库（不可用时降级为进程内存储，并由 `system.status.credentialsBackend` 如实上报），日志与 SQLite 中不得出现明文。
15. **单一职责**：前端只做 UI 与渲染；数据处理与算法（聚合去重、推荐打分、持久化、播放解析）归本机核心。**同一算法只允许一份实现**——迁移时先搬后删，禁止长期双份。
16. **对第三方资源保持中立**（ADR 0005）：不内置/不推荐/不预置任何第三方音源或资源入口；导入必须由用户主动提供来源；用户动作之前不发起任何外部请求；代码、注释、文档、i18n、示例数据里不得出现具体第三方音源地址（`example.com` 与 `127.0.0.1` 占位除外）；UI 不得用「官方/推荐/精选」措辞指向第三方资源。
17. **桌面与移动是两套布局**：外壳与歌词页按平台分文件（`desktop.tsx` / `mobile.tsx` + 独立 CSS），共用只限与布局无关的组件与 store 动作；不要用一个组件的 `isMobile` 条件把两端挤在一起。手机导航统一在左侧抽屉（8 个入口），不另加底部 tab。
18. **空间不足必须有兜底，优先展示高优先级信息**：列表/表格用 `ColumnDef.priority` + `minWidth` 交给 `DataTable` 裁决，放不下的列值与动作收进行尾竖向 ⋯（`OverflowMenu`）；操作列不得 `flex-wrap`（G92）。工具条/设置行/播放条同原则：先省略或收纳，不横向溢出、不裁掉高优先级内容。
19. **开发内容不进生产**：开发期功能登记在 `src/config/devFeatures.ts`（当前 `hot` / `immersion` / `petDev`）。生产构建不注册路由、不出菜单/设置入口、不创建窗口、不产出对应 chunk；新开发内容必须先加进名单，不要为截图把默认改开。转正前不算交付功能，验收按 `docs/DEV-PLAN.md`。**例外**：普通宠物设置是产品能力（`petProductEnabled`），随包发布但用户开关默认关闭；它不进 `DEV_FEATURES`。
20. **界面扩展只走 Slot 注册表**：新设置分区 / 标题栏动作 / 浮层等不得直接改外壳或手写裸交互 HTML；用 `src/design` 的 `register()` 注册到 `src/design/slots/contract.ts` 已声明的槽位，子槽位必须在该 entry 的 `children` 中声明；槽位贡献只从 `src/design` 公共入口取基础控件；`pnpm check:ui` 是机械守卫（细则 [`DESIGN-SYSTEM.md`](DESIGN-SYSTEM.md)）。
21. **提交前安全检查**：不得提交本机信息、真实环境变量值或密钥/令牌/凭据；提交前通过 `pnpm check:sensitive`（pre-commit 自动，禁止绕过），示例只用占位路径。

## 2. 每类操作的完成标准

| 操作 | 完成标准 |
|---|---|
| 改 UI / 加视图 | `tsc --noEmit` 通过；文案有 zh+en；无硬编码样式；用 `pnpm ui:capture` 截打包版实图（浅色 + 深色；能点就点一遍真实路径） |
| 加界面扩展 / 槽位贡献 | 先读 `docs/DESIGN-SYSTEM.md`；只从 `src/design` 取控件并在 `contributions` 注册；`pnpm check:ui` + `typecheck` + `smoke` 通过 |
| 改样式 / 加 token | 同步更新 `theme.config.json` 与消费方 CSS；浅色 + 深色都可读 |
| 改状态 | 只改 `src/store/**`；视图通过 selector hooks 订阅，不新增组件内 state 副本 |
| 加音乐源 | 在 `src/plugins/` 新增实现并注册；不得改动 `services/catalog.service.ts` 的调用方 |
| 替换 mock | 只改 `src/services/**` 或 `src/mock/**`；UI 与 store 不动 |
| 加 / 改本机命令 | 先登记契约与 `src/api/index.ts`，再由 `services/` 封装；`pnpm typecheck && pnpm smoke` 通过；**并且要有界面入口**（R28 教训：`library.local.scan` 全链路都在，界面却没有扫描按钮） |
| 结构调整 | 同步更新 `docs/ARCHITECTURE.md` 与 `docs/STATE.md` |
| 加冒烟断言 | 能用纯函数断言的先抽纯函数；桌面端分支用 `withFakeCore()` 假宿主，用完恢复现场；事件分支用假宿主的 `host.emit()`（按 Tauri 字符集校验事件名） |
| 读核心数据 | 只有没有核心（浏览器预览）才退回 mock；核心在却读失败时返回空并如实报错，不能拿 mock 冒充用户数据 |

## 3. 文档检索（完整版）

1. 接手任务 / 改结构：先读 `docs/README.md` 的地图，再按「先读」表选 1–2 份。
2. 排错：先读 `docs/gotchas/README.md` 选领域（最多 2 个分册）。
3. 进分册先看顶部目录（或 `rg -n "^## G" docs/gotchas/<area>.md`）；只读命中条目。
4. 关键词检索：`rg -n -i "关键词1|关键词2" docs/gotchas`（无 rg 用 `Select-String`）。
5. 证据（当时为什么这么做、实测读数）才读 `docs/archive/`，默认不读。
6. 引用写 `GNN`；轮次只作为条目的 `source`。
7. 新增坑：写对应分册并带 `triggers/source/last_verified`；复核过的条目把 `last_verified` 改成今天；跑 `pnpm docs:index && pnpm docs:check`。

## 4. 命令（完整）

```bash
pnpm verify                  # 一次跑完：docs:check + typecheck(含 Electron) + check:ui + smoke + 契约 + 可达性 + cargo test + check:pet
pnpm typecheck               # tsc --noEmit
pnpm typecheck:electron      # Electron 主进程 / 预加载类型（独立 tsconfig）
pnpm check:ui                # 设计系统 Slot 注册表 / 贡献规范守卫
pnpm check:sensitive         # 提交前安全检查（staged）
pnpm hooks:install           # 设置 core.hooksPath=.githooks（pre-commit 自动跑安全检查）
pnpm smoke                   # 冒烟：状态层 + 全部组件可渲染 + i18n/CSS token 守卫 + 假宿主桌面分支
pnpm check:contract          # 契约守卫：文档 ↔ Rust 命令/事件 ↔ 前端服务层与事件常量（双向）
pnpm check:reachability      # 界面可达性：每条契约能力是否真能从界面走到
pnpm check:pet               # 宠物域独立性 + 契约表 ↔ 清单
pnpm docs:index              # 生成三层索引（README 路由、分册目录、AGENTS 高频段）
pnpm docs:check              # 文档守卫：元数据/地图/条目/链接/锚点/预算/漂移
GENTLY_DEBUG=1 pnpm tauri dev  # 核心 tracing debug；前端日志在设置页「关于与诊断」
pnpm dev / pnpm build          # 浏览器预览 / 构建（tsc && vite build）
pnpm tauri dev                 # Tauri 桌面端
pnpm electron:dev / electron:build / electron:start
pnpm package:portable          # 离线便携版 zip（release/，含 SHA256）
pnpm build:android             # 安卓 debug APK → release/；-Check 只检查环境；-Release / -SkipWeb / -Target 可追加
pnpm ui:capture -- -Launch -AssertRendered -Output release/screenshots/boot.png -Kill
node scripts/android-cdp.mjs ping|eval|tap|shot|net     # 真机 WebView CDP 驱动
pwsh -File scripts/pet-window.ps1 -Drag -Output release/screenshots/pet.png
pwsh -File scripts/check-integrity.ps1 [-Fix]           # Windows 完整性标签；WebView2 起不来时先跑
```

离线构建：crate 缓存只放一处，由 `CARGO_HOME` 指向（本机路径写在 shell 环境变量里，**仓库不记录**）；设好后 `pnpm verify` 默认给 cargo 加 `--offline`，联网时用 `GENTLY_CARGO_ONLINE=1 pnpm verify`。
