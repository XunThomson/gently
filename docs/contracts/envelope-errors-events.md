---
status: active
kind: contract
last_verified: 2026-12-07
owner: gently
scope: 契约分册：信封结构、错误码表、事件清单、多音源策略（§1、§3、§4）
tldr: 命令永不抛异常，统一返回 `CoreResult` 信封并带 traceId；错误码是跨语言 ABI，界面只按码取文案。事件名一律冒号分段（Tauri 字符集限制），9 类事件在 §3 表格里。
---

# 信封、错误码与事件（§1、§3、§4）

> 本册是[本机核心能力契约](local-core-api.md)的分册；`见 §N` 指原契约编号，对照见索引的「分册导航」。

## 1. 信封与错误码

命令**永不抛异常**：Rust 返回信封结构体（不是 `Result`），只有 IPC 反序列化失败或 panic
才 reject，由前端薄封装转成 `common.internal`。

```ts
type CoreResult<T> =
    | {ok: true;  data: T;           traceId: string}
    | {ok: false; error: CoreError;  traceId: string};
interface CoreError {code: CoreErrorCode; message: string; details?: Record<string, unknown>}
```

| 错误码 | 含义（前端动作） |
|---|---|
| `common.invalid_argument` | 参数非法 / 皮肤·清单结构问题（展示 details） |
| `common.not_found` | 资源不存在（空态） |
| `common.conflict` | 并发写冲突，如 config revision（刷新重试） |
| `common.cancelled` | 用户或调用方取消（静默） |
| `common.unsupported_platform` | 平台不支持（隐藏入口） |
| `common.not_implemented` | 契约已定、实现未接入；**插件未实现该能力时也用它** |
| `common.internal` | 内部错误（提示 + 引导看日志） |
| `plugin.invalid_source` | 插件源文件非法：头部元数据缺失/格式错/缺必选函数 |
| `plugin.invalid_manifest` | 目录包 `plugin.json` 非法 |
| `plugin.duplicate_id` | 同 id 已存在 |
| `plugin.import_failed` | 导入失败（路径/压缩包/URL/校验和不符） |
| `plugin.permission_denied` | 插件请求未声明的能力（拒绝并记录） |
| `plugin.credential_missing` | 缺少第三方凭据（引导到凭据页） |
| `plugin.runtime_error` | 插件 JS 抛错/超时/超内存（标记源不可用并回退） |
| `subscription.fetch_failed` | 订阅索引拉取失败 |
| `subscription.invalid_index` | 订阅索引结构非法（`repository.json`） |
| `source.upstream_failed` | 上游音源请求失败（**不提示用户**，切下一候选） |
| `source.auth_expired` | 第三方登录态失效（提示重新授权） |
| `playback.no_source` | 无可用音源（**优先返回 `data: null`**，前端退回模拟时钟） |
| `media.proxy_failed` | 本地流代理启动/转发失败 |
| `media.blocked_address` | 媒体地址指向内网/回环/链路本地（SSRF 防护，拒绝） |
| `library.io_error` / `library.scan_failed` | 本地读写/扫描失败 |
| `download.disk_full` | 磁盘空间不足 |
| `skin.invalid_document` / `skin.token_rejected` | 皮肤结构非法 / 含未允许的令牌键名（列出键名） |


## 3. 事件清单（8）

| 事件 | 载荷 | 用途 |
|---|---|---|
| `catalog:search:partial` | `{searchId, source, tracks[], failed?: CoreError}` | 逐源到达；用于流式 UI 与「分源视图」 |
| `catalog:search:done` | `{searchId, items: GroupedTrack[], sources[], failedSources[]}` | 最终聚合结果（含候选合并） |
| `download:progress` | `{id, received, total?, speed?}` | 下载进度（节流：512 KiB 或 500ms） |
| `download:done` | `{id, path, bytes}` | 下载完成（文件已从 `.part` rename 到位） |
| `download:error` | `{id, code, message}` | 下载失败（任务状态置 `error`） |
| `plugin:health` | `PluginInfo` | 标记源不可用并触发回退 |
| `plugin:import:progress` | `{phase, percent?}` | 导入进度 |
| `library:scan:progress` | `{dir, found, percent?}` | 扫描进度 |
| `auth:changed` | `{pluginId, authorized, expiresAt?}` | 第三方授权状态变化（回调线程换到令牌 / 取消 / 换令牌失败）；界面据此刷新「已授权」，不必轮询 |

搜索流程：`invoke('catalog.search')` → 立刻拿到 `searchId` → 前端订阅事件增量渲染 →
`catalog:search:done` 收敛出「跨源合并后的候选列表」。合并始终在核心完成（单一职责）。

**事件名一律用冒号分段，不用点号**：事件要经 Tauri 的事件系统送到前端，而 Tauri 的
事件名校验只接受字母数字与 `-` `/` `:` `_`（`tauri::event::EventName::new`）——
带点号的名字 `emit` 会直接报错，**事件整条丢失**（命令返回值照常，因此极难发现：
表现为流式搜索只能等超时、下载进度永远不动）。契约名即传输名，不设第二套映射；
`core/src/events.rs` 的单测与 `scripts/check-commands.mjs` 都会校验这一点。


## 4. 多音源策略

1. **候选排序**：同一首歌（标题+歌手归一化）合并为 `GroupedTrack`，`candidates` **按
   `plugin.priority` 排序即优先级**，前端不二次排序；
2. **播放回退**：`playback.resolve` 依次尝试候选；全失败返回 `data: null`（不是错误）；
3. **健康标记**：单次失败标脏并后台重探，连续失败达阈值才禁用（避免网络抖动误杀）；
4. **合并的可见性**：合并会误合（live / 翻唱 / remix / 同名），因此 UI **必须**提供
   「候选列表 + 当前生效候选」与「分源视图」开关；合并结果同时保留每条的来源信息。

