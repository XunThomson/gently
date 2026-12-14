import {forwardRef, type ButtonHTMLAttributes} from 'react';

export interface PressableProps extends ButtonHTMLAttributes<HTMLButtonElement> {}

/**
 * 无默认视觉的按钮基座：只提供 `type="button"` 默认值与 ref 转发，
 * 外观完全由调用方的 CSS Module 决定。
 *
 * 只用于已经有专用视觉的控件（列表行、导航项、图标按钮等）；标准文字按钮用
 * `Button`，工具栏按钮用 `ToolbarAction`。新槽位贡献优先使用有完整视觉的控件。
 */
export const Pressable = forwardRef<HTMLButtonElement, PressableProps>(function Pressable(
    {type = 'button', ...rest},
    ref,
) {
    return <button ref={ref} type={type} {...rest}/>;
});

export default Pressable;
