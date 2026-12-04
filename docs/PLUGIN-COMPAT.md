---
status: active
kind: reference
last_verified: 2026-12-04
owner: gently
scope: 插件生态（自有 ABI / MusicFree / LX）兼容矩阵、能力边界、验证方法
tldr: MusicFree 是**可搜索**生态（12 项能力 + 7 个固定 require 垫片，含 cheerio 子集；仍缺 AES/SHA1/Hmac/webdav）；LX 是**解析源**（只有 musicUrl/lyric/pic，无 search，标准源不进搜索；多源文件按顺序尝试）。社区仓库 76 个插件实测 72 个可导入，2 个需 webdav、2 个源码本身语法错误。
---

# 插件生态兼容矩阵

> 结论先看：**MusicFree 用来搜歌 + 播放；LX 只做解析**。任何 UI / 文档都不得把标准 LX 源写成「可搜索音源」。

## 1. 三轨格式

| 格式 | 入口 | 可搜索 | 可播放 | 元数据来源 | 说明 |
|---|---|---|---|---|---|
| 自有 ABI | 头部注释（`@id`/`@hosts`…） | 看能力 | 看能力 | 头部 | 权限白名单最严格 |
| MusicFree | 导入时开兼容模式 | 是（通常） | 是 | `module.exports` | 域名不设白名单（兼容模式代价） |
| LX | 导入时开兼容模式 | **否**（扩展源除外） | 解析 | `send('inited')` 的 sources | 只有 `musicUrl` / `lyric` / `pic` |

## 2. MusicFree 兼容层

- 能力名映射：`search` / `getMediaSource` / `getMusicInfo`→`getTrackInfo` /
  `getMusicSheetInfo`→`getPlaylistInfo` / `getTopLists` / `getTopListDetail`→`getTopList` /
  `getRecommend` / `getLyric` / `getFavorites` / `getFavoriteCollections` / `getLoginQr`。
- 参数形状：详情类按 MusicFree 的**条目对象**传入（`getTopListDetail(item)` 等）；
  `search(query, page, 'music')` 补第三个参数（兼容插件常用它做类型分支）。
- 导出面：`module.exports` 与 `module.exports.default`（Parcel / esbuild 的 `__esModule` 包装）都会扫描。
- require 垫片（固定清单，超出即报可执行错误）：
  `he` / `axios` / `dayjs` / `crypto-js`（MD5、SHA256、Hex/Base64/Utf8/Latin1）/
  `qs` / `big-integer`（`modPow` / `toString(radix)` / 四则 / 位运算）/
  `cheerio`（HTML 片段解析 + 常见选择器 + 只读方法 + `append`/`remove`）。
- 已知缺口（不要假装支持）：`crypto-js` 的 **AES / SHA1 / Hmac\* / PBKDF2**、`webdav`、
  `getArtistWorks` / `getRecommendSheetTags` / `getRecommendSheetsByTag` / `importMusicSheet`（能力未登记）。
  cheerio 之外的复杂选择器 / `cheerio/...` 子路径不支持；需要这些的插件会在 require / 选择器处收到明确错误。

## 3. LX 兼容层

- 沙箱全局：`lx.EVENT_NAMES`、`lx.on(event, fn)`、`lx.send('inited', {sources})`、
  `lx.request(url, opts, cb)`（method / headers / body / form；formData 显式报错）；
  `lx.utils.crypto.md5` / `randomBytes`、`lx.utils.buffer`；AES / RSA / zlib 显式报错。
- 导入：`probe` 从 `globalThis.__lx_meta` 读源描述，合成 `lx-<hash>` 清单：
  - `musicUrl` → `getMediaSource`（按源声明 `qualitys` 选「不超过请求档位的最高档」；
    返回 `string` 或 `{url, headers}` 都接受）；
  - `lyric` → `getLyric`（`{lyric, tlyric}` 直接透传，核心按现有歌词解析）；
  - `search` → **只在源自己声明了 `search` 动作时**注册（非官方扩展；失败按普通插件错误处理）。
- 标签：`lx` + `resolve-only`（可搜索的扩展源为 `searchable`）；UI 徽标「LX 解析源」。
- 多源：一个文件里声明多个 sources（例如「五源合一」）时，`musicUrl` / `lyric` / `search`
  **按声明顺序依次尝试**，第一个成功的生效；能力与音质取并集。多源**选择 UI** 未做（不区分平台，失败会继续试下一个）。
- 已知缺口：AES / RSA / zlib；平台曲目 id 入口（LX 标准源需要外部提供 id 才能解析）。

## 4. 导入与安全边界（不可省）

1. `plugin.preview` 只读执行一次源码（探测期无出网）→ 展示元数据、能力、凭据、警告；
2. 用户确认（`consent: true`）后才安装；
3. 兼容模式可访问任意公网 HTTPS（本机 / 内网仍拒绝），权限弱于自有 ABI，界面必须标出；
4. 凭据只进 OS 凭据库；日志 / SQLite 不落明文；
5. 不执行安装脚本，插件 JS 只在 QuickJS 沙箱内运行。

**订阅**：自有 `repository.json` 与 MusicFree 的 `{desc?, plugins:[{name,url,version?}]}` 两种格式都接受
（`parse_index_any`）；MusicFree 列表没有 `fileName`/`hosts`/`sha256`，会按名字生成安全文件名。
GitHub **仓库页**（`https://github.com/<owner>/<repo>`）会自动转成 `.../HEAD/plugins.json`，
`blob/<ref>/<path>` 会转成 raw 地址；也可以直接填原始 JSON。仓库网页里的 HTML 不会被当订阅解析。

## 5. 验证方法

- 核心单测（不需要联网，源码内联在测试里）：
  `cargo test -p gently-core --test commonjs`（14 项：垫片 / 别名 / default 导出 / cheerio / LX 三例）；
  `cargo test -p gently-core --test host`（29 项：沙箱边界 + LX 端到端 / 多源回退）。
- 社区仓库实测（R148，76 个插件）：**72 个可完成导入探测**；2 个 `require('webdav')`、2 个源码本身语法错误
  （`let z` 重复声明，Node 也拒绝）。cheerio 子集接入前是 42/76。
- 新增插件支持的顺序：沙箱垫片或能力映射 → 单测（纯 JS 断言）→ 契约 / UI → `pnpm verify`。
- 真机 / 打包版：`pnpm tauri dev` 或 `pnpm electron:dev`，导入自己的插件，走「预览 → 同意 → 搜索 → 播放 → 歌词」。
- 不要用真实第三方地址写测试；`example.com` 只作占位。

## 6. 路线图

1. MusicFree：AES / SHA1 / Hmac 垫片（需要联网加 Rust crate 或纯 JS 实现）；`webdav` 模块（WebDAV 类插件）。
2. LX：平台曲目 id 入口（导入带 id 的歌单 / 分享码）——这是让标准 LX 源真正可用的前置；多源选择 UI。
3. 能力扩展：`getArtistWorks`、推荐歌单标签/列表，需要新契约与页面，不在本轮。
