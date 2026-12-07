# 契约变更记录（v0.1 → v0.2）

> 这是历史证据，不作当前依据；当前契约见 [docs/contracts/local-core-api.md](../contracts/local-core-api.md)。
> 原为契约 §10，2026-12-07 拆分时移入此处。


| 变更 | 原因 |
|---|---|
| 插件 ABI 从 4 个函数扩到 9 个（增 `getTrackInfo/getAlbumInfo/getPlaylistInfo/getLyric/getTopLists/getTopList/getRecommend`） | v0.1 的 ABI 无法支撑 `catalog.album/playlist/lyrics` 等命令，那些命令本会永远无法实现 |
| 新增 `ResolvedMedia.headers` + 本地流代理（§7） | WebView 的 `<audio>` 不能设请求头；真实源几乎都需要；且需 Range |
| 新增订阅与仓库索引（§6） | 主流（Legado/MusicFree）靠「索引 + 单文件」一键分发；v0.1 的导入向导作者与用户成本过高 |
| 插件主形态改为**单文件 JS + 头部注释** | 作者成本从「建目录写清单」降到一个文件；社区仓库天然扁平可索引 |
| 搜索改为**流式**（`searchId` + 事件） | 社区插件质量参差，一个慢源不该拖死整页；合并仍在核心完成 |
| `catalog.charts` → `catalog.topLists` / `catalog.topList` | 真实源提供的是任意分类树，v0.1 的固定枚举映射不了 |
| 新增错误码：`plugin.invalid_source`、`subscription.*`、`media.proxy_failed`、`media.blocked_address` | 新能力需要可区分的失败语义 |
| 新增 `plugin.compat.observed` / `plugin.compat.confirm`（§5.4） | 兼容模式没有域名声明，权限只能事后**收窄**：先观测实际访问的域名，用户确认后固化为 `hosts` 白名单并关闭兼容模式（TOFU） |
| 新增 `library.history.clear`（60 条命令） | 界面一直有「清空播放记录」入口；历史成为核心的事实来源后，没有这条命令等于该功能静默失效 |
| 新增 `catalog.lyricsSearch`（61 条命令） | 歌词与歌曲分离：源不给词、各源同名歌曲名称不一致、自动歌词与音频对不上——用户需要自己跨源挑一份并看到来源（R54） |
| 新增 `system.cacheStatus` / `system.cacheClear`（63 条命令） | 离线可用：只缓存播放过的曲目、命中缓存优先于插件解析；用户需要看到占用并能清理（R56） |
| 新增 `auth.*`（67 条命令）与 `auth:changed`（9 事件） | 第三方收藏夹等能力需要登录，但应用**不内置任何第三方地址**（ADR-0005）：端点由插件清单的 `@oauth` 声明，核心只跑通用 OAuth 2.0 授权码 + PKCE，令牌只进系统凭据库、只经 `oauth.getAccessToken()` 交给声明它的那个插件（R59） |
| 本地曲目新增 `artwork`（内嵌封面 → 回环 `/cover/<name>` 路由） | 本地列表只有哈希渐变；封面缓存按源路径哈希命名，不改表结构，前端只多一个「列表缩略图」消费点 |
| 本地标签改为**合并「链式元数据 + 容器元数据」** | symphonia 0.5.5 的 mp3 demuxer 不解析 ID3v2：只读 `format.metadata()` 会让最常见的 mp3 丢掉全部标签与内嵌封面（实测确认） |
| 本地路径统一归一化（折叠重复分隔符，四处共用一份实现） | 用户粘贴 `C:\\path\\to\\music` 这种路径时 Windows 照样认，但同一个文件会被收成两行、封面哈希也算不到一起 |
| 下发快照时重新签发本地封面地址 | 快照存的是当时的回环端口，端口每次启动都变：原样下发会让收藏/历史/歌单显示不出封面（本地页却有）——打包版实测撞到过 |
| 内嵌封面两条提取路径各有夹具（mp3 链式 / FLAC 容器） | 合并逻辑的两半都可能是「真实用户唯一的封面来源」，只测一半等于另一半静默失效也没人知道；`.m4a/.ogg` 同理但容器夹具成本高，如实记为未覆盖 |
| 新增 `catalog.favorites`（68 条命令）与 ABI `getFavorites(page, collectionId?)`、`catalog.favoriteCollections`（69 条命令，R61）；`system.cacheConfig`（70 条命令，R62）让上限可配且清缓存不重置 | 登录之后要有用处：源侧收藏夹是**账号里**的数据（与「本机收藏」是两回事），混在一个列表里会让人分不清存在哪、为什么某首歌不见了；「不缓存」也是这条决定的另一半（R60） |
| 明确「前端 `src/plugins/**` 不是插件 ABI」 | 避免把 mock 兜底接口误当协议 |

