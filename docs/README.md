---
status: active
kind: index
last_verified: 2026-11-22
owner: gently
scope: 项目文档地图：事实优先级、按任务路由、文档状态与维护规则
tldr: 先读 AGENTS.md §0 → 本页 → 只打开 1–2 份相关文档；逐轮证据与旧草稿在 archive/，默认不读。
---

# 项目文档地图

> 默认只读本页 + 1–2 份相关文档。`archive/` 只在需要证据时打开；不要全量读 `docs/`。
> 大文档（契约 / `ARCHITECTURE` / `ANDROID-PLAN`）先按二级标题定位章节，不要整份顺读；实际规模看 `pnpm verify:docs` 输出。
> 条目级坑走 [`gotchas/README.md`](gotchas/README.md)，不要在本页展开。

## 0. 冲突时以谁为准

1. **契约** [`contracts/local-core-api.md`](contracts/local-core-api.md)、[`contracts/pet-core-api.md`](contracts/pet-core-api.md)：命令 / 事件 / 错误码 / 数据形状的唯一事实源。
2. **ADR** [`adr/`](adr/)：为什么这样定；只把 `accepted` 当决策，`proposed` 仍在讨论。
3. **[`ARCHITECTURE.md`](ARCHITECTURE.md)**：分层、数据流、扩展点。
4. **[`STATE.md`](STATE.md)**：当前进度、最近三轮、下一步。
5. **计划与手册**：[`ANDROID-PLAN.md`](ANDROID-PLAN.md)、[`DEV-PLAN.md`](DEV-PLAN.md)、[`CONVENTIONS.md`](CONVENTIONS.md)、领域手册。
6. **[`archive/`](archive/)**：历史证据，不作当前依据（含已完成的 M0–M5 计划 [`roadmap-m0-m5.md`](archive/roadmap-m0-m5.md)）。

发现两份文档冲突时，先改过时的那份或标 `historical`；**不要并存两套结论**。

状态图例：`active` 当前维护 / `reference` 稳定背景 / `historical` 已完成保留 / `accepted` ADR 已采纳 / `proposed` ADR 讨论中 / `superseded` 已被替代 / `redirect` 兼容跳转。

## 1. 先读（入口与常读）

| 文档 | 作用 | 什么时候读 |
|---|---|---|
| [`AGENTS.md`](../AGENTS.md) | 协作入口、硬约束、检索协议 | 每次会话 |
| [`CONVENTIONS.md`](CONVENTIONS.md) | 20 条硬约束全文、每类操作的完成标准、完整命令表 | 改代码前 / 不确定做法时 |
| [`DESIGN-SYSTEM.md`](DESIGN-SYSTEM.md) | 设计系统公共入口与 Slot 注册表（UI 扩展唯一合法路径、贡献流程、`check:ui` 守卫） | 改 UI / 加界面扩展 / 让模型写前端前 |
| [`contracts/local-core-api.md`](contracts/local-core-api.md) | 81 条命令 / 9 类事件 / 错误码的总索引与分册导航 | 改命令、事件、存储、插件、皮肤（先看这一册） |
| 契约分册 | [信封与事件](contracts/envelope-errors-events.md) · [system/plugin](contracts/commands-system-plugin.md) · [catalog/library](contracts/commands-catalog-library.md) · [播放/推荐](contracts/commands-playback-recommend.md) · [宿主层/导入](contracts/commands-host-and-import.md) · [插件 ABI](contracts/plugin-abi.md) · [权限/订阅](contracts/plugin-permissions-subscriptions.md) · [媒体/皮肤/存储](contracts/media-skin-storage.md) | 查某条命令 / 事件 / 错误码的细节 |
| [`contracts/pet-core-api.md`](contracts/pet-core-api.md) | `pet.*` 命名空间、错误码、宠物包边界 | 改宠物核心 |
| [`ARCHITECTURE.md`](ARCHITECTURE.md) | 分层与数据流的总览与分册导航：[界面](architecture-ui.md) · [功能页](architecture-features.md) · [核心与宿主](architecture-core.md) | 改结构 / 加新模块 |
| [`STATE.md`](STATE.md) | 当前状态 + 最近三轮摘要 + 下一步 | 接手任务 / 判断现状 |
| [`HANDOFF.md`](HANDOFF.md) | 未提交改动归属 + 接受债务 + 回滚 | 接手别人的半成品 / 收尾 |
| [`gotchas/README.md`](gotchas/README.md) | 96 条坑的 7 领域路由 | 报错 / 改不熟悉的模块 |

## 2. 按任务读（计划与领域手册）

| 文档 | 作用 | 状态 |
|---|---|---|
| [`ANDROID-PLAN.md`](ANDROID-PLAN.md) | P0–P4 执行计划、逐步命令、真机验收 | active |
| [`DEV-PLAN.md`](DEV-PLAN.md) | 开发内容（/hot、/immersion、petDev）生产隔离名单、开关、验收与转正清单 | active |
| [`PLUGIN-COMPAT.md`](PLUGIN-COMPAT.md) | 插件生态兼容矩阵（自有 ABI / MusicFree / LX）、能力边界与验证 | active |
| [`ANDROID-STORAGE.md`](ANDROID-STORAGE.md) | 数据在哪、导入副本、`content://` 取舍、删除保护 | active |
| [`pet.md`](pet.md) | 宠物使用说明、调试面板、已知边界 | active |
| [`pet-package.md`](pet-package.md) | `pet.json` + 图集规范、校验与兼容 | active |
| [`pet-media.md`](pet-media.md) | GIF / APNG / 动态 WebP 多素材规范、字段与限制 | active |
| [`DESIGN-REUSE.md`](DESIGN-REUSE.md) | 可沿用到安卓 / pet-core 的概念与工程约定 | reference |

## 3. 决策记录（ADR）

| ADR | 主题 | 状态 |
|---|---|---|
| [0001](adr/0001-backend-stack.md) | 后端技术选型与仓库结构 | superseded |
| [0002](adr/0002-backend-language.md) | 后端语言改用 Rust | proposed |
| [0003](adr/0003-no-server-local-core.md) | 不提供服务器：本机核心 + Tauri IPC | accepted |
| [0004](adr/0004-local-storage.md) | SQLite + rusqlite + 单写线程 | accepted |
| [0005](adr/0005-neutral-third-party.md) | 对第三方资源保持中立 | accepted |
| [0006](adr/0006-plugin-format-dual-track.md) | 插件格式双轨制 | accepted |
| [0007](adr/0007-versioning-and-pet-extension.md) | 1.x 收口与 2.x 宠物接口 | proposed |
| [0008](adr/0008-oauth-plugin-declared-endpoints.md) | OAuth 端点由插件声明 | accepted |
| [0009](adr/0009-plugin-playback-profile.md) | 播放失败可解释、换源由用户触发 | proposed |
| [0010](adr/0010-pet-core-crate.md) | `pet-core` 独立 crate | accepted |

> `proposed` 不是现行决策；实现前先看 ADR 顶部状态与 `STATE.md` 的当前结论。

## 4. 坑与历史

- 坑：先看 [`gotchas/README.md`](gotchas/README.md)，按错误关键词 `rg -n -i "关键词" docs/gotchas`；只读命中条目。
- 旧编号：[`GOTCHAS.md`](GOTCHAS.md) 只做跳转；`§nn` = `Gnn`，不要往旧文件写正文。
- 轮次：[`archive/rounds/README.md`](archive/rounds/README.md)（R01–R145，默认不读）。
- 旧契约 / 旧前端 / 旧服务端：[`archive/`](archive/) 下的 `contracts/`、`legacy-ui/`、`core-draft/`、`server-ts/`；只作证据，不维护。
- 旧草稿与审计备忘：`docs/archive/drafts/`（只作证据，不维护）。

## 5. 维护规则

- 新增文档：frontmatter 至少 `status / kind / last_verified / owner / scope / tldr`，并在本页加一行；`pnpm docs:check` 会检查缺页。
- 改代码时同步改对应文档；`last_verified` 只在**实际复核过**时改成当天，迁移/整理不算。
- 不再手写 `token_budget`：旧值是假的；`pnpm docs:check` 会打印每份文档的实际 token 估算，gotchas 的预算另有 [`gotchas/_schema.md`](gotchas/_schema.md) 自动检查。
- 时序文档只留当前 + 最近三轮；更早的轮次迁到 `archive/rounds/`，不要删。
- 过期文档：先改或标 `historical` / `reference`；确认被替代后才移入 `archive/`，不要两份矛盾正文并存。
- 文档元数据与状态定义见 [`_schema.md`](_schema.md)。
