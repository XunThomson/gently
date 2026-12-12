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
    type DockSide,
} from './dock';
import styles from './Sidebar.module.css';

export interface DockLayoutProps {
    side: DockSide;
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
                      auto,
                      onToggleCard,
                      cardCount,
                      renderCard,
                      cardAction,
                  }: {
    area: DockAreaId;
    layout: DockLayoutState;
    highlight: boolean;
    /** 该区域所有卡片都折叠：高度随内容收缩，把空间让给另一区 */
    auto: boolean;
    onToggleCard: (id: DockCardId) => void;
    cardCount: (id: DockCardId) => number;
    renderCard: (id: DockCardId) => ReactNode;
    cardAction?: (id: DockCardId) => ReactNode;
}) {
    const {t} = useTranslation();
    const {setNodeRef, isOver} = useDroppable({id: dockAreaId(area)});
    const cards = layout.areas[area];

    return (
        <div
            ref={setNodeRef}
            className={styles.area}
            data-over={isOver || highlight || undefined}
            data-auto={auto || undefined}
        >
            <SortableContext
                id={dockAreaId(area)}
                items={cards}
                strategy={verticalListSortingStrategy}
            >
                {cards.map((id) => {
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
                })}
            </SortableContext>
        </div>
    );
}

/** 空区域的临时落点：只在拖拽时出现，松手后如果放进来卡片就变成正式区域 */
function DropZone({area}: { area: DockAreaId }) {
    const {t} = useTranslation();
    const {setNodeRef, isOver} = useDroppable({id: dockAreaId(area)});
    return (
        <div ref={setNodeRef} className={styles.dropStrip} data-over={isOver || undefined}>
            <span className={styles.dropStripHint}>{t('pet.studio.sidebar.dropHere')}</span>
        </div>
    );
}

/**
 * 侧边栏停靠区。
 *
 * 区域是**动态**的：只有存在卡片的区域才渲染；只有上/下其中一个有内容时，
 * 它占满整个侧边栏，不会留下一个空的半区。拖拽期间，空区域会在对应边缘
 * 出现一条临时落点，用来把卡片放进新区域。
 *
 * 两个区域都有内容时用 `react-resizable-panels` 提供可拖高度；某个区域的
 * 卡片全部折叠时，该区域收缩为标题条（不再占固定百分比），另一区自动补满。
 */
export function DockLayout({
                               side,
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

    const topArea = `${side}-top` as DockAreaId;
    const bottomArea = `${side}-bottom` as DockAreaId;
    const topCards = layout.areas[topArea];
    const bottomCards = layout.areas[bottomArea];

    const sensors = useSensors(
        /* 5px 才启动拖拽：滚动树、点按钮不会误触发 */
        useSensor(PointerSensor, {activationConstraint: {distance: 5}}),
        useSensor(KeyboardSensor, {coordinateGetter: sortableKeyboardCoordinates}),
    );

    const activeCard = useMemo(
        () => (activeId ? DOCK_CARDS.find((card) => card.id === activeId) ?? null : null),
        [activeId],
    );

    const hasTop = topCards.length > 0;
    const hasBottom = bottomCards.length > 0;
    const topAuto = hasTop && topCards.every((id) => layout.collapsed[id]);
    const bottomAuto = hasBottom && bottomCards.every((id) => layout.collapsed[id]);
    const resizable = hasTop && hasBottom && !topAuto && !bottomAuto;
    const dragging = activeId !== null;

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

    const areaNode = (area: DockAreaId, auto: boolean) => (
        <DockArea
            area={area}
            layout={layout}
            highlight={overArea === area}
            auto={auto}
            onToggleCard={onToggleCard}
            cardCount={cardCount}
            renderCard={renderCard}
            cardAction={cardAction}
        />
    );

    let content: ReactNode;
    if (resizable) {
        content = (
            <Group orientation="vertical" className={styles.dockGroup}>
                <Panel id={`${side}-top`} defaultSize={55} minSize={12} className={styles.dockPanel}>
                    {areaNode(topArea, false)}
                </Panel>
                <Separator
                    className={styles.resizeHandle}
                    aria-label={t('pet.studio.sidebar.resizeAreas')}
                />
                <Panel id={`${side}-bottom`} defaultSize={45} minSize={12} className={styles.dockPanel}>
                    {areaNode(bottomArea, false)}
                </Panel>
            </Group>
        );
    } else if (hasTop && hasBottom) {
        /* 至少一个区域收缩为标题条：用 flex 让展开的那一侧补满，不出现半屏空白 */
        content = (
            <div className={styles.flexStack}>
                {areaNode(topArea, topAuto)}
                {areaNode(bottomArea, bottomAuto)}
            </div>
        );
    } else if (hasTop) {
        content = <div className={styles.singleArea}>{areaNode(topArea, topAuto)}</div>;
    } else if (hasBottom) {
        content = <div className={styles.singleArea}>{areaNode(bottomArea, bottomAuto)}</div>;
    } else {
        content = <p className={styles.emptyDock}>{t('pet.studio.sidebar.dropHere')}</p>;
    }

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
            <div className={styles.dockStack}>
                {dragging && !hasTop && <DropZone area={topArea}/>}
                {content}
                {dragging && !hasBottom && <DropZone area={bottomArea}/>}
            </div>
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
