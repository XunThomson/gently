import type {ReactNode} from 'react';
import {useDroppable} from '@dnd-kit/core';
import {SortableContext, verticalListSortingStrategy} from '@dnd-kit/sortable';
import {useTranslation} from 'react-i18next';
import {Group, Panel, Separator} from 'react-resizable-panels';
import {
    DOCK_CARDS,
    cardAreaId,
    cardDragId,
    openCardsInArea,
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
    /** 标题栏 ×：关闭这一张面板（侧边栏在最后一张关闭时隐藏） */
    onCloseCard: (id: DockCardId) => void;
    /** 当前拖拽命中的区域（图标或卡片落点共用） */
    overArea: DockAreaId | null;
    cardCount: (id: DockCardId) => number;
    renderCard: (id: DockCardId) => ReactNode;
    cardAction?: (id: DockCardId) => ReactNode;
}

/** 一个停靠区：只渲染**打开**的卡片（preview 动作没有面板） */
function DockArea({
                      area,
                      layout,
                      highlight,
                      onCloseCard,
                      cardCount,
                      renderCard,
                      cardAction,
                  }: {
    area: DockAreaId;
    layout: DockLayoutState;
    highlight: boolean;
    onCloseCard: (id: DockCardId) => void;
    cardCount: (id: DockCardId) => number;
    renderCard: (id: DockCardId) => ReactNode;
    cardAction?: (id: DockCardId) => ReactNode;
}) {
    const {t} = useTranslation();
    const {setNodeRef, isOver} = useDroppable({id: cardAreaId(area)});
    const cards = openCardsInArea(layout, area);

    return (
        <div
            ref={setNodeRef}
            className={styles.area}
            data-over={isOver || highlight || undefined}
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
                            onClose={() => onCloseCard(id)}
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
 * 一侧的工具窗口区。
 *
 * 只渲染打开的面板，没有「折叠成标题条」的中间态：
 * - 上/下两个区域都有打开面板时，中间是可拖高度；
 * - 只有一侧有打开面板时，它占满；
 * - 两张全关时由外层直接隐藏整个侧边栏。
 */
export function DockLayout({
                               side,
                               layout,
                               onCloseCard,
                               overArea,
                               cardCount,
                               renderCard,
                               cardAction,
                           }: DockLayoutProps) {
    const {t} = useTranslation();
    const topArea = `${side}-top` as DockAreaId;
    const bottomArea = `${side}-bottom` as DockAreaId;
    const topCards = openCardsInArea(layout, topArea);
    const bottomCards = openCardsInArea(layout, bottomArea);

    const hasTop = topCards.length > 0;
    const hasBottom = bottomCards.length > 0;

    const areaNode = (area: DockAreaId) => (
        <DockArea
            area={area}
            layout={layout}
            highlight={overArea === area}
            onCloseCard={onCloseCard}
            cardCount={cardCount}
            renderCard={renderCard}
            cardAction={cardAction}
        />
    );

    let content: ReactNode;
    if (hasTop && hasBottom) {
        content = (
            <Group orientation="vertical" className={styles.dockGroup}>
                <Panel id={`${side}-top`} defaultSize={55} minSize={12} className={styles.dockPanel}>
                    {areaNode(topArea)}
                </Panel>
                <Separator
                    className={styles.resizeHandle}
                    aria-label={t('pet.studio.sidebar.resizeAreas')}
                />
                <Panel id={`${side}-bottom`} defaultSize={45} minSize={12} className={styles.dockPanel}>
                    {areaNode(bottomArea)}
                </Panel>
            </Group>
        );
    } else if (hasTop) {
        content = <div className={styles.singleArea}>{areaNode(topArea)}</div>;
    } else if (hasBottom) {
        content = <div className={styles.singleArea}>{areaNode(bottomArea)}</div>;
    } else {
        content = <p className={styles.emptyDock}>{t('pet.studio.sidebar.dropHere')}</p>;
    }

    return <div className={styles.dockStack}>{content}</div>;
}
