# 归档目录说明（历史）

> 本页原为 `docs/ARCHITECTURE.md` §13，2026-12-07 拆文档时移入 `archive/`（历史证据，不作当前依据）。
> 归档目录不参与构建，也不参与日常文档检索与预算检查。

`docs/archive/` 保存未接入产品（或已作废）的实现：

- `core-draft/`：可视化编辑器的 AOP / modifier / registry 草案（缺类型定义，未接入）。
- `legacy-ui/`：旧版组件目录（table / input / radiobtn / icons / logo / tool / Sidebar / Player / card / section）。
- `legacy-views/`：旧版 `*_view` 页面目录（含未完成的 ranking_view 占位实现）。
- `contracts/backend-api-http.md`：HTTP 服务契约（产品定位改为无服务器后作废，多音源与错误模型被沿用）。
- `server-ts/`：TypeScript 后端骨架（41 个 HTTP 端点 + JWT/幂等/限流/Docker/PG/Redis），
  同上作废；其中「清单唯一目录 + 遍历清单的守卫测试」「统一信封与错误码映射」
  「插件清单的 permissions/credentials 设计」已迁入新契约。

归档原因：目录树按单一职责重组（前三条）；产品形态从「云服务」改为「纯桌面 + 本机核心」（后两条）。
恢复前请先确认与 `docs/adr/0003-no-server-local-core.md` 不冲突。
