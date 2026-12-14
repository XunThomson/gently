# AGENTS.md — gently

> Agent 唯一入口：目标、阅读顺序、完成标准、红线。细则在 `docs/CONVENTIONS.md`（21 条硬约束、完成标准、完整命令）；文档地图在 `docs/README.md`。

## 0. 文档检索协议（先读索引，不先读全文）

- 接手任务 / 改结构：先读 [`docs/README.md`](docs/README.md) 的地图，再按「先读」表选 1–2 份；不要全量读 `docs/`。
- 排错：先 [`docs/gotchas/README.md`](docs/gotchas/README.md) 选领域（最多 2 个分册）→ 看分册顶部目录 → `rg -n -i "关键词1|关键词2" docs/gotchas` → 只读命中条目。
- 需要证据（当时为什么这么做、实测读数）才读 `docs/archive/`，默认不读。
- 引用写 `GNN`（不是轮次号）；轮次只作条目的 `source`。
- 新增坑：写对应分册并带 `triggers/source/last_verified`，跑 `pnpm docs:index && pnpm docs:check`。

高频 10 条（完整路由见 `docs/README.md`；不要手改本段）：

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
- [G81](docs/gotchas/windows.md#g81) 最小化/唤醒/Alt+Tab 后「软件自己刷新了」：WebView 会冻结、丢弃或重挂（含黑屏）
<!-- docs:hot:end -->

## 1. 产品目标

`gently` 是一个 Tauri / Electron + React 19 + TypeScript + Vite 桌面音乐播放器：极简、数据密集、低动画。

- **不提供任何服务器**：无账号、无后端、无遥测（ADR 0003）；能力一律以本机核心的 Tauri 命令/事件提供，社区资源靠用户自行导入。
- 桌面端已完整：契约里 81 条命令全部由本机核心（Rust）实现；浏览器预览（`pnpm dev`）退回 `src/mock/**` 假数据，**只用于看界面**。
- 技术栈锁定：React 19 / Vite 7 / TypeScript 5.8 / CSS Modules + 主题 token / Tailwind（仅 `tw:` 前缀且视觉固定的组件）。

## 2. 阅读顺序（代码结构）

| 顺序 | 路径 | 作用 |
|---|---|---|
| 1 | `src/config/theme/theme.config.json` | 全部 UI 样式元数据（颜色/尺寸/字体/圆角/动效/度量） |
| 2 | `src/theme/` → `src/store/` | 主题解析为 CSS 变量；集中式状态（切片 + actions + selector hooks） |
| 3 | `src/services/` | 数据门面（曲库 / 本地库 / 窗口能力）——接入时只改这里 |
| 4 | `src/plugins/` → `src/components/` → `src/design/` → `src/views/` | 音源契约；布局/ui/shell 组件；设计系统公共入口 + Slot 注册表；页面 |
| 5 | `docs/contracts/local-core-api.md` → `src/api/index.ts` | 核心契约（命令/事件/错误码/插件/皮肤）与其前端类型 |
| 6 | `docs/ARCHITECTURE.md`、`docs/CONVENTIONS.md`、`docs/gotchas/README.md` | 架构与数据流；编码细则；坑（按 §0 分层加载） |

> 上表是代码结构顺序，不是文档全量阅读顺序。文档入口是 [`docs/README.md`](docs/README.md)；`archive/` 默认不读。

## 3. 硬约束（全文与其余 15 条见 [`docs/CONVENTIONS.md`](docs/CONVENTIONS.md) §1）

1. 样式元数据唯一来源是 `theme.config.json`；**禁止硬编码**颜色/尺寸/圆角/时长；文案走 `src/i18n/locales/*.json`。
2. **契约只有一处**：`docs/contracts/local-core-api.md` + `src/api/index.ts`；UI/store 不得直接 `invoke`，数据只经 `services/`。
3. **同一算法只允许一份实现**；前端只做 UI 与渲染，数据处理与算法归本机核心。
4. **开发内容不进生产**：开发期功能先登记 `src/config/devFeatures.ts`，生产构建不注册路由/入口/窗口/chunk。
5. **不引入服务器依赖**；**危险操作走 `useConfirm()`**；**第三方资源保持中立**（ADR 0005，不预置、不推荐）。
6. **界面扩展只走 Slot 注册表**：新 UI 在 `src/design` 注册到已声明槽位，基础控件从 `src/design` 公共入口取，不许手写裸交互 HTML/重造控件；`pnpm check:ui` 守卫（细则 [`docs/DESIGN-SYSTEM.md`](docs/DESIGN-SYSTEM.md)）。

## 4. 完成标准（全文见 [`docs/CONVENTIONS.md`](docs/CONVENTIONS.md) §2）

- 改 UI：`tsc --noEmit` 通过；文案 zh+en；无硬编码样式；`pnpm ui:capture` 截打包版实图（浅/深色，能点就点一遍真实路径）。
- 改契约：先登记契约与 `src/api/index.ts` → `services/` 封装 → `pnpm typecheck && pnpm smoke`，且**必须有界面入口**。
- 改结构 / 命令：同步 `docs/ARCHITECTURE.md` 与 `docs/STATE.md`；交付前跑 `pnpm verify`。

## 5. 命令

```bash
pnpm verify          # 一次跑完：docs:check + typecheck(含 Electron) + smoke + 契约 + 可达性 + cargo test + check:pet
pnpm typecheck       # 或 pnpm smoke / check:contract / check:reachability / check:ui / check:sensitive / check:pet / docs:check
pnpm dev / tauri dev / electron:dev          # 浏览器预览 / 桌面端 / Electron 宿主
pnpm build / package:portable / build:android # 构建 / 便携版 zip / 安卓 APK
pnpm ui:capture -- -Launch -AssertRendered    # 打包版截图（仅 Windows）
```

- 改动状态层 / 主题 / 插件后：`pnpm typecheck && pnpm smoke`；交付前 `pnpm verify`。
- 离线构建：crate 缓存只放一处，由 `CARGO_HOME` 指向（本机路径不入库）；设好后 verify 默认 `--offline`，联网用 `GENTLY_CARGO_ONLINE=1`。
- 完整命令表（含 Electron、安卓、CDP、宠物窗口、完整性检查）见 [`docs/CONVENTIONS.md`](docs/CONVENTIONS.md) §4。

## 6. 红线

- 不静默假设；不确定先问。
- 不做无关重构；不新增未要求的抽象或依赖。
- 不删除未接入的历史草案（已归档在 `docs/archive/`）。
- 不把 mock 数据写进组件；不留 `TODO` 代替实现。
- 不引入重量级依赖；引入前先确认现有工具能否解决。
- 提交前必须通过 `pnpm check:sensitive`（pre-commit 自动；不得用 `--no-verify` 绕过）：不提交本机/个人信息、真实环境变量值、密钥或带个人信息的路径。
- 改 `theme.config.json` 的 token 名必须全仓搜索旧名，避免失效变量。
- 勤提交，确保可回滚；交接时每个未提交项要有归属（`docs/HANDOFF.md`）。
