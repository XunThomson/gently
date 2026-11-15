//! 外壳：顶栏 / 侧边栏 / 内容 / 播放条。
//!
//! 全部尺寸与颜色都从 [`Theme`]（即 `theme.config.json`）取，文案从 [`Strings`]
//! （即 `src/i18n/locales/*.json`）取——组件里没有硬编码的像素或中文。
//!
//! 这一版只迁移了**两个真实视图**（本地音乐 / 最近播放），数据直接来自本机核心；
//! 其余 6 个入口是真实存在但未迁移的导航项，播放链路仍未接入（见迁移计划 R3/R4）。

use bevy::input::mouse::MouseScrollUnit;
use bevy::input_focus::{
    tab_navigation::{TabGroup, TabIndex},
    InputFocus,
};
use bevy::picking::hover::Hovered;
use bevy::prelude::*;
use bevy::text::{EditableText, FontCx, FontSize, FontSource, TextCursorStyle};
use bevy::ui::widget::ImageNode;
use bevy::ui::{InteractionDisabled, RelativeCursorPosition};
use bevy::ui_widgets::{Activate, Button, TextInput};

use crate::core_bridge::{Library, LoadState, PluginRow, Worker};
use crate::i18n::{Lang, Strings};
use crate::player::{PlayMode, Player, QueueItem};
use crate::theme::{RoleBg, RoleBgOpaque, RoleBorder, RoleFg, Theme, UiTheme, TRANSPARENT};
use bevy::color::Srgba;
use serde_json::json;

/// 侧边栏入口。只有「本地音乐」与「最近播放」已迁移。
///
/// 「发现」（Three.js demo）按已定决策**移除**，不迁移、不保留入口（见 docs/BEVY-MIGRATION.md §10）。
const NAV_KEYS: [&str; 7] = [
    "nav.ranking",
    "nav.download",
    "nav.plugin",
    "nav.recent",
    "nav.setting",
    "page.favorites.title",
    "nav.local",
];

/// 「本地音乐」在 [`NAV_KEYS`] 里的下标。
const LOCAL_TAB: usize = 6;

/// 支持的视图：有真实数据与真实布局的那些。
fn is_migrated(tab: usize) -> bool {
    PanelKind::from_tab(tab).is_some()
}

/// 全局字体：优先系统里的中文字体。切片**不打包**字体文件（计划 R2）。
#[derive(Resource)]
pub struct UiFont(pub FontSource);

#[derive(Resource, Clone, Copy, Debug, PartialEq, Eq)]
pub struct NavState(pub usize);

#[derive(Component)]
pub struct NavItem(pub usize);

#[derive(Component)]
pub struct NavLabel(pub usize);

#[derive(Component)]
pub struct HeaderTitle;

#[derive(Component)]
pub struct HeaderSubtitle;

/// 内容区的面板种类：导航 tab → 面板一一对应。
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PanelKind {
    Downloads,
    Local,
    Recent,
    Favorites,
    Plugins,
    Settings,
}

impl PanelKind {
    /// 对应的导航下标（与 [`NAV_KEYS`] 对齐）。
    pub fn tab(self) -> usize {
        match self {
            PanelKind::Downloads => 1,
            PanelKind::Plugins => 2,
            PanelKind::Recent => 3,
            PanelKind::Settings => 4,
            PanelKind::Favorites => 5,
            PanelKind::Local => 6,
        }
    }

    pub fn from_tab(tab: usize) -> Option<Self> {
        match tab {
            1 => Some(PanelKind::Downloads),
            2 => Some(PanelKind::Plugins),
            3 => Some(PanelKind::Recent),
            4 => Some(PanelKind::Settings),
            5 => Some(PanelKind::Favorites),
            6 => Some(PanelKind::Local),
            _ => None,
        }
    }
}

#[derive(Component)]
pub struct PanelView(pub PanelKind);

/// 插件列表面板（数量少，直接重建，不做行池）。
#[derive(Component)]
pub struct PluginListPanel;

/// 下载任务面板（同上）。
#[derive(Component)]
pub struct DownloadListPanel;

#[derive(Component)]
pub struct ListRow;

/// 列表数据来源（本地曲库 / 最近播放）。
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TrackSource {
    Local,
    Recent,
    Favorites,
}

/// 行高：虚拟列表按固定行高换算可见区间。
pub const ROW_HEIGHT: f32 = 46.0;
/// 行池大小：可视区能放下的行数 + 缓冲。滚动只改这几十个节点的文本与位置，
/// **不重建节点**——1 万首曲目也不会把帧率拖死。
pub const POOL_SLOTS: usize = 32;

/// 虚拟列表：固定行池 + 手动滚动偏移。
#[derive(Component)]
pub struct VirtualList {
    pub source: TrackSource,
    pub offset: f32,
    /// 当前可见区间起点（行池里的 `slot` 加它才是数据下标）。
    pub start: usize,
    last: RepaintKey,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct RepaintKey {
    revision: u64,
    start: usize,
    len: usize,
    state: LoadState,
    searching: bool,
    lang: Lang,
}

impl VirtualList {
    fn new(source: TrackSource) -> Self {
        Self {
            source,
            offset: 0.0,
            start: 0,
            last: RepaintKey {
                revision: u64::MAX,
                start: usize::MAX,
                len: usize::MAX,
                state: LoadState::Loading,
                searching: false,
                lang: Lang::Zh,
            },
        }
    }
}

/// 行池里的第 `slot` 行，`cells` 是四个单元格实体（序号/标题/歌手/时长）。
#[derive(Component)]
pub struct PoolRow {
    pub slot: usize,
    /// 0 序号 / 1 标题 / 2 歌手 / 3 时长 / 4 收藏按钮 / 5 移除按钮
    pub cells: [Entity; 6],
    /// 收藏按钮里的文字实体（按钮本身没有 Text，实心/空心要改它的子节点）
    pub heart_text: Entity,
}

/// 空状态文案节点（没有数据时显示）。
#[derive(Component)]
pub struct ListEmpty(pub TrackSource);

/// 顶栏芯片：文案随语言/明暗变化，所以只记「这是哪个芯片」。
#[derive(Component, Clone, Copy, Debug, PartialEq, Eq)]
pub enum ChipKind {
    Lang,
    Theme,
}

/// 「内容是一段 i18n 键」的文本：语言切换时按 key 重新取文案。
///
/// 刷新按钮、播放条标题、三个传输按钮都用它——这类文本最容易在语言切换时被漏掉
/// （R0 就漏过一次，见 docs/BEVY-MIGRATION.md §5.1）。
#[derive(Component)]
pub struct I18nText(pub &'static str);

/// 错误横幅容器：有错误才显示，不让失败变成一张空列表。
#[derive(Component)]
pub struct Banner;

#[derive(Component)]
pub struct BannerText;

/// 播放条右侧的数据库路径（诊断用：一眼看出读的是哪个库）。
#[derive(Component)]
pub struct DbPathText;

/// 播放条：当前曲目标题。
#[derive(Component)]
pub struct NowTitle;

/// 播放条：位置 / 时长（没有曲目时显示语言与主题）。
#[derive(Component)]
pub struct NowMeta;

/// 播放/暂停按钮的文案。
#[derive(Component)]
pub struct PlayPauseLabel;

/// 播放条顶部的进度填充（宽度按比例变化）。
#[derive(Component)]
pub struct ProgressFill;

/// 播放模式按钮的文字（顺序/列表循环/单曲循环/随机）。
#[derive(Component)]
pub struct ModeLabel;

/// 音量条填充。
#[derive(Component)]
pub struct VolumeFill;

/// 音量条命中区。
#[derive(Component)]
pub struct VolumeHit;

/// 进度条命中区（比视觉条更高，便于点击 seek；主播放条与播放页共用）。
#[derive(Component)]
pub struct SeekHit;

/// 全屏播放页（歌词页）的显隐开关。
#[derive(Resource, Default)]
pub struct Screen {
    pub now_playing: bool,
}

#[derive(Component)]
pub struct NowPlayingScreen;

/// 播放页的大标题 / 歌手 / 进度填充。
#[derive(Component)]
pub struct NowTitleBig;
#[derive(Component)]
pub struct NowArtistBig;
#[derive(Component)]
pub struct NowProgressFill;

/// 确认弹窗的状态：危险操作必须先经过它（对应 React 侧的 `useConfirm`）。
#[derive(Resource, Default)]
pub struct ConfirmDialog {
    pub open: bool,
    pub kind: Option<ConfirmKind>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ConfirmKind {
    ClearHistory,
    RemoveTrack { id: String, name: String },
}

#[derive(Component)]
pub struct ConfirmOverlay;

#[derive(Component)]
pub struct ConfirmTitle;

#[derive(Component)]
pub struct ConfirmDesc;

/// 页头右侧的危险操作入口（按当前视图显隐）。
#[derive(Component)]
pub struct HeaderAction;

/// 「扫描本地目录」整组（只在本地音乐页出现）。
#[derive(Component)]
pub struct ScanBar;

/// 扫描目录输入框。
#[derive(Component)]
pub struct ScanInput;

/// 插件行里的启用/禁用开关（携带插件 id 与当前状态）。
#[derive(Component)]
pub struct PluginToggle {
    pub id: String,
    pub enabled: bool,
}

/// 行内收藏开关（携带曲目 id；当前是否已收藏从快照里查，组件不存状态）。
#[derive(Component)]
pub struct FavoriteToggle {
    pub id: String,
}

/// 滚动条滑块（属于哪个列表）。
#[derive(Component)]
pub struct ScrollThumbFor(pub TrackSource);

/// 顶栏搜索框。回车 → 走核心的 `library.local.list{query}`；Esc 清空。
#[derive(Component)]
pub struct SearchInput;

/// 挑一个能显示中文的系统字体。
///
/// Windows 上 `Microsoft YaHei` 一定在；其它平台按常见字体名依次尝试，
/// 实在没有就退回 `FontSource::sans_serif()` 并打一条 warn（中文会变方块，
/// 这是「没打包字体」的直接后果，不静默）。
fn resolve_font(font_system: &mut FontCx) -> FontSource {
    let families: Vec<String> = font_system
        .context
        .collection
        .family_names()
        .map(ToOwned::to_owned)
        .collect();

    let preferred = [
        "Microsoft YaHei UI",
        "Microsoft YaHei",
        "PingFang SC",
        "Noto Sans CJK SC",
        "Source Han Sans SC",
        "WenQuanYi Micro Hei",
        "SimHei",
    ];

    let chosen = preferred
        .iter()
        .find(|name| families.iter().any(|family| family == *name))
        .map(|name| (*name).to_string())
        .or_else(|| {
            families
                .iter()
                .find(|family| family.contains("YaHei"))
                .cloned()
        });

    match chosen {
        Some(name) => {
            info!("Bevy 外壳使用系统字体：{name}");
            FontSource::Family(name.into())
        }
        None => {
            warn!("没有找到中文字体，退回系统 sans-serif（中文可能显示为方块）");
            FontSource::sans_serif()
        }
    }
}

#[allow(clippy::too_many_arguments)]
pub fn setup(
    mut commands: Commands,
    mut font_system: ResMut<FontCx>,
    mut images: ResMut<Assets<Image>>,
    theme: Res<Theme>,
    strings: Res<Strings>,
    lang: Res<Lang>,
    ui: Res<UiTheme>,
    library: Res<Library>,
) {
    commands.spawn(Camera2d);

    let face = resolve_font(&mut font_system);
    commands.insert_resource(UiFont(face.clone()));

    /* 背景视频：能解就接上，解不了就保持纯色背景（ADR 0012 D2 的降级约定）。 */
    let backdrop_image = wallpaper_path().and_then(|path| {
        let (src_w, src_h) = crate::video::probe_dimensions(&path)?;
        let target_w = 640_u32;
        let target_h = ((f64::from(target_w) * f64::from(src_h) / f64::from(src_w)).round() as u32).max(1);
        let image = crate::video::create_image(&mut images, target_w, target_h);
        let frames = crate::video::spawn_decoder(path, target_w, target_h);
        commands.insert_resource(crate::video::VideoSource::new(image.clone(), frames));
        /* 纹理背后要看得见：把「表面」调成半透明（只影响背景色） */
        commands.insert_resource(crate::theme::Translucent(true));
        Some(image)
    });
    let title_height = theme.num_or("components.titleBar.height", 60.0);
    let sidebar_width = theme.num_or("components.sidebar.width", 232.0);
    let item_height = theme.num_or("components.sidebar.itemHeight", 38.0);
    let item_gap = theme.num_or("components.sidebar.itemGap", 10.0);
    let item_radius = theme.num_or("components.sidebar.itemRadius", 10.0);
    let player_height = theme.num_or("components.playerBar.height", 84.0);
    let nav_font = theme.num_or("components.sidebar.fontSize", 13.5);
    let view_pad_x = theme.num_or("components.view.paddingX", 28.0);
    let view_pad_y = theme.num_or("components.view.paddingY", 24.0);

    let local_title = strings.t(*lang, NAV_KEYS[LOCAL_TAB]);
    /* 真正的内容由 rebuild_lists 填（R1：数据在读线程里，窗口先出来） */
    let local_subtitle = if library.state == LoadState::Loading {
        strings.t(*lang, "common.loading")
    } else {
        strings.tf(
            *lang,
            "page.local.subtitle",
            &[("count", library.data.local_total.to_string())],
        )
    };
    let lang_chip = target_lang_label(&strings, *lang);
    let theme_chip = target_mode_label(&strings, *lang, ui.mode);
    let db_label = if library.data.db_path.is_empty() {
        String::new()
    } else {
        format!("core · {}", library.data.db_path)
    };

    let root = commands
        .spawn((
            Node {
                width: percent(100),
                height: percent(100),
                flex_direction: FlexDirection::Column,
                ..default()
            },
            RoleBg("app"),
        ))
        .id();

    /* 背景层要先于顶栏/主体加入，绘制顺序才是「视频 → 界面」 */
    if let Some(image) = backdrop_image {
        let backdrop = commands
            .spawn((
                ImageNode::new(image),
                Node {
                    position_type: PositionType::Absolute,
                    left: px(0.0),
                    top: px(0.0),
                    width: percent(100),
                    height: percent(100),
                    ..default()
                },
            ))
            .id();
        commands.entity(root).add_child(backdrop);
    }

    /* ------------------------------------------------------------ 顶栏 */
    let top_bar = commands
        .spawn((
            Node {
                width: percent(100),
                height: px(title_height),
                flex_direction: FlexDirection::Row,
                align_items: AlignItems::Center,
                padding: UiRect {
                    left: px(20.0),
                    right: px(16.0),
                    top: px(0.0),
                    bottom: px(0.0),
                },
                column_gap: px(12.0),
                border: UiRect {
                    left: px(0.0),
                    right: px(0.0),
                    top: px(0.0),
                    bottom: px(1.0),
                },
                ..default()
            },
            RoleBg("app"),
            RoleBorder("divider"),
            BorderColor::all(TRANSPARENT),
            TabGroup::new(0),
        ))
        .with_children(|bar| {
            bar.spawn((
                Text::new(strings.t(*lang, "app.title")),
                TextFont {
                    font: face.clone(),
                    font_size: FontSize::Px(20.0),
                    ..default()
                },
                RoleFg("textPrimary"),
                TextLayout::no_wrap(),
            ));
            bar.spawn(Node {
                width: px(16.0),
                ..default()
            });
            bar.spawn((
                Text::new(strings.t(*lang, "nav.search")),
                TextFont {
                    font: face.clone(),
                    font_size: FontSize::Px(12.0),
                    ..default()
                },
                RoleFg("textTertiary"),
                I18nText("nav.search"),
                TextLayout::no_wrap(),
            ));
            /* 搜索框：Bevy 的 TextInput 自带 IME / 指针聚焦 / 键盘编辑，
               回车提交、Esc 清空由 submit_search 处理。
               分两次写入是因为 Bundle 元组有长度上限，超过就不是 Bundle。 */
            bar.spawn((
                TextInput,
                SearchInput,
                Text::new(""),
                EditableText {
                    allow_newlines: false,
                    ..default()
                },
                TextCursorStyle::default(),
                TextFont {
                    font: face.clone(),
                    font_size: FontSize::Px(13.0),
                    ..default()
                },
                Node {
                    width: px(300.0),
                    height: px(32.0),
                    padding: UiRect {
                        left: px(12.0),
                        right: px(12.0),
                        top: px(6.0),
                        bottom: px(6.0),
                    },
                    align_items: AlignItems::Center,
                    border_radius: BorderRadius::all(px(10.0)),
                    ..default()
                },
            ))
            .insert((
                RoleBg("surfaceAlt"),
                RoleBorder("borderSubtle"),
                BorderColor::all(TRANSPARENT),
                Outline::new(px(0.0), px(2.0), TRANSPARENT),
                TabIndex(0),
            ));
            bar.spawn(Node {
                flex_grow: 1.0,
                ..default()
            });
            bar.spawn(chip(
                strings.t(*lang, "common.refresh"),
                I18nText("common.refresh"),
                &face,
                13.0,
                "surfaceAlt",
                "textSecondary",
            ))
            .insert(TabIndex(1))
            .observe(
                |_: On<Activate>, worker: Res<Worker>, mut library: ResMut<Library>| {
                    if library.state != LoadState::Loading {
                        library.state = LoadState::Loading;
                        worker.reload();
                    }
                },
            );
            bar.spawn(chip(
                lang_chip,
                ChipKind::Lang,
                &face,
                13.0,
                "surfaceAlt",
                "textSecondary",
            ))
            .insert(TabIndex(2))
            .observe(|_: On<Activate>, mut lang: ResMut<Lang>| {
                let next = lang.toggled();
                *lang = next;
            });
            bar.spawn(chip(
                theme_chip,
                ChipKind::Theme,
                &face,
                13.0,
                "surfaceAlt",
                "textSecondary",
            ))
            .insert(TabIndex(3))
            .observe(|_: On<Activate>, mut ui: ResMut<UiTheme>| {
                ui.mode = ui.mode.toggled();
            });
        })
        .id();

    /* ------------------------------------------------------------ 主体 */
    let body = commands
        .spawn((Node {
            width: percent(100),
            flex_grow: 1.0,
            flex_direction: FlexDirection::Row,
            ..default()
        },))
        .with_children(|body| {
            /* 侧边栏 */
            body.spawn((
                Node {
                    width: px(sidebar_width),
                    height: percent(100),
                    flex_direction: FlexDirection::Column,
                    padding: UiRect::all(px(12.0)),
                    row_gap: px(item_gap),
                    border: UiRect {
                        left: px(0.0),
                        right: px(1.0),
                        top: px(0.0),
                        bottom: px(0.0),
                    },
                    ..default()
                },
                RoleBg("subtle"),
                RoleBorder("divider"),
                BorderColor::all(TRANSPARENT),
                TabGroup::new(2),
            ))
            .with_children(|side| {
                for (index, key) in NAV_KEYS.iter().enumerate() {
                    let migrated = is_migrated(index);
                    let label = strings.t(*lang, key);
                    let mut entity = side.spawn((
                        Button,
                        Hovered::default(),
                        Node {
                            width: percent(100),
                            height: px(item_height),
                            flex_direction: FlexDirection::Row,
                            align_items: AlignItems::Center,
                            padding: UiRect {
                                left: px(12.0),
                                right: px(12.0),
                                top: px(0.0),
                                bottom: px(0.0),
                            },
                            border_radius: BorderRadius::all(px(item_radius)),
                            ..default()
                        },
                        NavItem(index),
                        BackgroundColor(TRANSPARENT),
                        Outline::new(px(0.0), px(2.0), TRANSPARENT),
                    ));
                    entity.insert(TabIndex(index as i32));
                    if !migrated {
                        /* 未迁移的入口：**可见但不可点**，避免「点了没反应」被误当成 bug。
                           视觉上靠 `sync_nav` 的 tertiary 文案区分。 */
                        entity.insert(InteractionDisabled);
                    }
                    entity
                        .with_children(|item| {
                            item.spawn((
                                Text::new(label),
                                TextFont {
                                    font: face.clone(),
                                    font_size: FontSize::Px(nav_font),
                                    ..default()
                                },
                                NavLabel(index),
                                RoleFg(if migrated { "textSecondary" } else { "textTertiary" }),
                                TextLayout::no_wrap(),
                            ));
                        })
                        .observe(
                            |activate: On<Activate>,
                             mut nav: ResMut<NavState>,
                             items: Query<&NavItem>| {
                                if let Ok(item) = items.get(activate.entity) {
                                    nav.0 = item.0;
                                }
                            },
                        );
                }
            });

            /* 内容区 */
            body.spawn((
                Node {
                    flex_grow: 1.0,
                    height: percent(100),
                    flex_direction: FlexDirection::Column,
                    ..default()
                },
                RoleBg("surface"),
            ))
            .with_children(|content| {
                content
                    .spawn(Node {
                        width: percent(100),
                        flex_direction: FlexDirection::Row,
                        align_items: AlignItems::FlexStart,
                        column_gap: px(12.0),
                        padding: UiRect {
                            left: px(view_pad_x),
                            right: px(view_pad_x),
                            top: px(view_pad_y * 0.8),
                            bottom: px(12.0),
                        },
                        ..default()
                    })
                    .with_children(|head| {
                        head.spawn(Node {
                            flex_direction: FlexDirection::Column,
                            row_gap: px(6.0),
                            flex_grow: 1.0,
                            ..default()
                        })
                        .with_children(|column| {
                            column.spawn((
                                Text::new(local_title),
                                TextFont {
                                    font: face.clone(),
                                    font_size: FontSize::Px(26.0),
                                    ..default()
                                },
                                RoleFg("textPrimary"),
                                HeaderTitle,
                                TextLayout::no_wrap(),
                            ));
                            column.spawn((
                                Text::new(local_subtitle),
                                TextFont {
                                    font: face.clone(),
                                    font_size: FontSize::Px(13.0),
                                    ..default()
                                },
                                RoleFg("textSecondary"),
                                HeaderSubtitle,
                                TextLayout::no_wrap(),
                            ));
                        });

                        /* 扫描目录：输入路径 → library.local.scan（只在本地音乐页出现） */
                        head.spawn((
                            Node {
                                display: Display::None,
                                flex_direction: FlexDirection::Row,
                                align_items: AlignItems::Center,
                                column_gap: px(8.0),
                                ..default()
                            },
                            ScanBar,
                        ))
                        .with_children(|scan| {
                            scan.spawn((
                                Text::new(strings.t(*lang, "page.local.scanTitle")),
                                TextFont {
                                    font: face.clone(),
                                    font_size: FontSize::Px(12.0),
                                    ..default()
                                },
                                RoleFg("textTertiary"),
                                TextLayout::no_wrap(),
                            ));
                            scan.spawn((
                                TextInput,
                                ScanInput,
                                Text::new(""),
                                EditableText {
                                    allow_newlines: false,
                                    ..default()
                                },
                                TextCursorStyle::default(),
                                TextFont {
                                    font: face.clone(),
                                    font_size: FontSize::Px(13.0),
                                    ..default()
                                },
                                Node {
                                    width: px(300.0),
                                    height: px(32.0),
                                    padding: UiRect {
                                        left: px(12.0),
                                        right: px(12.0),
                                        top: px(6.0),
                                        bottom: px(6.0),
                                    },
                                    align_items: AlignItems::Center,
                                    border_radius: BorderRadius::all(px(10.0)),
                                    ..default()
                                },
                            ))
                            .insert((
                                RoleBg("surfaceAlt"),
                                RoleBorder("borderSubtle"),
                                BorderColor::all(TRANSPARENT),
                                Outline::new(px(0.0), px(2.0), TRANSPARENT),
                                TabIndex(0),
                            ));
                            scan.spawn(chip(
                                strings.t(*lang, "page.local.scanStart"),
                                I18nText("page.local.scanStart"),
                                &face,
                                13.0,
                                "surfaceAlt",
                                "textSecondary",
                            ))
                            .observe(
                                |_: On<Activate>,
                                 inputs: Query<&EditableText, With<ScanInput>>,
                                 worker: Res<Worker>,
                                 mut library: ResMut<Library>| {
                                    let Ok(input) = inputs.single() else {
                                        return;
                                    };
                                    let path = input.value().to_string().trim().to_string();
                                    if path.is_empty() {
                                        return;
                                    }
                                    library.state = LoadState::Loading;
                                    worker.invoke(
                                        "library.local.scan",
                                        json!({ "dirs": [path], "recursive": true }),
                                    );
                                },
                            );
                        });

                        /* 危险操作的入口：只在「最近播放」页出现；点击先弹确认 */
                        head.spawn((
                            Button,
                            Hovered::default(),
                            Node {
                                display: Display::None,
                                padding: UiRect {
                                    left: px(12.0),
                                    right: px(12.0),
                                    top: px(6.0),
                                    bottom: px(6.0),
                                },
                                border_radius: BorderRadius::all(px(10.0)),
                                ..default()
                            },
                            RoleBg("surfaceAlt"),
                            HeaderAction,
                            Outline::new(px(0.0), px(2.0), TRANSPARENT),
                            children![(
                                Text::new(strings.t(*lang, "page.recent.clear")),
                                TextFont {
                                    font: face.clone(),
                                    font_size: FontSize::Px(13.0),
                                    ..default()
                                },
                                RoleFg("textSecondary"),
                                I18nText("page.recent.clear"),
                                TextLayout::no_wrap(),
                            )],
                        ))
                        .observe(|_: On<Activate>, mut dialog: ResMut<ConfirmDialog>| {
                            dialog.open = true;
                            dialog.kind = Some(ConfirmKind::ClearHistory);
                        });
                    });

                /* 错误横幅：核心失败时把原因原样显示出来（不静默变空列表） */
                content
                    .spawn((
                        Node {
                            width: percent(100),
                            display: Display::None,
                            padding: UiRect {
                                left: px(view_pad_x),
                                right: px(view_pad_x),
                                top: px(0.0),
                                bottom: px(12.0),
                            },
                            ..default()
                        },
                        Banner,
                    ))
                    .with_children(|banner| {
                        banner.spawn((
                            Text::new(""),
                            TextFont {
                                font: face.clone(),
                                font_size: FontSize::Px(12.5),
                                ..default()
                            },
                            RoleFg("danger"),
                            BannerText,
                        ));
                    });

                content
                    .spawn((
                        Node {
                            width: percent(100),
                            flex_grow: 1.0,
                            flex_direction: FlexDirection::Column,
                            overflow: Overflow::clip(),
                            ..default()
                        },
                        PanelView(PanelKind::Local),
                        VirtualList::new(TrackSource::Local),
                    ))
                    .with_children(|list| {
                        spawn_empty_state(list, TrackSource::Local, &face, view_pad_x);
                        for slot in 0..POOL_SLOTS {
                            spawn_pool_row(list, slot, &face, true);
                        }
                        spawn_scrollbar(list, TrackSource::Local);
                    })
                    .observe(scroll_virtual_list);

                content
                    .spawn((
                        Node {
                            width: percent(100),
                            flex_grow: 1.0,
                            flex_direction: FlexDirection::Column,
                            overflow: Overflow::clip(),
                            display: Display::None,
                            ..default()
                        },
                        PanelView(PanelKind::Recent),
                        VirtualList::new(TrackSource::Recent),
                    ))
                    .with_children(|list| {
                        spawn_empty_state(list, TrackSource::Recent, &face, view_pad_x);
                        for slot in 0..POOL_SLOTS {
                            spawn_pool_row(list, slot, &face, false);
                        }
                        spawn_scrollbar(list, TrackSource::Recent);
                    })
                    .observe(scroll_virtual_list);

                content
                    .spawn((
                        Node {
                            width: percent(100),
                            flex_grow: 1.0,
                            flex_direction: FlexDirection::Column,
                            overflow: Overflow::clip(),
                            display: Display::None,
                            ..default()
                        },
                        PanelView(PanelKind::Favorites),
                        VirtualList::new(TrackSource::Favorites),
                    ))
                    .with_children(|list| {
                        spawn_empty_state(list, TrackSource::Favorites, &face, view_pad_x);
                        for slot in 0..POOL_SLOTS {
                            spawn_pool_row(list, slot, &face, false);
                        }
                        spawn_scrollbar(list, TrackSource::Favorites);
                    })
                    .observe(scroll_virtual_list);

                /* 插件数量少，直接重建（不走行池） */
                content.spawn((
                    Node {
                        width: percent(100),
                        flex_grow: 1.0,
                        flex_direction: FlexDirection::Column,
                        overflow: Overflow::clip(),
                        display: Display::None,
                        ..default()
                    },
                    PanelView(PanelKind::Plugins),
                    PluginListPanel,
                ));

                content.spawn((
                    Node {
                        width: percent(100),
                        flex_grow: 1.0,
                        flex_direction: FlexDirection::Column,
                        overflow: Overflow::clip(),
                        display: Display::None,
                        ..default()
                    },
                    PanelView(PanelKind::Downloads),
                    DownloadListPanel,
                ));

                content
                    .spawn((
                        Node {
                            width: percent(100),
                            flex_grow: 1.0,
                            flex_direction: FlexDirection::Column,
                            overflow: Overflow::scroll_y(),
                            display: Display::None,
                            ..default()
                        },
                        PanelView(PanelKind::Settings),
                        ScrollPosition::default(),
                    ))
                    .observe(scroll_panel);
            });
        })
        .id();

    /* ---------------------------------------------------------- 播放条 */
    let player_bar = commands
        .spawn((
            Node {
                width: percent(100),
                height: px(player_height),
                flex_direction: FlexDirection::Row,
                align_items: AlignItems::Center,
                padding: UiRect {
                    left: px(20.0),
                    right: px(20.0),
                    top: px(0.0),
                    bottom: px(0.0),
                },
                column_gap: px(14.0),
                border: UiRect {
                    left: px(0.0),
                    right: px(0.0),
                    top: px(1.0),
                    bottom: px(0.0),
                },
                ..default()
            },
            RoleBg("elevated"),
            RoleBorder("borderSubtle"),
            BorderColor::all(TRANSPARENT),
            TabGroup::new(1),
        ))
        .with_children(|bar| {
            /* 封面：点开全屏播放页（产品里也是点封面进歌词页） */
            bar.spawn((
                Button,
                Hovered::default(),
                Node {
                    width: px(48.0),
                    height: px(48.0),
                    border_radius: BorderRadius::all(px(12.0)),
                    ..default()
                },
                RoleBg("brandSoft"),
                Outline::new(px(0.0), px(2.0), TRANSPARENT),
            ))
            .observe(|_: On<Activate>, mut screen: ResMut<Screen>| {
                screen.now_playing = true;
            });

            bar.spawn(Node {
                flex_direction: FlexDirection::Column,
                row_gap: px(3.0),
                ..default()
            })
            .with_children(|info| {
                info.spawn((
                    Text::new(strings.t(*lang, "player.notPlaying")),
                    TextFont {
                        font: face.clone(),
                        font_size: FontSize::Px(14.0),
                        ..default()
                    },
                    RoleFg("textPrimary"),
                    NowTitle,
                    TextLayout::no_wrap(),
                ));
                info.spawn((
                    Text::new(player_meta(&strings, *lang, ui.mode)),
                    TextFont {
                        font: face.clone(),
                        font_size: FontSize::Px(12.0),
                        ..default()
                    },
                    RoleFg("textTertiary"),
                    NowMeta,
                    TextLayout::no_wrap(),
                ));
            });

            bar.spawn(Node {
                flex_grow: 1.0,
                ..default()
            });

            /* 播放模式：顺序 → 列表循环 → 单曲循环 → 随机 */
            bar.spawn(chip(
                strings.t(*lang, "player.repeatOff"),
                ModeLabel,
                &face,
                12.5,
                "surfaceAlt",
                "textSecondary",
            ))
            .observe(|_: On<Activate>, player: Res<Player>| {
                player.cycle_mode();
            });

            /* 音量：点条上任意位置设定音量 */
            bar.spawn((
                Node {
                    width: px(90.0),
                    height: px(6.0),
                    border_radius: BorderRadius::all(px(3.0)),
                    ..default()
                },
                RelativeCursorPosition::default(),
                VolumeHit,
                RoleBg("divider"),
            ))
            .with_children(|track| {
                track.spawn((
                    Node {
                        width: percent(100.0),
                        height: percent(100.0),
                        border_radius: BorderRadius::all(px(3.0)),
                        ..default()
                    },
                    RoleBg("brand"),
                    VolumeFill,
                ));
            });

            /* 上一首/下一首走队列：点击换曲，播完自动续播 */
            bar.spawn((
                Button,
                Hovered::default(),
                Node {
                    padding: UiRect {
                        left: px(12.0),
                        right: px(12.0),
                        top: px(6.0),
                        bottom: px(6.0),
                    },
                    border_radius: BorderRadius::all(px(10.0)),
                    ..default()
                },
                RoleBg("surfaceAlt"),
                Outline::new(px(0.0), px(2.0), TRANSPARENT),
                children![(
                    Text::new(strings.t(*lang, "common.prev")),
                    TextFont {
                        font: face.clone(),
                        font_size: FontSize::Px(13.0),
                        ..default()
                    },
                    RoleFg("textPrimary"),
                    I18nText("common.prev"),
                    TextLayout::no_wrap(),
                )],
            ))
            .insert(TabIndex(0))
            .observe(|_: On<Activate>, player: Res<Player>| {
                player.prev();
            });

            bar.spawn((
                Button,
                Hovered::default(),
                Node {
                    padding: UiRect {
                        left: px(12.0),
                        right: px(12.0),
                        top: px(6.0),
                        bottom: px(6.0),
                    },
                    border_radius: BorderRadius::all(px(10.0)),
                    ..default()
                },
                RoleBg("surfaceAlt"),
                Outline::new(px(0.0), px(2.0), TRANSPARENT),
                children![(
                    Text::new(strings.t(*lang, "common.play")),
                    TextFont {
                        font: face.clone(),
                        font_size: FontSize::Px(13.0),
                        ..default()
                    },
                    RoleFg("textPrimary"),
                    PlayPauseLabel,
                    TextLayout::no_wrap(),
                )],
            ))
            .insert(TabIndex(1))
            .observe(|_: On<Activate>, player: Res<Player>| {
                player.toggle();
            });

            bar.spawn((
                Button,
                Hovered::default(),
                Node {
                    padding: UiRect {
                        left: px(12.0),
                        right: px(12.0),
                        top: px(6.0),
                        bottom: px(6.0),
                    },
                    border_radius: BorderRadius::all(px(10.0)),
                    ..default()
                },
                RoleBg("surfaceAlt"),
                Outline::new(px(0.0), px(2.0), TRANSPARENT),
                children![(
                    Text::new(strings.t(*lang, "common.next")),
                    TextFont {
                        font: face.clone(),
                        font_size: FontSize::Px(13.0),
                        ..default()
                    },
                    RoleFg("textPrimary"),
                    I18nText("common.next"),
                    TextLayout::no_wrap(),
                )],
            ))
            .insert(TabIndex(2))
            .observe(|_: On<Activate>, player: Res<Player>| {
                player.next();
            });

            bar.spawn((
                Text::new(db_label.clone()),
                TextFont {
                    font: face.clone(),
                    font_size: FontSize::Px(11.0),
                    ..default()
                },
                RoleFg("textTertiary"),
                DbPathText,
                TextLayout::no_wrap(),
            ));

            /* 进度条：命中区 20px（视觉条仍 3px），点哪跳哪——产品里是 SeekBar */
            bar.spawn((
                Node {
                    position_type: PositionType::Absolute,
                    left: px(0.0),
                    right: px(0.0),
                    top: px(0.0),
                    height: px(20.0),
                    ..default()
                },
                RelativeCursorPosition::default(),
                SeekHit,
                BackgroundColor(TRANSPARENT),
            ))
            .with_children(|hit| {
                hit.spawn((
                    Node {
                        position_type: PositionType::Absolute,
                        left: px(0.0),
                        right: px(0.0),
                        bottom: px(0.0),
                        height: px(3.0),
                        ..default()
                    },
                    RoleBg("divider"),
                ))
                .with_children(|track| {
                    track.spawn((
                        Node {
                            width: percent(0.0),
                            height: percent(100.0),
                            ..default()
                        },
                        RoleBg("brand"),
                        ProgressFill,
                    ));
                });
            });
        })
        .id();

    /* 确认弹窗：盖在最上层，默认隐藏 */
    let modal = commands
        .spawn((
            Node {
                position_type: PositionType::Absolute,
                left: px(0.0),
                right: px(0.0),
                top: px(0.0),
                bottom: px(0.0),
                display: Display::None,
                align_items: AlignItems::Center,
                justify_content: JustifyContent::Center,
                ..default()
            },
            ConfirmOverlay,
        ))
        .with_children(|overlay| {
            /* 遮罩：点空白处取消。面板在它上面，所以点面板不会穿透 */
            overlay
                .spawn((
                    Button,
                    Node {
                        position_type: PositionType::Absolute,
                        left: px(0.0),
                        right: px(0.0),
                        top: px(0.0),
                        bottom: px(0.0),
                        ..default()
                    },
                    BackgroundColor(Color::from(Srgba::new(0.0, 0.0, 0.0, 0.45))),
                ))
                .observe(|_: On<Activate>, mut dialog: ResMut<ConfirmDialog>| {
                    dialog.open = false;
                });

            overlay
                .spawn((
                    Node {
                        width: px(420.0),
                        flex_direction: FlexDirection::Column,
                        row_gap: px(12.0),
                        padding: UiRect::all(px(20.0)),
                        border_radius: BorderRadius::all(px(14.0)),
                        ..default()
                    },
                    RoleBg("elevated"),
                ))
                .with_children(|panel| {
                    panel.spawn((
                        Text::new(""),
                        TextFont {
                            font: face.clone(),
                            font_size: FontSize::Px(18.0),
                            ..default()
                        },
                        RoleFg("textPrimary"),
                        ConfirmTitle,
                        TextLayout::no_wrap(),
                    ));
                    panel.spawn((
                        Text::new(""),
                        TextFont {
                            font: face.clone(),
                            font_size: FontSize::Px(13.0),
                            ..default()
                        },
                        RoleFg("textSecondary"),
                        ConfirmDesc,
                    ));
                    panel
                        .spawn(Node {
                            width: percent(100),
                            flex_direction: FlexDirection::Row,
                            justify_content: JustifyContent::FlexEnd,
                            column_gap: px(8.0),
                            ..default()
                        })
                        .with_children(|row| {
                            row.spawn(chip(
                                strings.t(*lang, "common.cancel"),
                                I18nText("common.cancel"),
                                &face,
                                13.0,
                                "surfaceAlt",
                                "textSecondary",
                            ))
                            .observe(|_: On<Activate>, mut dialog: ResMut<ConfirmDialog>| {
                                dialog.open = false;
                            });

                            row.spawn(chip(
                                strings.t(*lang, "common.confirm"),
                                I18nText("common.confirm"),
                                &face,
                                13.0,
                                "brand",
                                "brandContrast",
                            ))
                            .observe(
                                |_: On<Activate>,
                                 mut dialog: ResMut<ConfirmDialog>,
                                 worker: Res<Worker>| {
                                    match &dialog.kind {
                                        Some(ConfirmKind::ClearHistory) => {
                                            worker.invoke("library.history.clear", json!({}));
                                        }
                                        Some(ConfirmKind::RemoveTrack { id, .. }) => {
                                            worker.invoke(
                                                "library.local.remove",
                                                json!({ "id": id, "deleteFile": false }),
                                            );
                                        }
                                        None => {}
                                    }
                                    dialog.open = false;
                                },
                            );
                        });
                });
        })
        .id();

    /* 全屏播放页（歌词页）：盖住顶栏/侧栏/内容，自带返回与传输控件 */
    let now_page = commands
        .spawn((
            Node {
                position_type: PositionType::Absolute,
                left: px(0.0),
                right: px(0.0),
                top: px(0.0),
                bottom: px(0.0),
                display: Display::None,
                flex_direction: FlexDirection::Column,
                align_items: AlignItems::Center,
                padding: UiRect::all(px(28.0)),
                row_gap: px(16.0),
                ..default()
            },
            RoleBgOpaque("app"),
            NowPlayingScreen,
        ))
        .with_children(|page| {
            page.spawn(Node {
                width: percent(100),
                flex_direction: FlexDirection::Row,
                ..default()
            })
            .with_children(|top| {
                top.spawn(chip(
                    strings.t(*lang, "common.back"),
                    I18nText("common.back"),
                    &face,
                    13.0,
                    "surfaceAlt",
                    "textSecondary",
                ))
                .observe(|_: On<Activate>, mut screen: ResMut<Screen>| {
                    screen.now_playing = false;
                });
            });

            page.spawn((
                Node {
                    width: px(220.0),
                    height: px(220.0),
                    border_radius: BorderRadius::all(px(20.0)),
                    ..default()
                },
                RoleBg("brandSoft"),
            ));

            page.spawn((
                Text::new(strings.t(*lang, "player.notPlaying")),
                TextFont {
                    font: face.clone(),
                    font_size: FontSize::Px(24.0),
                    ..default()
                },
                RoleFg("textPrimary"),
                NowTitleBig,
                TextLayout::no_wrap(),
            ));
            page.spawn((
                Text::new(""),
                TextFont {
                    font: face.clone(),
                    font_size: FontSize::Px(13.0),
                    ..default()
                },
                RoleFg("textSecondary"),
                NowArtistBig,
                TextLayout::no_wrap(),
            ));

            page.spawn((
                Node {
                    width: px(560.0),
                    height: px(20.0),
                    ..default()
                },
                RelativeCursorPosition::default(),
                SeekHit,
                BackgroundColor(TRANSPARENT),
            ))
            .with_children(|hit| {
                hit.spawn((
                    Node {
                        position_type: PositionType::Absolute,
                        left: px(0.0),
                        right: px(0.0),
                        bottom: px(7.0),
                        height: px(6.0),
                        border_radius: BorderRadius::all(px(3.0)),
                        ..default()
                    },
                    RoleBg("divider"),
                ))
                .with_children(|track| {
                    track.spawn((
                        Node {
                            width: percent(0.0),
                            height: percent(100.0),
                            border_radius: BorderRadius::all(px(3.0)),
                            ..default()
                        },
                        RoleBg("brand"),
                        NowProgressFill,
                    ));
                });
            });

            page.spawn(Node {
                flex_direction: FlexDirection::Row,
                column_gap: px(12.0),
                align_items: AlignItems::Center,
                ..default()
            })
            .with_children(|row| {
                row.spawn(chip(
                    strings.t(*lang, "common.prev"),
                    I18nText("common.prev"),
                    &face,
                    13.0,
                    "surfaceAlt",
                    "textPrimary",
                ))
                .observe(|_: On<Activate>, player: Res<Player>| {
                    player.prev();
                });
                row.spawn(chip(
                    strings.t(*lang, "common.play"),
                    PlayPauseLabel,
                    &face,
                    13.0,
                    "surfaceAlt",
                    "textPrimary",
                ))
                .observe(|_: On<Activate>, player: Res<Player>| {
                    player.toggle();
                });
                row.spawn(chip(
                    strings.t(*lang, "common.next"),
                    I18nText("common.next"),
                    &face,
                    13.0,
                    "surfaceAlt",
                    "textPrimary",
                ))
                .observe(|_: On<Activate>, player: Res<Player>| {
                    player.next();
                });
            });

            page.spawn((
                Text::new(strings.t(*lang, "page.nowPlaying.noLyrics")),
                TextFont {
                    font: face.clone(),
                    font_size: FontSize::Px(13.0),
                    ..default()
                },
                RoleFg("textTertiary"),
                Node {
                    flex_grow: 1.0,
                    ..default()
                },
            ));
        })
        .id();

    commands.entity(root).add_child(top_bar);
    commands.entity(root).add_child(body);
    commands.entity(root).add_child(player_bar);
    commands.entity(root).add_child(now_page);
    commands.entity(root).add_child(modal);
    commands.insert_resource(NavState(LOCAL_TAB));
}

/* ------------------------------------------------------------- 子系统 */

/// 侧边栏高亮 + 悬浮 + 语言切换时的标签刷新。
///
/// 悬浮态必须每帧算（`Hovered` 不经过资源变更），所以这个系统每帧都跑；
/// 标签文案只在语言真正变化时重写，避免每帧分配字符串。
pub fn sync_nav(
    nav: Res<NavState>,
    lang: Res<Lang>,
    strings: Res<Strings>,
    theme: Res<Theme>,
    ui: Res<UiTheme>,
    mut items: Query<(&NavItem, &Hovered, &mut BackgroundColor)>,
    mut labels: Query<(&NavLabel, &mut TextColor)>,
    mut texts: Query<(&NavLabel, &mut Text)>,
) {
    for (item, hovered, mut background) in &mut items {
        let active = item.0 == nav.0;
        background.0 = if active {
            theme.color(ui.mode, "brandSoft")
        } else if hovered.get() && is_migrated(item.0) {
            theme.color(ui.mode, "hover")
        } else {
            TRANSPARENT
        };
    }
    for (label, mut color) in &mut labels {
        color.0 = if label.0 == nav.0 {
            theme.color(ui.mode, "brand")
        } else if is_migrated(label.0) {
            theme.color(ui.mode, "textSecondary")
        } else {
            theme.color(ui.mode, "textTertiary")
        };
    }
    if lang.is_changed() {
        for (label, mut text) in &mut texts {
            if let Some(key) = NAV_KEYS.get(label.0) {
                **text = strings.t(*lang, key);
            }
        }
    }
}

/// 标题、副标题、错误横幅与面板显隐。
///
/// R1 起副标题跟着 [`LoadState`] 走：加载中显示「加载中」，失败显示占位符并把
/// 真实原因放进横幅——绝不让「读失败」看起来像「没有数据」。
pub fn sync_content(
    nav: Res<NavState>,
    lang: Res<Lang>,
    strings: Res<Strings>,
    library: Res<Library>,
    mut texts: Query<(
        &mut Text,
        Option<&HeaderTitle>,
        Option<&HeaderSubtitle>,
        Option<&BannerText>,
        Option<&DbPathText>,
    )>,
    mut banners: Query<&mut Node, With<Banner>>,
    mut panels: Query<
        (&PanelView, &mut Node),
        (Without<Banner>, Without<PoolRow>, Without<ListEmpty>),
    >,
) {
    if !nav.is_changed() && !lang.is_changed() && !library.is_changed() {
        return;
    }

    for (view, mut node) in &mut panels {
        node.display = if view.0.tab() == nav.0 {
            Display::Flex
        } else {
            Display::None
        };
    }

    let kind = PanelKind::from_tab(nav.0);
    let searching = kind == Some(PanelKind::Local) && library.data.query.is_some();
    let title = if searching {
        strings.t(*lang, "page.search.title")
    } else {
        strings.t(*lang, NAV_KEYS[nav.0])
    };
    let subtitle = match kind {
        Some(PanelKind::Settings) => strings.t(*lang, "page.setting.diagnostics"),
        /* 产品里下载页没有副标题（`page.download.subtitle` 是空串），这里也不编一句 */
        Some(PanelKind::Downloads) => String::new(),
        _ => match library.state {
            LoadState::Loading => strings.t(*lang, "common.loading"),
            LoadState::Failed => "—".to_string(),
            LoadState::Ready => {
                if searching {
                    strings.tf(
                        *lang,
                        "page.search.subtitle",
                        &[
                            ("keyword", library.data.query.clone().unwrap_or_default()),
                            ("count", library.data.local_total.to_string()),
                        ],
                    )
                } else {
                    let (key, count) = match kind {
                        Some(PanelKind::Recent) => {
                            ("page.recent.subtitle", library.data.recent_total)
                        }
                        Some(PanelKind::Favorites) => {
                            ("page.favorites.subtitle", library.data.favorites_total)
                        }
                        Some(PanelKind::Plugins) => {
                            ("page.plugin.subtitle", library.data.plugins.len())
                        }
                        _ => ("page.local.subtitle", library.data.local_total),
                    };
                    strings.tf(*lang, key, &[("count", count.to_string())])
                }
            }
        },
    };
    let banner = library.error.clone();

    for (mut text, title_marker, subtitle_marker, banner_marker, db_path_marker) in &mut texts {
        if title_marker.is_some() {
            **text = title.clone();
        } else if subtitle_marker.is_some() {
            **text = subtitle.clone();
        } else if banner_marker.is_some() {
            **text = banner.clone().unwrap_or_default();
        } else if db_path_marker.is_some() {
            **text = if library.data.db_path.is_empty() {
                String::new()
            } else {
                format!("core · {}", library.data.db_path)
            };
        }
    }

    for mut node in &mut banners {
        node.display = if banner.is_some() {
            Display::Flex
        } else {
            Display::None
        };
    }
}

/// 虚拟列表重排：只更新行池里那几十行，滚动与数据变化都走这里。
///
/// 触发条件用 [`RepaintKey`]（数据版本 + 可见起点 + 长度 + 状态 + 语言），
/// 不变就整帧跳过——比逐帧比对整个快照便宜得多。
pub fn sync_pools(
    library: Res<Library>,
    strings: Res<Strings>,
    lang: Res<Lang>,
    mut lists: Query<
        (Entity, &mut VirtualList, &ComputedNode),
        (Without<PoolRow>, Without<ListEmpty>),
    >,
    mut rows: Query<(&PoolRow, &ChildOf, &mut Node), (Without<VirtualList>, Without<ListEmpty>)>,
    mut empties: Query<
        (&ListEmpty, &ChildOf, &mut Node, &mut Text),
        (Without<VirtualList>, Without<PoolRow>),
    >,
    mut cells: Query<(&mut Text, &mut TextColor), Without<ListEmpty>>,
    theme: Res<Theme>,
    ui: Res<UiTheme>,
) {
    for (entity, mut list, node) in &mut lists {
        let (data, len) = match list.source {
            TrackSource::Local => (&library.data.local, library.data.local.len()),
            TrackSource::Recent => (&library.data.recent, library.data.recent.len()),
            TrackSource::Favorites => (&library.data.favorites, library.data.favorites.len()),
        };
        let searching = list.source == TrackSource::Local && library.data.query.is_some();

        /* 先夹住偏移：数据变少（搜索/刷新）时不能停在空白区 */
        let max_offset = (len as f32 * ROW_HEIGHT - node.size.y).max(0.0);
        if list.offset > max_offset {
            list.offset = max_offset;
        }
        let start = if len == 0 {
            0
        } else {
            ((list.offset / ROW_HEIGHT).floor() as usize).min(len - 1)
        };

        let key = RepaintKey {
            revision: library.revision,
            start,
            len,
            state: library.state,
            searching,
            lang: *lang,
        };
        if key == list.last {
            continue;
        }
        list.last = key;
        list.start = start;

        for (pool, parent, mut row_node) in &mut rows {
            if parent.parent() != entity {
                continue;
            }
            let index = start + pool.slot;
            if index >= len {
                row_node.display = Display::None;
                continue;
            }
            row_node.display = Display::Flex;
            row_node.top = px(index as f32 * ROW_HEIGHT - list.offset);

            let track = &data[index];
            if let Ok((mut text, _)) = cells.get_mut(pool.cells[0]) {
                **text = format!("{:02}", index + 1);
            }
            if let Ok((mut text, _)) = cells.get_mut(pool.cells[1]) {
                **text = track.title.clone();
            }
            if let Ok((mut text, _)) = cells.get_mut(pool.cells[2]) {
                **text = track.artist.clone();
            }
            if let Ok((mut text, _)) = cells.get_mut(pool.cells[3]) {
                **text = track.duration.clone();
            }
            if list.source == TrackSource::Local {
                let favorited = library.data.favorites.iter().any(|item| item.id == track.id);
                if let Ok((mut text, mut color)) = cells.get_mut(pool.heart_text) {
                    **text = if favorited { "♥" } else { "♡" }.to_string();
                    color.0 = if favorited {
                        theme.color(ui.mode, "brand")
                    } else {
                        theme.color(ui.mode, "textTertiary")
                    };
                }
            }
        }

        for (_empty, parent, mut empty_node, mut text) in &mut empties {
            if parent.parent() != entity {
                continue;
            }
            let show = len == 0 && library.state != LoadState::Failed;
            empty_node.display = if show {
                Display::Flex
            } else {
                Display::None
            };
            if !show {
                continue;
            }
            **text = match library.state {
                LoadState::Loading => strings.t(*lang, "common.loading"),
                _ if searching => strings.t(*lang, "page.search.empty"),
                _ if list.source == TrackSource::Local => strings.t(*lang, "page.local.empty"),
                _ if list.source == TrackSource::Favorites => {
                    strings.t(*lang, "page.favorites.empty")
                }
                _ => strings.t(*lang, "page.recent.empty"),
            };
        }
    }
}

/// 滚轮：改的是行池偏移，不是原生滚动（可见区间由 [`sync_pools`] 自己换）。
fn scroll_virtual_list(
    on_scroll: On<PointerScroll>,
    mut lists: Query<(&mut VirtualList, &ComputedNode)>,
    library: Res<Library>,
) {
    let Ok((mut list, node)) = lists.get_mut(on_scroll.entity) else {
        return;
    };
    let len = match list.source {
        TrackSource::Local => library.data.local.len(),
        TrackSource::Recent => library.data.recent.len(),
        TrackSource::Favorites => library.data.favorites.len(),
    };
    let delta = match on_scroll.unit {
        MouseScrollUnit::Line => on_scroll.y * ROW_HEIGHT,
        MouseScrollUnit::Pixel => on_scroll.y,
    };
    let max = (len as f32 * ROW_HEIGHT - node.size.y).max(0.0);
    list.offset = (list.offset - delta).clamp(0.0, max);
}

/// 列表行的悬浮底色。
pub fn sync_rows(
    theme: Res<Theme>,
    ui: Res<UiTheme>,
    mut rows: Query<(&Hovered, &mut BackgroundColor), With<ListRow>>,
) {
    for (hovered, mut background) in &mut rows {
        background.0 = if hovered.get() {
            theme.color(ui.mode, "hover")
        } else {
            TRANSPARENT
        };
    }
}

/// 顶栏两个芯片的文案 + 播放条的状态行。
///
/// 三个目标都是 `Text`，用**一个**查询加可选标记来更新：拆成多个
/// `&mut Text` 查询会被 Bevy 判定为冲突访问（`With` 过滤器不能证明互斥）。
pub fn sync_chrome(
    lang: Res<Lang>,
    ui: Res<UiTheme>,
    strings: Res<Strings>,
    mut texts: Query<(&mut Text, Option<&ChipKind>, Option<&I18nText>)>,
) {
    if !lang.is_changed() && !ui.is_changed() {
        return;
    }
    for (mut text, chip, i18n) in &mut texts {
        if let Some(kind) = chip {
            **text = match kind {
                ChipKind::Lang => target_lang_label(&strings, *lang),
                ChipKind::Theme => target_mode_label(&strings, *lang, ui.mode),
            };
        } else if let Some(key) = i18n {
            **text = strings.t(*lang, key.0);
        }
    }
}

/// 播放条：标题 / 位置 / 播放按钮文案 / 进度填充。
///
/// 数据来自 [`Player`] 的原子快照（音频线程 50ms 更新一次），界面不做计时。
pub fn sync_player(
    player: Res<Player>,
    lang: Res<Lang>,
    ui: Res<UiTheme>,
    strings: Res<Strings>,
    mut texts: Query<(
        &mut Text,
        Option<&NowTitle>,
        Option<&NowMeta>,
        Option<&PlayPauseLabel>,
        Option<&ModeLabel>,
        Option<&NowTitleBig>,
        Option<&NowArtistBig>,
    )>,
    mut fills: Query<
        &mut Node,
        (With<ProgressFill>, Without<VolumeFill>, Without<NowProgressFill>),
    >,
    mut volumes: Query<
        &mut Node,
        (With<VolumeFill>, Without<ProgressFill>, Without<NowProgressFill>),
    >,
    mut now_fills: Query<
        &mut Node,
        (With<NowProgressFill>, Without<ProgressFill>, Without<VolumeFill>),
    >,
) {
    let has_track = player.has_track();
    let playing = player.playing();
    let (position, duration) = player.progress();

    let title = if has_track {
        player.title()
    } else {
        strings.t(*lang, "player.notPlaying")
    };
    let meta = if has_track {
        let (current, len) = player.queue_position();
        if len > 1 {
            format!("{} / {} · {}/{}", mmss(position), mmss(duration), current, len)
        } else {
            format!("{} / {}", mmss(position), mmss(duration))
        }
    } else {
        player_meta(&strings, *lang, ui.mode)
    };
    let label = if playing {
        strings.t(*lang, "common.pause")
    } else {
        strings.t(*lang, "common.play")
    };

    let mode_label = match player.mode() {
        PlayMode::Sequential => strings.t(*lang, "player.repeatOff"),
        PlayMode::RepeatAll => strings.t(*lang, "player.repeatAll"),
        PlayMode::RepeatOne => strings.t(*lang, "player.repeatOne"),
        PlayMode::Shuffle => strings.t(*lang, "player.shuffleOn"),
    };

    let big_artist = player.artist();
    for (mut text, title_marker, meta_marker, label_marker, mode_marker, big_title, big_artist_marker) in
        &mut texts
    {
        if title_marker.is_some() {
            if **text != title {
                **text = title.clone();
            }
        } else if meta_marker.is_some() {
            if **text != meta {
                **text = meta.clone();
            }
        } else if label_marker.is_some() {
            if **text != label {
                **text = label.clone();
            }
        } else if mode_marker.is_some() {
            if **text != mode_label {
                **text = mode_label.clone();
            }
        } else if big_title.is_some() {
            if **text != title {
                **text = title.clone();
            }
        } else if big_artist_marker.is_some() {
            if **text != big_artist {
                **text = big_artist.clone();
            }
        }
    }

    let ratio = if duration > 0.0 {
        (position / duration).clamp(0.0, 1.0)
    } else {
        0.0
    };
    for mut node in &mut fills {
        node.width = percent((ratio * 100.0) as f32);
    }
    let volume_width = (player.volume().clamp(0.0, 1.0) * 100.0) as f32;
    for mut node in &mut volumes {
        node.width = percent(volume_width);
    }
    for mut node in &mut now_fills {
        node.width = percent((ratio * 100.0) as f32);
    }
}

/// 全屏播放页显隐。
pub fn sync_screen(screen: Res<Screen>, mut pages: Query<&mut Node, With<NowPlayingScreen>>) {
    if !screen.is_changed() {
        return;
    }
    for mut node in &mut pages {
        node.display = if screen.now_playing {
            Display::Flex
        } else {
            Display::None
        };
    }
}

/// 点音量条设定音量（与 seek 同款：读相对光标位置换算比例）。
pub fn volume_on_click(
    mouse: Res<ButtonInput<MouseButton>>,
    hits: Query<&RelativeCursorPosition, With<VolumeHit>>,
    player: Res<Player>,
) {
    if !mouse.just_pressed(MouseButton::Left) {
        return;
    }
    let Ok(cursor) = hits.single() else {
        return;
    };
    if !cursor.cursor_over {
        return;
    }
    let Some(normalized) = cursor.normalized else {
        return;
    };
    let fraction = f64::from(normalized.x.clamp(-0.5, 0.5)) + 0.5;
    player.set_volume(fraction as f32);
}

/// 焦点环：把当前聚焦控件的 `Outline` 描成品牌色，其余清零。
///
/// a11y 门槛的最后一项：键盘 Tab / 点击都要能看见「焦点在哪」。
/// 只改 `Outline`（不占布局），所以不会因为描边让控件跳动。
pub fn sync_focus(
    focus: Res<InputFocus>,
    theme: Res<Theme>,
    ui: Res<UiTheme>,
    mut outlines: Query<(Entity, &mut Outline)>,
) {
    if !focus.is_changed() && !ui.is_changed() && !theme.is_changed() {
        return;
    }
    let focused = focus.get();
    let color = theme.color(ui.mode, "brand");
    for (entity, mut outline) in &mut outlines {
        if Some(entity) == focused {
            outline.width = px(2.0);
            outline.color = color;
        } else {
            outline.width = px(0.0);
            outline.color = TRANSPARENT;
        }
    }
}

fn mmss(seconds: f64) -> String {
    let total = seconds.max(0.0).round() as u64;
    format!("{}:{:02}", total / 60, total % 60)
}

/// 确认弹窗：显隐 + 文案（危险操作先经过它，对应 React 侧的 `useConfirm`）。
pub fn sync_confirm(
    dialog: Res<ConfirmDialog>,
    lang: Res<Lang>,
    strings: Res<Strings>,
    mut overlays: Query<&mut Node, With<ConfirmOverlay>>,
    mut texts: Query<(&mut Text, Option<&ConfirmTitle>, Option<&ConfirmDesc>)>,
) {
    if !dialog.is_changed() {
        return;
    }
    for mut node in &mut overlays {
        node.display = if dialog.open {
            Display::Flex
        } else {
            Display::None
        };
    }

    let (title, description) = match &dialog.kind {
        Some(ConfirmKind::ClearHistory) => (
            strings.t(*lang, "confirm.clearRecentTitle"),
            strings.t(*lang, "confirm.clearRecentDesc"),
        ),
        Some(ConfirmKind::RemoveTrack { name, .. }) => (
            strings.t(*lang, "confirm.removeLocalTitle"),
            strings.tf(
                *lang,
                "confirm.removeLocalDesc",
                &[("name", name.clone())],
            ),
        ),
        None => (String::new(), String::new()),
    };

    for (mut text, title_marker, desc_marker) in &mut texts {
        if title_marker.is_some() {
            **text = title.clone();
        } else if desc_marker.is_some() {
            **text = description.clone();
        }
    }
}

/// 页头动作的显隐：「清空记录」只在最近播放，「扫描目录」只在本地音乐。
pub fn sync_header_action(
    nav: Res<NavState>,
    mut actions: Query<&mut Node, (With<HeaderAction>, Without<ScanBar>)>,
    mut scans: Query<&mut Node, (With<ScanBar>, Without<HeaderAction>)>,
) {
    if !nav.is_changed() {
        return;
    }
    for mut node in &mut actions {
        node.display = if nav.0 == PanelKind::Recent.tab() {
            Display::Flex
        } else {
            Display::None
        };
    }
    for mut node in &mut scans {
        node.display = if nav.0 == PanelKind::Local.tab() {
            Display::Flex
        } else {
            Display::None
        };
    }
}

/// 扫描输入框里按回车 = 点「开始扫描」。
pub fn submit_scan(
    keys: Res<ButtonInput<KeyCode>>,
    focus: Res<InputFocus>,
    inputs: Query<&EditableText, With<ScanInput>>,
    worker: Res<Worker>,
    mut library: ResMut<Library>,
) {
    if !keys.just_pressed(KeyCode::Enter) {
        return;
    }
    let Some(focused) = focus.get() else {
        return;
    };
    let Ok(input) = inputs.get(focused) else {
        return;
    };
    let path = input.value().to_string().trim().to_string();
    if path.is_empty() {
        return;
    }
    library.state = LoadState::Loading;
    worker.invoke(
        "library.local.scan",
        json!({ "dirs": [path], "recursive": true }),
    );
}

/// 点进度条跳转：读命中区的相对光标位置换算成秒数。
///
/// 用「每帧读 `RelativeCursorPosition` + 鼠标刚按下」，而不是指针观察者：
/// 命中区是绝对定位的透明节点，指针事件的目标不一定落在它身上（实测点不中）。
pub fn seek_on_click(
    mouse: Res<ButtonInput<MouseButton>>,
    hits: Query<&RelativeCursorPosition, With<SeekHit>>,
    player: Res<Player>,
) {
    if !mouse.just_pressed(MouseButton::Left) {
        return;
    }
    let Ok(cursor) = hits.single() else {
        debug!("[seek] 没有命中区节点");
        return;
    };
    debug!(
        "[seek] over={} normalized={:?}",
        cursor.cursor_over, cursor.normalized
    );
    if !cursor.cursor_over {
        return;
    }
    let Some(normalized) = cursor.normalized else {
        return;
    };
    let (_, duration) = player.progress();
    if duration > 0.0 {
        /* normalized 是 -0.5..0.5（-0.5 左缘 / 0.5 右缘），换算成 0..1 再乘时长 */
        let fraction = f64::from(normalized.x.clamp(-0.5, 0.5)) + 0.5;
        let target = fraction * duration;
        debug!("[seek] target={target:.2}s duration={duration:.2}s");
        player.seek(target);
    } else {
        debug!("[seek] duration=0，忽略");
    }
}

/// 搜索提交：回车搜索、Esc 清空。
///
/// 只有焦点在搜索框里才响应回车（避免在别处按回车误触）；搜索走核心已有的
/// `library.local.list{query}`，**不新增命令**。
pub fn submit_search(
    keys: Res<ButtonInput<KeyCode>>,
    focus: Res<InputFocus>,
    mut inputs: Query<&mut EditableText, With<SearchInput>>,
    worker: Res<Worker>,
    mut library: ResMut<Library>,
    mut nav: ResMut<NavState>,
) {
    if keys.just_pressed(KeyCode::Escape) {
        /* 输入框里的字也要一起清：只清结果、留着一行旧关键词，下次回车又搜一遍，
           用户会以为 Esc 没生效。 */
        for mut input in &mut inputs {
            input.clear();
        }
        if library.data.query.is_some() {
            library.data.query = None;
            library.state = LoadState::Loading;
            worker.reload();
        }
        return;
    }

    if !keys.just_pressed(KeyCode::Enter) {
        return;
    }
    let Some(focused) = focus.get() else {
        return;
    };
    let Ok(editable) = inputs.get(focused) else {
        return;
    };

    let keyword = editable.value().to_string();
    let keyword = keyword.trim().to_string();
    if keyword.is_empty() {
        library.data.query = None;
        library.state = LoadState::Loading;
        worker.reload();
        return;
    }

    nav.0 = LOCAL_TAB;
    library.data.query = Some(keyword.clone());
    library.state = LoadState::Loading;
    worker.search(keyword);
}

/// 键盘：Ctrl+D 明暗，Ctrl+L 中英。按钮之外的第二条入口（与桌面端习惯一致）。
pub fn hotkeys(keys: Res<ButtonInput<KeyCode>>, mut ui: ResMut<UiTheme>, mut lang: ResMut<Lang>) {    let ctrl = keys.pressed(KeyCode::ControlLeft) || keys.pressed(KeyCode::ControlRight);
    if !ctrl {
        return;
    }
    if keys.just_pressed(KeyCode::KeyD) {
        ui.mode = ui.mode.toggled();
    }
    if keys.just_pressed(KeyCode::KeyL) {
        let next = lang.toggled();
        *lang = next;
    }
}

/* --------------------------------------------------------------- 辅助 */

fn target_lang_label(strings: &Strings, lang: Lang) -> String {
    let key = match lang {
        Lang::Zh => "language.en",
        Lang::En => "language.zh",
    };
    strings.t(lang, key)
}

fn target_mode_label(strings: &Strings, lang: Lang, mode: crate::theme::Mode) -> String {
    let key = match mode {
        crate::theme::Mode::Dark => "page.setting.themeLight",
        crate::theme::Mode::Light => "page.setting.themeDark",
    };
    strings.t(lang, key)
}

fn player_meta(strings: &Strings, lang: Lang, mode: crate::theme::Mode) -> String {
    format!(
        "Bevy · {} · {}",
        target_mode_label(strings, lang, mode),
        target_lang_label(strings, lang)
    )
}

fn chip<M: Component>(
    label: String,
    marker: M,
    font: &FontSource,
    size: f32,
    background: &'static str,
    foreground: &'static str,
) -> impl Bundle {
    (
        Button,
        Hovered::default(),
        Node {
            padding: UiRect {
                left: px(12.0),
                right: px(12.0),
                top: px(6.0),
                bottom: px(6.0),
            },
            border_radius: BorderRadius::all(px(10.0)),
            ..default()
        },
        RoleBg(background),
        Outline::new(px(0.0), px(2.0), TRANSPARENT),
        children![(
            Text::new(label),
            TextFont {
                font: font.clone(),
                font_size: FontSize::Px(size),
                ..default()
            },
            RoleFg(foreground),
            TextLayout::no_wrap(),
            marker,
        )],
    )
}

/// 设置页「本机核心」：`system.status` 的键值行。
///
/// 数据与文案都来自现成来源（核心命令 + `page.setting.diag*`），没有为截图新造一份。
pub fn rebuild_settings(
    mut commands: Commands,
    library: Res<Library>,
    lang: Res<Lang>,
    font: Res<UiFont>,
    strings: Res<Strings>,
    theme: Res<Theme>,
    panels: Query<(Entity, &PanelView)>,
) {
    if !library.is_changed() && !lang.is_changed() {
        return;
    }
    let Some(status) = library.data.status.clone() else {
        return;
    };

    let face = font.0.clone();
    let pad = theme.num_or("components.view.paddingX", 28.0);

    let db_value = if status.db_ready {
        strings.t(*lang, "page.setting.diagDbReady")
    } else {
        strings.t(*lang, "page.setting.diagDbFailed")
    };
    let credentials = if status.credentials_os {
        strings.t(*lang, "page.setting.diagCredentialsOs")
    } else {
        strings.t(*lang, "page.setting.diagCredentialsMemory")
    };

    let mut rows: Vec<(String, String)> = vec![
        (
            strings.t(*lang, "page.setting.diagVersion"),
            status.version.clone(),
        ),
        (
            strings.t(*lang, "page.setting.diagPlatform"),
            status.platform.clone(),
        ),
        (strings.t(*lang, "page.setting.diagDb"), db_value),
    ];
    if let Some(reason) = &status.db_error {
        rows.push((
            String::new(),
            strings.tf(
                *lang,
                "page.setting.diagDbErrorHint",
                &[("reason", reason.clone())],
            ),
        ));
    }
    rows.push((
        strings.t(*lang, "page.setting.diagCounts"),
        strings.tf(
            *lang,
            "page.setting.diagCountsValue",
            &[
                ("plugins", status.plugins.to_string()),
                ("favorites", status.favorites.to_string()),
                ("tracks", status.tracks.to_string()),
                ("downloads", status.downloads.to_string()),
            ],
        ),
    ));
    rows.push((
        strings.t(*lang, "page.setting.diagPaths"),
        status.data_dir.clone(),
    ));
    rows.push((strings.t(*lang, "page.setting.diagCredentials"), credentials));

    for panel in &panels {
        if panel.1 .0 != PanelKind::Settings {
            continue;
        }
        commands.entity(panel.0).despawn_children();
        commands.entity(panel.0).with_children(|list| {
            for (label, value) in &rows {
                spawn_kv_row(list, label, value, &face, pad);
            }
        });
    }
}

/// 插件列表：数量少，数据/语言变化时直接重建。
pub fn rebuild_plugins(
    mut commands: Commands,
    library: Res<Library>,
    lang: Res<Lang>,
    font: Res<UiFont>,
    strings: Res<Strings>,
    theme: Res<Theme>,
    panels: Query<(Entity, &PanelView), With<PluginListPanel>>,
) {
    if !library.is_changed() && !lang.is_changed() {
        return;
    }

    let face = font.0.clone();
    let pad = theme.num_or("components.view.paddingX", 28.0);
    let empty = strings.t(*lang, "page.plugin.empty");
    let plugins = library.data.plugins.clone();

    for (panel, _) in &panels {
        commands.entity(panel).despawn_children();
        commands.entity(panel).with_children(|list| {
            if plugins.is_empty() {
                list.spawn((
                    Node {
                        width: percent(100),
                        padding: UiRect {
                            left: px(pad),
                            right: px(pad),
                            top: px(24.0),
                            bottom: px(24.0),
                        },
                        ..default()
                    },
                    Text::new(empty.clone()),
                    TextFont {
                        font: face.clone(),
                        font_size: FontSize::Px(13.0),
                        ..default()
                    },
                    RoleFg("textTertiary"),
                ));
                return;
            }
            for plugin in &plugins {
                spawn_plugin_row(list, plugin, &face, pad, &strings, *lang);
            }
        });
    }
}

/// 下载任务面板：数量少，直接重建。
pub fn rebuild_downloads(
    mut commands: Commands,
    library: Res<Library>,
    lang: Res<Lang>,
    font: Res<UiFont>,
    strings: Res<Strings>,
    theme: Res<Theme>,
    panels: Query<(Entity, &PanelView), With<DownloadListPanel>>,
) {
    if !library.is_changed() && !lang.is_changed() {
        return;
    }

    let face = font.0.clone();
    let pad = theme.num_or("components.view.paddingX", 28.0);
    let empty = strings.t(*lang, "page.download.empty");
    let downloads = library.data.downloads.clone();

    for (panel, _) in &panels {
        commands.entity(panel).despawn_children();
        commands.entity(panel).with_children(|list| {
            if downloads.is_empty() {
                list.spawn((
                    Node {
                        width: percent(100),
                        padding: UiRect {
                            left: px(pad),
                            right: px(pad),
                            top: px(24.0),
                            bottom: px(24.0),
                        },
                        ..default()
                    },
                    Text::new(empty.clone()),
                    TextFont {
                        font: face.clone(),
                        font_size: FontSize::Px(13.0),
                        ..default()
                    },
                    RoleFg("textTertiary"),
                ));
                return;
            }
            for task in &downloads {
                spawn_download_row(list, task, &face, pad, &strings, *lang);
            }
        });
    }
}

fn spawn_download_row(
    parent: &mut ChildSpawnerCommands,
    task: &crate::core_bridge::DownloadRow,
    font: &FontSource,
    pad: f32,
    strings: &Strings,
    lang: Lang,
) {
    let status = match task.status.as_str() {
        "pending" => strings.t(lang, "page.download.status.pending"),
        "downloading" => strings.t(lang, "page.download.status.downloading"),
        "paused" => strings.t(lang, "page.download.status.paused"),
        "done" => strings.t(lang, "page.download.status.done"),
        "error" => strings.t(lang, "page.download.status.error"),
        other => other.to_string(),
    };
    parent
        .spawn((
            Node {
                width: percent(100),
                flex_direction: FlexDirection::Row,
                align_items: AlignItems::Center,
                padding: UiRect {
                    left: px(pad),
                    right: px(pad),
                    top: px(10.0),
                    bottom: px(10.0),
                },
                column_gap: px(12.0),
                border: UiRect {
                    left: px(0.0),
                    right: px(0.0),
                    top: px(0.0),
                    bottom: px(1.0),
                },
                ..default()
            },
            RoleBorder("divider"),
            BorderColor::all(TRANSPARENT),
        ))
        .with_children(|row| {
            row.spawn((
                Text::new(task.title.clone()),
                TextFont {
                    font: font.clone(),
                    font_size: FontSize::Px(13.5),
                    ..default()
                },
                RoleFg("textPrimary"),
                TextLayout::no_wrap(),
                Node {
                    flex_grow: 1.0,
                    ..default()
                },
            ));
            row.spawn((
                Text::new(status),
                TextFont {
                    font: font.clone(),
                    font_size: FontSize::Px(12.0),
                    ..default()
                },
                RoleFg("textSecondary"),
                TextLayout::no_wrap(),
            ));
            row.spawn((
                Text::new(task.size_text.clone()),
                TextFont {
                    font: font.clone(),
                    font_size: FontSize::Px(12.0),
                    ..default()
                },
                RoleFg("textTertiary"),
                TextLayout::no_wrap(),
            ));
        });
}

fn spawn_plugin_row(    parent: &mut ChildSpawnerCommands,
    plugin: &PluginRow,
    font: &FontSource,
    pad: f32,
    strings: &Strings,
    lang: Lang,
) {
    let state = if plugin.enabled {
        strings.t(lang, "common.enabled")
    } else {
        strings.t(lang, "common.disabled")
    };
    parent
        .spawn((
            Node {
                width: percent(100),
                flex_direction: FlexDirection::Row,
                align_items: AlignItems::Center,
                padding: UiRect {
                    left: px(pad),
                    right: px(pad),
                    top: px(10.0),
                    bottom: px(10.0),
                },
                column_gap: px(12.0),
                border: UiRect {
                    left: px(0.0),
                    right: px(0.0),
                    top: px(0.0),
                    bottom: px(1.0),
                },
                ..default()
            },
            RoleBorder("divider"),
            BorderColor::all(TRANSPARENT),
        ))
        .with_children(|row| {
            row.spawn((
                Text::new(plugin.name.clone()),
                TextFont {
                    font: font.clone(),
                    font_size: FontSize::Px(13.5),
                    ..default()
                },
                RoleFg("textPrimary"),
                TextLayout::no_wrap(),
                Node {
                    flex_grow: 1.0,
                    ..default()
                },
            ));
            row.spawn((
                Text::new(format!("v{}", plugin.version)),
                TextFont {
                    font: font.clone(),
                    font_size: FontSize::Px(12.0),
                    ..default()
                },
                RoleFg("textSecondary"),
                TextLayout::no_wrap(),
            ));
            row.spawn((
                chip(
                    state,
                    I18nText(if plugin.enabled {
                        "common.enabled"
                    } else {
                        "common.disabled"
                    }),
                    font,
                    12.0,
                    "surfaceAlt",
                    if plugin.enabled {
                        "textPrimary"
                    } else {
                        "textTertiary"
                    },
                ),
                PluginToggle {
                    id: plugin.id.clone(),
                    enabled: plugin.enabled,
                },
            ))
            .observe(
                |activate: On<Activate>,
                 toggles: Query<&PluginToggle>,
                 worker: Res<Worker>| {
                    let Ok(toggle) = toggles.get(activate.entity) else {
                        return;
                    };
                    worker.invoke(
                        "plugin.setEnabled",
                        json!({ "id": toggle.id, "enabled": !toggle.enabled }),
                    );
                },
            );
        });
}

fn spawn_kv_row(
    parent: &mut ChildSpawnerCommands,
    label: &str,
    value: &str,
    font: &FontSource,
    pad: f32,
) {
    parent
        .spawn(Node {
            width: percent(100),
            flex_direction: FlexDirection::Row,
            align_items: AlignItems::FlexStart,
            padding: UiRect {
                left: px(pad),
                right: px(pad),
                top: px(8.0),
                bottom: px(8.0),
            },
            column_gap: px(16.0),
            ..default()
        })
        .with_children(|row| {
            row.spawn((
                Text::new(label.to_string()),
                TextFont {
                    font: font.clone(),
                    font_size: FontSize::Px(12.5),
                    ..default()
                },
                RoleFg("textSecondary"),
                TextLayout::no_wrap(),
                Node {
                    width: px(150.0),
                    ..default()
                },
            ));
            row.spawn((
                Text::new(value.to_string()),
                TextFont {
                    font: font.clone(),
                    font_size: FontSize::Px(12.5),
                    ..default()
                },
                RoleFg("textPrimary"),
                Node {
                    flex_grow: 1.0,
                    ..default()
                },
            ));
        });
}

/// 背景视频路径：环境变量优先，否则用仓库自带的 `src/assets/bgc.mp4`（桌面切片）。
fn wallpaper_path() -> Option<std::path::PathBuf> {
    if let Ok(raw) = std::env::var("GENTLY_BEVY_WALLPAPER") {
        let trimmed = raw.trim();
        if !trimmed.is_empty() {
            return Some(std::path::PathBuf::from(trimmed));
        }
    }
    std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../src/assets/bgc.mp4")
        .canonicalize()
        .ok()
}

/// 空状态节点：加载中 / 无数据 / 搜索无结果时显示一行说明。
fn spawn_empty_state(
    parent: &mut ChildSpawnerCommands,
    source: TrackSource,
    font: &FontSource,
    pad: f32,
) {
    parent.spawn((
        ListEmpty(source),
        Node {
            width: percent(100),
            display: Display::None,
            padding: UiRect {
                left: px(pad),
                right: px(pad),
                top: px(24.0),
                bottom: px(24.0),
            },
            ..default()
        },
        Text::new(""),
        TextFont {
            font: font.clone(),
            font_size: FontSize::Px(13.0),
            ..default()
        },
        RoleFg("textTertiary"),
    ));
}

/// 行池里的一行：绝对定位，4 个单元格留给 [`sync_pools`] 直接改文本。
/// 滚动条：右侧细条 + 滑块（虚拟列表是手动偏移，滑块位置由 `sync_scrollbars` 算）。
fn spawn_scrollbar(parent: &mut ChildSpawnerCommands, source: TrackSource) {
    parent
        .spawn((
            Node {
                position_type: PositionType::Absolute,
                right: px(2.0),
                top: px(6.0),
                bottom: px(6.0),
                width: px(6.0),
                ..default()
            },
            BackgroundColor(TRANSPARENT),
        ))
        .with_children(|track| {
            track.spawn((
                Node {
                    position_type: PositionType::Absolute,
                    left: px(0.0),
                    top: px(0.0),
                    width: percent(100.0),
                    height: percent(40.0),
                    border_radius: BorderRadius::all(px(3.0)),
                    ..default()
                },
                RoleBg("scrollbarThumb"),
                ScrollThumbFor(source),
            ));
        });
}

/// 滑块位置与高度：内容不足一屏时隐藏。
pub fn sync_scrollbars(
    library: Res<Library>,
    lists: Query<(&VirtualList, &ComputedNode)>,
    mut thumbs: Query<(&ScrollThumbFor, &mut Node), Without<VirtualList>>,
) {
    for (thumb_source, mut thumb) in &mut thumbs {
        let Some((list, node)) = lists.iter().find(|(list, _)| list.source == thumb_source.0) else {
            continue;
        };
        let len = match thumb_source.0 {
            TrackSource::Local => library.data.local.len(),
            TrackSource::Recent => library.data.recent.len(),
            TrackSource::Favorites => library.data.favorites.len(),
        };
        let content = len as f32 * ROW_HEIGHT;
        let viewport = node.size.y;
        if viewport <= 1.0 || content <= viewport {
            thumb.display = Display::None;
            continue;
        }
        thumb.display = Display::Flex;

        let thumb_height = (viewport * viewport / content).max(24.0);
        let max_offset = content - viewport;
        let top = if max_offset > 0.0 {
            (list.offset / max_offset) * (viewport - thumb_height)
        } else {
            0.0
        };
        thumb.height = px(thumb_height);
        thumb.top = px(top.max(0.0));
    }
}

/// 翻页/翻行的目标偏移（纯函数：便于无窗口单测）。
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ScrollCommand {
    PageUp,
    PageDown,
    LineUp,
    LineDown,
    Home,
    End,
}

/// 给定当前偏移、视口高度、条目数，算出命令执行后的偏移（始终夹在 [0, max]）。
pub fn next_offset(current: f32, command: ScrollCommand, viewport: f32, len: usize) -> f32 {
    let content = len as f32 * ROW_HEIGHT;
    let max = (content - viewport).max(0.0);
    let page = viewport.max(ROW_HEIGHT) * 0.9;
    let target = match command {
        ScrollCommand::PageUp => current - page,
        ScrollCommand::PageDown => current + page,
        ScrollCommand::LineUp => current - ROW_HEIGHT,
        ScrollCommand::LineDown => current + ROW_HEIGHT,
        ScrollCommand::Home => 0.0,
        ScrollCommand::End => max,
    };
    target.clamp(0.0, max)
}

/// 键盘滚动：PgUp/PgDn 一屏、↑/↓ 一行、Home/End 到两端。输入框有焦点时不抢键。
pub fn keyboard_scroll(
    keys: Res<ButtonInput<KeyCode>>,
    nav: Res<NavState>,
    library: Res<Library>,
    focus: Res<InputFocus>,
    text_inputs: Query<(), With<EditableText>>,
    mut lists: Query<(&mut VirtualList, &ComputedNode)>,
) {
    if focus
        .get()
        .is_some_and(|entity| text_inputs.contains(entity))
    {
        return;
    }

    let command = [
        (KeyCode::PageDown, ScrollCommand::PageDown),
        (KeyCode::PageUp, ScrollCommand::PageUp),
        (KeyCode::ArrowDown, ScrollCommand::LineDown),
        (KeyCode::ArrowUp, ScrollCommand::LineUp),
        (KeyCode::Home, ScrollCommand::Home),
        (KeyCode::End, ScrollCommand::End),
    ]
    .into_iter()
    .find(|(key, _)| keys.just_pressed(*key))
    .map(|(_, command)| command);

    let Some(command) = command else {
        return;
    };
    let Some(kind) = PanelKind::from_tab(nav.0) else {
        return;
    };
    let source = match kind {
        PanelKind::Local => TrackSource::Local,
        PanelKind::Recent => TrackSource::Recent,
        PanelKind::Favorites => TrackSource::Favorites,
        _ => return,
    };
    let len = match source {
        TrackSource::Local => library.data.local.len(),
        TrackSource::Recent => library.data.recent.len(),
        TrackSource::Favorites => library.data.favorites.len(),
    };

    let Some((mut list, node)) = lists.iter_mut().find(|(list, _)| list.source == source) else {
        return;
    };
    list.offset = next_offset(list.offset, command, node.size.y, len);
}

#[cfg(test)]
mod scroll_tests {
    use super::{next_offset, ScrollCommand, ROW_HEIGHT};

    #[test]
    fn page_down_moves_about_one_viewport_and_clamps_at_end() {
        let viewport = 600.0;
        let len = 100; // 4600px 内容
        let max = 100.0 * ROW_HEIGHT - viewport;

        let after = next_offset(0.0, ScrollCommand::PageDown, viewport, len);
        assert!(after > 0.0 && after < max);

        let clamped = next_offset(max - 10.0, ScrollCommand::PageDown, viewport, len);
        assert!((clamped - max).abs() < 0.01, "应该夹在底部：{clamped} vs {max}");
    }

    #[test]
    fn line_up_and_home_clamp_at_top() {
        assert_eq!(next_offset(0.0, ScrollCommand::LineUp, 600.0, 100), 0.0);
        assert_eq!(next_offset(300.0, ScrollCommand::Home, 600.0, 100), 0.0);
    }

    #[test]
    fn end_goes_to_bottom_and_short_lists_stay_at_zero() {
        let max = 100.0 * ROW_HEIGHT - 600.0;
        assert!((next_offset(0.0, ScrollCommand::End, 600.0, 100) - max).abs() < 0.01);
        // 只有 3 首：内容不到一屏，任何命令都停在 0
        assert_eq!(next_offset(0.0, ScrollCommand::End, 600.0, 3), 0.0);
        assert_eq!(next_offset(0.0, ScrollCommand::PageDown, 600.0, 3), 0.0);
    }
}
fn spawn_pool_row(
    parent: &mut ChildSpawnerCommands,
    slot: usize,
    font: &FontSource,
    local_actions: bool,
) {
    let mut cells = [Entity::PLACEHOLDER; 6];
    let mut heart_text = Entity::PLACEHOLDER;
    let mut row = parent.spawn((
        Button,
        Hovered::default(),
        ListRow,
        Node {
            position_type: PositionType::Absolute,
            left: px(0.0),
            right: px(0.0),
            top: px(slot as f32 * ROW_HEIGHT),
            height: px(ROW_HEIGHT),
            flex_direction: FlexDirection::Row,
            align_items: AlignItems::Center,
            padding: UiRect {
                left: px(28.0),
                right: px(28.0),
                top: px(0.0),
                bottom: px(0.0),
            },
            column_gap: px(16.0),
            border: UiRect {
                left: px(0.0),
                right: px(0.0),
                top: px(0.0),
                bottom: px(1.0),
            },
            ..default()
        },
        BackgroundColor(TRANSPARENT),
        RoleBorder("divider"),
        BorderColor::all(TRANSPARENT),
    ));

    row.with_children(|line| {
        cells[0] = line
            .spawn((
                Text::new(""),
                TextFont {
                    font: font.clone(),
                    font_size: FontSize::Px(12.0),
                    ..default()
                },
                RoleFg("textTertiary"),
                TextLayout::no_wrap(),
            ))
            .id();
        cells[1] = line
            .spawn((
                Text::new(""),
                TextFont {
                    font: font.clone(),
                    font_size: FontSize::Px(13.5),
                    ..default()
                },
                RoleFg("textPrimary"),
                TextLayout::no_wrap(),
                Node {
                    flex_grow: 1.0,
                    flex_shrink: 1.0,
                    min_width: px(0.0),
                    ..default()
                },
            ))
            .id();
        cells[2] = line
            .spawn((
                Text::new(""),
                TextFont {
                    font: font.clone(),
                    font_size: FontSize::Px(12.5),
                    ..default()
                },
                RoleFg("textSecondary"),
                TextLayout::no_wrap(),
                Node {
                    width: px(180.0),
                    ..default()
                },
            ))
            .id();
        cells[3] = line
            .spawn((
                Text::new(""),
                TextFont {
                    font: font.clone(),
                    font_size: FontSize::Px(12.0),
                    ..default()
                },
                RoleFg("textTertiary"),
                TextLayout::no_wrap(),
                Node {
                    width: px(52.0),
                    ..default()
                },
            ))
            .id();

        /* 行内收藏：只有本地音乐页显示（其它列表里可能是插件曲目，ref 语义不同） */
        cells[4] = line
            .spawn((
                Button,
                Hovered::default(),
                Node {
                    display: if local_actions {
                        Display::Flex
                    } else {
                        Display::None
                    },
                    width: px(24.0),
                    height: px(24.0),
                    flex_shrink: 0.0,
                    align_items: AlignItems::Center,
                    justify_content: JustifyContent::Center,
                    border_radius: BorderRadius::all(px(6.0)),
                    ..default()
                },
            ))
            .with_children(|heart| {
                heart_text = heart
                    .spawn((
                        Text::new("♡"),
                        TextFont {
                            font: font.clone(),
                            font_size: FontSize::Px(14.0),
                            ..default()
                        },
                        RoleFg("textTertiary"),
                        TextLayout::no_wrap(),
                    ))
                    .id();
            })
            .observe(
                |activate: On<Activate>,
                 parents: Query<&ChildOf>,
                 rows: Query<&PoolRow>,
                 lists: Query<&VirtualList>,
                 library: Res<Library>,
                 worker: Res<Worker>| {
                    let Ok(cell_parent) = parents.get(activate.entity) else {
                        return;
                    };
                    let row_entity = cell_parent.parent();
                    let Ok(row) = rows.get(row_entity) else {
                        return;
                    };
                    let Ok(row_parent) = parents.get(row_entity) else {
                        return;
                    };
                    let Ok(list) = lists.get(row_parent.parent()) else {
                        return;
                    };
                    if list.source != TrackSource::Local {
                        return;
                    }
                    let index = list.start + row.slot;
                    let Some(track) = library.data.local.get(index) else {
                        return;
                    };
                    let favorited = library
                        .data
                        .favorites
                        .iter()
                        .any(|item| item.id == track.id);
                    worker.invoke(
                        "library.favorites.set",
                        json!({
                            "ref": { "id": track.id, "source": "local" },
                            "favorite": !favorited,
                            "track": {
                                "id": track.id,
                                "source": "local",
                                "title": track.title,
                                "artist": track.artist,
                                "album": track.album,
                                "duration": track.duration,
                            },
                        }),
                    );
                },
            )
            .id();

        /* 行内移除：只有本地音乐页显示（其它列表里可能是插件曲目，删不了） */
        cells[5] = line
            .spawn((
                Button,
                Hovered::default(),
                Node {
                    display: if local_actions {
                        Display::Flex
                    } else {
                        Display::None
                    },
                    width: px(24.0),
                    height: px(24.0),
                    flex_shrink: 0.0,
                    align_items: AlignItems::Center,
                    justify_content: JustifyContent::Center,
                    border_radius: BorderRadius::all(px(6.0)),
                    ..default()
                },
                children![(
                    Text::new("×"),
                    TextFont {
                        font: font.clone(),
                        font_size: FontSize::Px(15.0),
                        ..default()
                    },
                    RoleFg("textTertiary"),
                    TextLayout::no_wrap(),
                )],
            ))
            .observe(
                |activate: On<Activate>,
                 parents: Query<&ChildOf>,
                 rows: Query<&PoolRow>,
                 lists: Query<&VirtualList>,
                 library: Res<Library>,
                 mut dialog: ResMut<ConfirmDialog>| {
                    let Ok(cell_parent) = parents.get(activate.entity) else {
                        return;
                    };
                    let row_entity = cell_parent.parent();
                    let Ok(row) = rows.get(row_entity) else {
                        return;
                    };
                    let Ok(row_parent) = parents.get(row_entity) else {
                        return;
                    };
                    let Ok(list) = lists.get(row_parent.parent()) else {
                        return;
                    };
                    if list.source != TrackSource::Local {
                        return;
                    }
                    let index = list.start + row.slot;
                    let Some(track) = library.data.local.get(index) else {
                        return;
                    };
                    dialog.kind = Some(ConfirmKind::RemoveTrack {
                        id: track.id.clone(),
                        name: track.title.clone(),
                    });
                    dialog.open = true;
                },
            )
            .id();
    });

    row.insert(PoolRow {
        slot,
        cells,
        heart_text,
    }).observe(
        |activate: On<Activate>,
         rows: Query<(&PoolRow, &ChildOf)>,
         lists: Query<&VirtualList>,
         library: Res<Library>,
         player: Res<Player>| {
            let Ok((pool, parent)) = rows.get(activate.entity) else {
                return;
            };
            let Ok(list) = lists.get(parent.parent()) else {
                return;
            };
            let tracks = match list.source {
                TrackSource::Local => &library.data.local,
                TrackSource::Recent => &library.data.recent,
                TrackSource::Favorites => &library.data.favorites,
            };
            let index = list.start + pool.slot;
            let Some(clicked) = tracks.get(index) else {
                return;
            };
            if clicked.path.is_empty() {
                /* 插件曲目要走 `playback.resolve` 才能拿到可播地址，还没接 */
                info!("该曲目没有本地路径（插件曲目播放属于 R4 余项）");
                return;
            }

            /* 整张可见列表进队列：上一首/下一首与自动续播都靠它 */
            let queue: Vec<QueueItem> = tracks
                .iter()
                .filter(|track| !track.path.is_empty())
                .map(|track| QueueItem {
                    path: std::path::PathBuf::from(&track.path),
                    title: track.title.clone(),
                    artist: track.artist.clone(),
                })
                .collect();
            let start = tracks
                .iter()
                .take(index)
                .filter(|track| !track.path.is_empty())
                .count();
            player.play_queue(queue, start);
        },
    );
}

/// 面板滚动：与 Bevy 官方 `system_fonts` 示例同一套处理（行高按 Line/Pixel 归一）。
fn scroll_panel(on_scroll: On<PointerScroll>, mut panels: Query<(&mut ScrollPosition, &ComputedNode)>) {
    let Ok((mut position, node)) = panels.get_mut(on_scroll.entity) else {
        return;
    };
    let delta = match on_scroll.unit {
        MouseScrollUnit::Line => on_scroll.y * 20.0,
        MouseScrollUnit::Pixel => on_scroll.y,
    };
    let range = (node.content_size.y - node.size.y).max(0.0) * node.inverse_scale_factor;
    position.y = (position.y - delta).clamp(0.0, range);
}



























