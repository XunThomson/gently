---
status: active
kind: contract
last_verified: 2026-12-07
owner: gently
scope: 契约分册：权限边界、CommonJS 兼容模式、订阅与仓库索引（§5.3–§5.4、§6）
tldr: 插件网络限于清单声明的 hosts；没有头部元数据的社区插件走兼容模式（固定 require 垫片 + 事后 TOFU 收窄域名）；订阅是「索引 + 单文件」的分发方式，地址必须 HTTPS 且非私网。
---

# 插件权限、兼容模式与订阅索引（§5.3–§5.4、§6）

> 本册是[契约](local-core-api.md)分册；`见 §N` 为原编号。

## 5. 插件 ABI（续：权限与兼容）

### 5.3 权限边界（社区资源按外部输入处理）

- 安装必须 `plugin.preview` → 展示权限与凭据需求 → `plugin.import({consent:true})`；
- **自有 ABI 绝不执行安装脚本**，只解析元数据 + 复制文件；唯一的例外是用户显式开启的
  **兼容模式**（§5.4）：没有头部元数据时在**无出网通道**的沙箱里只读执行一次源码，用于合成清单；
- 从 URL / 压缩包 / 订阅导入记录**来源与 sha256**；校验和不符必须显式告知用户；
- 不自动更新；订阅只刷新**索引**，更新要用户点。

### 5.4 兼容模式：CommonJS、固定模块清单与导入接线（ADR-0006）

兼容模式**默认关闭**，两条入口：头部 `@compat`（作者声明）或导入参数 `compat: true`
（用户显式开启——MusicFree / LX 生态的插件没有头部，只能走这条）：

- **权限边界**：允许任意**公网 HTTPS** 域名；**本机 / 回环 / 链路本地 / 私有网段在任何模式下都拒绝**；
  实际访问的域名记入日志，作为后续「固化为白名单」的依据；
- **头部不全时合成清单**（`plugin.preview` / `plugin.import` 都带 `compat`，两侧口径必须一致，
  因为安装会从暂存副本重新解析）：
  - 元数据来自**只读探测**的 `module.exports`（`platform`/`version`/`author`/`description`/`srcUrl`）；
    探测期 `hosts` 为空、无出网通道——顶层就发请求的插件会明确报「探测期不能出网」；
  - `id` = `compat-<sha256(platform) 前 8 位>`：同一插件升级后 id 不变（否则升级会变成新装一个）；
    没有 `platform` 时退化为内容摘要并警告「更新会被视为另一个插件」；
  - `version` 非语义化版本按 `0.0.0` 记录并警告；`author` 缺失记「未声明」；
  - 权限恒含 `network`、`hosts` 为空；能力以**运行时探测**为准；
- **模块清单是固定的**（不做任意模块解析，清单外一律抛可执行错误并列出可用项）：

  | 模块 | 覆盖 | 说明 |
  |---|---|---|
  | `he` | `decode` / `encode` | HTML 实体 |
  | `axios` | `params` / `headers` / `data` / `validateStatus` / 请求与响应拦截器 | 全部转宿主 `fetch`，返回 `{data, status, statusText, headers, config}` |
  | `dayjs` | 解析 / `format` / `add`·`subtract` / `startOf`·`endOf` / `diff` / 比较 | 默认英文本地化；`extend` 与 `dayjs/plugin/*` 显式报错 |
  | `crypto-js` | `MD5` / `SHA256` + `WordArray` + `Hex`·`Base64`·`Utf8`·`Latin1` | 摘要由宿主（sha2 / md-5）计算；AES / SHA1 / Hmac* 等显式报错（离线未引入对应 crate） |
  | `qs` | `stringify` / `parse` / `encode` / `decode` | 默认 `indices` 数组格式（与 qs 默认一致）；深度 / `allowDots` 等高级选项不提供 |
  | `big-integer` | `modPow` / `toString(radix)` / 四则 / 比较 / 位运算 | 基于引擎原生 BigInt 的薄包装；`toArray` 等冷门 API 不提供 |
  | `cheerio` | `load` + 常见选择器 + `text` / `html` / `attr` / `data` / `find` / `children` / `parent` / `first` / `last` / `eq` / `filter` / `is` / `each` / `map` / `append` / `remove` | 自研 HTML 片段解析 + 选择器子集（标签 / `#id` / `.class` / 属性 / 后代 / 子代 / `,` / `:first` / `:eq` / `:nth-child` / `:contains` / `:not`）；复杂选择器显式报错；不支持 `cheerio/...` 子路径 |

> **转译产物的导出面**：`module.exports.default`（Parcel / esbuild 的 `__esModule` 包装）会被当成
> 第二层导出面来读元数据、`userVariables` 与能力；否则「实现了 search」的插件会被误判为空能力（R148）。

> **LX（洛雪）自定义源按「解析源」接入**（R148）：LX 官方 API 只有 `musicUrl` / `lyric` / `pic`，
> **没有 search**（[官方文档](https://lxmusic.toside.cn/desktop/custom-source)）。沙箱提供 `lx` 兼容层：
> `lx.EVENT_NAMES` / `on(event, fn)` / `send('inited', {sources})` / `request(url, opts, cb)`，
> `lx.utils.crypto.md5`、`randomBytes`、`lx.utils.buffer`；AES / RSA / zlib 显式报错。
> 导入时 `probe` 从 `globalThis.__lx_meta` 读源描述，合成 `lx-<hash>` 清单：
> 能力由全部源的 `actions` 并集推导（`musicUrl` → `getMediaSource`，`lyric` → `getLyric`，
> **只有扩展源声明了 `search` 才有 search**）；音质按 `qualitys` 并集映射；
> 一个文件里有多个源（例如「五源合一」）时，**播放 / 歌词 / 搜索按源顺序依次尝试**，第一个成功的生效。
> 标签为 `lx` + `resolve-only`（可搜索的扩展源是 `searchable`）。
> **标准 LX 源不会出现在搜索里**，只作为已知平台曲目 id 的解析后端；界面必须如实标注，不得宣称「可搜索」。


- **沙箱全局**（兼容插件依赖的另外几样，形状照抄 MusicFree）：

  | 全局 | 形状 | 说明 |
  |---|---|---|
  | `env.getUserVariables()` / `env.userVariables` | `Record<string, string>` | 用户在插件页填的变量（= 我们的凭据）；**只回清单声明过的键**，没填过就是空对象而不是 `undefined` |
  | `env.os` / `env.appVersion` / `env.lang` | string | 如实报告当前桌面平台（**不假装成 `android`**）；语言固定 `zh-CN` |
  | `process` | `{platform, version, env}` | 有的插件读 `process.env`，指向同一个 `env` |
  | `module.exports.userVariables` | `[{key, label?, required?, secret?}]` | 变量**声明**：合成清单时转成凭据字段，并自动补上 `credentials` 权限 |

- **垫片不新增能力**：`require` 只是形状翻译，出网仍走宿主通道，白名单、域名策略与 SSRF 防线照旧生效；
  `env.getUserVariables()` 与 `credentials.get` 走**同一道权限门**（无 `credentials` 权限时返回空对象）。
- **兼容适配（三处，都是实测踩到后补的，前两处见 STATE R17、第三处见 R53）**：
  - `require(x).default === require(x)`：转译后的插件普遍写 `axios_1.default.get(...)`
    （TS `esModuleInterop` 产物），MusicFree 也是这么给的（`pkg.default = pkg`）；
  - **函数名别名**：MusicFree 用 `getMusicInfo` / `getMusicSheetInfo` / `getTopListDetail`，
    分别映射到我们的 `getTrackInfo` / `getPlaylistInfo` / `getTopList`（自有 ABI 名优先）；
    `getRecommend` 在 MusicFree 侧是「tag → 歌单」两级，没有对等物，**不映射**（宁可不认也不瞎接）。
- **参数形状适配（R53 实测补的第三处）**：MusicFree 的详情类函数收**条目对象**
  （`getMusicInfo(musicItem)` / `getAlbumInfo(albumItem)` / `getMusicSheetInfo(sheetItem, page)` /
  `getTopListDetail(topListItem, page)` / `getLyric(musicItem)`），我们这边只有 `source:rawId`。
  两层配合，**自有 ABI 仍然只收字符串 id**：
  - 核心侧：归一化时把插件**原始条目**按 `source:rawId` 记进**进程内**快照（LRU，不落盘、不上报），
    详情命令与 `playback.resolve` 对**兼容插件**把这份条目原样交回；没有快照（重启后直接深链进来）
    时退化成 `{id}`；
  - 沙箱侧：别名函数（以及兼容模式下的 `getAlbumInfo`）把字符串 `id` 包成 `{id}`。
  两个实测症状：真实 B 站插件（MusicFree 生态）`getTopListDetail(topListItem)` 拿到字符串 →
  URL 拼成 `.../x/web-interface/undefined` → 上游 404；`getMediaSource(musicItem)` 拿不到
  `bvid`/`aid`/`cid` → 拼出 undefined → `plugin.runtime_error`（「能搜、能看榜单，一播就挂」）。
- **返回形状也做适配**（兼容插件不可能改）：列表接受裸数组 / `{items}`（自有 ABI）、
  `{isEnd?, data}`（搜索、歌手作品、推荐歌单、评论）、`{isEnd?, musicList}`（专辑、歌单、排行榜详情）；
  未在协议里出现的键名（`list` / `result` 等）不猜，形状不认识就丢弃并计数。
  条目字段按协议放宽：MusicFree 的 `duration` 是**数字秒**，与自有 ABI 的 `durationSec` / `"3:05"` 并存；
  **封面字段名不统一**（`artwork` / `cover` / `coverImg` / `pic` / `img` / `image`），核心取第一个非空值放进
  统一的 `artwork`（为空串时前端退回 `gradient` 占位）；
  **`isEnd` 目前不参与分页**（M2 的搜索只取第一页），分页落地时从同一处读取；
- **导入时不需要域名声明，但可以事后收敛**（TOFU，`plugin.compat.observed` / `plugin.compat.confirm`）：
  沙箱放行兼容请求时把域名记进观测台账（`plugins/.hosts/<id>.json`，卸载即清）；
  用户确认后把观测到的域名固化成 `hosts` 白名单并**关掉兼容模式**，插件从此回到声明式白名单的严格模型。
  白名单只能来自观测结果（不能凭空写），且必须 `consent: true`；
- **界面必须明示代价**：`PluginImportPreview.compat` / `PluginSummary.compat` 是给界面的标记，
  预览与已安装列表都要提示「可访问任意公网域名，权限弱于自有 ABI」，
  并沿用既有的显式同意闸门（`consent: true`）。

## 6. 订阅与仓库索引

分发不依赖我们任何服务器：社区把插件仓库放在 GitHub / Gitee / 任意静态托管上，
客户端只认两类文件——`*.js` 与索引 `repository.json`（与 Legado 社区仓库规范同构并向后兼容）：

```json
{
  "name": "某社区音源仓库", "version": "1.0.0", "updatedAt": "2026-10-07T00:00:00Z",
  "url": "https://example.com/community-index",
  "sources": [{
    "name": "示例音源", "fileName": "example.js",
    "downloadUrl": "https://example.com/plugins/example.js",
    "version": "1.0.0", "author": "someone", "url": "https://example.com",
    "group": "示例", "logo": "", "description": "...", "tags": ["示例"],
    "enabled": true, "fileSize": 1234, "updatedAt": "2026-10-07T00:00:00Z",
    "sha256": "…",                      // 可选（我们扩展字段），有则校验
    "hosts": ["api.example.com"],       // 可选，便于安装前展示
    "qualities": ["high", "standard"]
  }]
}
```

- 索引字段**只增不改**（兼容既有客户端）；未知字段忽略；
- 用户也可只导入单个 `.js`（手动下载 / 分享文本），不强制订阅；
- 随仓库提供一个小工具，从 `plugins/*.js` 的头部注释生成 `repository.json`
  （对应 Legado 的 `prepare_public_repository.py`），并做发布前校验；
- **安装期展示**：来自订阅的插件在 `plugin.preview` 中展示 `hosts`/`permissions`/`credentials`
  与来源仓库，用户确认后才落盘。

**兼容格式（R139）**：同一个 `plugin.subscriptions.add / refresh` 也接受 MusicFree 风格的
插件列表 —— `{"desc": "...", "plugins": [{"name": "...", "url": "https://.../x.js", "version": "1.0.0"}]}`。
核心把每条归一化成上面的 `sources[]`：

- `fileName` 从 URL 的 basename 确定性派生（冲突加序号），刷新前后稳定；
- 列表没有 `hosts` / `sha256`：安装后走**兼容模式**（TOFU 观测域名后再收敛），
  安装页如实显示「无校验和 / 无域名声明」；
- 列表里的插件没有我们的清单头，订阅面板的预览会在普通预览失败后**只多试一次兼容模式**
  （预览阶段 NoEgress），安装仍需用户显式勾选同意；
- 兼容插件调用 `search` 时会补上 MusicFree 的第三个参数 `type = "music"`（否则常见写法
  `if (type !== 'music') return ...` 会静默返回 0 条）。

仍然**不预置任何列表地址**：用户自己粘贴/导入的索引才解析（ADR-0005）。

### 中立立场（必须遵守，见 `docs/adr/0005-neutral-third-party.md`）

- **应用不内置任何第三方入口**：没有默认订阅列表、没有预置插件仓库、没有推荐位，
  首次打开订阅列表必然为空；
- **用户动作之前零外部请求**：启动、搜索、推荐、榜单都不会访问第三方地址；
  只有用户导入并启用插件、且该插件被调用时，才按清单 `@hosts` 白名单发起请求；
- **我们不托管、不镜像、不索引**第三方插件与皮肤；`repository.json` 只是格式约定；
- 示例与文档只用 `example.com` 占位；插件导入界面必须给出第三方免责声明。


