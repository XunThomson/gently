import {forwardRef, type FormHTMLAttributes} from 'react';

export interface FormProps extends FormHTMLAttributes<HTMLFormElement> {}

/** 无默认视觉的原生 form 基座：保留提交语义与 className，子控件由设计系统组件提供。 */
export const Form = forwardRef<HTMLFormElement, FormProps>(function Form(props, ref) {
    return <form ref={ref} {...props}/>;
});

export default Form;
