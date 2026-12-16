import type {ReactNode} from 'react';
import {Field} from '../field';
import styles from './RangeField.module.css';

export interface RangeFieldProps {
    label: string;
    hint?: ReactNode;
    min: number;
    max: number;
    step: number;
    value: number;
    /** 右侧的当前值文本（百分比 / 倍率 / 像素） */
    valueText: ReactNode;
    onChange: (value: number) => void;
}

/** 带标签与当前值文本的滑杆行；滑杆和值文本共用同一行布局。 */
export function RangeField({
    label,
    hint,
    min,
    max,
    step,
    value,
    valueText,
    onChange,
}: RangeFieldProps) {
    return (
        <Field label={label} hint={hint}>
            <input
                type="range"
                className={styles.range}
                min={min}
                max={max}
                step={step}
                value={value}
                aria-label={label}
                onChange={(event) => onChange(Number(event.target.value))}
                data-theme-component="range"
            />
            <span className={styles.valueText}>{valueText}</span>
        </Field>
    );
}

export default RangeField;
