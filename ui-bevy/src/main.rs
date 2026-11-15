//! gently 的 Bevy UI 外壳 —— 迁移切片（分支 `experiment/bevy-ui`）。
//!
//! 这**不是**全量迁移：只迁移了「本地音乐 / 最近播放」两个真实视图 + 本地搜索，
//! 播放链路、歌词页、宠物窗口、移动端外壳仍是 React。
//! 分阶段计划与退出条件见 `docs/BEVY-MIGRATION.md`。

use bevy::input_focus::tab_navigation::TabNavigationPlugin;
use bevy::prelude::*;
use gently_ui_bevy::{core_bridge, i18n, player, shell, theme, video};

fn main() {
    App::new()
        .add_plugins(DefaultPlugins.set(WindowPlugin {
            primary_window: Some(Window {
                title: "gently — Bevy 外壳（迁移切片）".to_string(),
                resolution: (1280, 800).into(),
                ..default()
            }),
            ..default()
        }))
        /* Tab 焦点导航：搜索框与按钮要能用键盘走到（无障碍门槛的一部分） */
        .add_plugins(TabNavigationPlugin)
        /* 快照初始是空的、状态为「加载中」；工作线程读完再填（R1：不阻塞首帧） */
        .insert_resource(core_bridge::Library::default())
        .insert_resource(core_bridge::spawn_worker())
        .insert_resource(player::spawn_player())
        .insert_resource(theme::Theme::load())
        .insert_resource(theme::UiTheme {
            mode: theme::Mode::Dark,
        })
        .insert_resource(i18n::Lang::Zh)
        .insert_resource(i18n::Strings::load())
        .insert_resource(shell::ConfirmDialog::default())
        .insert_resource(shell::Screen::default())
        .add_systems(Startup, shell::setup)
        /* Bevy 的系统元组上限是 20；这里拆成两组，各自链式执行。
           第二组显式排在 `sync_content` 之后（它决定每个面板/页头动作是否可见）。 */
        .add_systems(
            Update,
            (
                core_bridge::poll_worker,
                video::pump_video,
                theme::apply_theme,
                shell::sync_nav,
                shell::sync_content,
                shell::sync_pools,
                shell::sync_scrollbars,
                shell::keyboard_scroll,
                shell::rebuild_settings,
                shell::rebuild_plugins,
                shell::rebuild_downloads,
            )
                .chain(),
        )
        .add_systems(
            Update,
            (
                shell::sync_rows,
                shell::sync_chrome,
                shell::sync_player,
                shell::seek_on_click,
                shell::volume_on_click,
                shell::sync_confirm,
                shell::sync_focus,
                shell::sync_screen,
                shell::sync_header_action,
                shell::submit_scan,
                shell::submit_search,
                shell::hotkeys,
            )
                .chain()
                .after(shell::sync_content),
        )
        .run();
}


