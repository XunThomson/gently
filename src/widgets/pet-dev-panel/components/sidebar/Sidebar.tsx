import {useEffect, useMemo, useState, type ReactNode} from 'react';
import {useTranslation} from 'react-i18next';
import type {TFunction} from 'i18next';
import {
    IconChevronDown,
    IconChevronRight,
    IconFileJson,
    IconFolder,
    IconFolderOpen,
    IconImage,
    IconMusic,
    IconPlus,
    IconPuzzle,
    IconRepeat,
    IconTree,
} from '../../../../components/ui/icon';
import type {DraftPet, ActionKind, ConditionKind} from '../../draft';
import {TreeView, type TreeNodeData} from './TreeView';
import styles from './Sidebar.module.css';

/* 条件 / 动作文案键必须是**字面量**：i18n 冒烟会检查「每个 key 在源码里被引用」 */
const CONDITION_KEYS: Record<ConditionKind, string> = {
    idle: 'pet.studio.cond.idle',
    playing: 'pet.studio.cond.playing',
    silentFor: 'pet.studio.cond.silentFor',
    lyricActive: 'pet.studio.cond.lyricActive',
    pointerNear: 'pet.studio.cond.pointerNear',
    clicked: 'pet.studio.cond.clicked',
    trackChanged: 'pet.studio.cond.trackChanged',
    hungry: 'pet.studio.cond.hungry',
    bondAtLeast: 'pet.studio.cond.bondAtLeast',
    walking: 'pet.studio.cond.walking',
};

const ACTION_KEYS: Record<ActionKind, string> = {
    play: 'pet.studio.act.play',
    say: 'pet.studio.act.say',
    face: 'pet.studio.act.face',
    anchor: 'pet.studio.act.anchor',
};

export interface SidebarProps {
    draft: DraftPet;
    selectedAnimationId: string | null;
    onSelectAnimation: (id: string | null) => void;
    /** 两个面板的展开态由调用方持有（View 菜单与活动栏都能改） */
    sceneOpen: boolean;
    filesOpen: boolean;
    onToggleScene: () => void;
    onToggleFiles: () => void;
    onAddAnimation: () => void;
}

/** 场景树：宠物 → 图集 / 动画 / 行为 / 过场（Godot Scene 面板的对应物） */
function buildSceneTree(draft: DraftPet, t: TFunction): TreeNodeData[] {
    const animations: TreeNodeData[] = draft.animations.map((animation) => ({
        id: `anim:${animation.id}`,
        label: animation.name || t('pet.studio.unnamed'),
        icon: <IconMusic size={14}/>,
        meta: `${animation.frames} × ${animation.frameMs}ms`,
    }));
    const behaviors: TreeNodeData[] = draft.behaviors.map((behavior) => ({
        id: `behavior:${behavior.id}`,
        label: `${t(CONDITION_KEYS[behavior.when.kind])} → ${t(ACTION_KEYS[behavior.then.kind])}`,
        icon: <IconPuzzle size={14}/>,
        meta: Number(behavior.cooldownMs) > 0 ? `${behavior.cooldownMs}ms` : undefined,
    }));
    const transitions: TreeNodeData[] = draft.transitions.map((transition) => ({
        id: `transition:${transition.id}`,
        label: `${transition.from || '—'} → ${transition.to || '—'}`,
        icon: <IconRepeat size={14}/>,
        meta: transition.animation || undefined,
    }));

    return [
        {
            id: 'scene:root',
            label: draft.name || t('pet.studio.unnamed'),
            icon: <IconTree size={15}/>,
            children: [
                {
                    id: 'scene:atlas',
                    label: draft.atlas?.file ?? t('pet.studio.sidebar.noAtlas'),
                    icon: <IconImage size={14}/>,
                    meta: draft.atlas ? draft.atlas.kind.toUpperCase() : undefined,
                },
                {
                    id: 'scene:animations',
                    label: t('pet.studio.animations'),
                    icon: <IconFolder size={14}/>,
                    children: animations,
                },
                {
                    id: 'scene:behaviors',
                    label: t('pet.studio.behaviors'),
                    icon: <IconFolder size={14}/>,
                    defaultExpanded: false,
                    children: behaviors,
                },
                {
                    id: 'scene:transitions',
                    label: t('pet.studio.transitions'),
                    icon: <IconFolder size={14}/>,
                    defaultExpanded: false,
                    children: transitions,
                },
            ],
        },
    ];
}

/** 文件树：工程目录 → pet.json / 图集 / 素材（Godot FileSystem 面板的对应物） */
function buildFileTree(draft: DraftPet, t: TFunction): TreeNodeData[] {
    const children: TreeNodeData[] = [
        {
            id: 'file:pet',
            label: t('pet.studio.sidebar.petJson'),
            icon: <IconFileJson size={14}/>,
            meta: 'JSON',
        },
    ];
    if (draft.atlas) {
        children.push({
            id: 'file:atlas',
            label: draft.atlas.file,
            icon: <IconImage size={14}/>,
            meta: draft.atlas.kind.toUpperCase(),
        });
    }
    if (draft.assets.length > 0) {
        children.push({
            id: 'files:assets',
            label: t('pet.studio.sidebar.assets'),
            icon: <IconFolder size={14}/>,
            children: draft.assets.map((asset) => ({
                id: `asset:${asset.id}`,
                label: asset.file,
                icon: <IconMusic size={14}/>,
                meta: asset.kind.toUpperCase(),
            })),
        });
    }

    return [
        {
            id: 'files:root',
            label: draft.id || 'pet',
            icon: <IconFolderOpen size={15}/>,
            children,
        },
    ];
}

function SidebarSection({title, count, open, onToggle, action, children}: {
    title: string;
    count: number;
    open: boolean;
    onToggle: () => void;
    action?: ReactNode;
    children: ReactNode;
}) {
    return (
        <section className={styles.section} data-collapsed={!open || undefined}>
            <header className={styles.sectionHeader}>
                <button
                    type="button"
                    className={styles.sectionToggle}
                    aria-expanded={open}
                    onClick={onToggle}
                >
                    {open ? <IconChevronDown size={12}/> : <IconChevronRight size={12}/>}
                    <span className={styles.sectionTitle}>{title}</span>
                    <span className={styles.sectionCount}>{count}</span>
                </button>
                {open && action}
            </header>
            {open && <div className={styles.sectionBody}>{children}</div>}
        </section>
    );
}

/**
 * Pet Studio 侧边栏：上半「场景」、下半「文件系统」，可分别折叠。
 *
 * 两棵树都从草稿派生（没有第二份数据）：动画节点点击即切换当前动画，
 * 其余节点只改变高亮；文件树是工程结构的只读视图。
 */
export function Sidebar({
                            draft,
                            selectedAnimationId,
                            onSelectAnimation,
                            sceneOpen,
                            filesOpen,
                            onToggleScene,
                            onToggleFiles,
                            onAddAnimation,
                        }: SidebarProps) {
    const {t} = useTranslation();
    const [sceneSelected, setSceneSelected] = useState<string | null>(null);
    const [fileSelected, setFileSelected] = useState<string | null>(null);

    /* 外部切换动画（菜单 / 时间轴）时，场景树高亮跟着走 */
    useEffect(() => {
        if (selectedAnimationId) setSceneSelected(`anim:${selectedAnimationId}`);
    }, [selectedAnimationId]);

    const sceneNodes = useMemo(() => buildSceneTree(draft, t), [draft, t]);
    const fileNodes = useMemo(() => buildFileTree(draft, t), [draft, t]);
    const fileCount = 1 + (draft.atlas ? 1 : 0) + draft.assets.length;

    const selectSceneNode = (node: TreeNodeData) => {
        setSceneSelected(node.id);
        if (node.id.startsWith('anim:')) onSelectAnimation(node.id.slice('anim:'.length));
    };

    return (
        <aside className={styles.sidebar} aria-label={t('pet.studio.sidebar.label')}>
            <SidebarSection
                title={t('pet.studio.sidebar.scene')}
                count={draft.animations.length}
                open={sceneOpen}
                onToggle={onToggleScene}
                action={
                    <button
                        type="button"
                        className={styles.sectionAction}
                        aria-label={t('pet.studio.sidebar.addAnimation')}
                        title={t('pet.studio.sidebar.addAnimation')}
                        onClick={onAddAnimation}
                    >
                        <IconPlus size={13}/>
                    </button>
                }
            >
                <TreeView
                    nodes={sceneNodes}
                    selectedId={sceneSelected}
                    onSelect={selectSceneNode}
                    ariaLabel={t('pet.studio.sidebar.scene')}
                />
                {draft.animations.length === 0 && (
                    <p className={styles.sidebarHint}>{t('pet.studio.sidebar.emptySceneHint')}</p>
                )}
            </SidebarSection>

            <SidebarSection
                title={t('pet.studio.sidebar.files')}
                count={fileCount}
                open={filesOpen}
                onToggle={onToggleFiles}
            >
                <TreeView
                    nodes={fileNodes}
                    selectedId={fileSelected}
                    onSelect={(node) => setFileSelected(node.id)}
                    ariaLabel={t('pet.studio.sidebar.files')}
                />
            </SidebarSection>
        </aside>
    );
}
