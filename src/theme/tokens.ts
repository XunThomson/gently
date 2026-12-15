import rawTheme from '../config/theme/theme.config.json';
import type {ColorScheme, CssVarMap, ThemeConfig} from './types';

/** 主题配置（唯一数据源） */
export const themeConfig = rawTheme as ThemeConfig;

const px = (v: number | string): string => (typeof v === 'number' ? `${v}px` : v);

/**
 * 解析形如 `{text.primary}` / `{brand.soft}` 的语义引用。
 * 同时支持数字（返回 px 字符串）。
 */
export function resolveTokenRef(
    value: number | string,
    scheme: ColorScheme,
    config: ThemeConfig = themeConfig,
): string {
    if (typeof value === 'number') return `${value}px`;

    const matched = /^\{(.+)\}$/.exec(value);
    if (!matched) return value;

    const s = config.scheme[scheme];
    const p = config.palette;

    const table: Record<string, string> = {
        'text.primary': s.textPrimary,
        'text.secondary': s.textSecondary,
        'text.tertiary': s.textTertiary,
        'text.inverse': s.textInverse,
        'bg.app': s.app,
        'bg.surface': s.surface,
        'bg.surface-alt': s.surfaceAlt,
        'bg.subtle': s.subtle,
        'bg.elevated': s.elevated,
        'bg.hover': s.hover,
        'bg.active': s.active,
        'border.subtle': s.borderSubtle,
        'border.default': s.borderDefault,
        'border.strong': s.borderStrong,
        'divider': s.divider,
        'scrim': s.videoScrim,
        'brand': p.brand,
        'brand.hover': p.brandHover,
        'brand.soft': p.brandSoft,
        'brand.contrast': p.brandContrast,
        'status.success': p.success,
        'status.warning': p.warning,
        'status.danger': p.danger,
    };

    const hit = table[matched[1]];
    if (hit === undefined) {
        console.warn(`[theme] 未定义的语义引用：${value}`);
        return value;
    }
    return hit;
}

/** 把主题配置拍平成 CSS 变量表。纯函数，便于测试与快照。 */
export function buildCssVars(config: ThemeConfig, scheme: ColorScheme): CssVarMap {
    const t = (v: number | string) => resolveTokenRef(v, scheme, config);
    const s = config.scheme[scheme];
    const c = config.components;

    const vars: CssVarMap = {
        /* ---------- 配色（当前 scheme） ---------- */
        '--bg-app': s.app,
        '--bg-surface': s.surface,
        '--bg-surface-alt': s.surfaceAlt,
        '--bg-subtle': s.subtle,
        '--bg-elevated': s.elevated,
        '--bg-surface-translucent': s.surfaceTranslucent,
        '--bg-hover': s.hover,
        '--bg-active': s.active,
        '--text-primary': s.textPrimary,
        '--text-secondary': s.textSecondary,
        '--text-tertiary': s.textTertiary,
        '--text-inverse': s.textInverse,
        '--border-subtle': s.borderSubtle,
        '--border-default': s.borderDefault,
        '--border-strong': s.borderStrong,
        '--divider': s.divider,
        '--scrollbar-thumb': s.scrollbarThumb,
        /* 用户可调的「夜间柔光」覆盖色（不透明度在 App 里按偏好设置） */
        '--screen-dim-color': s.dimColor,
        /* 浮层遮罩（抽屉 / 面板压住内容时用）：与背景视频遮罩同源，跟随明暗方案 */
        '--overlay-scrim': s.videoScrim,
        /* 模态浮层遮罩：对话框 / 手机底部操作面板 —— 明暗两种方案都**压暗**，
           不能用 `--overlay-scrim`（浅色方案下它是「提亮」的，面板会像浮在半空） */
        '--modal-scrim': s.modalScrim,

        /* ---------- 品牌与状态色 ---------- */
        '--brand': config.palette.brand,
        '--brand-hover': config.palette.brandHover,
        '--brand-soft': config.palette.brandSoft,
        '--brand-contrast': config.palette.brandContrast,
        '--success': config.palette.success,
        '--warning': config.palette.warning,
        '--danger': config.palette.danger,

        /* ---------- 字体 ---------- */
        '--font-sans': config.typography.fontFamilySans,
        '--font-mono': config.typography.fontFamilyMono,
        '--font-size-xs': config.typography.fontSizeXs,
        '--font-size-sm': config.typography.fontSizeSm,
        '--font-size-base': config.typography.fontSizeBase,
        '--font-size-lg': config.typography.fontSizeLg,
        '--font-size-xl': config.typography.fontSizeXl,
        '--font-size-2xl': config.typography.fontSize2xl,
        '--font-size-3xl': config.typography.fontSize3xl,
        '--font-size-4xl': config.typography.fontSize4xl,
        '--line-height-tight': String(config.typography.lineHeightTight),
        '--line-height-normal': String(config.typography.lineHeightNormal),
        '--line-height-relaxed': String(config.typography.lineHeightRelaxed),
        '--font-weight-normal': String(config.typography.weightNormal),
        '--font-weight-medium': String(config.typography.weightMedium),
        '--font-weight-semibold': String(config.typography.weightSemibold),
        '--font-weight-bold': String(config.typography.weightBold),

        /* ---------- 圆角 ---------- */
        '--radius-none': config.radius.none,
        '--radius-sm': config.radius.sm,
        '--radius-md': config.radius.md,
        '--radius-lg': config.radius.lg,
        '--radius-xl': config.radius.xl,
        '--radius-2xl': config.radius['2xl'],
        '--radius-full': config.radius.full,

        /* ---------- 间距 ---------- */
        ...Object.fromEntries(
            Object.entries(config.spacing).map(([step, value]) => [`--space-${step}`, value]),
        ),

        /* ---------- 阴影 ---------- */
        '--shadow-xs': config.shadow.xs,
        '--shadow-sm': config.shadow.sm,
        '--shadow-md': config.shadow.md,
        '--shadow-lg': config.shadow.lg,
        '--shadow-xl': config.shadow.xl,
        '--shadow-panel': config.shadow.panel,

        /* ---------- 动效 ---------- */
        '--motion-fast': config.motion.fast,
        '--motion-base': config.motion.base,
        '--motion-slow': config.motion.slow,
        '--ease': config.motion.easing,

        /* ---------- 层级 ---------- */
        '--z-dropdown': String(config.zIndex.dropdown),
        '--z-overlay': String(config.zIndex.overlay),
        '--z-modal': String(config.zIndex.modal),
        '--z-toast': String(config.zIndex.toast),

        /* ---------- 组件：标题栏 ---------- */
        '--title-bar-height': px(c.titleBar.height),
        '--title-bar-padding-x': px(c.titleBar.paddingX),
        '--logo-font-size': px(c.titleBar.logoFontSize),
        '--logo-font-weight': String(c.titleBar.logoFontWeight),
        '--logo-color': t(c.titleBar.logoColor),

        /* ---------- 组件：搜索框 ---------- */
        '--search-box-height': px(c.searchBox.height),
        '--search-box-max-width': px(c.searchBox.maxWidth),
        '--search-box-min-width': px(c.searchBox.minWidth),
        '--search-box-radius': c.searchBox.radius,
        '--search-box-font-size': px(c.searchBox.fontSize),
        '--search-box-placeholder': t(c.searchBox.placeholderColor),
        '--search-box-icon-size': px(c.searchBox.iconSize),
        '--search-box-icon-color': t(c.searchBox.iconColor),
        '--search-box-submit-color': t(c.searchBox.submitTextColor),
        '--search-box-panel-max-height': px(c.searchBox.panelMaxHeight),

        /* ---------- 组件：工具栏 ---------- */
        '--toolbar-button-size': px(c.toolbar.buttonSize),
        '--toolbar-icon-size': px(c.toolbar.iconSize),
        '--toolbar-gap': px(c.toolbar.gap),
        '--toolbar-padding-x': px(c.toolbar.paddingX),
        '--toolbar-padding-y': px(c.toolbar.paddingY),
        '--toolbar-radius': c.toolbar.radius,
        '--toolbar-icon-color': t(c.toolbar.iconColor),
        '--toolbar-hover-color': t(c.toolbar.hoverColor),
        '--toolbar-hover-bg': t(c.toolbar.hoverBg),
        '--toolbar-divider-color': t(c.toolbar.dividerColor),

        /* ---------- 组件：IDE 工作台（Pet Studio 开发窗口，固定深色） ---------- */
        '--ide-chrome-bg': c.ide.chromeBg,
        '--ide-sidebar-bg': c.ide.sidebarBg,
        '--ide-editor-bg': c.ide.editorBg,
        '--ide-panel-bg': c.ide.panelBg,
        '--ide-border-color': c.ide.borderColor,
        '--ide-text-color': c.ide.textColor,
        '--ide-muted-color': c.ide.mutedColor,
        '--ide-hover-bg': c.ide.hoverBg,
        '--ide-active-bg': c.ide.activeBg,
        '--ide-active-text-color': c.ide.activeTextColor,
        '--ide-accent-color': c.ide.accentColor,
        '--ide-panel-shadow': c.ide.panelShadow,
        '--ide-menu-bar-height': px(c.ide.menuBarHeight),
        '--ide-menu-button-padding-x': px(c.ide.menuButtonPaddingX),
        '--ide-menu-font-size': px(c.ide.menuFontSize),
        '--ide-menu-item-height': px(c.ide.menuItemHeight),
        '--ide-menu-item-padding-x': px(c.ide.menuItemPaddingX),
        '--ide-menu-icon-width': px(c.ide.menuIconWidth),
        '--ide-menu-shortcut-font-size': px(c.ide.menuShortcutFontSize),
        '--ide-menu-panel-width': px(c.ide.menuPanelWidth),
        '--ide-menu-panel-padding-y': px(c.ide.menuPanelPaddingY),
        '--ide-activity-bar-width': px(c.ide.activityBarWidth),
        '--ide-activity-button-size': px(c.ide.activityButtonSize),
        '--ide-activity-icon-size': px(c.ide.activityIconSize),
        '--ide-sidebar-width': px(c.ide.sidebarWidth),
        '--ide-sidebar-min-width': px(c.ide.sidebarMinWidth),
        '--ide-section-header-height': px(c.ide.sectionHeaderHeight),
        '--ide-section-header-font-size': px(c.ide.sectionHeaderFontSize),
        '--ide-tree-row-height': px(c.ide.treeRowHeight),
        '--ide-tree-indent': px(c.ide.treeIndent),
        '--ide-tree-font-size': px(c.ide.treeFontSize),
        '--ide-tree-icon-size': px(c.ide.treeIconSize),

        /* ---------- 组件：侧边栏 ---------- */
        '--sidebar-padding': px(c.sidebar.padding),
        '--sidebar-item-height': px(c.sidebar.itemHeight),
        '--sidebar-item-gap': px(c.sidebar.itemGap),
        '--sidebar-item-padding-x': px(c.sidebar.itemPaddingX),
        '--sidebar-item-radius': c.sidebar.itemRadius,
        '--sidebar-font-size': px(c.sidebar.fontSize),
        '--sidebar-icon-size': px(c.sidebar.iconSize),
        '--sidebar-text-color': t(c.sidebar.textColor),
        '--sidebar-hover-text-color': t(c.sidebar.hoverTextColor),
        '--sidebar-hover-bg': t(c.sidebar.hoverBg),
        '--sidebar-active-text-color': t(c.sidebar.activeTextColor),
        '--sidebar-active-bg': t(c.sidebar.activeBg),
        '--sidebar-section-title-size': px(c.sidebar.sectionTitleFontSize),
        '--sidebar-section-title-color': t(c.sidebar.sectionTitleColor),
        '--sidebar-active-weight': String(c.sidebar.activeWeight),
        '--sidebar-group-gap': px(c.sidebar.groupGap),
        '--sidebar-count-font-size': px(c.sidebar.countFontSize),
        '--sidebar-indicator-width': px(c.sidebar.indicatorWidth),
        '--sidebar-indicator-height': px(c.sidebar.indicatorHeight),
        '--sidebar-row-action-size': px(c.sidebar.rowActionSize),
        '--sidebar-empty-font-size': px(c.sidebar.emptyFontSize),

        /* ---------- 组件：播放条 ---------- */
        '--player-bar-height': px(c.playerBar.height),
        '--player-bar-padding-x': px(c.playerBar.paddingX),
        '--player-cover-size': px(c.playerBar.coverSize),
        '--player-cover-radius': c.playerBar.coverRadius,
        '--player-control-size': px(c.playerBar.controlSize),
        '--player-title-font-size': px(c.playerBar.titleFontSize),
        '--player-meta-font-size': px(c.playerBar.metaFontSize),
        '--player-chip-font-size': px(c.playerBar.chipFontSize),
        '--player-icon-button-size': px(c.playerBar.iconButtonSize),
        '--player-volume-width': px(c.playerBar.volumeWidth),
        '--player-progress-height': px(c.playerBar.progressHeight),
        '--player-progress-hover-height': px(c.playerBar.progressHoverHeight),
        '--player-progress-thumb-size': px(c.playerBar.progressThumbSize),
        '--player-progress-track': t(c.playerBar.progressTrackColor),
        '--player-progress-fill': t(c.playerBar.progressFillColor),
        '--player-progress-glow': t(c.playerBar.progressGlowColor),

        /* ---------- 组件：设置页 ---------- */
        '--setting-nav-width': px(c.setting.navWidth),
        '--setting-label-width': px(c.setting.labelWidth),
        '--setting-section-padding': px(c.setting.sectionPadding),
        '--setting-section-gap': px(c.setting.sectionGap),
        '--setting-row-gap': px(c.setting.rowGap),
        '--setting-content-max-width': px(c.setting.maxContentWidth),

        /* ---------- 组件：播放条抽屉 ---------- */
        '--panel-width': px(c.panel.width),
        '--panel-max-height': px(c.panel.maxHeight),
        '--panel-padding': px(c.panel.padding),
        '--panel-radius': c.panel.radius,
        '--panel-item-padding-x': px(c.panel.itemPaddingX),
        '--panel-item-padding-y': px(c.panel.itemPaddingY),
        '--panel-item-radius': c.panel.itemRadius,
        '--panel-index-width': px(c.panel.indexWidth),
        '--panel-chip-padding-x': px(c.panel.chipPaddingX),
        '--panel-chip-padding-y': px(c.panel.chipPaddingY),

        /* ---------- 组件：按钮 ---------- */
        '--button-radius': c.button.radius,
        '--button-icon-gap': px(c.button.iconGap),
        '--button-height-sm': px(c.button.heightSm),
        '--button-height-md': px(c.button.heightMd),
        '--button-padding-x-sm': px(c.button.paddingXSm),
        '--button-padding-x-md': px(c.button.paddingXMd),
        '--button-font-size-sm': px(c.button.fontSizeSm),
        '--button-font-size-md': px(c.button.fontSizeMd),

        /* ---------- 组件：目录选择器 ---------- */
        '--directory-picker-dialog-width': px(c.directoryPicker.dialogWidth),
        '--directory-picker-dialog-height': px(c.directoryPicker.dialogHeight),
        '--directory-picker-rail-width': px(c.directoryPicker.railWidth),
        '--directory-picker-entry-grid-min-width': px(c.directoryPicker.entryGridMinWidth),
        '--directory-picker-crumb-max-width': px(c.directoryPicker.crumbMaxWidth),
        '--directory-picker-mobile-crumb-max-width': px(c.directoryPicker.mobileCrumbMaxWidth),
        '--directory-picker-mobile-rail-label-max-width': px(c.directoryPicker.mobileRailLabelMaxWidth),

        /* ---------- 组件：歌词 ---------- */
        '--lyrics-font-size': px(c.lyrics.fontSize),
        '--lyrics-line-gap': px(c.lyrics.lineGap),
        '--lyrics-padding-x': px(c.lyrics.paddingX),
        '--lyrics-padding-y': px(c.lyrics.paddingY),
        '--lyrics-inactive-color': t(c.lyrics.inactiveColor),
        '--lyrics-hover-color': t(c.lyrics.hoverColor),
        '--lyrics-active-color': t(c.lyrics.activeColor),
        '--lyrics-active-weight': String(c.lyrics.activeWeight),
        '--lyrics-inactive-opacity': String(c.lyrics.inactiveOpacity),
        '--lyrics-line-padding-x': px(c.lyrics.linePaddingX),
        '--lyrics-line-padding-y': px(c.lyrics.linePaddingY),
        '--lyrics-translation-font-size': px(c.lyrics.translationFontSize),
        '--lyrics-translation-gap': px(c.lyrics.translationGap),

        /* ---------- 组件：桌面歌词窗口 ---------- */
        '--desktop-lyrics-line-font-size': px(c.desktopLyrics.lineFontSize),
        '--desktop-lyrics-translation-font-size': px(c.desktopLyrics.translationFontSize),
        '--desktop-lyrics-next-font-size': px(c.desktopLyrics.nextFontSize),
        '--desktop-lyrics-hint-font-size': px(c.desktopLyrics.hintFontSize),
        '--desktop-lyrics-meta-font-size': px(c.desktopLyrics.metaFontSize),
        '--desktop-lyrics-inactive-opacity': String(c.desktopLyrics.inactiveOpacity),
        '--desktop-lyrics-controls-opacity': String(c.desktopLyrics.controlsOpacity),
        '--desktop-lyrics-control-min-width': px(c.desktopLyrics.controlMinWidth),
        '--desktop-lyrics-control-height': px(c.desktopLyrics.controlHeight),
        '--desktop-lyrics-next-max-width': c.desktopLyrics.nextMaxWidth,
        '--desktop-lyrics-source-max-width': c.desktopLyrics.sourceMaxWidth,

        /* ---------- 组件：迷你播放器 ---------- */
        '--mini-player-padding': px(c.miniPlayer.padding),
        '--mini-player-header-height': px(c.miniPlayer.headerHeight),
        '--mini-player-cover-size': px(c.miniPlayer.coverSize),
        '--mini-player-cover-radius': c.miniPlayer.coverRadius,
        '--mini-player-title-font-size': px(c.miniPlayer.titleFontSize),
        '--mini-player-artist-font-size': px(c.miniPlayer.artistFontSize),
        '--mini-player-lyrics-font-size': px(c.miniPlayer.lyricsFontSize),
        '--mini-player-lyrics-line-gap': px(c.miniPlayer.lyricsLineGap),
        '--mini-player-lyrics-padding-y': px(c.miniPlayer.lyricsPaddingY),
        '--mini-player-lyrics-slot-height': px(c.miniPlayer.lyricsSlotHeight),
        '--mini-player-control-size': px(c.miniPlayer.controlSize),
        '--mini-player-icon-button-size': px(c.miniPlayer.iconButtonSize),
        '--mini-player-window-button-size': px(c.miniPlayer.windowButtonSize),
        '--mini-player-backdrop-opacity': String(c.miniPlayer.backdropOpacity),
        '--mini-player-backdrop-blur': px(c.miniPlayer.backdropBlur),

        /* ---------- 组件：手机外壳（底部 tab / 常驻播放条 / 更多抽屉） ---------- */
        '--mobile-header-height': px(c.mobile.headerHeight),
        '--mobile-tab-bar-height': px(c.mobile.tabBarHeight),
        '--mobile-player-bar-height': px(c.mobile.playerBarHeight),
        '--mobile-cover-size': px(c.mobile.coverSize),
        '--mobile-cover-radius': c.mobile.coverRadius,
        '--mobile-title-font-size': px(c.mobile.titleFontSize),
        '--mobile-meta-font-size': px(c.mobile.metaFontSize),
        '--mobile-control-size': px(c.mobile.controlSize),
        '--mobile-icon-button-size': px(c.mobile.iconButtonSize),
        '--mobile-tab-icon-size': px(c.mobile.tabIconSize),
        '--mobile-padding-x': px(c.mobile.paddingX),
        '--mobile-sheet-item-height': px(c.mobile.sheetItemHeight),
        '--mobile-drawer-width': px(c.mobile.drawerWidth),
        /* 两行式列表（P1-5）：封面 / 行内边距 / 右侧从属列宽 / ⋯ 触控尺寸 */
        '--mobile-list-cover-size': px(c.mobile.listCoverSize),
        '--mobile-list-padding-y': px(c.mobile.listPaddingY),
        '--mobile-list-trailing-width': px(c.mobile.listTrailingWidth),
        '--mobile-row-action-size': px(c.mobile.rowActionSize),
        /* 触屏进度条：细线也要按得住（polished-ui touch-interactions 的「命中区可以比视觉大」） */
        '--mobile-progress-hit-height': px(c.mobile.progressHitHeight),
        /* 行操作底部面板 */
        '--mobile-sheet-padding': px(c.mobile.sheetPadding),
        '--mobile-sheet-max-height': c.mobile.sheetMaxHeight,
        '--mobile-sheet-grabber-width': px(c.mobile.sheetGrabberWidth),
        '--mobile-sheet-grabber-height': px(c.mobile.sheetGrabberHeight),

        /* ---------- 组件：菜单 / 抽屉列表 ---------- */
        '--menu-width': px(c.menu.width),
        '--menu-max-height': px(c.menu.maxHeight),
        '--menu-padding': px(c.menu.padding),
        '--menu-radius': c.menu.radius,
        '--menu-item-padding-x': px(c.menu.itemPaddingX),
        '--menu-item-padding-y': px(c.menu.itemPaddingY),
        '--menu-item-radius': c.menu.itemRadius,
        '--menu-font-size': px(c.menu.fontSize),

        /* ---------- 组件：音源筛选 ---------- */
        '--source-filter-height': px(c.sourceFilter.height),
        '--source-filter-gap': px(c.sourceFilter.gap),
        '--source-filter-tab-padding-x': px(c.sourceFilter.tabPaddingX),
        '--source-filter-font-size': px(c.sourceFilter.fontSize),
        '--source-filter-drawer-width': px(c.sourceFilter.drawerWidth),

        /* ---------- 组件：空态 ---------- */
        '--empty-padding-x': px(c.emptyState.paddingX),
        '--empty-padding-y': px(c.emptyState.paddingY),
        '--empty-icon-gap': px(c.emptyState.iconGap),
        '--empty-icon-color': t(c.emptyState.iconColor),
        '--empty-title-font-size': px(c.emptyState.titleFontSize),
        '--empty-hint-font-size': px(c.emptyState.hintFontSize),

        /* ---------- 组件：下划线单选组 ---------- */
        '--radio-gap': px(c.radioGroup.gap),
        '--radio-font-size': px(c.radioGroup.fontSize),
        '--radio-underline-height': px(c.radioGroup.underlineHeight),
        '--radio-underline-offset': px(c.radioGroup.underlineOffset),
        '--radio-underline-short-width': c.radioGroup.underlineShortWidth,
        '--radio-color': t(c.radioGroup.color),
        '--radio-hover-color': t(c.radioGroup.hoverColor),
        '--radio-active-color': t(c.radioGroup.activeColor),

        /* ---------- 组件：今日推荐卡 ---------- */
        '--hero-padding-x': px(c.hero.paddingX),
        '--hero-padding-y': px(c.hero.paddingY),
        '--hero-cover-size': px(c.hero.coverSize),
        '--hero-cover-radius': c.hero.coverRadius,
        '--hero-disc-size': px(c.hero.discSize),
        '--hero-disc-dot-size': px(c.hero.discDotSize),
        '--hero-title-font-size': px(c.hero.titleFontSize),
        '--hero-tag-font-size': px(c.hero.tagFontSize),
        '--hero-glow-color': t(c.hero.glowColor),

        /* ---------- 组件：日期选择器 ---------- */
        '--datepicker-cell-size': px(c.datePicker.cellSize),
        '--datepicker-panel-padding': px(c.datePicker.panelPadding),
        '--datepicker-chip-height': px(c.datePicker.chipHeight),
        '--datepicker-chip-padding-x': px(c.datePicker.chipPaddingX),

        /* ---------- 组件：动态背景 ---------- */
        '--bg-video-opacity': String(c.background.opacity),
        '--bg-video-blur': px(c.background.blurPx),
        '--bg-video-scrim': t(c.background.scrim),
        '--bg-surface-blur': px(c.background.surfaceBlurPx),
        '--bg-content-opacity': `${Math.round(c.background.contentOpacity * 100)}%`,

        /* ---------- 组件：页面容器 ---------- */
        '--view-title-size': px(c.view.titleFontSize),
        '--view-title-weight': String(c.view.titleFontWeight),
        '--view-title-spacing': c.view.titleSpacing,
        '--view-subtitle-size': px(c.view.subtitleFontSize),
        '--view-header-gap': px(c.view.headerGap),
        '--view-padding-x': px(c.view.paddingX),
        '--view-padding-y': px(c.view.paddingY),
        '--view-gap': px(c.view.gap),
        '--view-max-width': px(c.view.maxWidth),

        /* ---------- 组件：区块标题 ---------- */
        '--section-title-size': px(c.section.titleFontSize),
        '--section-subtitle-size': px(c.section.subtitleFontSize),
        '--section-gap': px(c.section.gap),
        '--section-margin-bottom': px(c.section.marginBottom),

        /* ---------- 组件：数据表格 ---------- */
        '--table-font-size': px(c.dataTable.fontSize),
        '--table-header-font-size': px(c.dataTable.headerFontSize),
        '--table-header-color': t(c.dataTable.headerColor),
        '--table-header-spacing': c.dataTable.headerSpacing,
        '--table-cell-padding-x': px(c.dataTable.cellPaddingX),
        '--table-cell-padding-y': px(c.dataTable.cellPaddingY),
        '--table-row-min-height': px(c.dataTable.rowMinHeight),
        '--table-radius': c.dataTable.radius,
        '--table-row-hover-bg': t(c.dataTable.rowHoverBg),
        '--table-border-color': t(c.dataTable.borderColor),
        '--table-empty-padding-y': px(c.dataTable.emptyPaddingY),
        '--table-indicator-width': px(c.dataTable.indicatorWidth),
        '--table-indicator-height': px(c.dataTable.indicatorHeight),
        '--table-action-gap': px(c.dataTable.actionGap),
        '--table-action-padding-x': px(c.dataTable.actionPaddingX),
        '--table-action-padding-y': px(c.dataTable.actionPaddingY),
        '--table-action-radius': c.dataTable.actionRadius,
        '--table-overflow-trigger-size': px(c.dataTable.overflowTriggerSize),

        /* ---------- 组件：空间不足收纳菜单 ---------- */
        '--overflow-menu-width': px(c.overflowMenu.width),
        '--overflow-menu-max-height': px(c.overflowMenu.maxHeight),
        '--overflow-menu-padding': px(c.overflowMenu.padding),
        '--overflow-menu-radius': c.overflowMenu.radius,
        '--overflow-menu-item-padding-x': px(c.overflowMenu.itemPaddingX),
        '--overflow-menu-item-padding-y': px(c.overflowMenu.itemPaddingY),
        '--overflow-menu-item-radius': c.overflowMenu.itemRadius,
        '--overflow-menu-font-size': px(c.overflowMenu.fontSize),
        '--overflow-menu-meta-size': px(c.overflowMenu.metaFontSize),
        '--overflow-menu-gap': px(c.overflowMenu.gap),
        '--overflow-menu-offset': px(c.overflowMenu.offset),
        '--overflow-menu-icon-size': px(c.overflowMenu.iconSize),
        '--overflow-menu-trigger-radius': c.overflowMenu.triggerRadius,

        /* ---------- 组件：沉浸页 ---------- */
        '--immersion-topbar-height': px(c.immersion.topbarHeight),
        '--immersion-padding-x': px(c.immersion.paddingX),
        '--immersion-rail-gap': px(c.immersion.railGap),
        '--immersion-rail-button-size': px(c.immersion.railButtonSize),
        '--immersion-drawer-width': px(c.immersion.drawerWidth),
        '--immersion-lyrics-padding-x': px(c.immersion.lyricsPaddingX),
        '--immersion-columns': c.immersion.columnsRatio,
        '--immersion-stage-min-width': px(c.immersion.stageMinWidth),
        '--immersion-mobile-breakpoint': px(c.immersion.mobileBreakpoint),
        '--immersion-drawer-item-padding-y': px(c.immersion.drawerItemPaddingY),
        '--immersion-text': c.immersion.textColor,
        '--immersion-text-muted': c.immersion.textMutedColor,
        '--immersion-scrim': c.immersion.scrimColor,
        '--immersion-rail-bg': c.immersion.railBg,
        '--immersion-rail-border': c.immersion.railBorderColor,
        '--immersion-rail-button-bg': c.immersion.railButtonBg,
        '--immersion-rail-button-border': c.immersion.railButtonBorder,
        '--immersion-rail-button-hover-bg': c.immersion.railButtonHoverBg,
        '--immersion-hover-bg': c.immersion.hoverBg,
        '--immersion-drawer-bg': c.immersion.drawerBg,
        '--immersion-lyrics-tilt': c.immersion.lyricsTilt,
        '--immersion-lyrics-perspective': px(c.immersion.lyricsPerspective),
        '--immersion-lyrics-shadow': c.immersion.lyricsShadowColor,

        /* ---------- 组件：卡片 ---------- */
        '--card-radius': c.card.radius,
        '--card-gap': px(c.card.gap),
        '--card-min-width': px(c.card.minWidth),
        '--card-cover-ratio': String(c.card.coverRatio),
        '--card-title-size': px(c.card.titleFontSize),
        '--card-meta-size': px(c.card.metaFontSize),
        '--card-initial-size': px(c.card.initialFontSize),
        '--card-play-size': px(c.card.playSize),
        '--card-play-inset': px(c.card.playInset),
        '--card-hover-lift': c.card.hoverLift,

        /* ---------- 组件：榜单/分类列表 ---------- */
        '--top-list-rank-width': px(c.topList.rankColumnWidth),
        '--top-list-cover-width': px(c.topList.coverColumnWidth),
        '--top-list-cover-radius': c.topList.coverRadius,
        '--top-list-duration-width': px(c.topList.durationColumnWidth),
        '--top-list-row-padding-y': px(c.topList.rowPaddingY),
        '--top-list-row-padding-x': px(c.topList.rowPaddingX),
        '--top-list-hover-bg': t(c.topList.hoverBg),
        '--top-list-playing-bg': t(c.topList.playingBg),
        '--top-list-rank-first': t(c.topList.rankFirstColor),
        '--top-list-rank-second': t(c.topList.rankSecondColor),
        '--top-list-rank-third': t(c.topList.rankThirdColor),

        /* ---------- 组件：专辑/歌单详情 ---------- */
        '--collection-cover-size': px(c.collection.coverSize),

        /* ---------- 组件：歌词页 ---------- */
        '--now-playing-cover-min': px(c.nowPlaying.coverMinWidth),
        '--now-playing-cover-max': px(c.nowPlaying.coverMaxWidth),
        '--now-playing-cover-ratio': c.nowPlaying.coverWidthRatio,
        '--now-playing-cover-stack-max': px(c.nowPlaying.coverStackMaxWidth),
        '--now-playing-lyrics-max-width': px(c.nowPlaying.lyricsMaxWidth),
        '--now-playing-lyrics-height': c.nowPlaying.lyricsPanelHeight,
        '--now-playing-backdrop-opacity': String(c.nowPlaying.backdropOpacity),
        '--now-playing-backdrop-blur': px(c.nowPlaying.backdropBlur),
        '--now-playing-backdrop-scrim-opacity': String(c.nowPlaying.backdropScrimOpacity),
        '--now-playing-backdrop-ground-opacity': String(c.nowPlaying.backdropGroundOpacity),
        '--now-playing-backdrop-scale': String(c.nowPlaying.backdropScale),
        '--now-playing-lyrics-inactive-opacity': String(c.nowPlaying.lyricsInactiveOpacity),
        '--now-playing-mobile-cover-opacity': String(c.nowPlaying.mobileCoverOpacity),
        '--now-playing-mobile-cover-blur': px(c.nowPlaying.mobileCoverBlur),
        '--now-playing-mobile-lyrics-height': c.nowPlaying.mobileLyricsPanelHeight,
        '--now-playing-mobile-lyrics-font-size': px(c.nowPlaying.mobileLyricsFontSize),
        '--now-playing-tool-tab-height': px(c.nowPlaying.toolTabHeight),
        '--now-playing-tool-panel-max-height': c.nowPlaying.toolPanelMaxHeight,
        '--now-playing-tool-panel-mobile-max-height': c.nowPlaying.toolPanelMobileMaxHeight,
        '--now-playing-cover-thumb-size': px(c.nowPlaying.coverThumbSize),
        '--now-playing-rail-button-size': px(c.nowPlaying.railButtonSize),
        '--now-playing-side-panel-width': px(c.nowPlaying.sidePanelWidth),
        '--now-playing-side-panel-max-height': c.nowPlaying.sidePanelMaxHeight,
        '--now-playing-timer-width': px(c.nowPlaying.timerWidth),
        '--now-playing-offset-input-width': px(c.nowPlaying.offsetInputWidth),

        /* ---------- 组件：业务列表（表格） ---------- */
        '--table-cover-size': px(c.table.coverSize),
        '--table-cover-radius': c.table.coverRadius,
        '--table-cover-gap': px(c.table.coverGap),
    };

    return vars;
}

/** 应用一组 CSS 变量到目标元素（默认 `<html>`）。 */
export function applyCssVars(vars: CssVarMap, el?: HTMLElement): void {
    const target = el ?? document.documentElement;
    for (const [key, value] of Object.entries(vars)) {
        target.style.setProperty(key, value);
    }
}
