import {IconChevronRight, Pressable} from '../../../design';
import {useId, useState, type ReactNode} from 'react';
import styles from './customize.module.css';

export interface CustomizeGroupProps {
    id: string;
    title: string;
    description: string;
    children: ReactNode;
}

/**
 * 自定义主题项的分组卡片。
 *
 * 默认折叠：主题相关设置项很多，全部摊开会让主题市场主流程和自定义入口
 * 互相抢注意力。展开后才挂载控件，也避免背景/歌词窗口的重 hooks 在未使用时常驻。
 */
export function CustomizeGroup({id, title, description, children}: CustomizeGroupProps) {
    const [open, setOpen] = useState(false);
    const bodyId = useId();
    return (
        <section id={id} className={styles.group}>
            <Pressable
                type="button"
                className={styles.header}
                aria-expanded={open}
                aria-controls={bodyId}
                onClick={() => setOpen((value) => !value)}
            >
                <span className={styles.titles}>
                    <span className={styles.title}>{title}</span>
                    <span className={styles.description}>{description}</span>
                </span>
                <span className={styles.chevron} data-open={open} aria-hidden="true">
                    <IconChevronRight size={16}/>
                </span>
            </Pressable>
            {open && (
                <div id={bodyId} className={styles.body}>
                    {children}
                </div>
            )}
        </section>
    );
}

export default CustomizeGroup;
