//! 命令清单（契约 §2）——Rust 侧的权威列表。
//!
//! 为什么要有这份常量：Tauri 的 `generate_handler!` 是宏，无法从中反查注册了哪些命令。
//! 把清单固定在这里，就能做两级守卫：
//!  1. `scripts/check-commands.mjs` 比对**本文档 ↔ 本清单**；
//!  2. `src-tauri` 的测试比对**本清单 ↔ 实际注册表**。
//! 任何一侧漏登记都会让 CI 失败，而不是等到前端调用时才发现。

/// 契约中的全部命令名（`域.动作[.子动作]`）。
pub const COMMAND_NAMES: &[&str] = &[
    // system（8）——M0 真实实现 + R56 缓存管理 + R62 缓存上限 + R87 数据目录
    "system.status",
    "system.paths",
    "system.reveal",
    "system.cacheStatus",
    "system.cacheClear",
    "system.cacheConfig",
    // 数据目录：读（现在在哪 / 为什么）与迁移（拷贝 + 指针，重启生效）
    "system.dataDir",
    "system.dataDir.move",
    // 交互式目录选择（R146）：只列目录 / 校验手输路径 / 新建一层目录
    "system.browse",
    "system.pathCheck",
    "system.pathCreate",
    // plugin：管理（13）
    "plugin.list",
    "plugin.preview",
    "plugin.import",
    "plugin.remove",
    "plugin.setEnabled",
    "plugin.setPriority",
    "plugin.reload",
    "plugin.checkUpdate",
    "plugin.config.get",
    "plugin.config.put",
    "plugin.credentials.set",
    "plugin.credentials.clear",
    "plugin.credentials.status",
    // plugin：兼容模式收敛（2）
    // 兼容插件没有域名声明，只能靠观测；确认后固化为 hosts 白名单并关掉兼容模式（ADR-0006）
    "plugin.compat.observed",
    "plugin.compat.confirm",
    // plugin：订阅与仓库（5）
    "plugin.subscriptions.list",
    "plugin.subscriptions.add",
    "plugin.subscriptions.remove",
    "plugin.subscriptions.refresh",
    "plugin.catalog.list",
    // auth：第三方授权（4）——通用 OAuth 2.0（授权码 + PKCE），端点由插件清单声明（ADR-0005）
    "auth.status",
    "auth.begin",
    "auth.cancel",
    "auth.signOut",
    // catalog（12）
    "catalog.search",
    "catalog.searchCancel",
    "catalog.track",
    "catalog.album",
    "catalog.playlist",
    "catalog.topLists",
    "catalog.topList",
    "catalog.recommend",
    "catalog.favorites",
    "catalog.favoriteCollections",
    "catalog.loginQr",
    "catalog.loginWeb",
    "catalog.loginQrPoll",
    "catalog.lyrics",
    "catalog.lyricsSearch",
    // library（10）
    "library.favorites.list",
    "library.favorites.set",
    "library.playlists.list",
    "library.playlists.save",
    "library.playlists.delete",
    "library.history.list",
    "library.history.push",
    "library.history.clear",
    "library.local.scan",
    "library.local.list",
    "library.local.remove",
    // recommend（3）
    "recommend.home",
    "recommend.similar",
    "recommend.feedback",
    // playback（3）
    "playback.resolve",
    "playback.report",
    "playback.diagnose",
    // download（6）
    "download.list",
    "download.create",
    "download.pause",
    "download.resume",
    "download.remove",
    "download.clearFinished",
    // backup（2）：用户数据整包备份 / 恢复（不含凭据；恢复下次启动生效）
    "backup.export",
    "backup.import",
    // skin（6）
    "skin.list",
    "skin.preview",
    "skin.install",
    "skin.remove",
    "skin.setActive",
    "skin.export",
];

/// 契约中声明的命令总数（契约文档里写「约 57 条」，这里是精确值）。
pub const fn command_count() -> usize {
    COMMAND_NAMES.len()
}

/// 是否为契约内的命令；用于避免前端调用未登记的命令名。
pub fn is_known_command(name: &str) -> bool {
    COMMAND_NAMES.contains(&name)
}
