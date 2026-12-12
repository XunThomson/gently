/**
 * 工具窗口布局：图标与面板共用**同一份**顺序与开关状态。
 *
 * 每个区域（左/右 × 上/下）维护一条 `DockItemId[]`：
 * - 视图项（scene / assets / filesystem）既有活动栏图标，也有侧边栏面板；
 * - `preview` 只有图标（动作），没有面板。
 *
 * 面板是「打开 / 关闭」而不是「展开 / 折叠」：
 * - 打开 → 图标带选中态，面板出现在同侧；
 * - 关闭 → 面板移除，图标保留，侧边栏在最后一张关闭时自动隐藏；
 * - 每侧最多同时打开 `DOCK_MAX_OPEN_PER_SIDE` 张，超出时只关闭该侧最久未聚焦的一张。
 */

export type DockSide = 'left' | 'right';
export type DockSlot = 'top' | 'bottom';
export type DockAreaId = `${DockSide}-${DockSlot}`;

export const DOCK_AREA_IDS: DockAreaId[] = [
    'left-top',
    'left-bottom',
    'right-top',
    'right-bottom',
];

export type DockCardId = 'scene' | 'assets' | 'filesystem';
/** 工具窗口项：三张卡片 + 一个纯动作（显示宠物） */
export type DockItemId = DockCardId | 'preview';

export const DOCK_CARD_IDS: DockCardId[] = ['scene', 'assets', 'filesystem'];
export const DOCK_ITEM_IDS: DockItemId[] = ['scene', 'assets', 'filesystem', 'preview'];

export interface DockCardDef {
    id: DockCardId;
    /** 已翻译标题的 i18n key（渲染时由调用方 t()） */
    titleKey: string;
}

export const DOCK_CARDS: DockCardDef[] = [
    {id: 'scene', titleKey: 'pet.studio.sidebar.scene'},
    {id: 'assets', titleKey: 'pet.studio.sidebar.assets'},
    {id: 'filesystem', titleKey: 'pet.studio.sidebar.files'},
];

/**
 * 单侧同时打开的面板上限。
 *
 * 之前是全局上限，会导致打开右侧面板时把左侧正在用的面板关掉。
 * 现在按侧限制；超过时只关闭该侧最久未聚焦的一张（引用计数式逐级关闭）。
 * 后续接设置项时替换这个值即可。
 */
export const DOCK_MAX_OPEN_PER_SIDE = 2;

/* ---------- 拖拽 id：同一个 item 的图标与卡片必须是两个不同的 draggable ---------- */

export const ICON_DRAG_PREFIX = 'icon:';
export const CARD_DRAG_PREFIX = 'card:';

export function iconDragId(item: DockItemId): string {
    return `${ICON_DRAG_PREFIX}${item}`;
}

export function cardDragId(card: DockCardId): string {
    return `${CARD_DRAG_PREFIX}${card}`;
}

export function itemFromDragId(id: string): DockItemId | null {
    const raw = id.startsWith(ICON_DRAG_PREFIX)
        ? id.slice(ICON_DRAG_PREFIX.length)
        : id.startsWith(CARD_DRAG_PREFIX)
            ? id.slice(CARD_DRAG_PREFIX.length)
            : '';
    return (DOCK_ITEM_IDS as string[]).includes(raw) ? (raw as DockItemId) : null;
}

export function isCardDragId(id: string): boolean {
    const item = itemFromDragId(id);
    return id.startsWith(CARD_DRAG_PREFIX) && item !== null && isDockCardId(item);
}

/* ---------- 落点 id：活动栏区域与侧边栏区域 ---------- */

export const ICON_ZONE_PREFIX = 'icon-zone:';
export const CARD_AREA_PREFIX = 'card-area:';

export function iconZoneId(area: DockAreaId): string {
    return `${ICON_ZONE_PREFIX}${area}`;
}

export function cardAreaId(area: DockAreaId): string {
    return `${CARD_AREA_PREFIX}${area}`;
}

function areaFromPrefixedId(id: string, prefix: string): DockAreaId | null {
    if (!id.startsWith(prefix)) return null;
    const value = id.slice(prefix.length);
    return (DOCK_AREA_IDS as string[]).includes(value) ? (value as DockAreaId) : null;
}

export function areaFromIconZoneId(id: string): DockAreaId | null {
    return areaFromPrefixedId(id, ICON_ZONE_PREFIX);
}

export function areaFromCardAreaId(id: string): DockAreaId | null {
    return areaFromPrefixedId(id, CARD_AREA_PREFIX);
}

/* ---------- 状态 ---------- */

export interface DockLayoutState {
    zones: Record<DockAreaId, DockItemId[]>;
    /** 面板是否打开；关闭后仍保留图标与区域位置 */
    open: Record<DockCardId, boolean>;
    /** 当前聚焦的视图；只有同时打开时才显示蓝色聚焦态 */
    focused: DockCardId;
    /** 最近聚焦的视图（MRU），用于逐级关闭与每侧上限 */
    recent: DockCardId[];
}

export interface DockDropTarget {
    area: DockAreaId;
    /** 插入到该项之前；null 表示追加到区域末尾 */
    beforeItem: DockItemId | null;
}

const DEFAULT_OPEN: Record<DockCardId, boolean> = {
    scene: true,
    assets: false,
    filesystem: true,
};

const DEFAULT_ZONES: Record<DockAreaId, DockItemId[]> = {
    'left-top': ['scene', 'filesystem'],
    'left-bottom': ['assets', 'preview'],
    'right-top': [],
    'right-bottom': [],
};

export const DEFAULT_DOCK_LAYOUT: DockLayoutState = {
    zones: {
        'left-top': [...DEFAULT_ZONES['left-top']],
        'left-bottom': [...DEFAULT_ZONES['left-bottom']],
        'right-top': [],
        'right-bottom': [],
    },
    open: {...DEFAULT_OPEN},
    focused: 'scene',
    recent: ['scene', 'filesystem', 'assets'],
};

/** 缺项 / 未知布局时的默认归属 */
const DEFAULT_ZONE_OF_ITEM: Record<DockItemId, DockAreaId> = {
    scene: 'left-top',
    filesystem: 'left-top',
    assets: 'left-bottom',
    preview: 'left-bottom',
};

export function isDockItemId(value: string): value is DockItemId {
    return (DOCK_ITEM_IDS as string[]).includes(value);
}

export function isDockCardId(value: string): value is DockCardId {
    return (DOCK_CARD_IDS as string[]).includes(value);
}

export function sideOfArea(area: DockAreaId): DockSide {
    return area.startsWith('right') ? 'right' : 'left';
}

export function slotOfArea(area: DockAreaId): DockSlot {
    return area.endsWith('bottom') ? 'bottom' : 'top';
}

export function areaOfItem(layout: DockLayoutState, item: DockItemId): DockAreaId | null {
    for (const area of DOCK_AREA_IDS) {
        if (layout.zones[area].includes(item)) return area;
    }
    return null;
}

export function isCardOpen(layout: DockLayoutState, id: DockCardId): boolean {
    return layout.open[id] === true;
}

/** 区域内的卡片（含已关闭） */
export function cardsInArea(layout: DockLayoutState, area: DockAreaId): DockCardId[] {
    return layout.zones[area].filter(isDockCardId);
}

/** 区域内**打开**的卡片；侧边栏只渲染这些 */
export function openCardsInArea(layout: DockLayoutState, area: DockAreaId): DockCardId[] {
    return layout.zones[area].filter(
        (item): item is DockCardId => isDockCardId(item) && layout.open[item],
    );
}

/** 一侧的所有卡片（含已关闭） */
export function cardsOnSide(layout: DockLayoutState, side: DockSide): DockCardId[] {
    return DOCK_AREA_IDS.filter((area) => sideOfArea(area) === side).flatMap((area) =>
        cardsInArea(layout, area),
    );
}

/** 一侧**打开**的卡片 */
export function openCardsOnSide(layout: DockLayoutState, side: DockSide): DockCardId[] {
    return DOCK_AREA_IDS.filter((area) => sideOfArea(area) === side).flatMap((area) =>
        openCardsInArea(layout, area),
    );
}

export function sideHasOpenCards(layout: DockLayoutState, side: DockSide): boolean {
    return openCardsOnSide(layout, side).length > 0;
}

/* ---------- 打开 / 关闭 / 聚焦 ---------- */

function touchRecent(recent: DockCardId[], id: DockCardId): DockCardId[] {
    return [id, ...recent.filter((item) => item !== id)];
}

function otherOpenCard(
    layout: DockLayoutState,
    open: Record<DockCardId, boolean>,
    exclude: DockCardId,
    side?: DockSide,
): DockCardId | null {
    const matches = (id: DockCardId) =>
        id !== exclude && open[id] && (!side || areaOfItem(layout, id) === null || sideOfArea(areaOfItem(layout, id)!) === side);
    for (const id of layout.recent) {
        if (matches(id)) return id;
    }
    for (const id of DOCK_CARD_IDS) {
        if (matches(id)) return id;
    }
    return null;
}

/**
 * 每侧最多打开 N 张：保留聚焦项与该侧最近使用的项，只关闭溢出的那一张。
 * 不再影响另一侧。
 */
export function enforceOpenLimit(layout: DockLayoutState, side: DockSide): DockLayoutState {
    const openCards = openCardsOnSide(layout, side);
    if (openCards.length <= DOCK_MAX_OPEN_PER_SIDE) return layout;

    const order = [layout.focused, ...layout.recent, ...openCards];
    const keep: DockCardId[] = [];
    for (const id of order) {
        if (!openCards.includes(id) || keep.includes(id)) continue;
        keep.push(id);
        if (keep.length >= DOCK_MAX_OPEN_PER_SIDE) break;
    }
    for (const id of openCards) {
        if (keep.length >= DOCK_MAX_OPEN_PER_SIDE) break;
        if (!keep.includes(id)) keep.push(id);
    }

    const open = {...layout.open};
    for (const id of openCards) {
        if (!keep.includes(id)) open[id] = false;
    }
    return {...layout, open};
}

/** 打开并聚焦；超过该侧上限时只关闭最久未用的一张 */
export function openDockCard(layout: DockLayoutState, id: DockCardId): DockLayoutState {
    const area = areaOfItem(layout, id);
    if (!area) return layout;
    const side = sideOfArea(area);
    const open = {...layout.open, [id]: true};
    const next: DockLayoutState = {
        ...layout,
        open,
        focused: id,
        recent: touchRecent(layout.recent, id),
    };
    return enforceOpenLimit(next, side);
}

/**
 * 关闭一张面板。若关闭的是当前聚焦项，焦点移交到仍在打开的项
 * （优先同侧最近使用），没有打开项时侧边栏自然隐藏。
 */
export function closeDockCard(layout: DockLayoutState, id: DockCardId): DockLayoutState {
    if (!layout.open[id]) return layout;
    const area = areaOfItem(layout, id);
    const side = area ? sideOfArea(area) : undefined;
    const open = {...layout.open, [id]: false};
    let focused = layout.focused;
    let recent = layout.recent;

    if (focused === id) {
        focused =
            (side ? otherOpenCard(layout, open, id, side) : null) ??
            otherOpenCard(layout, open, id) ??
            id;
        recent = touchRecent(recent, focused);
    }
    return {...layout, open, focused, recent};
}

/** 只聚焦，不改变打开状态；关闭项会被直接打开 */
export function focusDockCard(layout: DockLayoutState, id: DockCardId): DockLayoutState {
    if (!layout.open[id]) return openDockCard(layout, id);
    return {...layout, focused: id, recent: touchRecent(layout.recent, id)};
}

/**
 * 活动栏点击：
 * - 关闭 → 打开并聚焦；
 * - 打开但未聚焦 → 聚焦（不关闭任何东西）；
 * - 打开且聚焦 → 关闭这一张（另一张仍打开时侧边栏保留）。
 */
export function activateDockCard(layout: DockLayoutState, id: DockCardId): DockLayoutState {
    if (!layout.open[id]) return openDockCard(layout, id);
    if (layout.focused === id) return closeDockCard(layout, id);
    return focusDockCard(layout, id);
}

/** View 菜单：无条件切换开关 */
export function toggleOpenDockCard(layout: DockLayoutState, id: DockCardId): DockLayoutState {
    return layout.open[id] ? closeDockCard(layout, id) : openDockCard(layout, id);
}

/** View 菜单的「左侧栏 / 右侧栏」：整侧关闭；没有打开项时打开最近使用的一张 */
export function toggleSideDock(layout: DockLayoutState, side: DockSide): DockLayoutState {
    const sideCards = cardsOnSide(layout, side);
    const openCards = sideCards.filter((id) => layout.open[id]);
    if (openCards.length > 0) {
        const open = {...layout.open};
        for (const id of openCards) open[id] = false;
        let focused = layout.focused;
        let recent = layout.recent;
        if (openCards.includes(focused)) {
            focused = otherOpenCard(layout, open, focused) ?? focused;
            recent = touchRecent(recent, focused);
        }
        return {...layout, open, focused, recent};
    }
    const target =
        layout.recent.find((id) => sideCards.includes(id)) ??
        sideCards[0];
    return target ? openDockCard(layout, target) : layout;
}

/* ---------- 拖拽移动 ---------- */

/**
 * 解析一次拖放的落点：
 * - 落在活动栏区域 / 侧边栏区域 → 追加到该区域末尾；
 * - 落在某个图标或卡片上 → 插到该 item 之前（同一份 zone 顺序）。
 */
export function resolveDropTarget(
    layout: DockLayoutState,
    overId: string,
): DockDropTarget | null {
    const iconArea = areaFromIconZoneId(overId);
    if (iconArea) return {area: iconArea, beforeItem: null};

    const cardArea = areaFromCardAreaId(overId);
    if (cardArea) return {area: cardArea, beforeItem: null};

    const item = itemFromDragId(overId);
    if (!item) return null;
    const area = areaOfItem(layout, item);
    return area ? {area, beforeItem: item} : null;
}

/**
 * 把 item 移到目标区域；图标与卡片顺序同时生效。
 * 打开状态不变：拖一个关闭的图标不会强行打开它的面板。
 */
export function moveDockItem(
    layout: DockLayoutState,
    item: DockItemId,
    area: DockAreaId,
    beforeItem: DockItemId | null,
): DockLayoutState {
    const from = areaOfItem(layout, item);
    if (!from) return layout;

    const target = layout.zones[area].filter((id) => id !== item);
    let index = target.length;
    if (beforeItem && beforeItem !== item) {
        const beforeIndex = target.indexOf(beforeItem);
        if (beforeIndex >= 0) index = beforeIndex;
    }
    target.splice(index, 0, item);

    const sameOrder =
        from === area &&
        target.length === layout.zones[area].length &&
        target.every((id, i) => layout.zones[area][i] === id);
    if (sameOrder) return layout;

    const zones = {...layout.zones};
    if (from !== area) {
        zones[from] = layout.zones[from].filter((id) => id !== item);
    }
    zones[area] = target;
    const side = sideOfArea(area);
    const openCard = isDockCardId(item) && layout.open[item];
    const focused = openCard ? item : layout.focused;
    const recent = openCard ? touchRecent(layout.recent, item) : layout.recent;

    const next: DockLayoutState = {...layout, zones, focused, recent};
    return openCard ? enforceOpenLimit(next, side) : next;
}

/* ---------- 持久化 / 归一化 ---------- */

const STORAGE_KEY = 'gently:pet-studio:layout:v3';

function emptyZones(): Record<DockAreaId, DockItemId[]> {
    return {'left-top': [], 'left-bottom': [], 'right-top': [], 'right-bottom': []};
}

function normalizeZones(value: unknown): Record<DockAreaId, DockItemId[]> {
    const zones = emptyZones();
    const seen = new Set<DockItemId>();
    const record =
        value && typeof value === 'object'
            ? (value as Partial<Record<DockAreaId, unknown>>)
            : null;

    if (record) {
        for (const area of DOCK_AREA_IDS) {
            const list = record[area];
            if (!Array.isArray(list)) continue;
            for (const raw of list) {
                if (typeof raw !== 'string' || !isDockItemId(raw) || seen.has(raw)) continue;
                seen.add(raw);
                zones[area].push(raw);
            }
        }
    }
    for (const item of DOCK_ITEM_IDS) {
        if (seen.has(item)) continue;
        seen.add(item);
        zones[DEFAULT_ZONE_OF_ITEM[item]].push(item);
    }
    return zones;
}

/** v3 早期版本用 collapsed/visible；这里迁移到 open，visible 不再使用 */
function normalizeOpen(value: {
    open?: unknown;
    collapsed?: unknown;
}): Record<DockCardId, boolean> {
    const open = {...DEFAULT_OPEN};
    if (value.open && typeof value.open === 'object') {
        for (const id of DOCK_CARD_IDS) {
            open[id] = (value.open as Partial<Record<DockCardId, unknown>>)[id] === true;
        }
        return open;
    }
    if (value.collapsed && typeof value.collapsed === 'object') {
        for (const id of DOCK_CARD_IDS) {
            open[id] = (value.collapsed as Partial<Record<DockCardId, unknown>>)[id] !== true;
        }
    }
    return open;
}

function normalizeRecent(value: unknown, focused: DockCardId, zones: Record<DockAreaId, DockItemId[]>): DockCardId[] {
    const seen = new Set<DockCardId>();
    const next: DockCardId[] = [];
    const push = (id: DockCardId) => {
        if (seen.has(id)) return;
        seen.add(id);
        next.push(id);
    };
    if (Array.isArray(value)) {
        for (const item of value) {
            if (typeof item === 'string' && isDockCardId(item)) push(item);
        }
    }
    push(focused);
    for (const area of DOCK_AREA_IDS) {
        for (const item of zones[area]) if (isDockCardId(item)) push(item);
    }
    for (const id of DOCK_CARD_IDS) push(id);
    return next;
}

export function normalizeDockLayout(value: unknown): DockLayoutState | null {
    if (!value || typeof value !== 'object') return null;
    const record = value as Partial<DockLayoutState> & {
        collapsed?: unknown;
        visible?: unknown;
    };
    const zones = normalizeZones(record.zones);
    const focused =
        typeof record.focused === 'string' && isDockCardId(record.focused)
            ? record.focused
            : 'scene';
    let layout: DockLayoutState = {
        zones,
        open: normalizeOpen(record),
        focused,
        recent: normalizeRecent(record.recent, focused, zones),
    };
    layout = enforceOpenLimit(layout, 'left');
    layout = enforceOpenLimit(layout, 'right');
    return layout;
}

export function loadDockLayout(): DockLayoutState {
    if (typeof window === 'undefined') return DEFAULT_DOCK_LAYOUT;
    try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (!raw) return DEFAULT_DOCK_LAYOUT;
        return normalizeDockLayout(JSON.parse(raw)) ?? DEFAULT_DOCK_LAYOUT;
    } catch {
        return DEFAULT_DOCK_LAYOUT;
    }
}

export function saveDockLayout(layout: DockLayoutState): void {
    if (typeof window === 'undefined') return;
    try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(layout));
    } catch {
        /* 存储不可用时布局仍然生效，只是不持久化 */
    }
}
