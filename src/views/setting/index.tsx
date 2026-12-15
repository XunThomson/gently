import {useMemo} from 'react';
import {useTranslation} from 'react-i18next';
import {Page} from '../../components/ui/page';
import {defaultRegistry, Slot} from '../../design';
import {isMobilePlatform} from '../../utils/platform';
import {AnchorNav, type AnchorItem} from './components/anchor-nav';
import styles from './setting.module.css';

/**
 * 设置视图：按语义分组的设置页。
 *
 * 分组顺序是固定的（外观与语言 → 播放与歌词 → 音源与音质 → 下载 → 宠物 →
 * 背景与主页 → 存储与缓存 → 关于与诊断），桌面左侧有分组锚点导航，
 * 窄窗口 / 手机退化成单列（手机上桌面专属的组整组隐藏）。
 *
 * 每个分组是一张卡片（`Section`），组内只有「行」（`Field`）；子块用
 * subTitle + 分隔线，不再套第二层卡片。
 */
export default function SettingView() {
    const {t} = useTranslation();

    /* 手机形态：桌面专有的设置项一律不显示（用户反馈 R121「大量 desktop 专有名词与设置项」）：
       宠物窗口、桌面歌词窗口、网页壁纸助手、诊断里的路径与「在文件夹中显示」、
       数据目录迁移——这些在手机上要么没有那个窗口，要么根本没有「路径」这个概念。 */
    const mobile = isMobilePlatform();

    /* 锚点导航从 settings.sections 注册表生成：新贡献只要带 meta.titleKey 就自动进入导航，
       不再在页面里手写一份与注册项平行的 id/标题表。手机端没有导航，只过滤桌面专属入口。 */
    const anchors = useMemo<AnchorItem[]>(
        () =>
            defaultRegistry
                .getEntries('settings.sections')
                .filter(
                    (entry) =>
                        typeof entry.id === 'string' &&
                        entry.id.length > 0 &&
                        (!mobile || !entry.meta.desktopOnly),
                )
                .map((entry) => ({
                    id: entry.id as string,
                    label: entry.meta.titleKey ? t(entry.meta.titleKey) : (entry.id as string),
                })),
        [mobile, t],
    );

    return (
        <Page title={t('page.setting.title')} subtitle={t('page.setting.subtitle')}>
            <div className={styles.layout}>
                {!mobile && <AnchorNav items={anchors} label={t('page.setting.sectionNav')}/>}

                <div className={styles.sections}>
                    {/* 设置分区槽位：全部内置分区按 order 在这里渲染；外部设置贡献默认排到页尾。 */}
                    <Slot name="settings.sections" props={{mobile}}/>
                </div>
            </div>
        </Page>
    );
}
