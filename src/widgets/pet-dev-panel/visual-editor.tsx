import {Fragment, useRef, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {
    DndContext,
    DragOverlay,
    KeyboardSensor,
    PointerSensor,
    closestCenter,
    pointerWithin,
    useSensor,
    useSensors,
    type CollisionDetection,
    type DragEndEvent,
    type DragOverEvent,
    type DragStartEvent,
} from '@dnd-kit/core';
import {sortableKeyboardCoordinates} from '@dnd-kit/sortable';
import {LMRLayout, TMBLayout} from '../../components/layout';
import {
    IconFileJson,
    IconFolder,
    IconImage,
    IconPlay,
    IconTree,
} from '../../components/ui/icon';
import {useTheme} from '../../theme';
import {toSpecText, type DraftPet} from './draft';
import {ActivityBar, type ActivityItem} from './components/sidebar/ActivityBar';
import {
    DOCK_CARDS,
    iconDragId,
    isCardDragId,
    itemFromDragId,
    openCardsOnSide,
    resolveDropTarget,
    type DockAreaId,
    type DockCardId,
    type DockItemId,
    type DockLayoutState,
    type DockSide,
} from './components/sidebar/dock';
import {Sidebar} from './components/sidebar/Sidebar';
import styles from './pet-dev-panel.module.css';

export interface VisualEditorProps {
    draft: DraftPet;
    selectedAnimationId: string | null;
    onSelectAnimation: (id: string | null) => void;
    /** 引擎视图 / JSON 视图（View > Layout 与编辑器标签共用） */
    layoutMode: 'engine' | 'code';
    onLayoutModeChange: (mode: 'engine' | 'code') => void;
    /** 工具窗口布局：图标与卡片共用同一份 zone 顺序 */
    dock: DockLayoutState;
    /** 活动栏点视图：打开 / 聚焦 / 再点关闭这一张 */
    onActivateCard: (id: DockCardId) => void;
    /** 面板标题栏 ×：关闭这一张（侧边栏在最后一张关闭时隐藏） */
    onCloseCard: (id: DockCardId) => void;
    /**
     * 统一拖放：拖图标或拖卡片都走这一个入口。
     * `beforeItem` 来自落点 item；null 表示追加到区域末尾。
     */
    onMoveItem: (item: DockItemId, area: DockAreaId, beforeItem: DockItemId | null) => void;
    onAddAnimation: () => void;
    /** 活动栏「显示宠物」：拉起宠物窗口预览 */
    onPreview: () => void;
}

/**
 * 拖拽碰撞：优先命中的图标/卡片，忽略它背后的区域容器。
 *
 * 指针落在卡片/图标上时，`over` 是那个 item，用它决定插入位置；
 * 落在空白区域时，`over` 是区域 id，追加到末尾。
 * 指针拖到工作区之外时不能回退到 `closestCenter`，否则会吸到最近的落点；
 * 键盘拖拽没有指针坐标，才用 `closestCenter` 兜底。
 */
const windowCollision: CollisionDetection = (args) => {
    if (!args.pointerCoordinates) return closestCenter(args);
    const hits = pointerWithin(args);
    if (hits.length === 0) return [];
    const itemHit = hits.find((hit) => itemFromDragId(String(hit.id)) !== null);
    return itemHit ? [itemHit] : hits;
};

/**
 * Studio 工作区外壳：左右工具窗口条 + 左右侧边栏 + 编辑器区 + 控制台。
 *
 * 图标与卡片共用一个 DndContext，也共用一份 zone 顺序：
 * 无论拖哪一边，都是把同一个工具窗口移到目标区域的目标位置。
 */
export function VisualEditor({
                                 draft,
                                 selectedAnimationId,
                                 onSelectAnimation,
                                 layoutMode,
                                 onLayoutModeChange,
                                 dock,
                                 onActivateCard,
                                 onCloseCard,
                                 onMoveItem,
                                 onAddAnimation,
                                 onPreview,
                             }: VisualEditorProps) {
    const {t} = useTranslation();
    const {config} = useTheme();
    const ide = config.components.ide;
    const specText = toSpecText(draft);
    const specLines = specText.split('\n');

    const isCardOpen = (id: DockCardId) => dock.open[id] === true;
    const isCardActive = (id: DockCardId) => isCardOpen(id) && dock.focused === id;

    const activityItems: ActivityItem[] = [
        {
            id: 'scene',
            label: t('pet.studio.activity.scene'),
            icon: <IconTree size={ide.activityIconSize}/>,
            open: isCardOpen('scene'),
            active: isCardActive('scene'),
            onClick: () => onActivateCard('scene'),
        },
        {
            id: 'filesystem',
            label: t('pet.studio.activity.files'),
            icon: <IconFolder size={ide.activityIconSize}/>,
            open: isCardOpen('filesystem'),
            active: isCardActive('filesystem'),
            onClick: () => onActivateCard('filesystem'),
        },
        {
            id: 'assets',
            label: t('pet.studio.activity.assets'),
            icon: <IconImage size={ide.activityIconSize}/>,
            open: isCardOpen('assets'),
            active: isCardActive('assets'),
            onClick: () => onActivateCard('assets'),
        },
        {
            id: 'preview',
            label: t('pet.studio.activity.preview'),
            icon: <IconPlay size={ide.activityIconSize}/>,
            onClick: onPreview,
        },
    ];

    const leftVisible = openCardsOnSide(dock, 'left').length > 0;
    const rightVisible = openCardsOnSide(dock, 'right').length > 0;

    const [activeId, setActiveId] = useState<string | null>(null);
    const [overArea, setOverArea] = useState<DockAreaId | null>(null);
    const suppressClick = useRef(false);
    const sensors = useSensors(
        useSensor(PointerSensor, {activationConstraint: {distance: 5}}),
        useSensor(KeyboardSensor, {coordinateGetter: sortableKeyboardCoordinates}),
    );

    const activeItem = activeId
        ? activityItems.find((item) => iconDragId(item.id) === activeId) ?? null
        : null;
    const activeCardItem = activeId && isCardDragId(activeId) ? itemFromDragId(activeId) : null;
    const activeCard = activeCardItem
        ? DOCK_CARDS.find((card) => card.id === activeCardItem) ?? null
        : null;

    const finishDrag = () => {
        setActiveId(null);
        setOverArea(null);
        /* 拖拽结束后浏览器还会补一次 click，延后一拍再恢复点击 */
        window.setTimeout(() => {
            suppressClick.current = false;
        }, 0);
    };

    const handleDragStart = (event: DragStartEvent) => {
        setActiveId(String(event.active.id));
        setOverArea(null);
        suppressClick.current = true;
    };

    const handleDragOver = (event: DragOverEvent) => {
        const over = event.over;
        setOverArea(over ? resolveDropTarget(dock, String(over.id))?.area ?? null : null);
    };

    const handleDragEnd = (event: DragEndEvent) => {
        const {active, over} = event;
        if (over) {
            const item = itemFromDragId(String(active.id));
            const target = resolveDropTarget(dock, String(over.id));
            /* 落在自己的卡片/图标上（同一 item 的另一种表示）不算移动 */
            if (item && target && target.beforeItem !== item) {
                onMoveItem(item, target.area, target.beforeItem);
            }
        }
        finishDrag();
    };

    const handleActivityClick = (item: ActivityItem) => {
        if (suppressClick.current) return;
        item.onClick();
    };

    const renderActivityBar = (side: DockSide) => (
        <ActivityBar
            side={side}
            items={activityItems}
            zones={dock.zones}
            overArea={overArea}
            dragging={activeId !== null}
            onItemClick={handleActivityClick}
        />
    );

    return (
        <div className={styles.editorShell}>
            <DndContext
                sensors={sensors}
                collisionDetection={windowCollision}
                onDragStart={handleDragStart}
                onDragOver={handleDragOver}
                onDragEnd={handleDragEnd}
                onDragCancel={finishDrag}
            >
                <LMRLayout
                    config={{
                        gap: 0,
                        left: {size: 'fixed', value: ide.activityBarWidth},
                        main: {size: 'ratio', value: 1},
                        right: {size: 'fixed', value: ide.activityBarWidth},
                    }}
                    left={renderActivityBar('left')}
                    main={
                        <LMRLayout
                            className={styles.sideLayout}
                            config={{
                                gap: 4,
                                left: leftVisible
                                    ? {
                                        size: 'fixed',
                                        value: ide.sidebarWidth,
                                        min: ide.sidebarMinWidth,
                                        resizable: true,
                                    }
                                    : {size: 'hidden'},
                                main: {size: 'ratio', value: 1},
                                right: rightVisible
                                    ? {
                                        size: 'fixed',
                                        value: ide.sidebarWidth,
                                        min: ide.sidebarMinWidth,
                                        resizable: true,
                                    }
                                    : {size: 'hidden'},
                            }}
                            left={
                                leftVisible ? (
                                    <Sidebar
                                        side="left"
                                        draft={draft}
                                        selectedAnimationId={selectedAnimationId}
                                        onSelectAnimation={onSelectAnimation}
                                        onAddAnimation={onAddAnimation}
                                        layout={dock}
                                        onCloseCard={onCloseCard}
                                        overArea={overArea}
                                    />
                                ) : null
                            }
                            main={
                                <TMBLayout
                                    config={{
                                        gap: 0,
                                        top: {
                                            size: 'fixed',
                                            value: 32,
                                            resizable: false,
                                            scroll: false,
                                        },
                                        main: {size: 'ratio', value: 1},
                                        bottom: {size: 'fixed', value: 180, min: 80, max: 360},
                                    }}
                                    top={
                                        <div
                                            className={styles.editorTabs}
                                            role="tablist"
                                            aria-label={t('pet.studio.editorTabs')}
                                        >
                                            <button
                                                type="button"
                                                role="tab"
                                                aria-selected={layoutMode === 'engine'}
                                                className={styles.editorTab}
                                                data-active={layoutMode === 'engine' || undefined}
                                                onClick={() => onLayoutModeChange('engine')}
                                            >
                                                <IconImage size={13}/>
                                                <span>{t('pet.studio.editorPreviewTab')}</span>
                                            </button>
                                            <button
                                                type="button"
                                                role="tab"
                                                aria-selected={layoutMode === 'code'}
                                                className={styles.editorTab}
                                                data-active={layoutMode === 'code' || undefined}
                                                onClick={() => onLayoutModeChange('code')}
                                            >
                                                <IconFileJson size={13}/>
                                                <span>{t('pet.studio.sidebar.petJson')}</span>
                                            </button>
                                        </div>
                                    }
                                    main={
                                        layoutMode === 'code' ? (
                                            <div
                                                className={styles.codeView}
                                                role="region"
                                                aria-label={t('pet.studio.layoutCode')}
                                            >
                                                <div className={styles.codeGrid}>
                                                    {specLines.map((line, index) => (
                                                        <Fragment key={index}>
                                                            <span className={styles.codeLineNo}>
                                                                {index + 1}
                                                            </span>
                                                            <span className={styles.codeLine}>
                                                                {line || ' '}
                                                            </span>
                                                        </Fragment>
                                                    ))}
                                                </div>
                                            </div>
                                        ) : (
                                            <main className={styles.stage}>
                                                <div className={styles.stageEmpty}>
                                                    <IconImage size={30}/>
                                                    <p className={styles.stageTitle}>
                                                        {t('pet.studio.stageTitle')}
                                                    </p>
                                                    <p className={styles.stageHint}>
                                                        {t('pet.studio.stageHint')}
                                                    </p>
                                                </div>
                                            </main>
                                        )
                                    }
                                    bottom={
                                        <section
                                            className={styles.console}
                                            aria-label={t('pet.studio.console')}
                                        >
                                            <header className={styles.consoleHeader}>
                                                {t('pet.studio.console')}
                                            </header>
                                            <p className={styles.consoleEmpty}>
                                                {t('pet.studio.consoleEmpty')}
                                            </p>
                                        </section>
                                    }
                                />
                            }
                            right={
                                rightVisible ? (
                                    <Sidebar
                                        side="right"
                                        draft={draft}
                                        selectedAnimationId={selectedAnimationId}
                                        onSelectAnimation={onSelectAnimation}
                                        onAddAnimation={onAddAnimation}
                                        layout={dock}
                                        onCloseCard={onCloseCard}
                                        overArea={overArea}
                                    />
                                ) : null
                            }
                        />
                    }
                    right={renderActivityBar('right')}
                />
                <DragOverlay>
                    {activeCard ? (
                        <div className={styles.dragOverlay}>{t(activeCard.titleKey)}</div>
                    ) : activeItem ? (
                        <div className={styles.activityOverlay}>{activeItem.icon}</div>
                    ) : null}
                </DragOverlay>
            </DndContext>
        </div>
    );
}
