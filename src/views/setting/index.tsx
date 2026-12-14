import {useMemo} from 'react';
import {useTranslation} from 'react-i18next';
import {Page} from '../../components/ui/page';
import {Button} from '../../components/ui/button';
import {Slot} from '../../design';
import {TextCell} from '../../components/ui/data-table';
import {petProductEnabled} from '../../config/devFeatures';
import {useActions} from '../../store';
import {useTheme} from '../../theme';
import {resetPersistedUi} from '../../store/persist';
import {isMobilePlatform} from '../../utils/platform';
import {AnchorNav, type AnchorItem} from './components/anchor-nav';
import {Section} from './components/section';
import {Field} from './components/field';
import {CacheSettings} from './components/cache-settings';
import {DiagnosticsCard} from './components/diagnostics-card';
import {BackupCard} from './components/backup-card';
import {DataDirCard} from './components/data-dir-card';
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
    const {config} = useTheme();
    const appVersion = __APP_VERSION__;
    const {requestConfirm} = useActions().dialog;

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
        );
        return list;
    }, [mobile, t]);

    return (
        <Page title={t('page.setting.title')} subtitle={t('page.setting.subtitle')}>
            <div className={styles.layout}>
                {!mobile && <AnchorNav items={anchors} label={t('page.setting.sectionNav')}/>}

                <div className={styles.sections}>
                    {/* 设置分区槽位：已迁移的内置分区按 order 在这里渲染；
                        迁移下一个内置分区时把槽位移到新的「已迁 / 未迁」边界。 */}
                    <Slot name="settings.sections" props={{mobile}}/>

                    {/* ---------- 存储与缓存 ---------- */}
                    <Section
                        id="storage"
                        title={t('page.setting.storageGroup')}
                        description={t('page.setting.storageGroupHint')}
                    >
                        <CacheSettings/>
                        <div className={styles.blockDivider}/>
                        {/* 数据目录：默认在用户目录，可迁到别的盘（便携版默认跟着 exe 走）——
                            手机上由系统分配、不能在应用内迁移，所以只显示一句说明 */}
                        <DataDirCard mobile={mobile}/>
                        <div className={styles.blockDivider}/>
                        <BackupCard/>
                    </Section>

                    {/* ---------- 关于与诊断（危险操作放最后一组） ---------- */}
                    <Section
                        id="about"
                        title={t('page.setting.aboutGroup')}
                        description={t('page.setting.aboutGroupHint')}
                    >
                        <Field label={t('app.title')}>
                            <TextCell tone="muted">
                                {t('page.setting.version', {version: appVersion})}
                            </TextCell>
                        </Field>

                        <Field label={config.meta.name}>
                            <TextCell tone="muted">
                                {t('page.setting.version', {version: config.meta.version})}
                            </TextCell>
                        </Field>

                        {/* 本机核心诊断（浏览器下显示「浏览器模式」）——
                            诊断里有数据目录/日志目录路径与「在文件夹中显示」，手机上没有意义 */}
                        {!mobile && (
                            <>
                                <div className={styles.blockDivider}/>
                                <DiagnosticsCard/>
                            </>
                        )}

                        {/* 恢复默认设置：只清 UI 偏好（`gently:ui`），不动曲库 / 插件 / 下载 / 凭据；二次确认后重载 */}
                        <div className={styles.blockDivider}/>
                        <h3 className={styles.subTitle}>{t('page.setting.resetSection')}</h3>
                        <p className={styles.hint}>{t('page.setting.resetHint')}</p>
                        <div className={styles.actionRow}>
                            <Button
                                size="sm"
                                variant="danger"
                                onClick={() =>
                                    requestConfirm({
                                        titleKey: 'page.setting.resetConfirmTitle',
                                        descKey: 'page.setting.resetConfirmDesc',
                                        tone: 'danger',
                                        onConfirm: () => {
                                            resetPersistedUi();
                                            window.location.reload();
                                        },
                                    })
                                }
                            >
                                {t('page.setting.resetSettings')}
                            </Button>
                        </div>
                    </Section>
                </div>
            </div>
        </Page>
    );
}
