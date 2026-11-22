import type {ReactNode} from 'react';
import styles from './cells.module.css';

/**
 * 表格单元格渲染器：把常见的单元格形态收敛成组件，
 * 列定义（config）只负责组合，不重复写样式。
 */

type Tone = 'default' | 'muted' | 'accent' | 'success' | 'warning' | 'danger';

export function TextCell({children, tone = 'default'}: { children: ReactNode; tone?: Tone }) {
    return <span className={styles[tone]}>{children}</span>;
}

export function BadgeCell({children, tone = 'default'}: { children: ReactNode; tone?: Tone }) {
    return <span className={`${styles.badge} ${styles[`badge_${tone}`]}`}>{children}</span>;
}

/** 进度单元格：进度条 + 文案（下载进度、热度等） */
export function ProgressCell({value, label}: { value: number; label: string }) {
    const percent = Math.round(Math.min(1, Math.max(0, value)) * 100);
    return (
        <div className={styles.progress}>
            <div className={styles.progressBar}>
                <i style={{width: `${percent}%`}}/>
            </div>
            <span className={styles.progressLabel}>{label}</span>
        </div>
    );
}

export interface RowAction {
    key: string;
    label: string;
    onClick: () => void;
    tone?: 'default' | 'primary' | 'danger';
    disabled?: boolean;
}

export function ActionsCell({
    actions,
    inlineCount,
}: {
    actions: RowAction[];
    /**
     * 只内联前 N 个动作（其余由调用方放进 ⋯）。
     *
     * 空间充足时不给（全部内联）；空间不足时由 `DataTable` 按实测宽度算出来。
     * **每行用同一个 N**：行内按钮数量一致，行高才不会一行两行参差。
     */
    inlineCount?: number;
}) {
    const shown = typeof inlineCount === 'number' ? actions.slice(0, Math.max(0, inlineCount)) : actions;
    if (shown.length === 0) return null;
    return (
        <div className={styles.actions}>
            {shown.map((action) => (
                <button
                    key={action.key}
                    type="button"
                    disabled={action.disabled}
                    className={`${styles.action} ${styles[`action_${action.tone ?? 'default'}`]}`}
                    onClick={(e) => {
                        e.stopPropagation();
                        action.onClick();
                    }}
                >
                    {action.label}
                </button>
            ))}
        </div>
    );
}
