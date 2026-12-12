import type {ReactNode} from 'react';
import {useDroppable} from '@dnd-kit/core';
import {SortableContext, verticalListSortingStrategy} from '@dnd-kit/sortable';
import {useTranslation} from 'react-i18next';
import {Group, Panel, Separator} from 'react-resizable-panels';
import {
    DOCK_CARDS,
    cardAreaId,
    cardDragId,
    cardsInArea,
    type DockAreaId,
    type DockCardId,
    type DockLayoutState,
    type DockSide,
} from './dock';
import {DockCard} from './DockCard';
import styles from './Sidebar.module.css';

export interface DockLayoutProps {
    side: DockSide;
    layout: DockLayoutState;
    onToggleCard: (id: DockCardId) => void;
    /** 当前拖拽命中的区域（图标或卡片落点共用） */
    overArea: DockAreaId | null;
    cardCount: (id: DockCardId) => number;
    renderCard: (id: DockCardId) => ReactNode;
    cardAction?: (id: DockCardId) => ReactNode;
}

/** 一个停靠区：只渲染卡片（preview 动作没有面板），顺序与活动栏共用 zone */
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
    const {setNodeRef, isOver} = useDroppable({id: cardAreaId(area)});
    const cards = cardsInArea(layout, area);

    return (
        <div
            ref={setNodeRef}
            className={styles.area}
            data-over={isOver || highlight || undefined}
            data-auto={auto || undefined}
        >
            <SortableContext
                id={cardAreaId(area)}
                items={cards.map(cardDragId)}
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

/**
 * 一侧的卡片停靠区。
 *
 * 区域是**动态**的：只有存在卡片的区域才渲染；只有上/下其中一个有内容时，
 * 它占满整个侧边栏，不会留下一个空的半区。两个区域都有内容时用
 * `react-resizable-panels` 提供可拖高度；某个区域的卡片全部折叠时，
 * 该区域收缩为标题条，另一区自动补满。
 *
 * 拖拽状态由编辑器外壳统一持有（图标与卡片共用一个 DndContext）。
 */
export function DockLayout({
                               side,
                               layout,
                               onToggleCard,
                               overArea,
                               cardCount,
                               renderCard,
                               cardAction,
                           }: DockLayoutProps) {
    const {t} = useTranslation();
    const topArea = `${side}-top` as DockAreaId;
    const bottomArea = `${side}-bottom` as DockAreaId;
    const topCards = cardsInArea(layout, topArea);
    const bottomCards = cardsInArea(layout, bottomArea);

    const hasTop = topCards.length > 0;
    const hasBottom = bottomCards.length > 0;
    const topAuto = hasTop && topCards.every((id) => layout.collapsed[id]);
    const bottomAuto = hasBottom && bottomCards.every((id) => layout.collapsed[id]);
    const resizable = hasTop && hasBottom && !topAuto && !bottomAuto;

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

    return <div className={styles.dockStack}>{content}</div>;
}
