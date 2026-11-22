---
status: active
kind: reference
last_verified: 2026-11-22
owner: gently
scope: 全项目文档的元数据、状态、优先级、归档与校验规则（gotchas 条目格式另见 gotchas/_schema.md）
tldr: 每份文档带 status/kind/last_verified/owner/scope/tldr；冲突按契约 > ADR > 架构 > STATE > 计划/手册 > archive；不写假 token_budget。
---

# 文档元数据与维护规范

> 本页管「一份文档」的元数据与生命周期；条目的坑格式见 [`gotchas/_schema.md`](gotchas/_schema.md)，
> 路由见 [`README.md`](README.md)。

## 1. Frontmatter

```md
---
status: active
kind: architecture
last_verified: 2026-11-22
owner: gently
scope: 一段话说清这份文档负责什么、不负责什么
tldr: 3–5 句结论，供 agent 判断要不要继续读
---
```

| 字段 | 必填 | 规则 |
|---|---|---|
| `status` | 是 | 见 §2；ADR 用 `accepted/proposed/superseded` |
| `kind` | 是 | `index` / `contract` / `architecture` / `state` / `plan` / `manual` / `reference` / `decision` / `redirect` |
| `last_verified` | 是 | `YYYY-MM-DD`；最后一次确认内容仍成立，迁移/整理不算；>180 天 warning |
| `owner` | 是 | 当前维护者；本项目统一 `gently` |
| `scope` | 是 | 负责边界；写「不负责什么」比写「负责什么」更能防重复 |
| `tldr` | 是 | 结论先行；agent 读完这一段就能决定是否展开 |
| `version` | 否 | 只给契约这类有版本号的文档 |
| `token_budget` | **禁止** | 旧值普遍是假预算；实际规模由 `pnpm docs:check` 自动打印。gotchas 的预算是另一套，见 `gotchas/_schema.md` |

## 2. 状态

| status | 含义 | 检索/引用 |
|---|---|---|
| `active` | 当前维护，改代码要同步改 | 默认读 |
| `reference` | 稳定的背景/评估/清单，不随每轮更新 | 按需读 |
| `historical` | 已完成或不再当前，但保留计划口径 | 只作背景，不作现状依据 |
| `draft` | 未定稿，不对外承诺 | 明确标注，不作依据 |
| `accepted` | ADR 已采纳 | 决策依据 |
| `proposed` | ADR 在讨论 | 不是现行决策 |
| `superseded` | ADR 已被替代 | 只看历史 |
| `redirect` | 兼容跳转页 | 不承载正文 |

状态变化要同步 [`README.md`](README.md) 的地图；只改 frontmatter 不改地图会被 `docs:check` 抓到缺页/链接问题。

## 3. 事实优先级

1. 契约（`contracts/`）：命令、事件、错误码、数据形状。
2. ADR（`adr/`）：为什么这样定；只认 `accepted`。
3. `ARCHITECTURE.md`：分层与数据流。
4. `STATE.md`：当前进度与下一步。
5. 计划与领域手册：`ROADMAP.md` / `ANDROID-PLAN.md` / `ANDROID-STORAGE.md` / `pet*.md`。
6. `archive/`：历史证据，不作当前依据。

同一事实只允许一处权威。发现重复时：保留权威处，另一处改成一句指针；不要在两处各写一版。

## 4. 规模与预算

- 不再手写 `token_budget`。`pnpm docs:check` 用统一估算（CJK 1 token / 其他 4 字符 1 token）打印每份文档规模，供维护者判断是否该拆。
- 文档变长的处理顺序：先删重复 → 再把过程移 `archive/` → 最后才拆文件；不要用「拆成更多小文件」掩盖重复。
- `STATE.md` 只放当前状态 + 最近三轮摘要；逐轮正文在 `archive/rounds/`。
- gotchas 的 L1/L2 预算由 `gotchas/_schema.md` 与 `docs:check` 强制。

## 5. 归档

- 触发：计划完成、轮次超过最近三轮、方案被 ADR 替代、评估结论已落地。
- 动作：在原文顶部加一句「已归档，当前见 X」，移入 `docs/archive/` 对应子目录；更新 `archive/README` 或 `archive/rounds/README.md`。
- 不删除历史草案；`archive/` 不参与日常检索，也不纳入 frontmatter/地图完整性检查。
- 归档文件保留原 frontmatter 的 `status` 改为 `reference`，`last_verified` 保留原值，不改写历史。

## 6. 链接与地图

- 相对链接以文件所在目录解析；跨目录移动文件时必须改相对路径。
- 每份非归档文档都必须在 [`README.md`](README.md) 出现一次；`docs:check` 会检查。
- 锚点用稳定 ID（如 gotchas 的 `#g03`），不要依赖标题自动锚点做长期引用。
- 改完跑 `pnpm docs:check`；新增/修改 gotcha 条目再跑 `pnpm docs:index`。
