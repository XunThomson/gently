import type {ReactNode} from 'react';
import styles from './Hint.module.css';

export interface HintProps {
    children: ReactNode;
}

/**
 * 行下方或分区里的补充说明文字。
 * 从设置页的 `.hint` 样式提升而来；新槽位贡献使用它，不再直接拼 CSS 类名。
 */
export function Hint({children}: HintProps) {
    return (
        <p className={styles.hint} data-theme-component="hint">
            {children}
        </p>
    );
}

export default Hint;
