---
status: active
kind: contract
last_verified: 2026-12-08
owner: gently
scope: 契约分册：桌面层命令（不经 core_invoke）与插件 / 皮肤的导入来源（§2 末尾）
tldr: 系统目录对话框、webview 登录、媒体键、窗口控制属于宿主能力，不进核心清单；debug 宠物开发面板由前端运行时建窗（capability），也不进核心清单；插件与皮肤共用同一组导入来源（粘贴 / 文件 / 目录 / 压缩包 / 订阅），核心只做解析与落盘。
---

# 命令：宿主层与导入来源（§2 末尾）

> 本册是[契约](local-core-api.md)分册；`见 §N` 为原编号。

## 2. 命令清单（宿主层与导入来源）

### 桌面层命令（不经 `core_invoke`）

Tauri 适配层另外注册了几条命令：它们需要**宿主能力**（读 webview 的 Cookie 罐、操作 Android Activity、
调原生服务），而核心不依赖 Tauri。全部登记在 `src-tauri/src/lib.rs` 的 `generate_handler!` 里。

| 命令 | 说明 |
|---|---|
| `web_login{source}` | 按 `catalog.loginWeb` 给出的计划打开登录页窗口，轮询**这个窗口**的 Cookie 罐；`cookieNames` 全部到齐后调 `plugin.credentials.set` 落库，返回 `{ok, data:{source, state, credentialKey?}}`，`state ∈ confirmed / canceled`（关窗或 300s 超时都算 canceled，**凭据不动**）。会话值**不经过前端**。前端只经 `services/core.bridge.ts` 的 `coreWebLogin` 调它 |
| `import_audio` | Android：打开系统文件选择器（SAF），把选中的音频**拷进**应用私有目录，返回 `{imported, failed, skipped, cancelled, dir}`。桌面端回「这台设备上没有系统文件选择器」。前端经 `services/import.service.ts` 调它，拿到 `dir` 后用核心的 `library.local.scan` 入库 |
| `import_audio_dir` | Android：打开系统**目录**选择器（SAF `ACTION_OPEN_DOCUMENT_TREE`），按 `recursive`（缺省 `true`）决定是否进入子目录，再走与 `import_audio` **完全相同**的拷贝 / 扩展名筛选 / 进度流程，返回同样的字段。文件多时用户不必逐个勾选（R139 / R141）。桌面端回「这台设备上没有系统目录选择器」 |
| `imported_dir` | Android：导入副本的落点目录（`<filesDir>/music`，一次安装内不变，前端缓存）。桌面端回空串，界面因此不显示「清理副本」 |
| `import_progress` | Android：一次导入的**进度快照** `{active, fileName, fileIndex, fileCount, bytesDone, bytesTotal, imported, failed, skipped}`。Kotlin → Rust 没有回调通道，所以由原生维护快照、前端在导入期间**轮询**（250ms）；桌面端回 `{active:false}`。拷大文件时界面靠它说「到哪了」（R136） |

### 导入来源（插件与皮肤共用）
```tstype ImportSource =
    | {kind:'file';      path: string}        // 单文件 .js（插件）或 .json（皮肤）
    | {kind:'dir';       path: string}        // 目录包：plugin.json + entry
    | {kind:'archive';   path: string}        // zip（**插件已实现**：stored + deflate；解压后按目录包/单文件归一化）
    | {kind:'url';       url: string}         // 远程文件或压缩包
    | {kind:'paste';     content: string}     // 粘贴的源文件/清单文本
    | {kind:'catalog';   subscriptionId: string; fileName: string};  // 从订阅一键安装

/** 已安装插件的来源（`paste` 没有可展示的路径，只靠 sha256 识别内容变化） */
type PluginOrigin =
    | {kind:'file'|'dir'|'archive'; path: string}
    | {kind:'url'; url: string}
    | {kind:'catalog'; subscriptionId: string}
    | {kind:'paste'};
```

**压缩包需要明确的安全边界**，所以限制写死在契约里：条目数 ≤ 512、
解压后总大小 ≤ 8 MiB（与插件体积上限一致）、拒绝对路径穿越（`..`/绝对路径）与符号链接、
包内只认「根下有 `plugin.json`」或「根下恰好一个 `.js`」两种形态（多套一层目录会被拍平）。
不满足时返回 `plugin.invalid_source` 并在 `details` 里说明原因（多入口会列出候选）。


