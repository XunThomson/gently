---
status: proposed
kind: decision
last_verified: 2026-12-07
owner: gently
scope: 后端实现语言（本机 sidecar 形态）：为什么是 Rust
tldr: 后端定位为桌面本机 sidecar、不对外服务，ADR-0001 的「云服务」前提不成立，因此改用 Rust（本机核心 + 内嵌 QuickJS 插件沙箱）：单二进制无运行时依赖、与 `src-tauri` 同一进程、音频与本地文件处理是强项、沙箱可审计。命令/事件契约与前端替换点不变。
---

# ADR 0002：后端实现语言改用 Rust（本机 sidecar 形态）

> 传输层已由 [ADR 0003](0003-no-server-local-core.md) 修订：本机核心以 Tauri IPC 命令与事件对外
> （无 HTTP、无端口），语言选择不变。全文（含迁移清单与语言无关资产清单）见
> [archive/adr/0002-backend-language-full.md](../archive/adr/0002-backend-language-full.md)。

## 背景

ADR-0001 选 Node 22 + TypeScript 的三点理由都建立在**「后端是云服务」**上：契约单源、上游 JSON 归一化、
插件用 JS 写。需求澄清后前提改变：后端是**桌面本机 sidecar，不对外提供服务**——无多租户、无扩容、
无公网暴露、无独立运维与灰度。此时那三点理由失去支点，而「Rust 更好」的三处（分发、音频、沙箱）成了主要矛盾。

## 决策

**后端改用 Rust；命令/事件契约不变。** 本 ADR 取代 ADR-0001 的「运行时与语言」一节，
其余部分（分层、契约优先、降级原则、可测试性）继续有效。

| 层 | 旧（TS 骨架，已归档） | 现在 |
|---|---|---|
| 传输 | Fastify 5（HTTP） | Tauri IPC：命令 + 事件（无 HTTP / 端口 / CORS） |
| 契约类型 | zod → TS | Rust 结构体为准，`src/api/index.ts` 手写类型并用 `check:contract` 双向校验 |
| 数据库 | PostgreSQL + Drizzle | SQLite：`rusqlite` + 迁移 |
| 后台任务 | BullMQ + Redis | tokio 任务 + 事件推进度（单进程无需队列） |
| 插件运行时 | 只做声明式清单 | 内嵌 QuickJS（rquickjs）+ 能力白名单 |
| 日志 | pino | tracing + 按天滚动 |

## 理由

1. **分发与安装**：单个静态二进制，不用把 Node 运行时塞进安装包（也省掉版本与安全补丁的跟更）。
2. **进程模型**：本机核心可直接 in-process 或 sidecar，省掉 localhost 回环与一次 IPC；`src-tauri` 本来就是 Rust。
3. **资源占用**：sidecar 与桌面端争同一台机器，常驻内存差一个量级是真实体验差异。
4. **主战场是音频与本地库**：扫描、元数据、内嵌封面、必要时转码，Rust 生态（symphonia / loft / ffmpeg 绑定）成熟。
5. **插件沙箱**：QuickJS 提供能力可控的隔离，直接满足「不接受客户端传入可执行内容」的边界。

## 被否决的方案

- **保持 TypeScript**：把 Node 运行时塞进用户机器、放弃音频与沙箱能力，换来本机形态下用不到的生态优势。
- **混合：TS 跑 HTTP + Rust 做重活**：多一个进程/运行时 + 两份契约映射，复杂度买不到对等收益。
- **Go**：单二进制同样满足，但音频生态与 FFI 不如 Rust，且多一套工具链。

## 后果

- 契约清单、信封与错误码、分页语义、皮肤与插件清单设计**原样保留**，只换实现语言。
- 前端替换点不变：`src/services/**` 只认命令/事件契约。
- 重新评估触发：需要多设备同步 / 账号体系 / 插件与皮肤市场服务端 → 回到「本机 + 远端」双形态。
