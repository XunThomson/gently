/**
 * 工具窗口布局：图标与面板共用**同一份**顺序。
 *
 * 每个区域（左/右 × 上/下）维护一条 `DockItemId[]`：
 * - 视图项（scene / assets / filesystem）既有活动栏图标，也有侧边栏卡片；
 * - `preview` 只有图标（动作），没有卡片。
 *
 * 因此拖动图标或拖动卡片都是同一个操作：把 item 移到目标区域的目标位置，
 * 图标与面板会同时跟随，不会出现两套排列。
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
 * 同时展开的卡片上限。
 *
 * 目前固定（为了可读性），后续接设置项时替换成用户配置即可；
 * 所有展开入口（活动栏 / 卡片标题 / View 菜单）都经过同一套限制逻辑。
 */
export const DOCK_MAX_EXPANDED = 2;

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
    collapsed: Record<DockCardId, boolean>;
    visible: Record<DockSide, boolean>;
    /** 当前聚焦的视图；决定「再点一次收起侧边栏」和高亮 */
    focused: DockCardId;
    /** 最近使用的视图（MRU）：展开第三张卡片时优先收起最久未用的一张 */
    recent: DockCardId[];
}

export interface DockDropTarget {
    area: DockAreaId;
    /** 插入到该项之前；null 表示追加到区域末尾 */
    beforeItem: DockItemId | null;
}

const DEFAULT_COLLAPSED: Record<DockCardId, boolean> = {
    scene: false,
    assets: true,
    filesystem: false,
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
    collapsed: {...DEFAULT_COLLAPSED},
    visible: {left: true, right: true},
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

export function cardsInArea(layout: DockLayoutState, area: DockAreaId): DockCardId[] {
    return layout.zones[area].filter(isDockCardId);
}

export function cardsOnSide(layout: DockLayoutState, side: DockSide): DockCardId[] {
    return DOCK_AREA_IDS.filter((area) => sideOfArea(area) === side).flatMap((area) =>
        cardsInArea(layout, area),
    );
}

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

/** 把 item 移到目标区域；图标与卡片顺序同时生效 */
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
    const focused = isDockCardId(item) ? item : layout.focused;
    const recent = isDockCardId(item)
        ? [item, ...layout.recent.filter((id) => id !== item)]
        : layout.recent;

    return {
        ...layout,
        zones,
        visible: {...layout.visible, [side]: true},
        focused,
        recent,
    };
}

/* ---------- 展开上限 ---------- */

export function enforceDockLimit(layout: DockLayoutState): DockLayoutState {
    const expanded = DOCK_CARD_IDS.filter((id) => !layout.collapsed[id]);
    if (expanded.length <= DOCK_MAX_EXPANDED) return layout;

    const order = [layout.focused, ...layout.recent, ...expanded];
    const keep: DockCardId[] = [];
    for (const id of order) {
        if (!expanded.includes(id) || keep.includes(id)) continue;
        keep.push(id);
        if (keep.length >= DOCK_MAX_EXPANDED) break;
    }
    const collapsed = {...layout.collapsed};
    for (const id of expanded) {
        if (!keep.includes(id)) collapsed[id] = true;
    }
    return {...layout, collapsed};
}

export function expandDockCard(layout: DockLayoutState, id: DockCardId): DockLayoutState {
    const recent = [id, ...layout.recent.filter((item) => item !== id)];
    if (!layout.collapsed[id]) {
        return {...layout, focused: id, recent};
    }

    const collapsed = {...layout.collapsed, [id]: false};
    const expanded = DOCK_CARD_IDS.filter((card) => !collapsed[card]);
    const keep: DockCardId[] = [id];
    for (const card of recent) {
        if (card === id || collapsed[card]) continue;
        keep.push(card);
        if (keep.length >= DOCK_MAX_EXPANDED) break;
    }
    for (const card of expanded) {
        if (keep.length >= DOCK_MAX_EXPANDED) break;
        if (!keep.includes(card)) keep.push(card);
    }
    for (const card of expanded) {
        if (!keep.includes(card)) collapsed[card] = true;
    }
    return {...layout, collapsed, focused: id, recent};
}

export function collapseDockCard(layout: DockLayoutState, id: DockCardId): DockLayoutState {
    if (layout.collapsed[id]) return layout;
    return {...layout, collapsed: {...layout.collapsed, [id]: true}};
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

function normalizeVisible(value: unknown): Record<DockSide, boolean> {
    if (typeof value === 'boolean') return {left: value, right: true};
    if (value && typeof value === 'object') {
        const record = value as Partial<Record<DockSide, boolean>>;
        return {left: record.left !== false, right: record.right !== false};
    }
    return {left: true, right: true};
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
    const record = value as Partial<DockLayoutState>;
    const zones = normalizeZones(record.zones);
    const collapsed: Record<DockCardId, boolean> = {...DEFAULT_COLLAPSED};
    if (record.collapsed && typeof record.collapsed === 'object') {
        for (const id of DOCK_CARD_IDS) {
            collapsed[id] = record.collapsed[id] === true;
        }
    }
    const focused =
        typeof record.focused === 'string' && isDockCardId(record.focused)
            ? record.focused
            : 'scene';
    return enforceDockLimit({
        zones,
        collapsed,
        visible: normalizeVisible(record.visible),
        focused,
        recent: normalizeRecent(record.recent, focused, zones),
    });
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
