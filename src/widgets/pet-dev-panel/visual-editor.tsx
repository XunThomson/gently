import {useRef, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {
    DndContext,
    DragOverlay,
    PointerSensor,
    pointerWithin,
    useSensor,
    useSensors,
    type CollisionDetection,
    type DragEndEvent,
    type DragOverEvent,
    type DragStartEvent,
} from '@dnd-kit/core';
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
    ACTIVITY_ZONE_PREFIX,
    activityZoneFromId,
    findActivityZone,
    type ActivityZoneId,
} from './components/sidebar/activityDock';
import {useActivityDock} from './components/sidebar/useActivityDock';
import type {DockCardId, DockLayoutState} from './components/sidebar/dock';
import {Sidebar} from './components/sidebar/Sidebar';
import styles from './pet-dev-panel.module.css';

export interface VisualEditorProps {
    draft: DraftPet;
    selectedAnimationId: string | null;
    onSelectAnimation: (id: string | null) => void;
    /** 引擎视图 / JSON 视图（View > Layout 与编辑器标签共用） */
    layoutMode: 'engine' | 'code';
    onLayoutModeChange: (mode: 'engine' | 'code') => void;
    /** 侧边栏停靠布局（区域顺序 + 折叠态 + 可见性） */
    dock: DockLayoutState;
    /** 活动栏点视图：显示 / 聚焦 / 再点收起侧边栏 */
    onActivateCard: (id: DockCardId) => void;
    /** 卡片标题栏的折叠箭头 */
    onToggleCard: (id: DockCardId) => void;
    onMoveCard: (activeId: string, overId: string) => void;
    onAddAnimation: () => void;
    /** 活动栏「显示宠物」：拉起宠物窗口预览 */
    onPreview: () => void;
}

/** 活动栏拖拽只接受指针命中；拖到编辑器/侧边栏之外即取消 */
const activityCollision: CollisionDetection = (args) => {
    if (!args.pointerCoordinates) return [];
    const hits = pointerWithin(args);
    if (hits.length === 0) return [];
    const itemHit = hits.find((hit) => !String(hit.id).startsWith(ACTIVITY_ZONE_PREFIX));
    return itemHit ? [itemHit] : hits;
};

/**
 * Studio 工作区外壳：左右工具窗口条 + 场景/文件侧边栏 + 编辑器区 + 控制台。
 *
 * 活动栏的 DndContext 放在这一层，左条与右条共享同一个上下文，
 * 图标才能从左侧拖到右侧。JetBrains 风格：工具窗口头部条 + 编辑器标签。
 */
export function VisualEditor({
                                 draft,
                                 selectedAnimationId,
                                 onSelectAnimation,
                                 layoutMode,
                                 onLayoutModeChange,
                                 dock,
                                 onActivateCard,
                                 onToggleCard,
                                 onMoveCard,
                                 onAddAnimation,
                                 onPreview,
                             }: VisualEditorProps) {
    const {t} = useTranslation();
    const {config} = useTheme();
    const ide = config.components.ide;
    const specText = toSpecText(draft);

    const activityItems: ActivityItem[] = [
        {
            id: 'scene',
            side: 'left',
            slot: 'top',
            label: t('pet.studio.activity.scene'),
            icon: <IconTree size={ide.activityIconSize}/>,
            active: dock.visible && dock.focused === 'scene',
            onClick: () => onActivateCard('scene'),
        },
        {
            id: 'files',
            side: 'left',
            slot: 'top',
            label: t('pet.studio.activity.files'),
            icon: <IconFolder size={ide.activityIconSize}/>,
            active: dock.visible && dock.focused === 'filesystem',
            onClick: () => onActivateCard('filesystem'),
        },
        {
            id: 'assets',
            side: 'left',
            slot: 'top',
            label: t('pet.studio.activity.assets'),
            icon: <IconImage size={ide.activityIconSize}/>,
            active: dock.visible && dock.focused === 'assets',
            onClick: () => onActivateCard('assets'),
        },
        {
            id: 'preview',
            side: 'left',
            slot: 'bottom',
            label: t('pet.studio.activity.preview'),
            icon: <IconPlay size={ide.activityIconSize}/>,
            onClick: onPreview,
        },
    ];

    const {groups, move} = useActivityDock(
        activityItems.map((item) => ({id: item.id, side: item.side, slot: item.slot})),
    );
    const [activeId, setActiveId] = useState<string | null>(null);
    const [overZone, setOverZone] = useState<ActivityZoneId | null>(null);
    const suppressClick = useRef(false);
    const sensors = useSensors(
        useSensor(PointerSensor, {activationConstraint: {distance: 5}}),
    );

    const activeItem = activeId
        ? activityItems.find((item) => item.id === activeId) ?? null
        : null;

    const finishActivityDrag = () => {
        setActiveId(null);
        setOverZone(null);
        /* 拖拽结束后浏览器还会补一次 click，延后一拍再恢复点击 */
        window.setTimeout(() => {
            suppressClick.current = false;
        }, 0);
    };

    const handleActivityDragStart = (event: DragStartEvent) => {
        setActiveId(String(event.active.id));
        setOverZone(null);
        suppressClick.current = true;
    };

    const handleActivityDragOver = (event: DragOverEvent) => {
        const over = event.over;
        if (!over) {
            setOverZone(null);
            return;
        }
        const id = String(over.id);
        setOverZone(activityZoneFromId(id) ?? findActivityZone(groups, id));
    };

    const handleActivityDragEnd = (event: DragEndEvent) => {
        const {active, over} = event;
        if (over) move(String(active.id), String(over.id));
        finishActivityDrag();
    };

    const handleActivityClick = (item: ActivityItem) => {
        if (suppressClick.current) return;
        item.onClick();
    };

    const renderActivityBar = (side: 'left' | 'right') => (
        <ActivityBar
            side={side}
            items={activityItems}
            groups={groups}
            overZone={overZone}
            dragging={activeId !== null}
            onItemClick={handleActivityClick}
        />
    );

    return (
        <div className={styles.editorShell}>
            <DndContext
                sensors={sensors}
                collisionDetection={activityCollision}
                onDragStart={handleActivityDragStart}
                onDragOver={handleActivityDragOver}
                onDragEnd={handleActivityDragEnd}
                onDragCancel={finishActivityDrag}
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
                            config={{
                                gap: 0,
                                left: dock.visible
                                    ? {
                                        size: 'fixed',
                                        value: ide.sidebarWidth,
                                        min: ide.sidebarMinWidth,
                                    }
                                    : {size: 'hidden'},
                                main: {size: 'ratio', value: 1},
                            }}
                            left={
                                dock.visible ? (
                                    <Sidebar
                                        draft={draft}
                                        selectedAnimationId={selectedAnimationId}
                                        onSelectAnimation={onSelectAnimation}
                                        onAddAnimation={onAddAnimation}
                                        layout={dock}
                                        onToggleCard={onToggleCard}
                                        onMoveCard={onMoveCard}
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
                                            <pre
                                                className={styles.codePreview}
                                                aria-label={t('pet.studio.layoutCode')}
                                            >
                                                {specText}
                                            </pre>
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
                        />
                    }
                    right={renderActivityBar('right')}
                />
                <DragOverlay>
                    {activeItem && (
                        <div className={styles.activityOverlay}>{activeItem.icon}</div>
                    )}
                </DragOverlay>
            </DndContext>
        </div>
    );
}
