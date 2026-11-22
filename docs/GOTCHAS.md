---
status: redirect
kind: redirect
last_verified: 2026-11-22
owner: gently
scope: 旧 GOTCHAS 单文件的兼容入口
tldr: 正文已拆到 docs/gotchas/；Gnn = 旧 §nn，不要再往本文件写条目。
---

# GOTCHAS（兼容入口）

正文已按领域拆分到 **[docs/gotchas/README.md](gotchas/README.md)**。

- 旧编号 `§NN` 与新 ID `GNN` 一一对应（例如 `§56` = [`G56`](gotchas/playback.md#g56)）。
- 查条目：先看 L1 路由表，再按错误关键词 `rg -n -i "关键词" docs/gotchas`。
- 本文件只保留跳转，不再承载条目；新增坑写对应分册并跑 `pnpm docs:index`。
