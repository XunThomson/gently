import type {ReactNode} from 'react';
import {useDroppable} from '@dnd-kit/core';
import {SortableContext, useSortable, verticalListSortingStrategy} from '@dnd-kit/sortable';
import {CSS} from '@dnd-kit/utilities';
import {useTranslation} from 'react-i18next';
import {
    iconDragId,
    iconZoneId,
    type DockAreaId,
    type DockItemId,
    type DockLayoutState,
    type DockSide,
} from './dock';
import styles from './Sidebar.module.css';

export interface ActivityItem {
    id: DockItemId;
    /** 已翻译的悬浮提示 / 无障碍标签 */
    label: string;
    icon: ReactNode;
    /** 面板当前打开（选中态） */
    open?: boolean;
    /** 当前聚焦（蓝色聚焦态） */
    active?: boolean;
    onClick: () => void;
}

export interface ActivityBarProps {
    side: DockSide;
    items: ActivityItem[];
    /** 与侧边栏卡片共用的 zone 顺序 */
    zones: DockLayoutState['zones'];
    /** 拖拽中高亮的目标区（图标区与卡片区共用） */
    overArea: DockAreaId | null;
    dragging: boolean;
    onItemClick: (item: ActivityItem) => void;
}

function SortableActivity({item, onClick}: {item: ActivityItem; onClick: () => void}) {
    const {listeners, setNodeRef, transform, transition, isDragging} = useSortable({
        id: iconDragId(item.id),
    });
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
                data-open={item.open || undefined}
                data-active={item.active || undefined}
                aria-pressed={item.open === true}
                aria-current={item.active ? 'true' : undefined}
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
                          zones,
                          items,
                          overArea,
                          dragging,
                          onItemClick,
                      }: {
    side: DockSide;
    slot: 'top' | 'bottom';
    zones: DockLayoutState['zones'];
    items: Map<DockItemId, ActivityItem>;
    overArea: DockAreaId | null;
    dragging: boolean;
    onItemClick: (item: ActivityItem) => void;
}) {
    const area = `${side}-${slot}` as DockAreaId;
    const {setNodeRef, isOver} = useDroppable({id: iconZoneId(area)});
    const ids = zones[area];

    return (
        <div
            ref={setNodeRef}
            className={styles.activityGroup}
            data-side={side}
            data-slot={slot}
            data-over={isOver || overArea === area || undefined}
        >
            <SortableContext
                id={iconZoneId(area)}
                items={ids.map(iconDragId)}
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
 * 图标和卡片读同一份 zones；拖动图标或拖动卡片都由 `VisualEditor` 的统一
 * DndContext 处理，落到同一个 (区域, 位置)。
 */
export function ActivityBar({
                                side,
                                items,
                                zones,
                                overArea,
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
                zones={zones}
                items={itemMap}
                overArea={overArea}
                dragging={dragging}
                onItemClick={onItemClick}
            />
            <ActivityZone
                side={side}
                slot="bottom"
                zones={zones}
                items={itemMap}
                overArea={overArea}
                dragging={dragging}
                onItemClick={onItemClick}
            />
        </nav>
    );
}
