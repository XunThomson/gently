/**
 * 活动栏图标的分组布局：上组 / 下组，可拖拽互换。
 *
 * 只保存图标 id 与分组；图标、文案、点击行为仍由调用方提供，
 * 因此新增 / 删除图标只需要改 `items`，旧布局会自动归一化。
 */

export type ActivityGroupId = 'top' | 'bottom';

export interface ActivityGroups {
    top: string[];
    bottom: string[];
}

export interface ActivityDockEntry {
    id: string;
    /** 默认分组；首次使用或旧布局缺项时按它补齐 */
    group?: ActivityGroupId;
}

export const ACTIVITY_GROUP_PREFIX = 'activity-group:';

export function activityGroupId(group: ActivityGroupId): string {
    return `${ACTIVITY_GROUP_PREFIX}${group}`;
}

export function activityGroupFromId(id: string): ActivityGroupId | null {
    if (id === activityGroupId('top')) return 'top';
    if (id === activityGroupId('bottom')) return 'bottom';
    return null;
}

export function defaultActivityGroups(entries: ActivityDockEntry[]): ActivityGroups {
    const top: string[] = [];
    const bottom: string[] = [];
    for (const entry of entries) {
        if (entry.group === 'bottom') bottom.push(entry.id);
        else top.push(entry.id);
    }
    return {top, bottom};
}

/** 去重 / 去未知 id / 补齐缺项（以后增删图标时旧布局仍可用） */
export function normalizeActivityGroups(
    value: unknown,
    entries: ActivityDockEntry[],
): ActivityGroups {
    const known = new Set(entries.map((entry) => entry.id));
    const seen = new Set<string>();
    const take = (list: unknown): string[] => {
        if (!Array.isArray(list)) return [];
        const next: string[] = [];
        for (const item of list) {
            if (typeof item !== 'string' || !known.has(item) || seen.has(item)) continue;
            seen.add(item);
            next.push(item);
        }
        return next;
    };

    const record = value && typeof value === 'object' ? (value as Partial<ActivityGroups>) : {};
    const top = take(record.top);
    const bottom = take(record.bottom);
    for (const entry of entries) {
        if (seen.has(entry.id)) continue;
        seen.add(entry.id);
        (entry.group === 'bottom' ? bottom : top).push(entry.id);
    }
    return {top, bottom};
}

const STORAGE_KEY = 'gently:pet-studio:activity-groups';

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

export function findActivityGroup(groups: ActivityGroups, id: string): ActivityGroupId | null {
    if (groups.top.includes(id)) return 'top';
    if (groups.bottom.includes(id)) return 'bottom';
    return null;
}

/** 一次拖放的落点计算：落区域 = 追加到末尾，落图标 = 放在该图标的位置 */
export function moveActivityItem(
    groups: ActivityGroups,
    activeId: string,
    overId: string,
): ActivityGroups {
    const from = findActivityGroup(groups, activeId);
    if (!from) return groups;

    const overGroup = activityGroupFromId(overId);
    let to: ActivityGroupId;
    let toIndex: number;

    if (overGroup) {
        to = overGroup;
        toIndex = groups[to].length;
    } else {
        const owner = findActivityGroup(groups, overId);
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
    return (
        a.top.length === b.top.length &&
        a.bottom.length === b.bottom.length &&
        a.top.every((id, index) => b.top[index] === id) &&
        a.bottom.every((id, index) => b.bottom[index] === id)
    );
}
