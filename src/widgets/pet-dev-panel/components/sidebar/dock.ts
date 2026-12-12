/**
 * 侧边栏停靠布局：数据驱动的「卡片 → 区域」映射。
 *
 * 拖拽时不移动 DOM，只改这份状态；React 重新渲染后卡片自然出现在新位置。
 * 布局持久化到 localStorage，刷新 / 重开窗口后仍保持用户排好的顺序。
 */

export type DockAreaId = 'top' | 'bottom';

/** 侧边栏里的卡片类型。新增卡片只需要在这里登记，并补上标题与内容渲染。 */
export type DockCardId = 'scene' | 'assets' | 'filesystem';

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

export interface DockLayoutState {
    top: DockCardId[];
    bottom: DockCardId[];
    /** 每张卡片的折叠态 */
    collapsed: Record<DockCardId, boolean>;
    /** 左侧栏整体是否可见（活动栏点当前视图 / View > 侧边栏切换） */
    visible: boolean;
    /** 活动栏当前聚焦的视图；决定「再点一次收起侧边栏」和高亮 */
    focused: DockCardId;
}

/** 区域 droppable id 前缀：与卡片 id 区分，拖到空白区域时直接追加到末尾 */
export const DOCK_AREA_PREFIX = 'dock-area:';

export function dockAreaId(area: DockAreaId): string {
    return `${DOCK_AREA_PREFIX}${area}`;
}

export function areaFromDroppableId(id: string): DockAreaId | null {
    if (id === dockAreaId('top')) return 'top';
    if (id === dockAreaId('bottom')) return 'bottom';
    return null;
}

export function isDockCardId(value: string): value is DockCardId {
    return DOCK_CARDS.some((card) => card.id === value);
}

export const DEFAULT_DOCK_LAYOUT: DockLayoutState = {
    top: ['scene', 'assets'],
    bottom: ['filesystem'],
    collapsed: {scene: false, assets: false, filesystem: false},
    visible: true,
    focused: 'scene',
};

export function findDockArea(layout: DockLayoutState, cardId: DockCardId): DockAreaId | null {
    if (layout.top.includes(cardId)) return 'top';
    if (layout.bottom.includes(cardId)) return 'bottom';
    return null;
}

/** 去掉重复 / 未知 id，并把缺失的卡片补到底部（以后新增卡片时旧布局仍然可用） */
function normalizeAreas(layout: Partial<DockLayoutState>): {
    top: DockCardId[];
    bottom: DockCardId[];
} {
    const seen = new Set<DockCardId>();
    const take = (list: unknown): DockCardId[] => {
        if (!Array.isArray(list)) return [];
        const next: DockCardId[] = [];
        for (const value of list) {
            if (typeof value !== 'string' || !isDockCardId(value) || seen.has(value)) continue;
            seen.add(value);
            next.push(value);
        }
        return next;
    };
    const top = take(layout.top);
    const bottom = take(layout.bottom);
    for (const card of DOCK_CARDS) {
        if (!seen.has(card.id)) {
            seen.add(card.id);
            bottom.push(card.id);
        }
    }
    return {top, bottom};
}

export function normalizeDockLayout(value: unknown): DockLayoutState | null {
    if (!value || typeof value !== 'object') return null;
    const record = value as Partial<DockLayoutState>;
    const collapsed: Record<DockCardId, boolean> = {scene: false, assets: false, filesystem: false};
    if (record.collapsed && typeof record.collapsed === 'object') {
        for (const card of DOCK_CARDS) {
            collapsed[card.id] = record.collapsed[card.id] === true;
        }
    }
    const areas = normalizeAreas(record);
    const focused =
        typeof record.focused === 'string' && isDockCardId(record.focused)
            ? record.focused
            : 'scene';
    return {
        ...areas,
        collapsed,
        visible: record.visible !== false,
        focused,
    };
}

const STORAGE_KEY = 'gently:pet-studio:dock-layout';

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
        /* 存储不可用（隐私模式 / 配额满）：布局仍然生效，只是不持久化 */
    }
}

/**
 * 根据一次拖放更新布局。
 *
 * - `overId` 是区域 id → 追加到该区域末尾；
 * - `overId` 是卡片 id → 放到该卡片所在位置（同区重排 / 跨区插入）。
 */
export function moveDockCard(
    layout: DockLayoutState,
    activeId: string,
    overId: string,
): DockLayoutState {
    if (!isDockCardId(activeId)) return layout;
    const from = findDockArea(layout, activeId);
    if (!from) return layout;

    const overArea = areaFromDroppableId(overId);
    let to: DockAreaId;
    let toIndex: number;

    if (overArea) {
        to = overArea;
        toIndex = layout[to].length;
    } else {
        if (!isDockCardId(overId)) return layout;
        const owner = findDockArea(layout, overId);
        if (!owner) return layout;
        to = owner;
        toIndex = layout[to].indexOf(overId);
    }

    if (from === to) {
        const fromIndex = layout[from].indexOf(activeId);
        if (fromIndex === toIndex) return layout;
        const next = [...layout[from]];
        next.splice(fromIndex, 1);
        next.splice(Math.min(toIndex, next.length), 0, activeId);
        return {...layout, [from]: next};
    }

    const nextFrom = layout[from].filter((id) => id !== activeId);
    const nextTo = [...layout[to]];
    nextTo.splice(Math.min(toIndex, nextTo.length), 0, activeId);
    return {...layout, [from]: nextFrom, [to]: nextTo};
}
