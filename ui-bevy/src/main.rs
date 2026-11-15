//! gently 的 Bevy UI 外壳 —— 迁移切片（分支 `experiment/bevy-ui`）。
//!
//! 证明三件事，缺一不可：
//! 1. **数据**：Bevy 直接调 `gently_core::dispatch`，与 Tauri 宿主同一条通道，
//!    契约、命令名、信封都不变（不新增命令、不改前端约定）；
//! 2. **样式**：颜色/尺寸仍从 `theme.config.json` 读，文案仍从 `src/i18n/locales/*.json` 读，
//!    没有第二份主题或第二套字符串；
//! 3. **中文**：系统字体解析 + CJK 渲染可用（迁移前最大的未知项）。
//!
//! 这**不是**全量迁移：只迁移了「本地音乐 / 最近播放」两个真实视图，
//! 播放链路、歌词页、宠物窗口、移动端外壳仍是 React。分阶段计划与退出条件
//! 见 `docs/BEVY-MIGRATION.md`。

mod core_bridge;
mod i18n;
mod shell;
mod theme;

use bevy::prelude::*;

fn main() {
    /* 先读一次核心快照：`CoreContext` 里的 `rusqlite::Connection` 是 `Send` 但不是 `Sync`，
       不能直接做成 Bevy Resource；而且数据库打不开时也要能起窗口，把原因显示在界面上
       （与 Tauri 宿主的降级策略一致，不静默失败）。 */
    let snapshot = core_bridge::load_library_snapshot();

    App::new()
        .add_plugins(DefaultPlugins.set(WindowPlugin {
            primary_window: Some(Window {
                title: "gently — Bevy 外壳（迁移切片）".to_string(),
                resolution: (1280, 800).into(),
                ..default()
            }),
            ..default()
        }))
        .insert_resource(snapshot)
        .insert_resource(theme::Theme::load())
        .insert_resource(theme::UiTheme {
            mode: theme::Mode::Dark,
        })
        .insert_resource(i18n::Lang::Zh)
        .insert_resource(i18n::Strings::load())
        .add_systems(Startup, shell::setup)
        .add_systems(
            Update,
            (
                theme::apply_theme,
                shell::sync_nav,
                shell::sync_content,
                shell::sync_rows,
                shell::sync_chrome,
                shell::hotkeys,
            )
                .chain(),
        )
        .run();
}
