---
status: active
last_verified: 2026-11-22
owner: gently
scope: docs/gotchas 条目格式、分层索引与生成规则
tldr: 条目 ID 稳定、元数据可检索；README、分册目录、AGENTS 高频段由脚本生成，漂移即失败。
---

# GOTCHA 条目格式

> 这里只定义「怎么写」；领域路由见 [README.md](README.md)，加载协议见 [`../../AGENTS.md`](../../AGENTS.md) §0。

## 0. 为什么这样分层（依据）

长文档的问题不是「存不下」，而是 **context rot**：上下文越长，模型对中段信息的召回与遵循越差
（Chroma 对 18 个模型的评测；Anthropic 把它归因于有限的 attention budget）。主流做法不是把文档再写短，
而是把「加载」变成检索：

- **progressive disclosure / just-in-time**：`AGENTS.md` 只放跨任务规则，细节留在文件系统里，用 `rg`/文件读取按需取
  （[Anthropic, Effective context engineering](https://www.anthropic.com/research/effective-context-engineering-for-ai-agents)）。
- **小索引 + 链接**：`llms.txt` 的形态就是「小到能进上下文的路由 + 链到详情」，详情只在需要时抓取
  （[llmstxt.org](https://llmstxt.org/)）。
- **稳定的常驻入口**：`AGENTS.md` 是跨工具的 predictable entry，只放项目级命令/约定，不塞单点排错
  （[agents.md](https://agents.md/)）。
- **docs-as-code**：生成的索引、链接、结构进 CI；漂移即失败，过期/重复内容从检索面撤掉
  （[Mintlify: context rot](https://www.mintlify.com/library/context-rot)）。
- **稳定 ID + 触发词**：轮次号对模型没有语义；`GNN` + `triggers` 才是可检索键。

本目录把这五点落成：L0 规则、L1 路由、L2 条目；生成器负责索引，`docs:check` 负责漂移/预算/链接。

## 1. 文件与分层

| 层 | 文件 | 作用 | 预算 |
|---|---|---|---|
| L0 | `AGENTS.md` §0 | 加载协议 + 高频 10 条 | 高频段 < 800 tokens |
| L1 | `docs/gotchas/README.md` | 领域路由，不列全文 | < 300 tokens |
| L2 | `docs/gotchas/<area>.md` | 本领域目录 + 条目详情 | 顶部目录 < 1500 tokens |

- 一个领域一个分册：`tauri` / `windows` / `android` / `playback` / `pet` / `ui` / `build`。
- `README.md` 的领域表、各分册顶部目录、`AGENTS.md` 的高频段都由
  `node scripts/docs-index.mjs` 生成；**不要手改这三处**。
- 新增条目只改分册正文；跑 `pnpm docs:index && pnpm docs:check`。
- 长排查过程放 `docs/archive/rounds/`，条目只留结论与一句取证口径；需要证据时再点 `source` 轮次。

## 2. 分册头

```md
---
area: tauri
title: Tauri
when: 事件 / 窗口 / 命令 / ACL
keywords: emit, 事件名, capabilities
last_verified: 2026-11-14
---

# Tauri GOTCHAS

<!-- toc:start -->
<!-- toc:end -->

<!-- entries:start -->
<!-- entries:end -->
```

- `area` 必须与文件名一致；`title` / `when` / `keywords` 只用于 L1 路由。
- `keywords` 写 3–6 个跨条目高频词，逗号分隔；它不是条目的全部触发词。

## 3. 条目

````md
<a id="g03"></a>
## G03 Tauri 事件名带点号会整条丢失

<!-- gotcha
area: tauri
triggers: 事件名, emit, 点号, 收不到事件, 静默失败, 流式搜索超时
platform: tauri
source: R27
last_verified: 2026-11-14
-->

- 现象：命令返回 ok，但前端收不到事件。
- 根因：Tauri 事件名不接受点号，emit 静默失败。
- 规避：事件名一律冒号分段，如 `catalog:search:done`。
- 验证：`core/events` 单测 + `check-commands` 字符集检查。
````

固定四段：**现象 / 根因 / 规避 / 验证**。四段都必须非空；验证写「看什么、跑什么、预期是什么」，
不能写「已修复」这种不可复核的话。

## 4. 元数据字段

| 字段 | 必填 | 规则 |
|---|---|---|
| `area` | 是 | `tauri` / `windows` / `android` / `playback` / `pet` / `ui` / `build`，且与分册一致 |
| `triggers` | 是 | 3–8 个，逗号分隔；写用户、日志、代码里会出现的词，含同义词、错误码、日志原文、文件名。不要只重复标题 |
| `platform` | 是 | `all` / `desktop` / `windows` / `android` / `tauri` |
| `source` | 是 | `Rxx` 或 `Rxx/Ryy`；对应 `docs/archive/rounds/` |
| `last_verified` | 是 | `YYYY-MM-DD`，最后一次确认仍然成立的日期；迁移不等于重新验证，复核后改成当天 |

## 5. ID 与旧编号

- ID 形如 `G01`…`G99`，**稳定不变**：删除条目后编号不复用；新增取当前最大 +1。
- 锚点固定为小写 `<a id="g01"></a>`，正文标题必须同号：`## G01 …`。
- 迁移时保持 1:1：`Gnn` = 旧 `docs/GOTCHAS.md` 的 `§nn`。旧文档里的 `GOTCHAS §56`
  等价于 [`playback.md`](playback.md) 的 `G56`；`docs/GOTCHAS.md` 只做跳转说明，不再放正文。
- **失效/退役**：结论不再成立时，不要留下两套互相矛盾的正文。确认后从分册删除（ID 不复用），
  需要保留历史就把结论写进 `docs/archive/rounds/` 对应轮次；不要靠「标题加已废弃」继续留在检索面。
- `last_verified` 是新鲜度信号：超过 180 天未确认的条目会被 `docs:check` 标 warning，优先复核；每次复核通过就改成当天。

## 6. 校验

`node scripts/check-docs.mjs` 会检查：

- ID 唯一、锚点与标题同号、area 合法且与分册一致；
- `triggers` 3–8 个且不重复、`source` 形如 `Rxx`、`last_verified` 是合法日期（超过 180 天给 warning）；
- 四段齐全；相对链接与 `#gNN` 锚点可达；
- token 预算：README < 300、AGENTS 高频段 < 800、每个分册目录 < 1500；
- 生成物与标记块内容一致（`docs:index --check` 的 drift 检查）；
- 6 条真实错误日志的检索验收：期望 ID 必须进前 3（防止 triggers 写偏）。

估算口径：CJK 字符按 1 token，其余字符按 4 字符 1 token（偏保守，不写假预算）。
