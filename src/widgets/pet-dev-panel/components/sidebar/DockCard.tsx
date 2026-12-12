import type {CSSProperties, ReactNode} from 'react';
import {useSortable} from '@dnd-kit/sortable';
import {CSS} from '@dnd-kit/utilities';
import {useTranslation} from 'react-i18next';
import {IconChevronDown, IconChevronRight, IconGripVertical} from '../../../../components/ui/icon';
import {cardDragId, type DockCardId} from './dock';
import styles from './Sidebar.module.css';

export interface DockCardProps {
    id: DockCardId;
    /** 已翻译标题 */
    title: string;
    count: number;
    collapsed: boolean;
    onToggle: () => void;
    /** 标题右侧的分区操作（例如「新增动画」） */
    action?: ReactNode;
    children: ReactNode;
}

/**
 * 一张可停靠的侧边栏卡片。
 *
 * - 只有左侧抓手是拖拽激活区：卡片内容里的树、滚动条不会误触发拖拽；
 * - 抓手同时是键盘拖拽的入口（dnd-kit 的 KeyboardSensor）；
 * - 拖拽中原位置保留为半透明占位，避免其它卡片跳动。
 */
export function DockCard({
                             id,
                             title,
                             count,
                             collapsed,
                             onToggle,
                             action,
                             children,
                         }: DockCardProps) {
    const {t} = useTranslation();
    const {
        attributes,
        listeners,
        setNodeRef,
        setActivatorNodeRef,
        transform,
        transition,
        isDragging,
    } = useSortable({id: cardDragId(id)});

    const style: CSSProperties = {
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.35 : undefined,
        zIndex: isDragging ? 2 : undefined,
    };

    return (
        <section
            ref={setNodeRef}
            style={style}
            className={styles.card}
            data-collapsed={collapsed || undefined}
            data-dragging={isDragging || undefined}
        >
            <header className={styles.cardHeader}>
                <button
                    ref={setActivatorNodeRef}
                    type="button"
                    className={styles.dragHandle}
                    aria-label={t('pet.studio.sidebar.dragCard', {name: title})}
                    title={t('pet.studio.sidebar.dragCard', {name: title})}
                    {...attributes}
                    {...listeners}
                >
                    <IconGripVertical size={12}/>
                </button>
                <button
                    type="button"
                    className={styles.cardToggle}
                    aria-expanded={!collapsed}
                    onClick={onToggle}
                >
                    <span className={styles.cardTitle}>{title}</span>
                    {collapsed ? <IconChevronRight size={12}/> : <IconChevronDown size={12}/>}
                    <span className={styles.cardCount}>{count}</span>
                </button>
                {!collapsed && action && <div className={styles.cardAction}>{action}</div>}
            </header>
            {!collapsed && <div className={styles.cardBody}>{children}</div>}
        </section>
    );
}
