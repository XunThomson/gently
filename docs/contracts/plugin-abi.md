---
status: active
kind: contract
last_verified: 2026-12-07
owner: gently
scope: 契约分册：插件包形态与插件函数（§5.1–§5.2）
tldr: 插件是单文件 JS 或目录包，入口用顶层函数声明（自有 ABI 不需要模块系统）；能力按函数是否存在探测，缺失即 `common.not_implemented`。
---

# 插件 ABI：包形态与插件函数（§5.1–§5.2）

> 本册是[本机核心能力契约](local-core-api.md)的分册；`见 §N` 指原契约编号，对照见索引的「分册导航」。

## 5. 插件 ABI（内嵌 QuickJS）

### 5.1 两种包形态

| 形态 | 适用 | 说明 |
|---|---|---|
| **单文件 `.js`（主推）** | 绝大多数插件 | 元数据写在**文件头注释**（前 60 行内解析），无清单文件。作者成本 = 一个文件 |
| **目录包** | 需要多文件/资源/构建产物 | `plugin.json`（同名字段）+ `entry` 指向主文件 + 可选 assets |

单文件头部元数据（沿用 Legado 社区约定并扩展）：

```js
// @name 示例音源
// @id example-source              // [a-z0-9-]{2,32}，与曲目 ref 前缀一致
// @version 1.0.0
// @author your-name
// @url https://example.com
// @description 一个最小可用的音源插件
// @tags 示例,流行
// @qualities hires,lossless,high,standard   // 由高到低
// @hosts api.example.com,cdn.example.com    // 网络白名单（仅 HTTPS）
// @credentials apiKey:API Key:required      // key:label[:required][:plain]
// @minCoreVersion 0.1.0
// @compat                    // 兼容模式：来自 MusicFree/LX 生态、不声明 @hosts（见 §5.4）
// @oauth authorize=https://id.example.com/authorize,token=https://id.example.com/token,client=demo,scopes=fav
                             // 第三方授权（可选）：端点由作者提供，域名必须在 @hosts 里；
                             // 参数用逗号分隔，值里不能有逗号；可选 port=<n>（0 = 随机回环端口）、pkce / nopkce
// @login url=https://example.com/login,cookies=SESSION_ID,key=apiKey
                             // 浏览器窗口登录（可选）：打开站点自己的登录页，登录完成后从
                             // **webview 的 Cookie 罐**里取 cookies=（多个用 + 连接）拼成会话，
                             // 写进 key=（必须是本清单 @credentials 里声明过的键）。
                             // url 必须 HTTPS 且域名在 @hosts 内（本机回环 http 例外）。
                             // 与 @oauth 的区别：不用站点接口、不碰第三方登录风控，
                             // 等价于「在浏览器里登录后复制 Cookie」，但全自动。见 §2 桌面层命令。
```

目录包的 `plugin.json` 里同一份声明写成对象（字段与上面一一对应）：

```json
"oauth": {"authorizeUrl": "https://id.example.com/authorize", "tokenUrl": "https://id.example.com/token",
          "clientId": "demo", "scopes": ["fav"], "pkce": true, "redirectPort": 0},
"webLogin": {"url": "https://example.com/login", "cookieNames": ["SESSION_ID"], "credentialKey": "apiKey"}
```

声明 `@oauth` 会**自动补上** `network` + `credentials` 权限（流程要出网、令牌进凭据库）；
没有声明就没有授权入口——应用不会凭空提供任何第三方登录。

### 5.2 插件函数（顶层函数声明；自有 ABI 不需要模块系统）

```js
async function search(keyword, page) {}            // 必选 → Track[]
async function getMediaSource(track, quality) {}   // 必选 → {url, headers?, quality?, mimeType?, expiresInSec?}
async function getTrackInfo(id) {}                 // 可选
async function getAlbumInfo(id) {}                 // 可选
async function getPlaylistInfo(id) {}              // 可选
async function getLyric(id) {}                     // 可选 → {format, content, translated?}
async function getTopLists() {}                    // 可选 → 分类树
async function getTopList(id, page) {}             // 可选
async function getRecommend() {}                   // 可选
async function getFavorites(page, collectionId) {} // 可选 → 源侧收藏夹（需要登录；`catalog.favorites` 调它）
async function getFavoriteCollections() {}         // 可选 → 可选收藏夹/歌单 [{id, title, count?}]
async function getLoginQr() {}                     // 可选 → 二维码登录会话 {key, content, tip?}（会话由核心落凭据）
async function pollLoginQr(key) {}                 // 可选 → 登录状态 {state, credentialKey?, value?}（value 只在 confirmed 时给，核心收到后立即落库、不回传）
```

- **`getFavorites(page, collectionId)`**：返回 `Track[]` 或 `{isEnd, data}`；`isEnd: false` 表示还有下一页。
  `collectionId` 只在用户选了一个收藏夹/歌单时才有（来自 `getFavoriteCollections`）；
  **只实现一份默认收藏的插件忽略第二个参数即可**。
- **`getFavoriteCollections()`**：返回 `[{id, title, count?}]`。第三方结构差异很大（视频站是「收藏夹/媒体列表」、
  音乐站是「自建歌单」），但应用侧只认这两个字段，**每家自己的取法留在插件里**——这就是
  「对不同第三方提供不同策略」的落点；不实现 = 该源只有一份默认收藏。
  登录态由插件自己取（`@oauth` 插件用沙箱 `oauth.getAccessToken()`，cookie 类插件用清单声明的凭据），
  核心**不参与**具体源的鉴权；拿不到登录态时返回空数组即可（应用侧没有「已登录」的概念）。

- **`getMediaSource` 的第一个参数是「曲目快照对象」，不是字符串 id**：核心优先把**前端手上的那份 Track**
  传进去（`{id, source, title, artist, …}` 都有），只有前端没给快照时才退化成 `{id, source}` 的最小对象；
  第二个参数是期望音质。**`track.id` 才是源内的原始 id**。
  插件里写成 `(id, quality)` 再拼 `id` 会得到 `[object Object]`（R44 实测：URL 变成 `probe-[object Object].mp3`，
  只有翻日志才看得出来）。`getTrackInfo/getLyric/…` 才是收**字符串 id**。

- **能力探测**：函数不存在时，对应命令返回 `common.not_implemented`（UI 隐藏入口），
  而不是报错——社区插件能力参差是常态；
- **宿主注入**（白名单，无 `fs`/`process`/原生模块）：`fetch`（仅 `@hosts` 域名、仅 HTTPS）、
  `console`、插件私有 `storage`、`credentials.get(key)`、`oauth.getAccessToken()`；
  CommonJS 插件另有 `module` / `exports` / `require`（见 §5.4，仅兼容模式 + 固定模块清单）；
- **`oauth.getAccessToken()`**：只在清单声明了 `@oauth` 时返回令牌（否则 `undefined`）；过期会在
  取用时自动用 `refresh_token` 续期，续不上就返回 `undefined`——插件必须按「未登录」处理，
  不要假设它一直存在，也不要把它写进 `storage`。`credentials.get('__…')` 一律返回 `undefined`：
  `__` 前缀是宿主保留键（令牌就存在那里）；
- **限制**：单次调用超时（8s）、内存上限、调用频率；违规 → `plugin.permission_denied`，
  异常/超时 → `plugin.runtime_error` 并计入健康度；
- **运行时**：每个插件一个独立 QuickJS 实例；`reload` 重建。引擎通过内部 `JsRuntime` 接口封装，
  便于将来替换（见 ROADMAP 风险表）。
- **尚未提供**：摘要算法目前只经 §5.4 的 `crypto-js` 垫片（MD5 / SHA256）暴露给兼容插件，
  自有 ABI 侧还没有原生 `crypto` 入口——需要签名的自有插件先按兼容插件写，或等它落地。

