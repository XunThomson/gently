---
status: active
kind: state
last_verified: 2026-11-15
owner: gently
scope: 当前迭代状态仪表盘（当前轮 + 最近三轮摘要；逐轮正文在 archive/rounds/）
tldr: 当前 R145：发现页合并推荐、只保留 Three.js 黑胶 demo；两端歌词页半透明；宠物控制面板拆成独立 pet-panel 窗口；歌词自动搜索取第一份带词结果；typecheck / smoke 623 / verify 通过。后台重载仍未定位，小尺寸视觉只补了封面底。
---

# STATE

> 只放当前状态 + 最近三轮摘要；逐轮正文在 [R134–R145](archive/rounds/R134-R145.md)，默认不读。当前事实以契约与 gotchas 为准。

## 1. 当前状态

- 桌面端完整：契约 76 条命令 / 9 类事件全部由本机核心（Rust）实现——SQLite 本机库、插件沙箱、皮肤、下载、订阅；无服务器（ADR 0003）。
- 安卓 P0–P4 已落地并真机验证（9 路由走查，无溢出 / 无报错）；构建用 `pnpm build:android`（debug APK → `release/`，带 SHA256）。
- 宠物 Beta 1.0：独立 crate（`pet-core`）/ 独立库 / 独立窗口；控制面板已拆成独立的 `pet-panel` 窗口（R145）。
- 发现页已合并推荐，只保留 Three.js 黑胶 demo；两端歌词页半透明，用户自定义背景可透出。
- 歌词自动搜索默认关闭；开启后按候选源 id + 聚合搜索取第一份真正带词的结果，手动选词仍可覆盖。
- 文档：入口是 [`docs/README.md`](README.md)（事实优先级 + 按任务路由）；gotchas 已拆 7 个领域分册 + 生成索引（`pnpm docs:index`）；`pnpm docs:check` 已进 `pnpm verify`。
- 验证口径：`pnpm typecheck` / `pnpm smoke`（623 项）/ `pnpm verify` 最近一次全绿（R145）；本次文档整理只跑了 `pnpm docs:check`，未重跑前三项。
- 未完成：后台唤醒重载仍未定位（Tauri #8304，只用 Web Lock + 路由/播放快照 + 隐藏启动屏降低影响，见 G90）。
- 未完成：小尺寸视觉只补了封面底、未整体重做；带 JS / 多文件网页壁纸仍是 P2（仅桌面）；宠物 M4 暂缓（ADR 0010）。

## 2. 最近三轮

| 轮次 | 主题 | 一句话结论 |
|---|---|---|
| [R145](archive/rounds/R134-R145.md#r145) | 发现页合并、歌词页半透明、宠物独立面板、歌词自动搜索 | 只留 Three.js 黑胶 demo；`pet-panel` 独立窗口；自动搜索取第一份带词结果；smoke 623。 |
| [R144](archive/rounds/R134-R145.md#r144) | 移动/桌面 UI 隔离、后台重载四层缓解、两端歌词页重排、安卓一键构建 | 歌词页拆 `desktop`/`mobile`，手机导航收进左侧抽屉，`pnpm build:android` 真机构建通过；smoke 619。 |
| [R143](archive/rounds/R134-R145.md#r143) | 功能项迁到歌词页、设置页分组、宠物透明/气泡/命中、安卓存储方案 | 歌词三 tab；宠物改透明与包围盒命中；`ANDROID-STORAGE.md` 只给方案；smoke 610。 |

## 3. 历史轮次

- R01–R83：[`archive/rounds/R01-R83.md`](archive/rounds/R01-R83.md)
- R84–R88：[`archive/rounds/R84-R88.md`](archive/rounds/R84-R88.md)
- R89–R100：[`archive/rounds/R89-R100.md`](archive/rounds/R89-R100.md)
- R101–R117：[`archive/rounds/R101-R117.md`](archive/rounds/R101-R117.md)
- R118–R133：[`archive/rounds/R118-R133.md`](archive/rounds/R118-R133.md)
- R134–R145：[`archive/rounds/R134-R145.md`](archive/rounds/R134-R145.md)

默认不读；查「当时为什么这么做 / 试过什么 / 证据文件叫什么」时再打开。

## 4. 仍然有效的坑

- 完整索引见 [`gotchas/README.md`](gotchas/README.md)，按 §0 分层加载。
- 事件名点号 → G02；新窗口 capabilities → G30；安卓出包 custom-protocol → G74；播不出声先看代理 → G56；白屏主动检测 → G71。

## 5. 下一步

1. 安卓余项：[`ANDROID-PLAN.md`](ANDROID-PLAN.md) §8 的 `ACTION_SEEK_TO` / `POST_NOTIFICATIONS` / 音乐目录导出（导入进度条已在 R136 收掉）。
2. ~~R110「上游返回的不是音频」~~ 已由 R135 的 `playback.diagnose` + `notAudio` 失败类型收口（G56 补充）。
3. 宠物 M4（可暂缓）：移动端渲染器（[ADR 0010](adr/0010-pet-core-crate.md)）、`minPetCoreVersion` 真版本比较、atlas 瘦身、走路避让窗口/任务栏、多宠物 UI、逐像素 alpha 命中；触发条件是安卓决定做宠物。
4. 工程债：gotchas 已拆 7 分册 + 生成索引（91 条，入口 [`gotchas/README.md`](gotchas/README.md)）；截图证据改 seeded 基线；注入式输入验证不了的交互补人工验收清单。
5. 背景 P2（带 JS / 多文件网页壁纸）与迷你歌词视觉细调仍挂着，未排期。
