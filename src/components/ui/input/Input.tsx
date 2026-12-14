import {forwardRef, type InputHTMLAttributes} from 'react';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {}

/**
 * 无默认视觉的原生 input 基座（保留调用方 className 与 ref）。
 *
 * 用于已有专用视觉的旧视图控件（搜索框、内联复选框、滑杆、文件选择等）。
 * 标准表单输入用 `TextInput` / `TextArea` / `Select` / `RangeField` / `CheckboxField`。
 */
export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(props, ref) {
    return <input ref={ref} {...props}/>;
});

export default Input;
