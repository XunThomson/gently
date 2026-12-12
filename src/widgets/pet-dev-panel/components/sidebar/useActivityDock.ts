import {useCallback, useEffect, useRef, useState} from 'react';
import {
    loadActivityGroups,
    moveActivityItem,
    normalizeActivityGroups,
    sameActivityGroups,
    saveActivityGroups,
    type ActivityDockEntry,
    type ActivityGroups,
} from './activityDock';

/**
 * 活动栏分组状态：随图标增删自动归一化，变更持久化到 localStorage。
 *
 * `entries` 每次渲染都是新数组，这里用 id+默认分组的签名判断结构是否变化，
 * 避免每帧都 setState。
 */
export function useActivityDock(entries: ActivityDockEntry[]) {
    const signature = entries
        .map((entry) => `${entry.id}:${entry.side ?? 'left'}:${entry.slot ?? 'top'}`)
        .join('|');
    const entriesRef = useRef(entries);
    entriesRef.current = entries;

    const [groups, setGroups] = useState<ActivityGroups>(() => loadActivityGroups(entries));

    useEffect(() => {
        saveActivityGroups(groups);
    }, [groups]);

    useEffect(() => {
        setGroups((prev) => {
            const next = normalizeActivityGroups(prev, entriesRef.current);
            return sameActivityGroups(prev, next) ? prev : next;
        });
    }, [signature]);

    const move = useCallback((activeId: string, overId: string) => {
        setGroups((prev) => {
            const next = moveActivityItem(prev, activeId, overId);
            return sameActivityGroups(prev, next) ? prev : next;
        });
    }, []);

    return {groups, move};
}
