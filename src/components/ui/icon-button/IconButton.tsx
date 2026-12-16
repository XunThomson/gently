import type {ButtonHTMLAttributes, ReactNode} from 'react';
import styles from './IconButton.module.css';

export type IconButtonSize = 'sm' | 'md';
export type IconButtonVariant = 'ghost' | 'outline';

/**
 * 只有图标的按钮：必须提供可访问名称（`label` 会写进 `aria-label`，并作为默认 tooltip）。
 *
 * 颜色、圆角与尺寸全部来自主题 token；体积与 `Button` 的 sm/md 对齐，避免窗口控制、
 * 目录选择器、树形开关各画一套图标按钮。需要展示文字时用 `Button`，工具栏语义用
 * `ToolbarAction`。其余 `aria-*` / `disabled` / 事件属性继续透传给原生 button。
 */
export interface IconButtonProps
    extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label' | 'children'> {
    /** 无障碍标签 / 默认 tooltip（已翻译） */
    label: string;
    icon: ReactNode;
    size?: IconButtonSize;
    variant?: IconButtonVariant;
}

export function IconButton({
    label,
    icon,
    size = 'md',
    variant = 'ghost',
    className,
    title,
    type = 'button',
    ...rest
}: IconButtonProps) {
    return (
        <button
            type={type}
            aria-label={label}
            title={title ?? label}
            className={[styles.button, styles[variant], styles[size], className]
                .filter(Boolean)
                .join(' ')}
            data-theme-component="iconButton"
            data-theme-variant={variant}
            data-theme-size={size}
            {...rest}
        >
            {icon}
        </button>
    );
}

export default IconButton;
