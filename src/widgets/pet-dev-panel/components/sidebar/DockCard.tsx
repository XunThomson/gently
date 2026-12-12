import type {CSSProperties, ReactNode} from 'react';
import {useSortable} from '@dnd-kit/sortable';
import {CSS} from '@dnd-kit/utilities';
import {useTranslation} from 'react-i18next';
import {IconClose, IconGripVertical} from '../../../../components/ui/icon';
import {cardDragId, type DockCardId} from './dock';
import styles from './Sidebar.module.css';

export interface DockCardProps {
    id: DockCardId;
    /** 已翻译标题 */
    title: string;
    count: number;
    onClose: () => void;
    /** 标题右侧的分区操作（例如「新增动画」） */
    action?: ReactNode;
    children: ReactNode;
}

/**
 * 一个打开的工具窗口面板。
 *
 * 卡片没有「折叠成标题条」这一层：打开就是完整面板，关闭用标题栏的 ×
 * （或再点一次聚焦的活动栏图标），侧边栏在最后一张关闭时自动隐藏。
 * 内容里的目录树仍按自己的层级折叠，不会出现「先展开卡片再展开树」。
 *
 * - 只有左侧抓手是拖拽激活区：卡片内容里的树、滚动条不会误触发拖拽；
 * - 抓手同时是键盘拖拽的入口（dnd-kit 的 KeyboardSensor）。
 */
export function DockCard({
                             id,
                             title,
                             count,
                             onClose,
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
                <div className={styles.cardHeading}>
                    <span className={styles.cardTitle}>{title}</span>
                    <span className={styles.cardCount}>{count}</span>
                </div>
                {action && <div className={styles.cardAction}>{action}</div>}
                <button
                    type="button"
                    className={styles.cardClose}
                    aria-label={t('pet.studio.sidebar.closeCard', {name: title})}
                    title={t('pet.studio.sidebar.closeCard', {name: title})}
                    onClick={onClose}
                >
                    <IconClose size={12}/>
                </button>
            </header>
            <div className={styles.cardBody}>{children}</div>
        </section>
    );
}
