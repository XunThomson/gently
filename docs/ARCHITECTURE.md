---
status: active
kind: architecture
last_verified: 2026-12-14
owner: gently
scope: 架构总览的索引：分层与依赖方向、契约边界、归档说明、分册导航
tldr: 架构按主题分成 3 册：界面（主题/状态/外壳）、功能页（沉浸/播放条/宠物/授权/推荐）、核心与宿主（插件 ABI/契约/双宿主）。本页给分层与依赖方向，以及「哪一册管什么」。
---

# 架构总览（索引）

## 分册导航

| § 范围 | 分册 | 内容 |
|---|---|---|
| §2、§3、§5（外壳与歌词页） | [架构：界面](architecture-ui.md) | 主题与样式元数据、集中式状态、路由与响应式外壳、歌词页 |
| §5（其余组件）、§6–§8、§10 | [架构：功能页](architecture-features.md) | 沉浸页、播放条、发现页、桌面歌词、宠物、OAuth、音频链路、i18n、推荐、二次确认、皮肤 |
| §4、§11–§12 | [架构：核心与宿主](architecture-core.md) | 数据源插件与多音源、本机核心契约、Tauri / Electron 宿主边界 |
| §1、§9、§13 | 本页 | 分层与依赖方向、接口契约的落点、归档说明 |

## 1. 分层与依赖方向

```
views/  components/          ← 只关心展示与用户意图
      ↓
store/                       ← 集中式状态（切片 state + actions）
      ↓
services/                    ← 数据门面（唯一数据入口）
      ↓
plugins/                     ← 音乐源插件契约 + 注册表 + 内置实现
      ↓
mock/                        ← **只在浏览器预览（无 Tauri 宿主）时**兜底；桌面端一律以核心为准

config/theme + theme/        ← 横切：样式元数据 → CSS 变量
i18n/                        ← 横切：全部文案
types/ utils/                ← 横切：领域模型与纯函数
design/                      ← 横切：设计系统公共入口 + Slot 注册表（UI 扩展唯一合法路径）
```

依赖方向单向向下；`views` 不直接 import `plugins` / `mock`。

**UI 组合**：主窗口的根路由元素是 `<SlotRoot/>`，`root` 槽位由 `src/design/install.ts` 注册为 `App`；当前槽位 `shell.overlays`、`shell.titlebar.actions`、`settings.sections`（及临时桥 `settings.storage.dataDir`）。槽位贡献只从 `src/design` 公共入口取基础控件，`children` 声明即授权；规则与当前迁移边界见 [DESIGN-SYSTEM.md](DESIGN-SYSTEM.md)。


## 9. 接口契约

> ⚠️ 本节内容已并入 **§11 本机核心契约**。原先的 HTTP 契约（`src/api/types.ts` +
> `src/api/contract.ts` + `docs/contracts/backend-api.md`，含 `auth` 域、Idempotency-Key、
> 游标分页）随「不提供服务器」的产品定位整体作废，已归档在 `docs/archive/`。


## 13. 遗留与归档

`docs/archive/` 保存未接入或已作废的实现（`core-draft/` / `legacy-ui/` / `legacy-views/` /
旧 HTTP 契约 / `server-ts/`），清单与归档原因见 [archive/legacy-map.md](archive/legacy-map.md)；
恢复前先确认与 `docs/adr/0003-no-server-local-core.md` 不冲突。
