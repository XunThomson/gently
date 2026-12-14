import {forwardRef, type LabelHTMLAttributes} from 'react';

export interface LabelProps extends LabelHTMLAttributes<HTMLLabelElement> {}

/** 无默认视觉的原生 label 基座：登录/同意/开关行的包裹语义与文案。 */
export const Label = forwardRef<HTMLLabelElement, LabelProps>(function Label(props, ref) {
    return <label ref={ref} {...props}/>;
});

export default Label;
