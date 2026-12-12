/**
 * 活动栏图标的分组布局：左 / 右两侧 × 上 / 下两组，可跨区拖拽。
 *
 * 只保存图标 id 与所在区；图标、文案、点击行为仍由调用方提供，
 * 因此新增 / 删除图标只需要改 `items`，旧布局会自动归一化。
 */

export type ActivitySide = 'left' | 'right';
export type ActivitySlot = 'top' | 'bottom';
export type ActivityZoneId = `${ActivitySide}-${ActivitySlot}`;

export const ACTIVITY_ZONES: ActivityZoneId[] = [
    'left-top',
    'left-bottom',
    'right-top',
    'right-bottom',
];

export interface ActivityGroups {
    'left-top': string[];
    'left-bottom': string[];
    'right-top': string[];
    'right-bottom': string[];
}

export interface ActivityDockEntry {
    id: string;
    /** 默认所在侧；首次使用或旧布局缺项时按它补齐 */
    side?: ActivitySide;
    /** 默认所在组 */
    slot?: ActivitySlot;
}

export const ACTIVITY_ZONE_PREFIX = 'activity-zone:';

export function activityZoneId(zone: ActivityZoneId): string {
    return `${ACTIVITY_ZONE_PREFIX}${zone}`;
}

export function activityZoneFromId(id: string): ActivityZoneId | null {
    const value = id.startsWith(ACTIVITY_ZONE_PREFIX) ? id.slice(ACTIVITY_ZONE_PREFIX.length) : '';
    return (ACTIVITY_ZONES as string[]).includes(value) ? (value as ActivityZoneId) : null;
}

export function activityZoneFor(side: ActivitySide, slot: ActivitySlot): ActivityZoneId {
    return `${side}-${slot}`;
}

function emptyGroups(): ActivityGroups {
    return {'left-top': [], 'left-bottom': [], 'right-top': [], 'right-bottom': []};
}

function defaultZone(entry: ActivityDockEntry): ActivityZoneId {
    return activityZoneFor(entry.side ?? 'left', entry.slot ?? 'top');
}

export function defaultActivityGroups(entries: ActivityDockEntry[]): ActivityGroups {
    const groups = emptyGroups();
    for (const entry of entries) groups[defaultZone(entry)].push(entry.id);
    return groups;
}

/** 去重 / 去未知 id / 补齐缺项（以后增删图标时旧布局仍可用） */
export function normalizeActivityGroups(
    value: unknown,
    entries: ActivityDockEntry[],
): ActivityGroups {
    const known = new Set(entries.map((entry) => entry.id));
    const seen = new Set<string>();
    const groups = emptyGroups();
    const record = value && typeof value === 'object' ? (value as Partial<ActivityGroups>) : {};

    for (const zone of ACTIVITY_ZONES) {
        const list = record[zone];
        if (!Array.isArray(list)) continue;
        for (const item of list) {
            if (typeof item !== 'string' || !known.has(item) || seen.has(item)) continue;
            seen.add(item);
            groups[zone].push(item);
        }
    }

    for (const entry of entries) {
        if (seen.has(entry.id)) continue;
        seen.add(entry.id);
        groups[defaultZone(entry)].push(entry.id);
    }
    return groups;
}

const STORAGE_KEY = 'gently:pet-studio:activity-zones';

export function loadActivityGroups(entries: ActivityDockEntry[]): ActivityGroups {
    if (typeof window === 'undefined') return defaultActivityGroups(entries);
    try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (!raw) return defaultActivityGroups(entries);
        return normalizeActivityGroups(JSON.parse(raw), entries);
    } catch {
        return defaultActivityGroups(entries);
    }
}

export function saveActivityGroups(groups: ActivityGroups): void {
    if (typeof window === 'undefined') return;
    try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(groups));
    } catch {
        /* 存储不可用时布局仍然生效，只是不持久化 */
    }
}

export function findActivityZone(groups: ActivityGroups, id: string): ActivityZoneId | null {
    for (const zone of ACTIVITY_ZONES) {
        if (groups[zone].includes(id)) return zone;
    }
    return null;
}

/** 一次拖放的落点计算：落区域 = 追加到末尾，落图标 = 放在该图标的位置 */
export function moveActivityItem(
    groups: ActivityGroups,
    activeId: string,
    overId: string,
): ActivityGroups {
    const from = findActivityZone(groups, activeId);
    if (!from) return groups;

    const overZone = activityZoneFromId(overId);
    let to: ActivityZoneId;
    let toIndex: number;

    if (overZone) {
        to = overZone;
        toIndex = groups[to].length;
    } else {
        const owner = findActivityZone(groups, overId);
        if (!owner) return groups;
        to = owner;
        toIndex = groups[to].indexOf(overId);
    }

    if (from === to) {
        const fromIndex = groups[from].indexOf(activeId);
        if (fromIndex === toIndex) return groups;
        const next = [...groups[from]];
        next.splice(fromIndex, 1);
        next.splice(Math.min(toIndex, next.length), 0, activeId);
        return {...groups, [from]: next};
    }

    const nextFrom = groups[from].filter((id) => id !== activeId);
    const nextTo = [...groups[to]];
    nextTo.splice(Math.min(toIndex, nextTo.length), 0, activeId);
    return {...groups, [from]: nextFrom, [to]: nextTo};
}

export function sameActivityGroups(a: ActivityGroups, b: ActivityGroups): boolean {
    return ACTIVITY_ZONES.every(
        (zone) =>
            a[zone].length === b[zone].length &&
            a[zone].every((id, index) => b[zone][index] === id),
    );
}
