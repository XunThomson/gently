import type {ButtonHTMLAttributes, ReactNode} from 'react';
import styles from './SettingRow.module.css';

export interface SettingRowProps
    extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'onClick' | 'type' | 'className'> {
    label: string;
    hint?: string;
    /** 右侧当前值（手机形态的选择行使用） */
    value?: string;
    /** 右侧附加节点（开关 / 箭头等） */
    right?: ReactNode;
    /** 整行可点；点击后的动作由调用方负责 */
    onClick: () => void;
    className?: string;
}

/**
 * 设置页的手机行：整行按钮（标签 + 提示 + 当前值/右侧挂件）。
 * 只作为 ToggleField / ChoiceField 的内部基础，不进入公共入口。
 */
export function SettingRow({
    label,
    hint,
    value,
    right,
    onClick,
    className,
    ...rest
}: SettingRowProps) {
    return (
        <button
            type="button"
            className={[styles.row, className].filter(Boolean).join(' ')}
            onClick={onClick}
            data-theme-component="settingRow"
            {...rest}
        >
            <span className={styles.rowText}>
                <span className={styles.rowLabel} data-theme-part="label">
                    {label}
                </span>
                {hint && (
                    <span className={styles.rowHint} data-theme-part="hint">
                        {hint}
                    </span>
                )}
            </span>
            {value !== undefined && (
                <span className={styles.rowValue} data-theme-part="value">
                    {value}
                </span>
            )}
            {right}
        </button>
    );
}

export default SettingRow;
