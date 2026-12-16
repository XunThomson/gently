import type {ReactNode} from 'react';
import styles from './ToolbarAction.module.css';

export interface ToolbarActionProps {
    /** 无障碍标签 / tooltip 文案（已翻译） */
    label: string;
    icon: ReactNode;
    /**
     * 不传时按钮默认禁用，避免“看起来能用、点了没反应”；
     * 确实需要可点击但没有回调时显式传 `disabled: false`。
     */
    onClick?: () => void;
    pressed?: boolean;
    disabled?: boolean;
    /** 灯泡等双态动作的颜色（`on` 用 warning，`off` 用弱化文字色） */
    tone?: 'on' | 'off';
    /** 响应式收纳标记：窄窗口按 data-slot 隐藏（由主题断点决定） */
    dataSlot?: string;
    /** 在该按钮前画一条分隔符 */
    dividerBefore?: boolean;
    className?: string;
}

/** 工具栏分隔符；与按钮同属一份样式，避免跨 CSS Module 拼类名。 */
export function ToolbarDivider() {
    return <div className={styles.toolbarDivider} aria-hidden="true"/>;
}

/**
 * 工具栏图标按钮（标题栏、窗口控制组、槽位贡献共用）。
 *
 * 样式来自 `components.toolbar` 主题 token；它的 data-slot 响应式规则也在这里，
 * 所以新的标题栏动作只要使用这个控件就能自动获得同样的收纳行为。
 */
export function ToolbarAction({
    label,
    icon,
    onClick,
    pressed,
    disabled,
    tone,
    dataSlot,
    dividerBefore = false,
    className,
}: ToolbarActionProps) {
    return (
        <>
            {dividerBefore && <ToolbarDivider/>}
            <button
                type="button"
                className={[styles.toolbarButton, className].filter(Boolean).join(' ')}
                data-slot={dataSlot}
                data-tone={tone}
                data-theme-component="toolbarAction"
                aria-label={label}
                title={label}
                aria-pressed={pressed}
                disabled={disabled ?? onClick === undefined}
                onClick={onClick}
            >
                {icon}
            </button>
        </>
    );
}

export default ToolbarAction;
