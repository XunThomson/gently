import type {ReactNode} from 'react';
import styles from './Section.module.css';

export interface SectionProps {
    /** 锚点 id：设置页左侧导航点击后滚到这里 */
    id: string;
    title: string;
    /** 组的一句话说明（组内设置的共同前提，不重复单个设置项的 hint） */
    description: string;
    children: ReactNode;
}

/**
 * 设置分组卡片：标题 + 说明 + 组内条目。
 *
 * 从设置页提升到设计系统公共入口；设置分区槽位贡献统一使用这个组件。
 */
export function Section({id, title, description, children}: SectionProps) {
    const titleId = `${id}-title`;
    return (
        <section
            id={id}
            className={styles.section}
            aria-labelledby={titleId}
            data-theme-component="section"
        >
            <header className={styles.sectionHeader}>
                <h2 id={titleId} className={styles.sectionTitle}>
                    {title}
                </h2>
                <p className={styles.sectionDesc}>{description}</p>
            </header>
            <div className={styles.sectionBody}>{children}</div>
        </section>
    );
}

export default Section;
