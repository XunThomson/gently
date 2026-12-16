---
status: active
kind: contract
last_verified: 2026-12-07
owner: gently
scope: 契约分册：媒体传输、皮肤模型与本机存储（§7–§9）
tldr: 真实源几乎都需要请求头与 Range：核心在 127.0.0.1 回环上做流代理，并缓存播过的曲目；皮肤是惰性 JSON，令牌键名走白名单；数据全在本机 SQLite 与文件目录里，缓存可整目录删除。
---

# 媒体传输、皮肤与本机存储（§7–§9）

> 本册是[契约](local-core-api.md)分册；`见 §N` 为原编号。

## 7. 媒体传输（本地流代理）

**为什么必须有**：`<audio>` 在 WebView 里**无法设置请求头**（`Referer` / `User-Agent` / `Cookie`），
而真实音源大量依赖这些头才能取流；同时还需要 **Range**（拖动进度）、放宽 CORS、
必要时解密。本地文件播放同样受「WebView 读不到任意路径」限制。

**设计**：

- 核心启动一个**仅绑定回环地址**的临时 HTTP 服务（随机端口），只为媒体流服务；
- `playback.resolve` 返回 `ResolvedMedia`：
  ```ts
  interface ResolvedMedia {
      source: string;
      quality: TrackQuality;          // 实际下发档位（可能低于期望）
      /** 核心代理地址：http://127.0.0.1:<port>/m/<一次性 token> */
      streamUrl: string;
      /** 原始地址与请求头，仅用于展示/排障（前端不要直接用） */
      originUrl: string;
      headers?: Record<string, string>;
      mimeType?: string;
      expiresInSec: number;
  }
  ```
- 代理行为：转发 `Range` 与 `206`；注入源声明的头；`Cache-Control: no-store`；
  播放结束/切换即释放 token 与上游连接；
- **`Content-Type` 由代理决定**：上游给 `application/octet-stream`（或缺失）时按地址扩展名补一个
  音频类型（`.m4s` → `audio/mp4`），上游给出具体类型时照抄；因此 `<audio>` 的 `src` 永远是代理 URL，
  前端**不需要**任何「抓成 Blob 再强制 `audio/mp4`」的 hack（R11 已删除）；
- **本地文件**同样经此通道播放（`streamUrl` 指向本地文件，按扩展名给 MIME）；
- **封面同代理**：本地曲目的内嵌封面缓存（§4）由同一条回环服务上的 `/cover/<name>` 路由按字节回放，
  地址形如 `http://127.0.0.1:<port>/cover/<32 位十六进制>.<ext>`。该路由**不发出任何一次性 token**
  （图片是公开的本地数据，且前端只会拿到核心自己给的地址），但**只**取封面缓存目录里名字合规的文件
  （`^[0-9a-f]{32}\.(png|jpg|jpeg|webp|gif|bmp)$`）：目录穿越、任意文件名、其他扩展名一律 404——
  它不能变成通用文件读取；
- **SSRF 防护**：插件返回的媒体地址若指向回环 / 私有网段 / 链路本地地址，直接
  `media.blocked_address` 拒绝（媒体地址不受 `@hosts` 限制，因为它由上游 API 返回，
  所以必须在代理层拦截）；
- 代理只服务媒体：不提供通用转发（避免变成任意请求跳板）。合法路由只有两类：
  `/m/<一次性 token>`（远端流与本地文件共用同一形态）与 `/cover/<name>`（§4 的封面缓存目录内、名字合规的文件）。

## 8. 皮肤模型

皮肤 = `ThemeSkin` JSON，可覆盖 `theme.config.json` 任意令牌组；导入导出即分享，
`ImportSource` 与插件同构。

**已实现语义**（M4b）：

- **白名单的唯一来源是 `theme.config.json`**（AGENTS 约束 1）：核心用 `include_str!` 把它编进二进制并
  按需解析，**不在 Rust 里再抄一份令牌名清单**（否则配置一演进白名单就过期）；
- 校验分三层，全部在核心完成（前端传来的白名单等于没校验）：
  1. **结构** → `skin.invalid_document`：顶层必须是对象；`id` 形状合法（2~64 位小写字母/数字/`.`/`-`/`_`，
     **必须拒绝路径分隔符**——导出时 id 会当文件名）；`name` 非空；各令牌组必须是对象；未知**令牌组**整份拒绝；
     `swatches` 若给出必须是字符串数组；
  2. **键名** → `skin.token_rejected`：组内键名必须存在于主题配置对应位置，
     **全部列出被拒键名**（`details.rejected`，含 `components.<组件>.<字段>` / `layers.<层>.<字段>`）——这正是 v0.1 之前静默忽略的缺口；
  3. **值类型** → `skin.invalid_document`：`radius.md` 是字符串，写成数字就是结构错误；
- 用户皮肤**永远** `builtin: false`（自称内置会被改回并给警告）；`description`/`author`/`swatches` 缺失只警告；
- `css` 是元数据字段（字符串，≤512 KiB），核心只校验类型/体量；前端在应用前用 CSSOM 过滤 `@import`、
  外部网络 URL 与脚本类构造后注入（主题 CSS 能力，见 `docs/architecture-ui.md`）；
- `assets` 是主题包图片清单（纯文件名数组，≤64 项），核心只校验形状；图片 Blob 由前端存 IndexedDB，
  主题 CSS 的相对图片路径会被改写为 CSS 变量后取对象 URL（当前仅栅格图）；
- **存储**：整份文档存 `skins` 表（小文档、导出即分享）；**激活状态在 `meta.skin.active`**
  （「当前选择」不是皮肤自身的属性）；`skin.list` 每项多带一个 `active` 字段，且**只含用户皮肤**
  （内置预设随前端包发布，两者由前端合并）；
- **导入**：`paste` / `file` / `url`（URL 复用「公网 HTTPS + 非内网」校验）；`dir` / `archive` / `catalog`
  返回 `common.not_implemented` 并在 `details.supported` 里说明支持哪些；
- **导出**：`format: 'json'`（缺省）返回 pretty 文本，`'file'` 写到 `<data>/skins/<id>.json` 并返回路径；
  `'package'` 写 `<data>/skins/<id>.theme/` 目录：`theme.json`（不含 `css`）、可选 `theme.css`、`assets/` 图片、
  可选背景文件。图片和背景由渲染层从 IndexedDB 读出后以 base64 传入核心（单次总素材 ≤64 MiB）；
  缺失素材或超限时拒绝，不会写出半份包。
- 令牌的**合并与 CSS 变量注入留在前端**（渲染管线）；核心只管校验、存储、导入导出。

## 9. 本机存储

```
<appData>/gently/
├── gently.db          SQLite：favorites / playlists / playlist_tracks / play_history /
│                      local_tracks(+FTS5) / plugin_state / plugin_config / download_tasks /
│                      skins / subscriptions / meta
├── plugins/<id>/      单文件插件与目录包统一落盘（含来源与 sha256 记录）
├── subscriptions/     订阅索引缓存（断网可用）
├── skins/  downloads/  cache/  logs/
```

访问层与并发模型见 `docs/adr/0004-local-storage.md`（rusqlite + 单写线程 + WAL + FTS5）。

### 9.1 缓存布局与策略（R56）

```
cache/
├── media/   播放过的远端曲目：<sha256(ref|quality) 前 32 位>.<ext> + 同名 .json 元信息
├── catalog/ 详情 / 榜单 / 歌词的 JSON 缓存（歌词 TTL 30 天，其余 6–24 小时）
└── covers/  本地文件内嵌封面（扫描时落盘）
```

- **只缓存用户真的播放过的**：`playback.resolve` 解析成功后在后台补全，不预取；
- **离线优先**：`playback.resolve` 在调用插件**之前**查缓存，命中即用回环代理播放
  （返回 `fromCache: true`）——断网或插件被停用/卸载时，已缓存的那首仍能播；
- 单文件 256 MiB、媒体总量 1 GiB（`limitBytes`），超出按最旧（`.json` 的 `at`）删除；
- 缓存失败只记日志，不影响本次播放；`system.cacheClear` 是用户可控的清理入口；
- 缓存不是用户资产：可随时整目录删除；下载（`downloads/`）才是用户资产。


