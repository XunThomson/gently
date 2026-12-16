import {forwardRef, type InputHTMLAttributes} from 'react';
import styles from './TextInput.module.css';

export interface TextInputProps extends InputHTMLAttributes<HTMLInputElement> {
    className?: string;
    /** 默认使用设计系统样式；已有专用外观时用 unstyled，仅保留 className（与 TextArea 一致） */
    variant?: 'default' | 'unstyled';
}

/** 单行文本输入：统一宽度上限、边框与占位色，宽度跟随设置行；支持 ref 供焦点管理使用。 */
export const TextInput = forwardRef<HTMLInputElement, TextInputProps>(function TextInput(
    {className, variant = 'default', ...rest},
    ref,
) {
    return (
        <input
            ref={ref}
            {...rest}
            className={[variant === 'default' ? styles.input : '', className]
                .filter(Boolean)
                .join(' ')}
            data-theme-component="input"
            data-theme-variant={variant}
        />
    );
});

export default TextInput;
