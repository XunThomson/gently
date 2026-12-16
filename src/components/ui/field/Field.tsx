import type {ReactNode} from 'react';
import styles from './Field.module.css';

export interface FieldProps {
    label: ReactNode;
    /** 该行的补充说明：统一贴在行下方，样式与组内其它 hint 一致 */
    hint?: ReactNode;
    /** 值区对齐：默认靠右；复选框这类需要从控件列左端起排时用 start */
    align?: 'start' | 'end';
    children: ReactNode;
}

/**
 * 行式表单控件：左标签 + 右控件，窄屏自动上下排，下方可带一句 hint。
 *
 * 从设置页提升到设计系统公共入口；槽位贡献直接从 `src/design` 引用。
 */
export function Field({label, hint, align = 'end', children}: FieldProps) {
    return (
        <div className={styles.fieldGroup} data-theme-component="field">
            <div className={styles.field}>
                <span className={styles.label} data-theme-part="label">
                    {label}
                </span>
                <div
                    className={[styles.value, align === 'start' ? styles.valueStart : '']
                        .filter(Boolean)
                        .join(' ')}
                    data-theme-part="value"
                >
                    {children}
                </div>
            </div>
            {hint && (
                <p className={styles.hint} data-theme-part="hint">
                    {hint}
                </p>
            )}
        </div>
    );
}

export default Field;
