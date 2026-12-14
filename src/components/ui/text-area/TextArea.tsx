import type {TextareaHTMLAttributes} from 'react';
import styles from './TextArea.module.css';

export interface TextAreaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
    className?: string;
}

/** 多行文本输入：用于预设 JSON 等长文本，等宽字体并允许竖向拉伸。 */
export function TextArea({className, ...rest}: TextAreaProps) {
    return <textarea {...rest} className={[styles.textarea, className].filter(Boolean).join(' ')}/>;
}

export default TextArea;
