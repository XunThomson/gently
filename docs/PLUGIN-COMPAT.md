---
status: active
kind: reference
last_verified: 2026-12-04
owner: gently
scope: 插件生态（自有 ABI / MusicFree / LX）兼容矩阵、能力边界、验证方法
tldr: MusicFree 是**可搜索**生态（12 项能力 + 固定 require 垫片子集，缺 AES/SHA1/Hmac/cheerio）；LX 是**解析源**（只有 musicUrl/lyric/pic，无 search，标准源不进搜索，扩展源声明 search 才可搜）。导入必须 preview → 同意；沙箱只给受控能力。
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
- require 垫片（固定清单，超出即报可执行错误）：
  `he` / `axios` / `dayjs` / `crypto-js`（MD5、SHA256、Hex/Base64/Utf8/Latin1）/
  `qs` / `big-integer`（`modPow` / `toString(radix)` / 四则 / 位运算）。
- 已知缺口（不要假装支持）：`crypto-js` 的 **AES / SHA1 / Hmac\* / PBKDF2**、`cheerio`、
  `getArtistWorks` / `getRecommendSheetTags` / `getRecommendSheetsByTag` / `importMusicSheet`（能力未登记）。
  需要这些的插件会在 require / 能力探测处收到明确错误。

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
- 多源：一个文件里声明多个 sources 时**只启用第一个**并给出警告；多源选择未做。
- 已知缺口：AES / RSA / zlib；平台曲目 id 入口（LX 标准源需要外部提供 id 才能解析）。

## 4. 导入与安全边界（不可省）

1. `plugin.preview` 只读执行一次源码（探测期无出网）→ 展示元数据、能力、凭据、警告；
2. 用户确认（`consent: true`）后才安装；
3. 兼容模式可访问任意公网 HTTPS（本机 / 内网仍拒绝），权限弱于自有 ABI，界面必须标出；
4. 凭据只进 OS 凭据库；日志 / SQLite 不落明文；
5. 不执行安装脚本，插件 JS 只在 QuickJS 沙箱内运行。

## 5. 验证方法

- 核心单测（不需要联网，源码内联在测试里）：
  `cargo test -p gently-core --test commonjs`（13 项：垫片 / 别名 / LX 三例）；
  `cargo test -p gently-core --test host`（28 项：沙箱边界 + LX 端到端 musicUrl/lyric）。
- 新增插件支持的顺序：沙箱垫片或能力映射 → 单测（纯 JS 断言）→ 契约 / UI → `pnpm verify`。
- 真机 / 打包版：`pnpm tauri dev` 或 `pnpm electron:dev`，导入自己的插件，走「预览 → 同意 → 搜索 → 播放 → 歌词」。
- 不要用真实第三方地址写测试；`example.com` 只作占位。

## 6. 路线图

1. MusicFree：AES / SHA1 / Hmac 垫片（需要联网加 Rust crate 或纯 JS 实现）；评估 `cheerio` 子集是否值得。
2. LX：多源选择、平台曲目 id 入口（导入带 id 的歌单 / 分享码）——这是让标准 LX 源真正可用的前置。
3. 能力扩展：`getArtistWorks`、推荐歌单标签/列表，需要新契约与页面，不在本轮。
