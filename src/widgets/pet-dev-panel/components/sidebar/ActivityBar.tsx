import type {ReactNode} from 'react';
import {useTranslation} from 'react-i18next';
import styles from './Sidebar.module.css';

export interface ActivityItem {
    id: string;
    /** 已翻译的悬浮提示 / 无障碍标签 */
    label: string;
    icon: ReactNode;
    /** 对应面板当前是否展开 */
    active?: boolean;
    onClick: () => void;
}

export interface ActivityBarProps {
    top: ActivityItem[];
    bottom?: ActivityItem[];
}

/**
 * 最左侧图标导航栏（VS Code 式活动栏）。
 *
 * 它只负责「切换面板」与少量全局动作，不承载具体内容；
 * 按钮全部有 `aria-pressed` / `title`，不存在「看起来能点但没反应」的项。
 */
export function ActivityBar({top, bottom}: ActivityBarProps) {
    const {t} = useTranslation();

    const renderItem = (item: ActivityItem) => (
        <button
            key={item.id}
            type="button"
            className={styles.activityButton}
            data-active={item.active || undefined}
            aria-pressed={item.active === true}
            aria-label={item.label}
            title={item.label}
            onClick={item.onClick}
        >
            {item.icon}
        </button>
    );

    return (
        <nav className={styles.activityBar} aria-label={t('pet.studio.activity.label')}>
            <div className={styles.activityGroup}>{top.map(renderItem)}</div>
            <div className={styles.activitySpacer}/>
            {bottom && bottom.length > 0 && (
                <div className={styles.activityGroup}>{bottom.map(renderItem)}</div>
            )}
        </nav>
    );
}
