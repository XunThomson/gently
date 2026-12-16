/**
 * 主题元数据类型。
 *
 * 唯一数据源：`src/config/theme/theme.config.json`
 * 运行时由 `ThemeProvider` 解析为 CSS 变量并注入 `<html>`。
 */

/* 主题包背景的形状来自背景模块（同一条数据在设置页也用它）：只借类型，不引运行时依赖 */
import type {SkinBackgroundHint} from '../utils/skinPackage';

export type ThemeMode = 'light' | 'dark' | 'system';

/** 解析后的实际配色方案（system 会被解析成 light / dark） */
export type ColorScheme = 'light' | 'dark';

export interface ThemeMeta {
    name: string;
    version: string;
    description?: string;
}

export interface ThemePalette {
    /** 品牌主色 */
    brand: string;
    brandHover: string;
    brandSoft: string;
    brandContrast: string;
    success: string;
    warning: string;
    danger: string;
}

/** 一种配色方案下的语义色板 */
export interface SchemeTokens {
    app: string;
    surface: string;
    surfaceAlt: string;
    subtle: string;
    elevated: string;
    /** 动态背景开启时外壳使用的半透明表面 */
    surfaceTranslucent: string;
    /** 动态背景之上的遮罩（跟随明暗方案，保证文字可读） */
    videoScrim: string;
    /** 模态浮层（对话框 / 手机底部操作面板）的压暗遮罩：两种方案都压暗，不是「提亮」 */
    modalScrim: string;
    hover: string;
    active: string;
    textPrimary: string;
    textSecondary: string;
    textTertiary: string;
    textInverse: string;
    borderSubtle: string;
    borderDefault: string;
    borderStrong: string;
    divider: string;
    scrollbarThumb: string;
    /** 「夜间柔光」覆盖层颜色（两种方案都用黑色，由用户调不透明度） */
    dimColor: string;
}

export interface TypographyTokens {
    fontFamilySans: string;
    fontFamilyMono: string;
    fontSizeXs: string;
    fontSizeSm: string;
    fontSizeBase: string;
    fontSizeLg: string;
    fontSizeXl: string;
    fontSize2xl: string;
    fontSize3xl: string;
    fontSize4xl: string;
    lineHeightTight: number;
    lineHeightNormal: number;
    lineHeightRelaxed: number;
    weightNormal: number;
    weightMedium: number;
    weightSemibold: number;
    weightBold: number;
}

export interface RadiusTokens {
    none: string;
    sm: string;
    md: string;
    lg: string;
    xl: string;
    '2xl': string;
    full: string;
}

/** 间距刻度（键即倍数，如 "4" → `--space-4`） */
export type SpacingTokens = Record<string, string>;

export interface ShadowTokens {
    xs: string;
    sm: string;
    md: string;
    lg: string;
    xl: string;
    panel: string;
}

export interface MotionTokens {
    fast: string;
    base: string;
    slow: string;
    easing: string;
}

export interface ZIndexTokens {
    base: number;
    dropdown: number;
    overlay: number;
    modal: number;
    toast: number;
}

export interface ComponentTokens {
    titleBar: {
        height: number;
        paddingX: number;
        logoFontSize: number;
        logoFontWeight: number;
        logoColor: string;
    };
    searchBox: {
        height: number;
        maxWidth: number;
        minWidth: number;
        radius: string;
        fontSize: number;
        placeholderColor: string;
        iconSize: number;
        iconColor: string;
        submitTextColor: string;
        panelMaxHeight: number;
        /** 行为参数（非样式） */
        historyKey: string;
        maxHistory: number;
        debounce: number;
    };
    toolbar: {
        buttonSize: number;
        iconSize: number;
        gap: number;
        paddingX: number;
        paddingY: number;
        radius: string;
        iconColor: string;
        hoverColor: string;
        hoverBg: string;
        dividerColor: string;
    };
    /**
     * IDE 面板（Pet Studio 开发窗口）：菜单栏 / 菜单浮层 / 活动栏 / 侧边栏 / 场景树。
     *
     * 颜色是**固定的深色工作台**，不跟随明暗方案：这是开发工具窗口，
     * 与参考的 JetBrains / VS Code / Godot 截图保持同一观感；
     * 尺寸仍来自主题，便于统一密度。
     */
    ide: {
        chromeBg: string;
        sidebarBg: string;
        editorBg: string;
        panelBg: string;
        borderColor: string;
        textColor: string;
        mutedColor: string;
        hoverBg: string;
        activeBg: string;
        activeTextColor: string;
        accentColor: string;
        panelShadow: string;
        menuBarHeight: number;
        menuButtonPaddingX: number;
        menuFontSize: number;
        menuItemHeight: number;
        menuItemPaddingX: number;
        menuIconWidth: number;
        menuShortcutFontSize: number;
        menuPanelWidth: number;
        menuPanelPaddingY: number;
        activityBarWidth: number;
        activityButtonSize: number;
        activityIconSize: number;
        sidebarWidth: number;
        sidebarMinWidth: number;
        sectionHeaderHeight: number;
        sectionHeaderFontSize: number;
        treeRowHeight: number;
        treeIndent: number;
        treeFontSize: number;
        treeIconSize: number;
    };
    sidebar: {
        width: number;
        /** 紧凑模式下的图标栏宽度 */
        compactWidth: number;
        padding: number;
        itemHeight: number;
        itemGap: number;
        itemPaddingX: number;
        itemRadius: string;
        fontSize: number;
        iconSize: number;
        textColor: string;
        hoverTextColor: string;
        hoverBg: string;
        activeTextColor: string;
        activeBg: string;
        /** 选中项字重 */
        activeWeight: number;
        sectionTitleFontSize: number;
        sectionTitleColor: string;
        /** 分组之间的间距 */
        groupGap: number;
        countFontSize: number;
        /** 选中项左侧指示条 */
        indicatorWidth: number;
        indicatorHeight: number;
        /** 歌单行悬浮操作按钮尺寸 */
        rowActionSize: number;
        emptyFontSize: number;
    };
    playerBar: {
        height: number;
        paddingX: number;
        coverSize: number;
        coverRadius: string;
        controlSize: number;
        titleFontSize: number;
        metaFontSize: number;
        chipFontSize: number;
        iconButtonSize: number;
        volumeWidth: number;
        /** 默认进度条高度（默认不显示焦点） */
        progressHeight: number;
        /** 悬浮 / 拖拽时进度条高度（bilibili 式放大） */
        progressHoverHeight: number;
        progressThumbSize: number;
        /** 焦点皮肤：default | glow | ring */
        progressThumbSkin: string;
        progressTrackColor: string;
        progressFillColor: string;
        progressGlowColor: string;
    };
    /** 设置页的密度与分栏（R149：疏朗化后仍由主题统一控制） */
    setting: {
        /** 左侧分组导航宽度；窄窗口会变成顶部横向 chips */
        navWidth: number;
        /** 桌面行内「标签列」宽度；控件从这一列右侧开始 */
        labelWidth: number;
        /** 分组卡内边距 */
        sectionPadding: number;
        /** 分组之间的间距（必须明显大于组内行距） */
        sectionGap: number;
        /** 组内行距 */
        rowGap: number;
        /** 内容区最大宽度：超宽窗口也不把设置项拉成一条 */
        maxContentWidth: number;
    };
    /** 播放条上方的抽屉（播放列表 / 更多功能） */
    panel: {
        width: number;
        maxHeight: number;
        padding: number;
        radius: string;
        itemPaddingX: number;
        itemPaddingY: number;
        itemRadius: string;
        indexWidth: number;
        chipPaddingX: number;
        chipPaddingY: number;
    };
    button: {
        radius: string;
        iconGap: number;
        heightSm: number;
        heightMd: number;
        paddingXSm: number;
        paddingXMd: number;
        fontSizeSm: number;
        fontSizeMd: number;
    };
    /** 应用内目录选择器：窗口尺寸、左栏与面包屑/宫格的伸缩边界 */
    directoryPicker: {
        dialogWidth: number;
        dialogHeight: number;
        railWidth: number;
        /** 右侧目录宫格单列最小宽度 */
        entryGridMinWidth: number;
        crumbMaxWidth: number;
        mobileCrumbMaxWidth: number;
        mobileRailLabelMaxWidth: number;
    };
    lyrics: {
        fontSize: number;
        lineGap: number;
        paddingX: number;
        paddingY: number;
        inactiveColor: string;
        hoverColor: string;
        activeColor: string;
        activeWeight: number;
        /** 非当前行透明度 */
        inactiveOpacity: number;
        linePaddingX: number;
        linePaddingY: number;
        /** 译文比原文小一号 */
        translationFontSize: number;
        translationGap: number;
    };
    /** 独立桌面歌词窗口的专属观感（与主窗口歌词页分开，但属于同一套主题令牌） */
    desktopLyrics: {
        lineFontSize: number;
        translationFontSize: number;
        nextFontSize: number;
        hintFontSize: number;
        metaFontSize: number;
        /** 逐字展开时未唱到部分的透明度 */
        inactiveOpacity: number;
        /** 右上角控制按钮的默认透明度 */
        controlsOpacity: number;
        controlMinWidth: number;
        controlHeight: number;
        nextMaxWidth: string;
        sourceMaxWidth: string;
    };
    /** 迷你播放器（窗口小于断点后替换整个外壳） */
    miniPlayer: {
        padding: number;
        headerHeight: number;
        /** 封面是随窗口高度伸缩的尺寸表达式（如 clamp(...)） */
        coverSize: string;
        coverRadius: string;
        titleFontSize: number;
        artistFontSize: number;
        lyricsFontSize: number;
        lyricsLineGap: number;
        lyricsPaddingY: number;
        /** 三行窗口里空槽（当前行在首/尾）的高度 */
        lyricsSlotHeight: number;
        controlSize: number;
        iconButtonSize: number;
        windowButtonSize: number;
        /** 小窗封面背景的透明度与模糊（R145） */
        backdropOpacity: number;
        backdropBlur: number;
    };
    /** 手机外壳（左侧导航抽屉 + 常驻播放条） */
    mobile: {
        headerHeight: number;
        tabBarHeight: number;
        playerBarHeight: number;
        coverSize: number;
        coverRadius: string;
        titleFontSize: number;
        metaFontSize: number;
        controlSize: number;
        iconButtonSize: number;
        tabIconSize: number;
        paddingX: number;
        sheetItemHeight: number;
        drawerWidth: number;
        /** 两行式列表行里的封面缩略图尺寸 */
        listCoverSize: number;
        /** 两行式列表行的上下内边距 */
        listPaddingY: number;
        /** 两行式列表行右侧「时长 / 大小」那一列的宽度 */
        listTrailingWidth: number;
        /** 行尾 ⋯ 按钮的触控尺寸（不小于 44，见 polished-ui touch-interactions） */
        rowActionSize: number;
        /** 触屏下 SeekBar 的命中高度（细进度条也要能按得住） */
        progressHitHeight: number;
        /** 底部操作面板的内边距 */
        sheetPadding: number;
        /** 底部操作面板最大高度（表达式，如 70%） */
        sheetMaxHeight: string;
        /** 面板顶部抓手：宽 / 高 */
        sheetGrabberWidth: number;
        sheetGrabberHeight: number;
    };
    /** 下拉菜单 / 抽屉列表（音源、音质、筛选抽屉共用） */
    menu: {
        width: number;
        maxHeight: number;
        padding: number;
        radius: string;
        itemPaddingX: number;
        itemPaddingY: number;
        itemRadius: string;
        fontSize: number;
    };
    /** 页面音源筛选（tabs / 抽屉） */
    sourceFilter: {
        height: number;
        gap: number;
        tabPaddingX: number;
        fontSize: number;
        drawerWidth: number;
    };
    emptyState: {
        paddingX: number;
        paddingY: number;
        iconGap: number;
        iconColor: string;
        titleFontSize: number;
        hintFontSize: number;
    };
    radioGroup: {
        gap: number;
        fontSize: number;
        underlineHeight: number;
        underlineOffset: number;
        underlineShortWidth: string;
        color: string;
        hoverColor: string;
        activeColor: string;
    };
    /** 榜单顶部今日推荐卡 */
    hero: {
        paddingX: number;
        paddingY: number;
        coverSize: number;
        coverRadius: string;
        discSize: number;
        discDotSize: number;
        titleFontSize: number;
        tagFontSize: number;
        glowColor: string;
    };
    datePicker: {
        /** 月历单元格尺寸（日历格宽度与高度） */
        cellSize: number;
        panelPadding: number;
        /** 月 / 年胶囊高度 */
        chipHeight: number;
        chipPaddingX: number;
    };
    /** 动态背景（视频） */
    background: {
        enabled: boolean;
        opacity: number;
        blurPx: number;
        scrim: string;
    };
    view: {
        titleFontSize: number;
        titleFontWeight: number;
        titleSpacing: string;
        subtitleFontSize: number;
        headerGap: number;
        paddingX: number;
        paddingY: number;
        gap: number;
        maxWidth: number;
    };
    section: {
        titleFontSize: number;
        subtitleFontSize: number;
        gap: number;
        marginBottom: number;
    };
    dataTable: {
        fontSize: number;
        headerFontSize: number;
        headerColor: string;
        headerSpacing: string;
        cellPaddingX: number;
        cellPaddingY: number;
        rowMinHeight: number;
        radius: string;
        rowHoverBg: string;
        borderColor: string;
        emptyPaddingY: number;
        indicatorWidth: number;
        indicatorHeight: number;
        actionGap: number;
        actionPaddingX: number;
        actionPaddingY: number;
        actionRadius: string;
        /** 行尾竖向 ⋯ 触发器的触控尺寸（桌面：点击区；不是图标尺寸） */
        overflowTriggerSize: number;
    };
    /**
     * 空间不足时的「收纳菜单」（行尾竖向 ⋯ / 工具条折叠）。
     *
     * 全应用共用一份：表格行、页面工具条、插件卡片、设置行都从这里取尺寸，
     * 避免每个场景各写一套浮层度量。
     */
    overflowMenu: {
        width: number;
        maxHeight: number;
        padding: number;
        radius: string;
        itemPaddingX: number;
        itemPaddingY: number;
        itemRadius: string;
        fontSize: number;
        metaFontSize: number;
        gap: number;
        /** 菜单与触发器之间的间距 */
        offset: number;
        /** 触发器图标尺寸 */
        iconSize: number;
        triggerRadius: string;
    };
    /** 沉浸页：独占整个窗口（歌词 + 唱盘 + 右侧收纳抽屉） */
    immersion: {
        topbarHeight: number;
        paddingX: number;
        railGap: number;
        railButtonSize: number;
        drawerWidth: number;
        lyricsPaddingX: number;
        /** 左歌词 / 右舞台的列宽比（CSS grid-template-columns） */
        columnsRatio: string;
        /** 低于这个宽度就不放舞台（空间不足时歌词优先） */
        stageMinWidth: number;
        mobileBreakpoint: number;
        drawerItemPaddingY: number;
        /** 沉浸页是**暗色舞台**：叠层文字 / 遮罩 / 竖向栏与主题明暗解耦，保证在 3D 暗房上可读 */
        textColor: string;
        textMutedColor: string;
        scrimColor: string;
        railBg: string;
        railBorderColor: string;
        /** 竖向图标栏的圆形按钮：半透明底 + 细描边，融入 3D 场景而不是「一条实心栏」 */
        railButtonBg: string;
        railButtonBorder: string;
        railButtonHoverBg: string;
        hoverBg: string;
        drawerBg: string;
        /** 歌词平面的「立体感」：轻微绕 Y 轴内倾 + 透视距离 + 文字投影 */
        lyricsTilt: string;
        lyricsPerspective: number;
        lyricsShadowColor: string;
    };
    card: {
        radius: string;
        gap: number;
        minWidth: number;
        coverRatio: number;
        titleFontSize: number;
        metaFontSize: number;
        initialFontSize: number;
        playSize: number;
        playInset: number;
        /** 悬浮上移距离，如 -3px */
        hoverLift: string;
    };
    /** 榜单/分类列表（名次 + 封面 + 专辑 + 时长） */
    topList: {
        rankColumnWidth: number;
        coverColumnWidth: number;
        coverRadius: string;
        durationColumnWidth: number;
        rowPaddingY: number;
        rowPaddingX: number;
        hoverBg: string;
        playingBg: string;
        rankFirstColor: string;
        rankSecondColor: string;
        rankThirdColor: string;
    };

    /** 专辑 / 歌单详情头图 */
    collection: {
        coverSize: number;
    };

    /** 歌词页（封面 + 歌词） */
    nowPlaying: {
        coverMinWidth: number;
        coverMaxWidth: number;
        /** 首列占内容宽度的比例（如 30%），窄窗口按它收缩但不少于最小值 */
        coverWidthRatio: string;
        /** 强制展开成单列时的封面上限 */
        coverStackMaxWidth: number;
        /** 歌词栏的最大宽度：太宽会让长句一行扫不完 */
        lyricsMaxWidth: number;
        /** 歌词卡片高度表达式（独立窗口/旧布局仍用；歌词页已改为占满整列） */
        lyricsPanelHeight: string;
        /** 封面垫底的不透明度（只给氛围，不参与布局） */
        backdropOpacity: number;
        /** 封面垫底的虚化半径 */
        backdropBlur: number;
        /** 垫底上压的一层应用底色不透明度（保证歌词可读） */
        backdropScrimOpacity: number;
        /** 底部渐深的不透明度（让工具条与文字有落点） */
        backdropGroundOpacity: number;
        /** 垫底放大倍数：模糊到边缘时不会露透明边 */
        backdropScale: number;
        /** 非当前行歌词的不透明度：比桌面歌词窗口高一点，封面垫底时也读得清 */
        lyricsInactiveOpacity: number;
        /** 手机端封面的不透明度：歌词页里封面只做氛围 */
        mobileCoverOpacity: number;
        /** 手机端封面的虚化半径 */
        mobileCoverBlur: string;
        /** 手机端歌词面板高度（兼容旧布局；当前由 flex 占满） */
        mobileLyricsPanelHeight: string;
        /** 手机端歌词字号：比桌面大一档，站着看也清楚 */
        mobileLyricsFontSize: number;
        /** 歌词页 tool tabs 的行高 */
        toolTabHeight: number;
        /** tool tabs 面板的最大高度（桌面） */
        toolPanelMaxHeight: string;
        /** tool tabs 面板的最大高度（手机） */
        toolPanelMobileMaxHeight: string;
        /** 桌面顶栏的小封面尺寸 */
        coverThumbSize: number;
        /** 桌面右上角功能栏的图标按钮尺寸 */
        railButtonSize: number;
        /** 桌面功能侧栏宽度 */
        sidePanelWidth: number;
        /** 桌面功能侧栏最大高度 */
        sidePanelMaxHeight: string;
        /** 桌面歌词页定时关闭浮层宽度 */
        timerWidth: number;
        /** 时间轴偏移的数字输入框宽度（px） */
        offsetInputWidth: number;
    };

    /** 业务列表（数据表格）：标题列左边的封面缩略图 */
    table: {
        coverSize: number;
        coverRadius: string;
        coverGap: number;
    };
}

/**
 * 一个表面层的玻璃化参数。
 *
 * 背景开启时，`opacity` 只影响该层表面的背景色（不改变文字/图标），`blurPx`
 * 只影响该层的 backdrop-filter。层之间独立，尤其 overlay 不继承 content 的不透明度。
 */
export interface LayerTokens {
    opacity: number;
    blurPx: number;
}

/** 主题配置里注册的全部层级：canvas / chrome / content / overlay / modal… */
export type ThemeLayers = Record<string, LayerTokens>;

/** 用户或皮肤对层级的稀疏覆盖 */
export type LayerOverrides = Record<string, Partial<LayerTokens>>;

export interface ThemeConfig {
    meta: ThemeMeta;
    mode: ThemeMode;
    palette: ThemePalette;
    scheme: Record<ColorScheme, SchemeTokens>;
    layers: ThemeLayers;
    typography: TypographyTokens;
    radius: RadiusTokens;
    spacing: SpacingTokens;
    shadow: ShadowTokens;
    motion: MotionTokens;
    zIndex: ZIndexTokens;
    components: ComponentTokens;
}

/**
 * 组件度量的局部覆盖：每个组件组只声明要改的字段。
 * 允许主题市场预设调整密度 / 布局，而不只是配色。
 */
export type ComponentOverrides = {
    [K in keyof ComponentTokens]?: Partial<ComponentTokens[K]>;
};

/**
 * 皮肤可覆盖的全部令牌组。
 * 每组都是「只声明要改的字段」，其余继承 `theme.config.json`，
 * 因此皮肤既能只换配色，也能整套替换字体 / 圆角 / 阴影 / 动效 / 密度（复杂主题）。
 */
export interface SkinOverrides {
    palette?: Partial<ThemePalette>;
    scheme?: {
        light?: Partial<SchemeTokens>;
        dark?: Partial<SchemeTokens>;
    };
    /** 主题包可以随包调整层级表面；未知层级由核心/白名单拒绝 */
    layers?: LayerOverrides;
    typography?: Partial<TypographyTokens>;
    radius?: Partial<RadiusTokens>;
    spacing?: Partial<SpacingTokens>;
    shadow?: Partial<ShadowTokens>;
    motion?: Partial<MotionTokens>;
    zIndex?: Partial<ZIndexTokens>;
    components?: ComponentOverrides;
}

/**
 * 主题皮肤（主题市场条目 / `src/config/theme/presets.json`）。
 * 内置皮肤随包发布；用户导入的皮肤存本地（`ui.customSkins`）。
 */
export interface ThemeSkin extends SkinOverrides {
    id: string;
    name: string;
    description: string;
    author: string;
    version?: string;
    /** 分类标签（配色 / 密度 / 圆角 / 字体 / 效果…） */
    tags?: string[];
    /** 市场卡片预览色块 */
    swatches: string[];
    /** 是否内置 */
    builtin?: boolean;
    /**
     * 主题 CSS（主题包的 `theme.css` 最终进入这份文档）。
     *
     * CSS 是高级兼容层：主题作者可以针对稳定的 `data-theme-*` 钩子写任意视觉样式。
     * 运行时在注入前做 CSSOM 过滤，禁止外部网络、脚本类构造和危险 at-rule。
     */
    css?: string;
    /** 主题包图片清单（包内纯文件名）；素材本体存 IndexedDB，不进入主题 JSON */
    assets?: string[];
    /**
     * 主题包自带的背景（R87）：`{kind, file?, options?}`。
     *
     * 背景属于皮肤——用户导入一套主题就该连背景一起得到，而不是再去设置页手动导入一次。
     * 素材本身不进 JSON：`file` 只是主题包内的文件名，前端按皮肤 id 把它绑定到 IndexedDB。
     * 设置页的背景参数仍然保留，用于**微调**。
     */
    background?: SkinBackgroundHint;
}

/** 兼容旧命名 */
export type ThemePreset = ThemeSkin;

/** CSS 变量字典：--name → value */
export type CssVarMap = Record<string, string>;
