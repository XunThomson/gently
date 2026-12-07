---
status: active
kind: contract
last_verified: 2026-12-07
owner: gently
scope: 契约分册：system、plugin 管理 / 兼容 / 订阅、auth 的命令清单（§2 前半）
tldr: system 的 11 条命令给出状态、路径、目录校验与缓存；plugin 组覆盖预览 → 安装 → 启用 → 更新 → 卸载、兼容模式观测与订阅索引；auth 是通用 OAuth 授权码 + PKCE 与浏览器登录。
---

# 命令：system 与 plugin（§2 前半）

> 本册是[本机核心能力契约](local-core-api.md)的分册；`见 §N` 指原契约编号，对照见索引的「分册导航」。

## 2. 命令清单

约定：`ref` = `source:trackId`；`source` = 插件 id。写命令无需幂等键（本地事务）。

### system（11）
| 命令 | 参数 | 返回 |
|---|---|---|
| `system.status` | — | `{version, platform, dbPath, dataDir, pluginRuntime, dbReady, dbError?, credentialsBackend, counts:{plugins,favorites,tracks,downloads}}`——`pluginRuntime` 在 M0 为 `none`、M1 接入 QuickJS 后为 `quickjs`；`dbReady:false` 表示降级运行（`dbError` 给出原因）；`credentialsBackend` 是凭据落点（`windows-credential-manager` / `memory`），界面据此说明「重启后是否还要重新填写」 |
| `system.paths` | — | `{data, cache, plugins, subscriptions, skins, downloads, logs}` |
| `system.reveal{path}` | 受管目录内的路径 | `null`；目录外或不存在 → `common.invalid_argument` / `common.not_found` |
| `system.cacheStatus` | — | `{mediaBytes, mediaCount, catalogBytes, catalogCount, coversBytes, coversCount, limitBytes}`：播放缓存 / 歌词与详情缓存 / 封面缓存的占用（设置页展示） |
| `system.cacheClear{kind?}` | `media` / `catalog`（歌词与详情）/ `covers` / `all`（缺省） | `{removedBytes, removedFiles}`；未知 kind → `common.invalid_argument`（缓存可随时整目录删除，见 §9） |
| `system.cacheConfig{limitBytes}` | 播放缓存总量上限（128 MiB ~ 32 GiB） | 更新后**立即按新上限淘汰一次**并返回最新 `cacheStatus`；越界 → `common.invalid_argument`（`details` 带 `min`/`max`）。设置存 `<data>/cache-settings.json`——**清缓存不会重置它**（读用 `cacheStatus`、写用 `cacheConfig`，读写分开） |
| `system.dataDir` | — | `{current, defaultBase, pointerHome, portable, root?, source, dbPath, hasPointer}`：数据目录**现在在哪、为什么**。`source` 是 `default` / `portable` / `root` / `pointer` / `override`（分别对应系统默认位置、便携版 exe 同目录的 `data`、安装根标记 `gently-root.json` 指向的 `<root>/data`、迁移后写入的指针文件、环境变量 `GENTLY_DATA_DIR`）；`root` 仅在 `root` 来源时有值 |
| `system.dataDir.move{target}` | 目标目录（**绝对路径**） | `{target, copiedFiles, copiedBytes, requiresRestart, sourceKept}`：把数据目录**拷贝**到新位置并写好指针文件，**下次启动生效**；只拷贝不删除（旧目录留在 `sourceKept`，用户确认后自行删除）；目标为空/相对路径/与当前目录互相包含 → `common.invalid_argument`；拷贝或数据库副本自检失败 → `library.io_error`（指针不动，下次启动仍在原目录） |
| `system.browse{path?}` | 目录绝对路径；缺省 = 主目录 | `{current, parent, entries:[{name,path}], places:[{kind,name,path}], readable, writable, error?}`：应用内目录浏览器的数据源。**只列目录**（不读文件内容、不递归）；传文件路径时退到其所在目录；读不动时仍返回（`readable:false` + `error`），不伪装成空目录。`places.kind ∈ home/desktop/downloads/music/drive/data`。拒绝相对路径 / 非法字符 / 超长路径 → `common.invalid_argument` |
| `system.pathCheck{path}` | 任意路径（手输兜底） | `{normalized, valid, exists, isDir, readable, writable, sensitive, problems}`：规范化（去引号 / `file://` / `.`·`..` / 长路径前缀）+ 存在性 + 目录 + 读写 + 敏感位置。`problems ⊆ empty/notAbsolute/invalidChars/tooLong/reservedName/notFound/notDir/notReadable/notWritable`（**机器可读键**，前端映射 i18n）。可写性只在**这条命令**里探测（建临时文件后立即删除），浏览不会写盘 |
| `system.pathCreate{path}` | 新目录的绝对路径（父目录必须已存在） | `{path, created}`：只建**一层**（不递归，避免路径打错就造出一串空目录）；已存在且是目录时 `created:false`（幂等）；父目录不存在 / 同名文件 → `common.invalid_argument`；创建失败 → `library.io_error` |

> 交互式路径选择的界面约定：**主流程先用选择器**（`system.browse` → `system.pathCreate` 新建 → `pathCheck` 只在手输时用），手输折叠为「高级」兜底。选择器不可用时（无本机核心）自动展开手输并说明原因。埋点只记本机（ADR 0003 无遥测），见 `src/utils/pathMetrics.ts`。


### plugin：管理（13）
| 命令 | 说明 |
|---|---|
| `plugin.list` | 已安装插件（权限、健康、来源、订阅归属） |
| `plugin.preview{from, compat?}` | 安装前展示清单、权限、凭据需求、warnings（**只读不写**）；`compat: true` 时对没有头部元数据的插件做**只读探测**并合成清单（见 §5.4） |
| `plugin.import{from, consent:true, compat?}` | 落盘安装（暂存 → 校验 → 原子替换）；`consent` 必须为字面量 `true`，否则 `common.invalid_argument`；返回 `{plugin, warnings, replaced}`；自有 ABI **不执行安装脚本**（兼容模式例外，见 §5.4）；记录来源与 sha256 |
| `plugin.list` | 已安装插件（含 `manifest` / `origin` / `priority` / `sha256`），按优先级 → 名称排序 |
| `plugin.remove{id, deleteFiles?}` | 卸载；`deleteFiles` 缺省 **true**（连文件一起删，避免孤儿目录） |
| `plugin.setEnabled{id, enabled}` / `plugin.setPriority{id, priority}` | 启停与回退顺序（priority 0~9999，越小越优先，缺省 100） |
| `plugin.reload{id}` | 重建运行时（改配置后） |
| `plugin.config.get{id}` / `plugin.config.put{id, values, revision}` | 插件配置，revision 冲突 → `common.conflict` |
| `plugin.credentials.set{id, key, value}` · `plugin.credentials.clear{id, key?}` · `plugin.credentials.status{id}` | 凭据只读写**清单声明过**的键（未声明 → `common.invalid_argument` 并列出可用键）；空值拒绝（清除用 `clear`）；`status` 回 `[{key, label, secret, present}]` 且**永不返回值**（命令层没有「读值」的出口，插件只能通过沙箱 `credentials.get` 只读访问）；落点是 `CredentialStore`：Windows 上直接用系统凭据库（`CredRead`/`CredWrite`/`CredDelete`/`CredEnumerate`，目标名 `gently:<pluginId>:<key>`，**重启后仍在**），系统凭据库不可用时降级为进程内存储，并在 `system.status` 的 `credentialsBackend` 字段里如实上报（界面据此提示重启后需要重新填写）；凭据**永不落库、永不进日志** |
| `plugin.config.get{id}` / `plugin.config.put{id, values, revision}` | 值存 SQLite（**不含凭据**）；`revision` 乐观并发：不匹配 → `common.conflict` 且 `details.current` 给出当前值（前端可直接重试），冲突**不改动已存值**；值必须是对象、上限 64 KiB；写入后卸载运行时（下次使用按新配置重建） |
| `plugin.checkUpdate{id}` | **只比对，不自动更新**。`url` 来源下载新版本比对版本与 sha256；`catalog` 来源比对**本地缓存的**订阅索引（刷新订阅是用户动作，索引没缓存 → `subscription.fetch_failed` 并提示先刷新）；`paste`/`file`/`dir` 无从比对 → `data: null`。返回 `{current, latest, changed, source}` |

### plugin：兼容模式收敛（2）
| 命令 | 说明 |
|---|---|
| `plugin.compat.observed{id}` | 兼容插件在兼容模式下**实际访问过**的域名（`{pluginId, compat, whitelist, hosts:[{host, count, firstSeen, lastSeen}]}`）：TOFU 收敛的唯一依据，来自沙箱放行时的观测台账（`plugins/.hosts/<id>.json`）。非兼容插件返回 `compat: false` + 空列表，不报错 |
| `plugin.compat.confirm{id, hosts, consent:true}` | 把观测到的域名固化成 `hosts` 白名单，**并关闭兼容模式**（兼容分支先于白名单，只写白名单不关兼容模式等于没写）；`hosts` 只能来自观测结果，非法或未观测到 → `common.invalid_argument`；返回更新后的 `PluginSummary`；运行时会被卸载，下次使用按新清单重新加载。**这是收窄动作，方向不可逆**（要恢复兼容模式只能重新导入） |

### plugin：订阅与仓库（5）
| 命令 | 说明 |
|---|---|
| `plugin.subscriptions.list` | 订阅源列表（名称、URL、更新时间、条目数） |
| `plugin.subscriptions.add{url, name?}` | 添加订阅（指向一个 `repository.json`） |
| `plugin.subscriptions.remove{id}` | 移除订阅（已安装插件不受影响） |
| `plugin.subscriptions.refresh{id}` | 重新拉取索引并本地缓存；失败保留旧索引并报 `subscription.fetch_failed` |
| `plugin.catalog.list{subscriptionId?, query?, tags?}` | 订阅内可安装条目（带 `installed` / `updateAvailable`） |

### auth：第三方授权（4）

**通用** OAuth 2.0 授权码 + PKCE：端点、client id、scope 全部来自**插件清单**的 `@oauth` 声明
（`docs/adr/0005-neutral-third-party.md`：应用不内置任何第三方地址）；核心只实现与厂商无关的那一段。

| 命令 | 说明 |
|---|---|
| `auth.status{pluginId}` | `{pluginId, declared, authorized, expiresAt, scopes, declaredScopes, pending, backend}`。**只有状态，没有任何令牌字段**——命令层没有「读令牌」的出口 |
| `auth.begin{pluginId}` | 绑定 `127.0.0.1` 的临时端口等回调，返回 `{pluginId, authorizeUrl, redirectUri, state, expiresAt}`；**授权页由前端交给系统浏览器**（应用内不嵌 WebView，用户能在地址栏确认真实域名）。未声明 `@oauth` → `common.invalid_argument`；插件未安装 → `common.not_found` |
| `auth.cancel{pluginId}` | 放弃正在等待的授权（关掉回调监听）；没有进行中的授权是空操作 |
| `auth.signOut{pluginId}` | 删除凭据库里的令牌（未授权时是幂等空操作） |

流程与约束：

- 回调路径 `http://127.0.0.1:<port>/callback`，**校验 `state`**（不匹配 → 400 页面且绝不换令牌）；
  等待上限 180s，超时/取消都会释放端口与线程；
- 换令牌是核心自己发起的 `POST application/x-www-form-urlencoded`（`grant_type=authorization_code`，
  PKCE 时带 `code_verifier`），端点域名必须已在 `@hosts` 白名单里、且只允许 HTTPS
  （**本机回环 `http://127.0.0.1` 例外**，只用于本地/测试）；
- 令牌只存进 `CredentialStore`（Windows 凭据管理器，目标名 `gently:<pluginId>:__oauth_token`），
  **永不落库、永不进日志**；过期且有 `refresh_token` 时在对插件取用的那一刻就地续期；
- 插件通过沙箱里的 `oauth.getAccessToken()` 取令牌（见 §5.2）；`credentials.get('__…')` 一律拒绝，
  保留键不给插件直接读；
- 换令牌失败按语义报码：400/401 或缺 `access_token` → `source.auth_expired`（界面提示重新授权），
  其它上游失败 → `source.upstream_failed`；
- 状态变化推 `auth:changed`（§3）。

