import type {TextareaHTMLAttributes} from 'react';
import styles from './TextArea.module.css';

export interface TextAreaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
    className?: string;
    /** 默认使用设计系统样式；旧视图已有专用外观时用 unstyled，仅保留 className */
    variant?: 'default' | 'unstyled';
}

/** 多行文本输入：用于预设 JSON 等长文本，等宽字体并允许竖向拉伸。 */
export function TextArea({className, variant = 'default', ...rest}: TextAreaProps) {
    return (
        <textarea
            {...rest}
            className={[variant === 'default' ? styles.textarea : '', className]
                .filter(Boolean)
                .join(' ')}
            data-theme-component="textArea"
            data-theme-variant={variant}
        />
    );
}

export default TextArea;
