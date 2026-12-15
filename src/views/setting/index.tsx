import {useMemo} from 'react';
import {useTranslation} from 'react-i18next';
import {Page} from '../../components/ui/page';
import {Slot} from '../../design';
import {petProductEnabled} from '../../config/devFeatures';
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

    /* 锚点导航与分组的 id / 标题一一对应；手机上没有导航，也不需要这份清单 */
    const anchors = useMemo<AnchorItem[]>(() => {
        const list: AnchorItem[] = [{id: 'appearance', label: t('page.setting.appearanceGroup')}];
        list.push({id: 'lyrics', label: t('page.setting.lyricsGroup')});
        if (!mobile) list.push({id: 'playback', label: t('page.setting.playbackGroup')});
        list.push(
            {id: 'source', label: t('page.setting.sourceSection')},
            {id: 'download', label: t('page.setting.download')},
        );
        if (!mobile && petProductEnabled) list.push({id: 'pet', label: t('page.setting.petSection')});
        list.push(
            {id: 'background', label: t('page.setting.backgroundGroup')},
            {id: 'storage', label: t('page.setting.storageGroup')},
            {id: 'about', label: t('page.setting.aboutGroup')},
            {id: 'developer', label: t('page.setting.developerGroup')},
        );
        return list;
    }, [mobile, t]);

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
