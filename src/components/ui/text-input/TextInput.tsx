import type {InputHTMLAttributes} from 'react';
import styles from './TextInput.module.css';

export interface TextInputProps extends InputHTMLAttributes<HTMLInputElement> {
    className?: string;
}

/** 单行文本输入：统一宽度上限、边框与占位色，宽度跟随设置行。 */
export function TextInput({className, ...rest}: TextInputProps) {
    return <input {...rest} className={[styles.input, className].filter(Boolean).join(' ')}/>;
}

export default TextInput;
