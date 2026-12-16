---
status: active
kind: contract
last_verified: 2026-12-07
owner: gently
scope: 契约分册：playback、download、backup、skin、recommend 的命令清单（§2 后段）
tldr: playback 解析真实媒体地址并由核心提供本地流代理；download 是任务化下载；backup 整包导出 / 恢复用户数据（不含凭据）；skin 是皮肤 JSON；recommend 是按本机行为打分的推荐。
---

# 命令：播放、下载、备份、皮肤与推荐（§2 后段）

> 本册是[契约](local-core-api.md)分册；`见 §N` 为原编号。

## 2. 命令清单

约定：`ref` = `source:trackId`；`source` = 插件 id。写命令无需幂等键（本地事务）。

### playback（3）
`playback.resolve{ref, quality, preferredSources?}` → `ResolvedMedia | null`（含 headers 与 `streamUrl`，见 §7）
`playback.report{ref, source, quality, playedSec, completed, track?}`
`playback.diagnose{ref}` → `UpstreamVerdict | null`

> 参数名约定：**引用一律叫 `ref`**。`playback.resolve` 早期实现只认 `reference`，现在两者都接受
> （`alias`），但对外只有一个名字——参数名不一致的代价是调用方收到「缺字段」而不是「名字不对」。

**播放语义**（M3c 已实现的补充）：

- **本地曲目（`source === 'local'`）不经插件**：`playback.resolve` 直接把文件发布到**同一条回环代理**，
  前端因此只有一条播放路径（Range/拖动进度、无需 Blob hack）。`ref` 里的 `trackId` 就是文件路径
  （`local:C:/path/to/music/a.flac`，`split_once(':')` 只切第一个冒号，路径里的冒号不受影响）；
- 本地代理只接受**音频扩展名**且文件必须存在（白名单与扫描共用一份实现）；文件被删/被移走时
  该候选不可播 → 继续回退，全失败仍是 `data: null`；
- **缓存优先（R56）**：远端候选在调用插件**之前**先查 `<data>/cache/media/`；命中直接走同一条回环代理
  并返回 `fromCache: true`（断网、或插件被停用/卸载时，已缓存的那首仍能播）；未命中且解析成功时，
  在后台补全缓存（只缓存**播放过的**，见 §9.1）；
- 本地响应带 `Accept-Ranges: bytes` / `Cache-Control: no-store` / 按扩展名的 `Content-Type`；
  `Range` 支持 `bytes=start-end`、`bytes=start-`、`bytes=-suffix`（单区间；多区间或越界 → `416`），
  命中时回 `206` + `Content-Range`；响应头**不出现文件路径**（代理不是目录浏览器）；
- `playback.report` 写的就是播放历史（与 `library.history.push` **同一份实现**），
  `source` 是**实际播成的**音源（候选回退后可能与 `ref` 里的不同）；`quality` 暂不落库
  （`RecentTrack` 没有这一列，记了没人消费）。
- **`playback.diagnose`：上游「回的到底是什么」（R110 的遗留）**。媒体元素只会给
  `MediaError.code`，拿不到服务端原因，而上游常用 **HTTP 200 + HTML 错误页**冒充音频。
  回环代理在转发时嗅开头字节，按曲目引用记一份判定：
  `{reference, verdict: 'audio' | 'notAudio' | 'unknown', status, upstreamType?, sniffed?, atMs}`。
  - `audio` = 字节里认出了容器；`notAudio` = 开头是 HTML / JSON 之类的文本（错误页 / 需登录 / 防盗链）；
    **认不出的二进制、非 2xx 一律不下结论**（`null` 或 `unknown`），宁可说「无法播放」也不冤枉源；
  - 只按曲目引用记账，**每次 `playback.resolve` 成功发布新令牌时清掉旧判定**（新地址 = 新尝试）；
  - 查不到判定返回 `data: null`（不是错误）。它描述的是「上游那几个字节」，不是「播放失败的原因」——
    界面只在媒体失败后用它把「源给的不是音频」与「解码失败」分开说。

### download（6）
`download.list{status?}` · `download.create{ref, quality?, dir?, track?}` · `download.pause{id}` · `download.resume{id}` ·
`download.remove{id, deleteFile?}` · `download.clearFinished` → `{removed}`

**下载语义**（M3d 已实现六条）：

- **建任务立刻返回**（状态 `pending`），真实下载在后台线程；进度经 `download:progress{id, received, total?, speed?}`
  （每 512 KiB 或 500ms 一次），完成 / 失败分别发 `download:done{id, path, bytes}` / `download:error{id, code, message}`；
- **任务与文件分离**：记录在库（含曲目快照，插件被卸载也能列），文件落在 `<data>/downloads`（`dir` 可指定，必须是已存在目录）；
  **先写 `<file>.part`，完成后 rename**——下载目录里不该出现「看着完整其实是半截」的文件；
- 文件名来自曲目（`歌手 - 标题.<ext>`，非法字符替换、去掉首尾点与空格）；扩展名先按曲目/引用猜，
  **解析出真实媒体地址后按地址改写**（代理按扩展名给 `Content-Type`，猜错会让回放失败），并把新路径写回库；
- **暂停**停在下一次分块回调处（进度落库，半成品保留）；**续传**带 `Range: bytes=<已收>-`；
  上游**忽略 Range（回 200）时从头写**——绝不能把完整响应追加到半截文件后面（有测试锁定）；
  `remove` 置取消位（线程退出、删半成品），**不动库记录**（命令自己删）；`remove{deleteFile:true}` 才删已完成文件；
- 本地曲目（`local:`）不需要下载 → `common.invalid_argument`；下载地址与播放共用同一套
  「公网 HTTPS、不得指向本机/内网」校验（`plugin::transport::require_public_https`）。

### backup（2）

用户数据整包备份与恢复。**不包含凭据 / 令牌**（凭据在系统凭据库，命令层没有读值出口）；
也不包含 `cache/`、`logs/` 与 `downloads/` 里的媒体文件。

| 命令 | 说明 |
|---|---|
| `backup.export{dir, ui?}` | 在 `dir` 下生成 `gently-backup-<YYYYMMDD-HHMMSS>.zip`，返回 `{path, files, bytes, credentialsIncluded:false}`。内容：`gently.db`（先 checkpoint WAL）、`pet/pet.db`（若有）、`plugins/`、`skins/`、`subscriptions/`、`ui.json`（前端传入的 localStorage 偏好）与 `manifest.json`（`schemaVersion` / `appVersion` / `createdAt` / 来源目录）。`dir` 不可写 → `library.io_error` |
| `backup.import{path}` | 校验 zip 并解压到**新数据目录**（`<data 父目录>/gently-import-<时间>`），写 `data-location.json` 指针，返回 `{target, files, bytes, requiresRestart:true, ui?, credentialsIncluded:false}`；**当前数据不被覆盖**，重启后生效。非法路径 / 无数据 / 版本过高 → `common.invalid_argument`；数据库副本 `PRAGMA quick_check` 失败 → `library.io_error`（指针不动） |

### skin（6）
`skin.list` · `skin.preview{from}` · `skin.install{from}` · `skin.remove{id}` ·
`skin.setActive{id|null}` · `skin.export{id, format?:'json'|'file'|'package', assets?, background?}`

**界面入口**（主题市场）：
- 浏览 / 搜索 / 标签筛选 / 应用 / 删除（删除走二次确认）；
- **导入**：面板里的三条来源——**粘贴 JSON**（`{kind:'paste'}`）、**粘贴本机路径**（`{kind:'file'}`）、
  以及原生文件选择器（同样落到 `paste`）。前两条与插件页同一套做法：桌面端没有 Tauri 的 dialog 插件，
  只靠原生选择器会留下一条在受控环境里走不通的路（R49 实测：选择器点得开、按钮驱动不了），
  核心侧收的本来就是同一个 `ImportSource`，所以只是同一能力的三种入口；
- **导出**当前皮肤为 JSON（内置预设直接前端序列化，只有用户皮肤才取核心原文，见 §11）；用户皮肤另有
  **导出主题包**：`skin.export{format:'package'}` 写 `<data>/skins/<id>.theme/`（`theme.json` 不含 CSS，
  另有 `theme.css`、`assets/` 图片与背景），界面从 IndexedDB 取素材以 base64 传入；单次限 64 MiB；
- 校验与落盘**全部在核心**（结构 + 令牌键名白名单），被拒的键名逐条回给界面。


### recommend（3）
`recommend.home{limit?}` · `recommend.similar{seed, limit?}` · `recommend.feedback{ref, action, progress?, track?}`

**推荐语义**（M4a 已实现三条）：

- **候选只来自本机数据**：本地曲库 / 收藏 / 播放历史 / 自建歌单。
  `recommend.home` **不向任何插件发起请求**——ADR-0005 把「推荐」列进「用户动作之前零外部请求」；
  源侧推荐另有显式入口 `catalog.recommend{source}`（用户点某个源才调用它）；
- **画像**（与旧前端实现同一套行为）：`权重 = (1 + log2(1 + 播放次数)) × 0.5^(距现在 / 12h)`，
  收藏固定 `2.5`，歌手权重额外乘 `1.6`；样本量 = 参与统计的播放条目数 + 收藏数；
- **打分**：`Σ 命中标签权重 + 歌手权重`；**理由**：歌手命中优先（且不低于标签命中），
  其次标签，最后回落「近期热门」（有样本 `0.3` / 无样本 `0.4`）；强度 = `min(1, round(v/max×100)/100)`，
  `max` 取 `max(0, 最大权重)`（负权重不会把强度算歪）；
- **排除最近听过**：`home` 的候选会剔除最近播放过的引用，避免「推荐你刚听过的」；
- **三类结果**：单曲（候选池）· 专辑（把候选池按专辑名聚合的**本机虚拟专辑**，id 形如
  `local-album:<专辑名>`，带曲目）· 歌单（用户自建歌单）；
- **`similar{seed}`**：种子可以是 `TrackRef` 或 `{albumId}`；从本机库找共享标签/同歌手的曲目，
  理由 `kind: 'similar'`；种子不在本机库里 → `common.not_found`；
- **反馈**（append-only 落库，下次打分时消费）：`like` = 一次收藏权重、`unlike` 反向；
  `skip`（进度 < 0.5）扣 `1.0` 并按半衰期衰减；`complete`（进度 ≥ 0.9）加 `1.0` 并衰减；
  `play` 不额外加权（历史里已经有它）。`action` 与 `progress` 都会校验，非法 → `common.invalid_argument`；
  反馈需要曲目快照（标签/歌手是打分的依据）：优先用调用方给的 `track`，否则从本机库（收藏 → 历史 → 本地曲库）反查。


