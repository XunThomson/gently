//! gently 的 Bevy UI 外壳（迁移实验）。
//!
//! 拆成 lib + bin 是为了让开发工具（`examples/seed.rs`、以后的集成测试）复用同一套
//! 核心装配（[`core_bridge::open_core`]），而不是各自再写一份 `CoreContext` 组装。
//!
//! 模块：
//! - [`core_bridge`]：本机核心（工作线程、请求/事件、快照）；
//! - [`theme`]：`theme.config.json` → 颜色/尺寸角色；
//! - [`i18n`]：`src/i18n/locales/*.json`；
//! - [`shell`]：外壳布局与交互。

pub mod core_bridge;
pub mod i18n;
pub mod player;
pub mod shell;
pub mod theme;
pub mod video;
