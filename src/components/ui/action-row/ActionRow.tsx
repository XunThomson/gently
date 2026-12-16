import type {ReactNode} from 'react';
import styles from './ActionRow.module.css';

/** 主轴对齐（随 dir 自动镜像 RTL） */
export type ActionRowJustify = 'start' | 'center' | 'end' | 'between' | 'around' | 'evenly';
/** 交叉轴对齐 */
export type ActionRowAlign = 'start' | 'center' | 'end' | 'stretch';

export interface ActionRowProps {
    children: ReactNode;
    /** 空间不足时换行；默认不换行，对应设置行下方的动作组 */
    wrap?: boolean;
    /** 主轴对齐，默认 start。start/end 会随 dir 自动镜像 */
    justify?: ActionRowJustify;
    /** 交叉轴对齐，默认 center */
    align?: ActionRowAlign;
    /** 排布方向（可继承）；传 rtl 时整体镜像，用于 RTL 语言环境 */
    dir?: 'ltr' | 'rtl';
    /** 反转主轴顺序（row-reverse），用于「主按钮靠右」等场景；与 dir 叠加生效 */
    reverse?: boolean;
}

const JUSTIFY_CLASS: Record<ActionRowJustify, string> = {
    start: styles.justifyStart,
    center: styles.justifyCenter,
    end: styles.justifyEnd,
    between: styles.justifyBetween,
    around: styles.justifyAround,
    evenly: styles.justifyEvenly,
};

const ALIGN_CLASS: Record<ActionRowAlign, string> = {
    start: styles.alignStart,
    center: styles.alignCenter,
    end: styles.alignEnd,
    stretch: styles.alignStretch,
};

/**
 * 设置行 / 说明下方的动作按钮组：统一间距，支持对齐、换行、RTL 镜像与顺序反转。
 *
 * 用法参考：
 * - 默认：`<ActionRow>...</ActionRow>` — 左对齐、垂直居中
 * - 居中：`<ActionRow justify="center">...</ActionRow>`
 * - 主按钮靠右：`<ActionRow justify="end">...</ActionRow>`
 * - 两端分布：`<ActionRow justify="between">...</ActionRow>`
 * - RTL 环境：`<ActionRow dir="rtl">...</ActionRow>`（对齐方向自动镜像）
 * - 顺序反转（按钮内容仍 LTR）：`<ActionRow reverse>...</ActionRow>`
 */
export function ActionRow({
                              children,
                              wrap = false,
                              justify = 'start',
                              align = 'center',
                              dir,
                              reverse = false,
                          }: ActionRowProps) {
    const className = [
        styles.row,
        wrap ? styles.wrap : '',
        reverse ? styles.reverse : '',
        JUSTIFY_CLASS[justify],
        ALIGN_CLASS[align],
    ]
        .filter(Boolean)
        .join(' ');

    return (
        <div className={className} dir={dir} data-theme-component="actionRow">
            {children}
        </div>
    );
}

export default ActionRow;