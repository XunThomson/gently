import type {ReactNode} from 'react';
import styles from './EmptyState.module.css';

export interface EmptyStateProps {
    icon?: ReactNode;
    title: string;
    hint?: string;
    className?: string;
}

/** 统一空态：替换各视图中重复的空列表提示。 */
export function EmptyState({icon, title, hint, className}: EmptyStateProps) {
    return (
        <div
            className={[styles.root, className].filter(Boolean).join(' ')}
            data-theme-component="emptyState"
        >
            {icon && (
                <div className={styles.icon} data-theme-part="icon">
                    {icon}
                </div>
            )}
            <p className={styles.title} data-theme-part="title">
                {title}
            </p>
            {hint && (
                <p className={styles.hint} data-theme-part="hint">
                    {hint}
                </p>
            )}
        </div>
    );
}

export default EmptyState;
