import {useTranslation} from 'react-i18next';
import {LMRLayout, TMBLayout} from '../../components/layout';
import {IconFolder, IconImage, IconPlay, IconTree} from '../../components/ui/icon';
import {useTheme} from '../../theme';
import {toSpecText, type DraftPet} from './draft';
import {ActivityBar} from './components/sidebar/ActivityBar';
import type {DockCardId, DockLayoutState} from './components/sidebar/dock';
import {Sidebar} from './components/sidebar/Sidebar';
import styles from './pet-dev-panel.module.css';

export interface VisualEditorProps {
    draft: DraftPet;
    selectedAnimationId: string | null;
    onSelectAnimation: (id: string | null) => void;
    /** 引擎视图 / JSON 视图（View > Layout） */
    layoutMode: 'engine' | 'code';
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

/**
 * Studio 工作区外壳：活动栏 + 场景/文件侧边栏 + 舞台 + 控制台。
 *
 * 本次只完成顶部菜单与侧边栏；舞台与右栏保留为后续运行时视口 / 属性检查器的落点，
 * 但不再放「内容区域」这类占位文案——空态本身用真实文案说明。
 */
export function VisualEditor({
                                 draft,
                                 selectedAnimationId,
                                 onSelectAnimation,
                                 layoutMode,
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

    const activityItems = [
        {
            id: 'scene',
            group: 'top' as const,
            label: t('pet.studio.activity.scene'),
            icon: <IconTree size={ide.activityIconSize}/>,
            active: dock.visible && dock.focused === 'scene',
            onClick: () => onActivateCard('scene'),
        },
        {
            id: 'files',
            group: 'top' as const,
            label: t('pet.studio.activity.files'),
            icon: <IconFolder size={ide.activityIconSize}/>,
            active: dock.visible && dock.focused === 'filesystem',
            onClick: () => onActivateCard('filesystem'),
        },
        {
            id: 'assets',
            group: 'top' as const,
            label: t('pet.studio.activity.assets'),
            icon: <IconImage size={ide.activityIconSize}/>,
            active: dock.visible && dock.focused === 'assets',
            onClick: () => onActivateCard('assets'),
        },
        {
            id: 'preview',
            group: 'bottom' as const,
            label: t('pet.studio.activity.preview'),
            icon: <IconPlay size={ide.activityIconSize}/>,
            onClick: onPreview,
        },
    ];

    return (
        <div className={styles.editorShell}>
            <LMRLayout
                config={{
                    gap: 0,
                    left: {size: 'fixed', value: ide.activityBarWidth},
                    main: {size: 'ratio', value: 1},
                    right: {size: 'fixed', value: ide.activityBarWidth},
                }}
                left={<ActivityBar items={activityItems}/>}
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
                                    main: {size: 'ratio', value: 1},
                                    bottom: {size: 'fixed', value: 180, min: 80, max: 360},
                                }}
                                main={
                                    layoutMode === 'code' ? (
                                        <pre className={styles.codePreview} aria-label={t('pet.studio.layoutCode')}>
                                            {specText}
                                        </pre>
                                    ) : (
                                        <main className={styles.stage}>
                                            <div className={styles.stageEmpty}>
                                                <IconImage size={30}/>
                                                <p className={styles.stageTitle}>{t('pet.studio.stageTitle')}</p>
                                                <p className={styles.stageHint}>{t('pet.studio.stageHint')}</p>
                                            </div>
                                        </main>
                                    )
                                }
                                bottom={
                                    <section className={styles.console} aria-label={t('pet.studio.console')}>
                                        <header className={styles.consoleHeader}>
                                            {t('pet.studio.console')}
                                        </header>
                                        <p className={styles.consoleEmpty}>{t('pet.studio.consoleEmpty')}</p>
                                    </section>
                                }
                            />
                        }
                    />
                }
                right={<aside className={styles.rightRail} aria-hidden="true"/>}
            />
        </div>
    );
}
