import {useMemo, useState, type ReactNode} from 'react';
import {
    DndContext,
    DragOverlay,
    KeyboardSensor,
    PointerSensor,
    closestCenter,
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
    sortableKeyboardCoordinates,
    verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import {Group, Panel, Separator} from 'react-resizable-panels';
import {useTranslation} from 'react-i18next';
import {IconGripVertical} from '../../../../components/ui/icon';
import {DockCard} from './DockCard';
import {
    DOCK_CARDS,
    DOCK_AREA_PREFIX,
    areaFromDroppableId,
    dockAreaId,
    findDockArea,
    isDockCardId,
    type DockAreaId,
    type DockCardId,
    type DockLayoutState,
} from './dock';
import styles from './Sidebar.module.css';

export interface DockLayoutProps {
    layout: DockLayoutState;
    onToggleCard: (id: DockCardId) => void;
    onMoveCard: (activeId: string, overId: string) => void;
    cardCount: (id: DockCardId) => number;
    renderCard: (id: DockCardId) => ReactNode;
    cardAction?: (id: DockCardId) => ReactNode;
}

/**
 * 碰撞检测：优先命中的卡片，忽略它背后的区域容器。
 *
 * 默认 `closestCenter` 在多容器里会把「区域中心」也算进来，拖到卡片上却
 * 追加到末尾；`pointerWithin` 先按指针命中，再把区域从候选里剔除，
 * 只有指针落在区域空白处时才使用区域（追加到末尾）。
 *
 * 指针拖到侧边栏之外时**不能**回退到 `closestCenter`（否则松手会把卡片
 * 吸到最近的区域）；只有键盘拖拽没有指针坐标，才用 `closestCenter` 兜底。
 */
const dockCollisionDetection: CollisionDetection = (args) => {
    if (!args.pointerCoordinates) return closestCenter(args);
    const hits = pointerWithin(args);
    if (hits.length === 0) return [];
    const cardHit = hits.find((hit) => !String(hit.id).startsWith(DOCK_AREA_PREFIX));
    return cardHit ? [cardHit] : hits;
};

function DockArea({
                      area,
                      layout,
                      highlight,
                      onToggleCard,
                      cardCount,
                      renderCard,
                      cardAction,
                  }: {
    area: DockAreaId;
    layout: DockLayoutState;
    highlight: boolean;
    onToggleCard: (id: DockCardId) => void;
    cardCount: (id: DockCardId) => number;
    renderCard: (id: DockCardId) => ReactNode;
    cardAction?: (id: DockCardId) => ReactNode;
}) {
    const {t} = useTranslation();
    const {setNodeRef, isOver} = useDroppable({id: dockAreaId(area)});
    const cards = layout[area];

    return (
        <div ref={setNodeRef} className={styles.area} data-over={isOver || highlight || undefined}>
            <SortableContext
                id={dockAreaId(area)}
                items={cards}
                strategy={verticalListSortingStrategy}
            >
                {cards.length === 0 ? (
                    <p className={styles.dropHint}>{t('pet.studio.sidebar.dropHere')}</p>
                ) : (
                    cards.map((id) => {
                        const def = DOCK_CARDS.find((card) => card.id === id);
                        if (!def) return null;
                        const title = t(def.titleKey);
                        return (
                            <DockCard
                                key={id}
                                id={id}
                                title={title}
                                count={cardCount(id)}
                                collapsed={layout.collapsed[id]}
                                onToggle={() => onToggleCard(id)}
                                action={cardAction?.(id)}
                            >
                                {renderCard(id)}
                            </DockCard>
                        );
                    })
                )}
            </SortableContext>
        </div>
    );
}

/**
 * 侧边栏停靠区：上下两个可调整高度的区域 + 卡片拖拽。
 *
 * 卡片只能在侧边栏内部移动（当前需求）；拖出成独立窗口属于更重的 Dock 系统，
 * 不在这一轮范围内。区域高度由 `react-resizable-panels` 负责，顺序由
 * `useDockLayout` 的状态驱动并持久化。
 */
export function DockLayout({
                               layout,
                               onToggleCard,
                               onMoveCard,
                               cardCount,
                               renderCard,
                               cardAction,
                           }: DockLayoutProps) {
    const {t} = useTranslation();
    const [activeId, setActiveId] = useState<string | null>(null);
    const [overArea, setOverArea] = useState<DockAreaId | null>(null);

    const sensors = useSensors(
        /* 5px 才启动拖拽：滚动树、点按钮不会误触发 */
        useSensor(PointerSensor, {activationConstraint: {distance: 5}}),
        useSensor(KeyboardSensor, {coordinateGetter: sortableKeyboardCoordinates}),
    );

    const activeCard = useMemo(
        () => (activeId ? DOCK_CARDS.find((card) => card.id === activeId) ?? null : null),
        [activeId],
    );

    const handleDragStart = (event: DragStartEvent) => {
        setActiveId(String(event.active.id));
        setOverArea(null);
    };

    /* 指针落在卡片上时，`useDroppable` 只认卡片；这里再把目标卡片换算成
       区域，让整个目标区域都亮起「可放置」的底色。 */
    const handleDragOver = (event: DragOverEvent) => {
        const {over} = event;
        if (!over) {
            setOverArea(null);
            return;
        }
        const id = String(over.id);
        setOverArea(
            areaFromDroppableId(id) ?? (isDockCardId(id) ? findDockArea(layout, id) : null),
        );
    };

    const handleDragEnd = (event: DragEndEvent) => {
        setActiveId(null);
        setOverArea(null);
        const {active, over} = event;
        if (!over) return;
        onMoveCard(String(active.id), String(over.id));
    };

    return (
        <DndContext
            sensors={sensors}
            collisionDetection={dockCollisionDetection}
            onDragStart={handleDragStart}
            onDragOver={handleDragOver}
            onDragEnd={handleDragEnd}
            onDragCancel={() => {
                setActiveId(null);
                setOverArea(null);
            }}
        >
            <Group orientation="vertical" className={styles.dockGroup}>
                <Panel id="top" defaultSize={55} minSize={12} className={styles.dockPanel}>
                    <DockArea
                        area="top"
                        layout={layout}
                        highlight={overArea === 'top'}
                        onToggleCard={onToggleCard}
                        cardCount={cardCount}
                        renderCard={renderCard}
                        cardAction={cardAction}
                    />
                </Panel>
                <Separator
                    className={styles.resizeHandle}
                    aria-label={t('pet.studio.sidebar.resizeAreas')}
                />
                <Panel id="bottom" defaultSize={45} minSize={12} className={styles.dockPanel}>
                    <DockArea
                        area="bottom"
                        layout={layout}
                        highlight={overArea === 'bottom'}
                        onToggleCard={onToggleCard}
                        cardCount={cardCount}
                        renderCard={renderCard}
                        cardAction={cardAction}
                    />
                </Panel>
            </Group>
            <DragOverlay>
                {activeCard && (
                    <div className={styles.dragOverlay}>
                        <IconGripVertical size={12}/>
                        <span className={styles.cardTitle}>{t(activeCard.titleKey)}</span>
                        <span className={styles.cardCount}>{cardCount(activeCard.id)}</span>
                    </div>
                )}
            </DragOverlay>
        </DndContext>
    );
}
