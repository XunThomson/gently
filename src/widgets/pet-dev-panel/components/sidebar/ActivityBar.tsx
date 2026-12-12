import {useRef, useState, type ReactNode} from 'react';
import {
    DndContext,
    DragOverlay,
    PointerSensor,
    pointerWithin,
    useDroppable,
    useSensor,
    useSensors,
    type CollisionDetection,
    type DragEndEvent,
    type DragOverEvent,
    type DragStartEvent,
} from '@dnd-kit/core';
import {
    SortableContext,
    useSortable,
    verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import {CSS} from '@dnd-kit/utilities';
import {useTranslation} from 'react-i18next';
import {
    ACTIVITY_GROUP_PREFIX,
    activityGroupFromId,
    activityGroupId,
    findActivityGroup,
    type ActivityGroupId,
} from './activityDock';
import {useActivityDock} from './useActivityDock';
import styles from './Sidebar.module.css';

export interface ActivityItem {
    id: string;
    /** 已翻译的悬浮提示 / 无障碍标签 */
    label: string;
    icon: ReactNode;
    /** 对应视图当前是否聚焦（侧边栏显示且是当前视图） */
    active?: boolean;
    onClick: () => void;
    /** 首次使用 / 布局缺项时放到上组还是下组 */
    group?: ActivityGroupId;
}

export interface ActivityBarProps {
    items: ActivityItem[];
}

/** 拖到侧边栏 / 活动栏之外松手即取消：只有指针命中图标或分组时才接受 */
const activityCollision: CollisionDetection = (args) => {
    if (!args.pointerCoordinates) return [];
    const hits = pointerWithin(args);
    if (hits.length === 0) return [];
    const itemHit = hits.find((hit) => !String(hit.id).startsWith(ACTIVITY_GROUP_PREFIX));
    return itemHit ? [itemHit] : hits;
};

function SortableActivity({item, onClick}: {item: ActivityItem; onClick: () => void}) {
    const {listeners, setNodeRef, transform, transition, isDragging} = useSortable({id: item.id});
    /*
     * 拖拽监听挂在包裹层，不挂按钮本身：
     * - 按钮保留原生点击 / 键盘激活（活动栏图标首先是可点击按钮）；
     * - 5px 才启动拖拽，普通点击不会变成拖动。
     */
    return (
        <div
            ref={setNodeRef}
            className={styles.activityItem}
            data-dragging={isDragging || undefined}
            style={{
                transform: CSS.Transform.toString(transform),
                transition,
                zIndex: isDragging ? 2 : undefined,
            }}
            onPointerDown={(event) => listeners?.onPointerDown?.(event)}
        >
            <button
                type="button"
                className={styles.activityButton}
                data-active={item.active || undefined}
                aria-pressed={item.active === true}
                aria-label={item.label}
                title={item.label}
                onClick={onClick}
            >
                {item.icon}
            </button>
        </div>
    );
}

function ActivityGroup({
                           group,
                           ids,
                           items,
                           overGroup,
                           onItemClick,
                       }: {
    group: ActivityGroupId;
    ids: string[];
    items: Map<string, ActivityItem>;
    overGroup: ActivityGroupId | null;
    onItemClick: (item: ActivityItem) => void;
}) {
    const {setNodeRef, isOver} = useDroppable({id: activityGroupId(group)});

    return (
        <div
            ref={setNodeRef}
            className={styles.activityGroup}
            data-group={group}
            data-over={isOver || overGroup === group || undefined}
        >
            <SortableContext
                id={activityGroupId(group)}
                items={ids}
                strategy={verticalListSortingStrategy}
            >
                {ids.map((id) => {
                    const item = items.get(id);
                    if (!item) return null;
                    return (
                        <SortableActivity
                            key={id}
                            item={item}
                            onClick={() => onItemClick(item)}
                        />
                    );
                })}
            </SortableContext>
            {ids.length === 0 && <span className={styles.activityEmpty} aria-hidden="true"/>}
        </div>
    );
}

/**
 * 最左侧图标导航栏（VS Code 式活动栏）。
 *
 * 图标可在上组 / 下组之间拖动换位（布局持久化），按钮本身仍负责切换视图。
 * 点击当前视图的图标会收起整个侧边栏（由 `activateCard` 决定）。
 */
export function ActivityBar({items}: ActivityBarProps) {
    const {t} = useTranslation();
    const {groups, move} = useActivityDock(
        items.map((item) => ({id: item.id, group: item.group})),
    );
    const [activeId, setActiveId] = useState<string | null>(null);
    const [overGroup, setOverGroup] = useState<ActivityGroupId | null>(null);
    const suppressClick = useRef(false);

    const sensors = useSensors(
        useSensor(PointerSensor, {activationConstraint: {distance: 5}}),
    );

    const itemMap = new Map(items.map((item) => [item.id, item]));
    const activeItem = activeId ? itemMap.get(activeId) ?? null : null;

    const finishDrag = () => {
        setActiveId(null);
        setOverGroup(null);
        /* 拖拽结束后浏览器还会补一次 click，延后一拍再恢复点击 */
        window.setTimeout(() => {
            suppressClick.current = false;
        }, 0);
    };

    const handleDragStart = (event: DragStartEvent) => {
        setActiveId(String(event.active.id));
        setOverGroup(null);
        suppressClick.current = true;
    };

    const handleDragOver = (event: DragOverEvent) => {
        const over = event.over;
        if (!over) {
            setOverGroup(null);
            return;
        }
        const id = String(over.id);
        setOverGroup(activityGroupFromId(id) ?? findActivityGroup(groups, id));
    };

    const handleDragEnd = (event: DragEndEvent) => {
        const {active, over} = event;
        if (over) move(String(active.id), String(over.id));
        finishDrag();
    };

    const handleItemClick = (item: ActivityItem) => {
        if (suppressClick.current) return;
        item.onClick();
    };

    const renderGroup = (group: ActivityGroupId) => (
        <ActivityGroup
            group={group}
            ids={groups[group]}
            items={itemMap}
            overGroup={overGroup}
            onItemClick={handleItemClick}
        />
    );

    return (
        <DndContext
            sensors={sensors}
            collisionDetection={activityCollision}
            onDragStart={handleDragStart}
            onDragOver={handleDragOver}
            onDragEnd={handleDragEnd}
            onDragCancel={finishDrag}
        >
            <nav className={styles.activityBar} aria-label={t('pet.studio.activity.label')}>
                {renderGroup('top')}
                {renderGroup('bottom')}
            </nav>
            <DragOverlay>
                {activeItem && <div className={styles.activityOverlay}>{activeItem.icon}</div>}
            </DragOverlay>
        </DndContext>
    );
}
