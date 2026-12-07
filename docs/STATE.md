---
status: active
kind: state
last_verified: 2026-12-05
owner: gently
scope: 当前迭代状态仪表盘（当前轮 + 最近三轮摘要；逐轮正文在 archive/rounds/）
tldr: 当前 R149：产品化收口——设置页改为**左侧导航 + 右侧单列 + 内容上限**（固定标签列、下载目录不撑宽、任何页面不产生横向滚动条）、播放顺序合并为单项、**系统目录选择器（自制 IDEA 选择器保留为 `VITE_CUSTOM_PICKER=1` 分支）**；登录收成一张卡（OAuth2 优先 / 内置浏览器 Cookie / 二维码）；开发内容生产隔离名单（`devFeatures.ts`，宠物移出生产，已实测无 Pet chunk）；安装目录即 root（`gently-root.json`）；用户数据备份/恢复（`backup.export/import`，不含凭据）；MusicFree/LX 导入兼容补到 AES/SHA1/HMAC/PBKDF2、Node 全局与多格式订阅；本地播放失败时停掉旧音频并区分「本地文件打不开」；历史本地 ref 归一合并；Alt+Tab 增加完整渲染流程日志，重载时不再显示图标遮罩。
---

# STATE

> 只放当前状态 + 最近三轮摘要；逐轮正文在 [R146–R157](archive/rounds/R146-R157.md)，默认不读。当前事实以契约与 gotchas 为准。

## 1. 当前状态

- 桌面端完整：契约 **81 条命令** / 9 类事件全部由本机核心（Rust）实现——SQLite 本机库、插件沙箱、皮肤、下载、订阅、用户数据备份；无服务器（ADR 0003）。
- 安卓 P0–P4 已落地并真机验证（9 路由走查，无溢出 / 无报错）；构建用 `pnpm build:android`（debug APK → `release/`，带 SHA256）。
- 宠物 Beta 1.0：独立 crate（`pet-core`）/ 独立库 / 独立窗口；控制面板是独立的 `pet-panel` 窗口（R145，R149 补齐 capabilities 与设置页入口）。**宠物整体在开发名单，不进生产构建**。
- **Electron 宿主（分支 `feat/electron-host`）**：`src-electron` + `daemon` sidecar 与 Tauri 共用同一份核心与渲染层（`services/host/**` 抽象）；四窗口在 `gently://app/` 打包形态下渲染、跨窗口事件与窗口调用、sidecar 命令/事件转发均已实测；`pnpm verify` 已纳入 Electron 类型检查与 sidecar 编译。
- **路径选择（R146 / R149）**：桌面**默认走系统目录对话框**——Tauri 直接调 Windows Shell `IFileOpenDialog`（`pick_directory`，支持多选文件夹），Electron 走 `dialog.showOpenDialog({properties:['openDirectory']})`；选中后仍逐行 `pathCheck`。自制 IDEA 选择器保留为 `VITE_CUSTOM_PICKER=1` 代码分支，并在平台没有原生实现时自动回退；手输继续折叠在「高级」。
- **安装根目录（R149）**：`paths.rs` 新增 `gently-root.json` 优先级；发行版首次启动若 exe 目录可写、默认位置还没有数据库，就写入 `<exe>/gently-root.json`，用户数据落在 `<exe>/data`，即「安装目录 = root」。Electron 打包态也解析同一份 root 标记。
- **开发内容隔离（R149）**：`src/config/devFeatures.ts` 是唯一名单（`hot` / `immersion` / `pet`）；`vite.config.ts` 注入 `__GENTLY_DEV_PAGES__` / `__GENTLY_DEV_PET__` 构建常量。生产构建已实测不含 Pet / VinylStage chunk；宠物设置分组、宿主、窗口懒加载一并消失。
- **设置页排版（R149）**：**左侧分组导航（原方案）** + **右侧单列卡片**；导航 188，内容上限 900、组间距 20 / 行距 16；窄窗口导航变吸顶横向 chips 并换行（不横向滚动）。标签固定列、值列右对齐；下载目录 PathField 固定两行，长路径只在自己框里省略；页面 `overflow-x: clip`，480–960 用 `useCompactLayout` 收图标栏。调试日志入口在「关于与诊断」。
- **登录（R149）**：插件设置里三种登录方式收成一张卡：OAuth2 优先、内置浏览器自动取 Cookie、二维码备选；手填凭据折叠到「高级」。
- **用户数据备份（R149）**：`backup.export/import`（81 条命令之一），不含凭据；恢复解压到新目录 + 指针，重启生效。
- **现场调试日志（R149）**：`utils/debugLog.ts` 记录 boot（navigation.type / bootCount / session 恢复标记 / 启动屏计算样式）、**DOM/启动屏变化**、**React Profiler commit**、focus / blur / visibility / pageshow 后的**逐帧采样**（splash/ready/shell/背景/尺寸/焦点）、**Vite HMR beforeFullReload**、外壳形态、背景激活、**全部 core 命令与宿主事件**（参数脱敏 + 耗时 + traceId）、窗口动作、音频 load/play/error、`playback.resolve` 返回、路由与历史写入；设置页「关于与诊断」可复制/下载，重载后仍保留。核心侧设 `GENTLY_DEBUG=1` 打开 `debug` 级 tracing（命令分发 / SQL / 插件细节），Electron 还会把渲染层 console 转发到终端。
- **播放失败/本地路径（R149）**：解析失败时 `audioEngine.stop()` 清掉上一首残留音频，避免「界面说播不了但旧歌还在响/进度在走」；`PlaybackFailure.localMissing` 单独说明本地文件打不开；核心把本地历史 ref 的 `\` / `/` 写法归一，最近播放不再出现两条同一文件。**本地 `local:/?/D:/…` 根因是 Windows `\\?\` 被折叠**：`strip_windows_verbatim` + `repair_local_paths` 修旧行，目录选择器也不再回填 verbatim 前缀（G98）。
- **空间不足兜底（R146）**：表格按容器实测宽度收列（`priority` + `minWidth`），放不下的列值与动作一起进**行尾竖向 ⋯**（`OverflowMenu`）；操作列不再 `flex-wrap`，行高与基线对齐。工具条 / 设置行 / 播放条也按同一原则补齐（换行或省略，不再越界）。
- **沉浸页（R147，开发期页面 / 不进生产）**：`/immersion` 独占窗口、整页 Three.js；歌词仍是唯一常驻 3D 叠层，所有功能项（收藏 / 最近 / 队列 / 歌单 / 本地 / 搜索 + 上一首 / 播放 / 下一首 / 退出）搬进**左下角触发钮唤起的 SAO 系统窗口**：深蓝半透明玻璃 + 青色辉光边框 + 网格 / 扫描线 / 四角括号，左专辑信息、右树形列表（父项展开成歌曲子项），底部四键传输；开合是缩放 + 淡入 + 故障闪烁，悬停 / 点击有辉光与高亮反馈；Esc / X / 再点触发钮都能关。Bloom 只在窗口打开或动画中启用（`needsPost()`），其余走直渲染省 GPU。
- **开发内容隔离（R148 / R149）**：名单统一在 `src/config/devFeatures.ts`（`hot` / `immersion` / `pet`），构建期常量裁掉路由 / 菜单 / 设置分组 / 窗口 / chunk；生产默认全关，`VITE_DEV_PAGES=1` 或 `VITE_DEV_PET=1` 才带。范围与转正清单见 [`DEV-PLAN.md`](DEV-PLAN.md)。
- **LX 解析源（R148）**：沙箱提供 `lx` 兼容层（`on/send/request` + md5 / randomBytes / buffer），`probe` 读 `__lx_meta`，导入按解析源合成 `lx-*` 清单：能力来自全部源 actions 的并集（`musicUrl`→`getMediaSource`、`lyric`→`getLyric`），**只有扩展源声明 search 才有 Search**；音质按 `qualitys` 映集。一个文件多源（如「五源合一」）时 `musicUrl/lyric/search` **按顺序尝试**，第一个成功生效。标准 LX 源不进搜索，UI 标「LX 解析源」。`cargo test --test commonjs` / `--test host` 有单测、端到端解析与多源回退测试。
- **MusicFree 兼容（R148）**：新增 `cheerio` 子集（HTML 片段 + 常见选择器 + 只读方法），并识别 Parcel / esbuild 的 `module.exports.default` 导出面；社区 76 个插件实测 **72 个可导入**（此前 42），剩余 2 个需 `webdav`、2 个源码本身语法错误。`crypto-js` 仍缺 AES / SHA1 / Hmac。
- 发现页只保留 Three.js 黑胶舞台（抽成 `components/vinyl`，与沉浸页共用）；两端歌词页半透明，用户自定义背景可透出。
- 歌词自动搜索默认关闭；开启后按候选源 id + 聚合搜索取第一份真正带词的结果，手动选词仍可覆盖。
- 文档：入口是 [`docs/README.md`](README.md)（事实优先级 + 按任务路由）；gotchas 已拆 7 个领域分册 + 生成索引（`pnpm docs:index`）；`pnpm docs:check` 已进 `pnpm verify`。
- 验证口径：R149 `pnpm verify` **全绿**（文档 / 类型 / Electron 类型 / 冒烟 **643** / 契约 81 条 / 可达性 / 核心单测 / 宿主单测 / sidecar / 宠物独立性）；打包版截图见 `release/screenshots/settings-r149.png`、`shell-500b.png`、`picker-idea.png`。
- 未完成：后台唤醒重载仍未定位（Tauri #8304，只用 Web Lock + 路由/播放快照 + 隐藏启动屏降低影响，见 G90）。
- 未完成：**MusicFree 垫片**仍缺 AES / SHA1 / Hmac 与 `webdav`（离线 crate 缓存没有对应依赖）；cheerio 只做子集。LX 标准源没有 search，解析源需要「外部平台曲目 id」入口（路线图）；多源选择 UI 未做。

## 2. 最近三轮

| 轮次 | 主题 | 一句话结论 |
|---|---|---|
| R149 | 产品化收口：布局 / 登录 / 根目录 / 备份 / 兼容 / 黑屏 | 设置页固定标签列 + 内容上限、下载目录两行不撑宽；播放顺序四选一；IDEA 风格目录树 + 地址栏 + 键盘；登录单卡（OAuth2 优先）；`devFeatures` 名单把宠物移出生产（实测无 Pet chunk）；`gently-root.json` 安装根；`backup.export/import`；crypto-js AES/SHA1/HMAC/PBKDF2 + Node 全局；稳定外壳形态 + 启动屏不再隐藏；smoke 643。 |
| R148 | 生态适配：LX 解析源、MusicFree 垫片、开发页隔离 | 76 个社区插件 72 个可导入；`/hot`、`/immersion` 生产裁掉。 |
| [R147](archive/rounds/R146-R157.md#r147) | 沉浸页功能项搬进 3D SAO 系统窗口 | 左下触发钮 + 树形列表 + 传输四键；条件 Bloom；smoke 642。 |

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
- 事件名点号 → G02；新窗口 capabilities → G30；安卓出包 custom-protocol → G74；播不出声先看代理 → G56；白屏主动检测 → G71；
- 表格行操作换行会撑歪行高 → **G92**；3D 贴真实封面要 CORS、失败保留程序化封面 → **G93**；
- Alt+Tab 回窗黑屏 / 0×0 被当 regular / 重载启动屏被藏 → **G96**；Electron 主窗口也不能开 backgroundThrottling；
- 解析失败后上一首 `<audio>` 还在响、进度与 UI 错位 → **G97**（`audioUrl` 空时必须 stop）；本地历史 ref 的 `/`·`\` 变体要归一。

## 5. 下一步

1. **LX 解析接入（可选）**：等「外部提供平台曲目 id」的产品路径（导入带平台 id 的歌单 / 分享码）明确后再做；在那之前保持「识别 + 拒绝 + 说明」，不宣称支持。MusicFree 侧可继续补 AES / SHA1 / Hmac（需要联网加 Rust crate）。
2. 系统原生目录对话框已接（Tauri `IFileOpenDialog` / Electron `dialog`，默认主流程）；后续只在原生分支补「最近目录 / 新建文件夹」等增强，应用内 `DirectoryPicker` 继续作为 `VITE_CUSTOM_PICKER=1` 分支与无原生平台回退。
3. 沉浸页 SAO 窗口真机/打包版视觉复核（浅色主题、窄窗口、无封面、长歌词、树形列表滚动、搜索键盘输入）与播放中切歌的封面替换实测；打包版 WebView2/WebKit 的 Bloom 性能实测。
4. 安卓余项：[`ANDROID-PLAN.md`](ANDROID-PLAN.md) §8 的 `ACTION_SEEK_TO` / `POST_NOTIFICATIONS` / 音乐目录导出。
5. 工程债：gotchas 已 94 条（入口 [`gotchas/README.md`](gotchas/README.md)）；截图证据改 seeded 基线；注入式输入验证不了的交互补人工验收清单。
6. Electron 宿主余项：宠物启用状态下的看向 / 热区 / 拖拽与歌词窗拖动走查；打包分发（electron-builder 等）未接入。
