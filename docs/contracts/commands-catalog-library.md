---
status: active
kind: contract
last_verified: 2026-12-07
owner: gently
scope: 契约分册：catalog 与 library 的命令清单（§2 中段）
tldr: catalog 负责跨源搜索（流式）、详情、榜单、歌词、登录计划与缓存统计；library 负责本地曲库扫描、内嵌封面、收藏 / 歌单 / 播放史与最近播放。
---

# 命令：catalog 与 library（§2 中段）

> 本册是[本机核心能力契约](local-core-api.md)的分册；`见 §N` 指原契约编号，对照见索引的「分册导航」。

## 2. 命令清单

约定：`ref` = `source:trackId`；`source` = 插件 id。写命令无需幂等键（本地事务）。

### catalog（13）
| 命令 | 说明 |
|---|---|
| `catalog.search{keyword, sources?, limit?}` | **流式**：立即返回 `{searchId}`，结果通过事件分批到达（§3） |
| `catalog.searchCancel{searchId}` | 取消 fan-out（慢源不该拖住用户）。**取消不会让 `done` 不来**：已经开始的搜索仍会在有限时间内推出 `catalog:search:done`（可能为空结果），前端的 await 因此不会挂死；对**已结束/不存在**的 id 取消返回 `common.not_found`，调用方按 fire-and-forget 处理即可 |
| `catalog.track{ref}` | 曲目详情（`getTrackInfo`） |
| `catalog.album{source, id}` / `catalog.playlist{source, id}` | 专辑 / 歌单详情 |
| `catalog.topLists{source}` | 榜单与分类树（**源自定义分类**，不是固定 hot/new/rise） |
| `catalog.topList{source, id, page?}` | 某个榜单/分类的内容 |
| `catalog.recommend{source}` | 源侧推荐 |
| `catalog.favorites{source, page?, collectionId?}` | 源侧「我收藏的歌曲」（第 68 条命令）：源必须已启用且实现 `getFavorites`（缺能力 → `common.not_implemented`，界面据此隐藏入口；未安装/已禁用 → `common.not_found`）。返回 `{source, collectionId, items, hasMore, nextPage?}`，`hasMore` 来自插件的 `isEnd`（缺字段不猜「还有下一页」）。`collectionId` 是用户选中的收藏夹/歌单，核心把它作为 **`getFavorites` 的第二个参数**交给插件（不传 = 源自己的默认列表）。**不缓存**：收藏是用户自己的状态，随时会在别处变动。登录由插件自己负责（`@oauth` 令牌或清单声明的凭据），核心不掺和 |
| `catalog.loginQr{source}` | 源必须实现 `getLoginQr`（缺能力 → `common.not_implemented`）。返回 `{source, key, content, tip?}`：`content` 是**要画成二维码的字符串**（通常是登录 URL，由插件给——登录地址是具体第三方的，核心不掺和，ADR-0005）；`key` 用于后续轮询；缺 `content` → `plugin.runtime_error` |
| `catalog.loginQrPoll{source, key}` | 轮询一次登录状态：`{source, state}`，`state ∈ waiting / scanned / confirmed / expired`（插件给别的值一律按 `waiting`）。**只有 `confirmed` 落凭据**：插件须同时给出 `credentialKey` 与 `value`，且 `credentialKey` 必须是该插件**清单声明过的凭据键**（否则 `plugin.permission_denied`）；核心把会话写进凭据库后返回 `{source, state:'confirmed', credentialKey}`——**令牌永不回传前端** |
| `catalog.favoriteCollections{source}` | 源侧**可选的收藏夹/歌单**（第 69 条命令）：返回 `{source, items:[{id, title, count?}]}`。只有一份默认收藏的源**不实现** `getFavoriteCollections`——此时返回**空数组而不是错误**（界面据此隐藏选择器）。缺 `id` 的条目被丢弃；`count`/`mediaCount` 归一化成 `count`。**不缓存**（收藏夹名字与数量随时会变） |
| `catalog.loginWeb{source}` | **浏览器窗口登录**的计划（第 73 条命令）：源必须在清单里声明 `@login`（否则 `common.not_implemented`）。返回 `{source, title, url, cookieNames, credentialKey}`——`url` 是**要打开的登录页**、`cookieNames` 是从 webview Cookie 罐里要取的字段、`credentialKey` 是会话写进哪个凭据键。**核心只出计划、不开窗口**：读 webview 的 Cookie 属于宿主能力，由桌面层的 `web_login` 命令完成（见 §2 末尾「桌面层命令」）。地址一律来自清单，核心不内置任何第三方地址（ADR-0005） |
| `catalog.lyrics{ref, withTranslation?}` | 歌词；无词返回 `data: null`。返回 `{format:'lrc'\|'plain', content, translated?}`——**只交原文**，解析成行（含译文按时间戳对齐）是纯展示问题，由前端唯一一份 `src/utils/lyrics.ts` 完成 |
| `catalog.lyricsSearch{query, limit?}` | **按关键词跨源找歌词**（歌词与歌曲分离时的兜底入口）：每个已启用且同时有 `search`+`getLyric` 的源各起一个线程，先 `search` 再取前 `limit`（1~5，缺省 2）个条目问歌词；没词的条目跳过，单源失败不影响其它源。返回 `{items, searchedSources, failedSources, skippedSources, timedOutSources}`：`items[]` 为 `{source, sourceName, track, lyrics}`；整体最多等 12s，`timedOutSources` 里的源**不阻塞已拿到的结果**。歌词按 `lyrics:<source>:<rawId>:false` 缓存（与 `catalog.lyrics` 同键） |

> 说明：v0.1 的 charts 命令（固定 hot/new/rise 枚举）已被 `topLists` / `topList` 取代——
> 真实源提供的是任意分类树，固定枚举映射不了。**排行榜页需要按源的分类树渲染**（前端改动）。
> 变更明细见 §10。

### library（11）
`library.favorites.list{limit?,cursor?}` · `library.favorites.set{ref, favorite, track?}` ·
`library.playlists.list` · `library.playlists.save{id?, name, trackRefs, tracks?}` · `library.playlists.delete{id}` ·
`library.history.list{limit?,cursor?}` · `library.history.push{ref, playedSec, completed, track?}` · `library.history.clear` ·
`library.local.scan{dirs, recursive?}` · `library.local.list{limit?,cursor?}` · `library.local.remove{id, deleteFile?}`

**本机库语义**（M3a 已实现前 7 条）：

- **引用**：`ref` 统一为 `source:trackId`，参数接受字符串或 `TrackRef` 对象（`{id, source, sourceTrackId}`），
  两种写法归一化成同一个引用；格式非法 → `common.invalid_argument`（不允许存下永远对不上的行）；
- **曲目快照**：库里存的是**快照**（JSON 列），因为插件可能被卸载或改接口——列歌单不该依赖插件在线。
  快照来源：调用方带来的 `track` 参数（界面手上有）；**缺了就退化成占位曲目**（标题 = rawId），
  下次带快照写入时刷新（`favorites.set` 是幂等 upsert）。核心**不为了补标题去调插件**：写入路径不依赖网络；
  - **快照里的本地封面地址在下发时重新签发**：快照会记住当时的 `artwork`，而回环端口**每次启动都会变**
    （§7），把旧端口的地址原样发下去，界面只会拿到一张加载失败的图。本地封面的名字由**路径**派生，
    因此 `favorites.list` / `history.list` / `playlists.list`（含 `playlists.save` 的返回）在下发前
    按路径重新签发当前地址；封面确实没了就删掉该字段（界面退回渐变，而不是显示破图）；
- **收藏**：按 `ref` 去重，重复收藏只更新快照；取消收藏幂等；
- **历史**：库里**每次播放留一行**（统计要它），但 `history.list` 下发的是**每首歌一行**
  （取最近一次播放的时间与完成度，`playCount` 是该 ref 的累计次数）——「最近播放」页不该出现同一首歌好几条；
  界面若自己按 id 去重，会连 React key 与「正在播」的行高亮一起重复（R121 实测）；
- **歌单**：`save` 无 `id` 为新建（id 由核心生成 `pl-<hex>`）、有 `id` 为**整体覆盖**（曲目顺序 = `trackRefs` 顺序，
  重复引用只留一次）；`delete` 级联删除曲目行，删不存在的歌单 → `common.not_found`；
- **分页**：`(时间戳, 主键)` 复合游标倒序，`nextCursor` 对调用方不透明（原样回传）；`limit` 夹到 1~500（缺省 50），
  `total` 是总数（不受分页影响）；数据库不可用 → `library.io_error`（不假装成功）。

**本地曲库语义**（M3b 已实现 `local.*` 三条）：

- **id 由路径派生**（`local:<规范化路径>`）：同一文件重复扫描命中同一行；`source` 恒为 `local`。
  规范化 = `\` → `/` + **折叠重复分隔符** + 去掉末尾分隔符（`paths::normalize_source_path`，
  曲目 id / 库里的 `path` 列 / 封面文件名 / 扫描范围比较四处共用同一份实现）——
  Windows 接受 `C:\\path\\to\\music` 这种写法，不归一就会把同一个文件收成两行（打包版实测撞到过）；
- **扫描**：只认音频扩展名（mp3/flac/m4a/m4b/m4r/m4s/mp4/aac/ogg/oga/opus/wav），其余文件连开都不开
  （`m4s` 等 ISO-MP4 副扩展名与 `m4a` 同容器，B 站下载的音频就是 `.m4s`——R53 实测漏了它会让
  「目录里只有 .m4s」看起来像扫描坏了）；
  - **快速重扫**：文件大小没变就跳过读标签（`skipped`）——重复扫描 1 万文件才够快；
  - 读不到标签的文件**照样入库**（标题退回文件名，计入 `unreadable`），不因个别坏文件漏歌；
  - 不是音频扩展名的文件计入 `ignored`：`scanned=0` 与「目录是空的」必须能分辨
    （界面文案里如实显示「非音频文件 N」）；
  - **清理只针对本次范围内的路径**：递归 = 目录前缀（带分隔符比较），非递归 = 只直接位于该目录下的文件
    ——扫 A 目录不会删掉 B 目录的曲目，非递归扫描也不会误删子目录；
  - 元数据用 symphonia 读容器标签与时长（ROADMAP 原写 `lofty`，但它不在本机 registry 缓存里，
    离线构建不可得；symphonia 已缓存且覆盖同样格式）；
  - **标签有两个来源，必须都读**：探测阶段的**链式元数据**（`ProbeResult.metadata`）与容器自己的
    `format.metadata()`。symphonia 0.5.5 的 mp3 demuxer **不解析 ID3v2**——mp3 的标题/歌手/专辑/封面
    只出现在链式元数据里（容器那份是空的），只读后者会让最常见的 mp3 丢掉全部标签与内嵌封面；
  - **内嵌封面**：文件里的图片（`Visual`）在扫描时落进 `<data>/cache/covers/<hash>.<ext>`，文件名 =
    源路径 SHA-256 前 16 字节（分隔符先归一成 `/`，否则扫描侧与列表侧算不出同一个名字）+ 由 `media_type`
    推出的图片扩展名；`list` 因此**不必回查数据库**就能判断封面在不在，命中时给一项 `artwork` =
    回环地址（见 §7），没有就是缺字段（前端退回渐变）。同一路径重复扫描不写第二份，曲目移出曲库时删除。
    只缓存图片扩展名白名单内、单张 ≤ 2 MiB 的图（超限/未知类型只是「没有封面」，不影响入库）；
  - **测试覆盖（两条路径都有夹具）**：合并逻辑的两半各由一种格式钉住——
    `core/tests/local_library.rs` 里有一个**手写的 ID3v2.4 mp3**（TIT2/TPE1/TALB + APIC，
    走**链式**元数据）和一个**手写的 FLAC**（STREAMINFO + VORBIS_COMMENT + PICTURE + 一个
    CONSTANT 静音帧，走**容器**元数据；FLAC 读取器要求至少一个合法音频帧才肯构造，
    帧头 CRC-8 与帧尾 CRC-16 都是夹具里算的）。两者都端到端断言「扫描提取 → 落缓存 →
    列表给回环地址 → 代理按字节回放 → 目录穿越/非法名 404 → 移除曲目后清理」。
    **未做夹具的格式**：`.m4a/.mp4`（symphonia 的 isomp4 **确实**支持 `ilst/covr` → Visual，
    与容器元数据同一条路）与 `.ogg/.opus`（Vorbis comment 里的 `METADATA_BLOCK_PICTURE`）
    都走容器元数据这条路，逻辑与 FLAC 相同、但没有各自的夹具——造一个合法 MP4/Ogg 容器
    的成本高于收益，如实记在契约 §10；
  - 返回值 `{scanned, added, updated, removed, skipped, unreadable}`；进度经 `library:scan:progress{dir, found, percent}`
    （先数一遍音频文件拿总数，进度才是真的）；
- **检索**：`local.list{query?}` 走 FTS5（`trigram` 词元化，支持中英文子串）；**1~2 个字符的查询退回 LIKE**
  （trigram 至少要 3 个字符才有词元），两条路径对调用方透明；用户输入的 `%`/`_` 不当通配；
- **移除**：`local.remove{id, deleteFile?}` 缺省**只移出曲库**（不删磁盘文件，重扫会再收进来）；
  `deleteFile: true` 才真的删文件，且只接受音频扩展名的路径（库里的一行被改坏也不至于删掉任意文件），
  文件已不存在不算失败；**界面必须走二次确认**。

