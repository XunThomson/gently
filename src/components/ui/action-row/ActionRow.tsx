import type {ReactNode} from 'react';
import styles from './ActionRow.module.css';

export interface ActionRowProps {
    children: ReactNode;
    /** 空间不足时换行；默认不换行，对应设置行下方的动作组 */
    wrap?: boolean;
}

/** 设置行 / 说明下方的动作按钮组：统一间距，窄窗口可选择换行。 */
export function ActionRow({children, wrap = false}: ActionRowProps) {
    return <div className={[styles.row, wrap ? styles.wrap : ''].filter(Boolean).join(' ')}>{children}</div>;
}

export default ActionRow;
