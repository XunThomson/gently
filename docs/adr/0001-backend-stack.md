---
status: superseded
kind: decision
last_verified: 2026-12-07
owner: gently
scope: 云服务形态下的后端选型与目录结构（已作废，只留结论与作废原因）
tldr: 【已作废】「云服务后端」的选型（Node 22 + Fastify 5 + Zod + PostgreSQL/Drizzle + Redis/BullMQ、单仓 `server/` 子包）随产品定位改为「桌面 + 本机核心」整体取消：语言改 Rust（ADR-0002），形态改本机核心 + Tauri IPC（ADR-0003）。仍被沿用的思路已迁入新契约。
---

# ADR 0001：后端技术选型与仓库结构（已作废）

> 已作废：语言由 [ADR 0002](0002-backend-language.md) 取代，整体形态由
> [ADR 0003](0003-no-server-local-core.md) 取代。全文（含目录树与分层）见
> [archive/adr/0001-backend-stack-full.md](../archive/adr/0001-backend-stack-full.md)。

## 背景

桌面端（Tauri + React）的 UI、mock 链路与接口契约都已就绪，原计划补一套**云服务后端**：
先落目录树与技术栈骨架，每个端点存在且被校验/文档化（未实现返回 501），业务实现并行补齐。

## 决策（当时的）

| 层 | 选择 |
|---|---|
| 运行时与语言 | Node.js 22 + TypeScript（与桌面端同语言，契约类型可直接复用） |
| Web 框架 | Fastify 5（插件封装、JSON Schema 一等公民、内置 pino） |
| 校验与契约 | Zod 3 + `fastify-type-provider-zod`（一份 schema 产出校验/类型/OpenAPI） |
| 数据与缓存 | PostgreSQL 16 + Drizzle ORM；Redis 7 + BullMQ（缓存/限流/幂等/队列） |
| 鉴权 | JWT（access 短 + refresh 轮换）+ Argon2id，令牌存 Tauri keyring |
| 测试 | Vitest + `fastify.inject()`（不占端口覆盖路由与错误映射） |
| 仓库结构 | 单仓 `server/` 子包（契约与客户端同步演进、便于原子提交） |

## 理由

- 契约单源：Zod 一份定义同时给出运行时校验、TS 类型与 OpenAPI，避免三套漂移。
- 与桌面端同语言：`src/api` 的契约类型可直接对齐，团队工具链复用。
- 单仓子包：改契约 + 改实现 + 改客户端可以一次 review；独立仓库的契约同步成本对小团队不划算。

## 被否决的方案

- **Go / Rust 做后端**：性能与部署更好，但要维护两套类型定义；当时判断瓶颈在音源上游而非服务端。
- **Python**：生态好，但类型契约定会分叉。
- **NestJS / Express / Hono**：对小团队过重或缺少 schema 与类型支持。
- **Prisma / MongoDB**：前者代码生成与运行时较重，后者用户数据关系性强且需要事务。
- **独立仓库**：契约同步靠人工。

## 后果

- 该形态最终整体取消（产品不提供服务器）：`server/` 骨架归档在 `docs/archive/server-ts/`，
  HTTP 规范归档在 `docs/archive/contracts/backend-api-http.md`。
- 仍被沿用的思路已迁入新契约：分层与依赖方向、契约优先、优雅降级、可测试性、
  「清单唯一目录 + 遍历清单的守卫测试」、统一信封与错误码映射、插件清单的 permissions/credentials 设计。
