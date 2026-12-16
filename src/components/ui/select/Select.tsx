import type {SelectHTMLAttributes} from 'react';
import styles from './Select.module.css';

export interface SelectOption {
    value: string;
    label: string;
}

export interface SelectProps
    extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'children' | 'value' | 'onChange' | 'className'> {
    options: readonly SelectOption[];
    value: string;
    onChange: (value: string) => void;
    className?: string;
}

/** 原生单选框：外观与 TextInput 对齐；选项由调用方给出，不允许裸 option。 */
export function Select({options, value, onChange, className, ...rest}: SelectProps) {
    return (
        <select
            {...rest}
            className={[styles.select, className].filter(Boolean).join(' ')}
            data-theme-component="select"
            value={value}
            onChange={(event) => onChange(event.target.value)}
        >
            {options.map((option) => (
                <option key={option.value} value={option.value}>
                    {option.label}
                </option>
            ))}
        </select>
    );
}

export default Select;
