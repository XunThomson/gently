import type {ReactNode} from 'react';
import {useDroppable} from '@dnd-kit/core';
import {SortableContext, useSortable, verticalListSortingStrategy} from '@dnd-kit/sortable';
import {CSS} from '@dnd-kit/utilities';
import {useTranslation} from 'react-i18next';
import {
    activityZoneFor,
    activityZoneId,
    type ActivityGroups,
    type ActivitySide,
    type ActivitySlot,
    type ActivityZoneId,
} from './activityDock';
import styles from './Sidebar.module.css';

export interface ActivityItem {
    id: string;
    /** 已翻译的悬浮提示 / 无障碍标签 */
    label: string;
    icon: ReactNode;
    /** 对应视图当前是否聚焦（侧边栏显示且是当前视图） */
    active?: boolean;
    onClick: () => void;
    /** 首次使用 / 布局缺项时默认放在哪一侧、哪一组 */
    side?: ActivitySide;
    slot?: ActivitySlot;
}

export interface ActivityBarProps {
    side: ActivitySide;
    items: ActivityItem[];
    groups: ActivityGroups;
    /** 拖拽中高亮的目标区 */
    overZone: ActivityZoneId | null;
    dragging: boolean;
    onItemClick: (item: ActivityItem) => void;
}

function SortableActivity({item, onClick}: {item: ActivityItem; onClick: () => void}) {
    const {listeners, setNodeRef, transform, transition, isDragging} = useSortable({id: item.id});
    /*
     * 拖拽监听挂在包裹层，不挂按钮本身：
     * - 按钮保留原生点击 / 键盘激活（工具窗口按钮首先是可点击按钮）；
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

function ActivityZone({
                          side,
                          slot,
                          groups,
                          items,
                          overZone,
                          dragging,
                          onItemClick,
                      }: {
    side: ActivitySide;
    slot: ActivitySlot;
    groups: ActivityGroups;
    items: Map<string, ActivityItem>;
    overZone: ActivityZoneId | null;
    dragging: boolean;
    onItemClick: (item: ActivityItem) => void;
}) {
    const zone = activityZoneFor(side, slot);
    const {setNodeRef, isOver} = useDroppable({id: activityZoneId(zone)});
    const ids = groups[zone];

    return (
        <div
            ref={setNodeRef}
            className={styles.activityGroup}
            data-side={side}
            data-slot={slot}
            data-over={isOver || overZone === zone || undefined}
        >
            <SortableContext
                id={activityZoneId(zone)}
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
            {ids.length === 0 && dragging && (
                <span className={styles.activityEmpty} aria-hidden="true"/>
            )}
        </div>
    );
}

/**
 * 单侧工具窗口条（左 / 右共用）。
 *
 * 只负责渲染某一侧的上下两个区；拖拽的 DndContext 由 `VisualEditor` 持有，
 * 这样左侧图标才能拖到右侧。
 */
export function ActivityBar({
                                side,
                                items,
                                groups,
                                overZone,
                                dragging,
                                onItemClick,
                            }: ActivityBarProps) {
    const {t} = useTranslation();
    const itemMap = new Map(items.map((item) => [item.id, item]));

    return (
        <nav
            className={styles.activityBar}
            data-side={side}
            aria-label={t(side === 'left' ? 'pet.studio.activity.leftBar' : 'pet.studio.activity.rightBar')}
        >
            <ActivityZone
                side={side}
                slot="top"
                groups={groups}
                items={itemMap}
                overZone={overZone}
                dragging={dragging}
                onItemClick={onItemClick}
            />
            <ActivityZone
                side={side}
                slot="bottom"
                groups={groups}
                items={itemMap}
                overZone={overZone}
                dragging={dragging}
                onItemClick={onItemClick}
            />
        </nav>
    );
}
