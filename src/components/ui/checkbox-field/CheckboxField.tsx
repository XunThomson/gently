import type {ReactNode} from 'react';
import {Field} from '../field';
import styles from './CheckboxField.module.css';

export interface CheckboxFieldProps {
    label: string;
    checked: boolean;
    onChange: (checked: boolean) => void;
    hint?: ReactNode;
}

/** 单行复选框：标签在左，勾选框从值列左端起排。 */
export function CheckboxField({label, checked, onChange, hint}: CheckboxFieldProps) {
    return (
        <Field label={label} hint={hint} align="start">
            <input
                type="checkbox"
                className={styles.checkbox}
                checked={checked}
                aria-label={label}
                onChange={(event) => onChange(event.target.checked)}
                data-theme-component="checkbox"
            />
        </Field>
    );
}

export default CheckboxField;
