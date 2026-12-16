import {useCallback, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {
    ActionRow,
    BadgeCell,
    Button,
    ChoiceField,
    Field,
    Hint,
    PathField,
    RangeField,
    Section,
    TextCell,
    ToggleField,
    UnderlineRadioGroup,
    register,
} from '..';
import {appConfig} from '../../config/app.config';
import {petDevToolsEnabled, petProductEnabled} from '../../config/devFeatures';
import {SUPPORTED_LANGS} from '../../i18n';
import {catalogService, isTauriHost, windowService} from '../../services';
import {useActions, usePluginState, useSelect} from '../../store';
import {resetPersistedUi} from '../../store/persist';
import {useTheme} from '../../theme';
import type {ThemeMode} from '../../theme';
import type {DownloadQualityFallback, SourceDisplayMode, SourceFilterStyle, TrackQuality} from '../../types';
import {QUALITIES_DESC, qualityLabelKey} from '../../utils/quality';
import {HomePageCard} from './home-page-card';
import {BackupCard} from './backup-card';
import {CacheSettings} from './cache-settings';
import {DataDirCard} from './data-dir-card';
import {DiagnosticsCard} from './diagnostics-card';
import sectionPartStyles from './section-parts.module.css';

const THEME_MODES: ThemeMode[] = ['light', 'dark', 'system'];
const DISPLAY_MODES: SourceDisplayMode[] = ['aggregate', 'perSource'];
const FILTER_STYLES: SourceFilterStyle[] = ['tabs', 'drawer'];

/**
 * 设置页内置分区的槽位贡献。
 *
 * 10 个内置分区全部通过 settings.sections 渲染，分区内部统一使用设计系统的
 * Section / Field / Hint / ActionRow 等控件。
 *
 * 主题、背景外观与歌词窗口观感已迁到主题页；这里只保留与主题无关的行为、
 * 数据与交互偏好，避免两个入口都能改同一套主题状态。
 */

function GeneralSection({mobile}: {mobile: boolean}) {
    const {t, i18n} = useTranslation();
    const confirmDestructive = useSelect((s) => s.ui.confirmDestructive);
    const screenDim = useSelect((s) => s.ui.screenDim);
    const discoverAutoPreview = useSelect((s) => s.ui.discoverAutoPreview);
    const {setConfirmDestructive, setScreenDim, setDiscoverAutoPreview} = useActions().ui;
    const {mode, setMode} = useTheme();
    const currentLang = (i18n.resolvedLanguage ?? 'zh').slice(0, 2);

    return (
        <Section
            id="general"
            title={t('page.setting.generalGroup')}
            description={t('page.setting.generalGroupHint')}
        >
            <ChoiceField
                label={t('page.setting.themeMode')}
                value={mode}
                onChange={(value) => setMode(value as ThemeMode)}
                options={THEME_MODES.map((value) => ({
                    value,
                    label: t(`page.setting.theme${value[0].toUpperCase()}${value.slice(1)}`),
                }))}
            />

            <ChoiceField
                label={t('page.setting.language')}
                value={currentLang}
                onChange={(value) => void i18n.changeLanguage(value)}
                options={SUPPORTED_LANGS.map((value) => ({
                    value,
                    label: t(`language.${value}`),
                }))}
            />

            <RangeField
                label={t('page.setting.screenDim')}
                hint={t('page.setting.screenDimHint')}
                min={0}
                max={30}
                step={1}
                value={screenDim}
                valueText={`${screenDim}%`}
                onChange={setScreenDim}
            />

            <ToggleField
                label={t('page.setting.confirmDestructive')}
                hint={t('page.setting.confirmHint')}
                checked={confirmDestructive}
                onChange={setConfirmDestructive}
            />

            {/* 发现页试听：手机 8 个入口里没有「发现」页，这个开关没有意义 */}
            {!mobile && (
                <ToggleField
                    label={t('page.setting.discoverPreview')}
                    hint={t('page.setting.discoverPreviewHint')}
                    checked={discoverAutoPreview}
                    onChange={setDiscoverAutoPreview}
                />
            )}
        </Section>
    );
}

function LyricsSection() {
    const {t} = useTranslation();
    const lyricsAutoSearch = useSelect((s) => s.ui.lyricsAutoSearch);
    const {setLyricsAutoSearch} = useActions().ui;

    return (
        <Section
            id="lyrics"
            title={t('page.setting.lyricsGroup')}
            description={t('page.setting.lyricsGroupHint')}
        >
            <ToggleField
                label={t('page.setting.lyricsAutoSearch')}
                hint={t('page.setting.lyricsAutoSearchHint')}
                checked={lyricsAutoSearch}
                onChange={setLyricsAutoSearch}
            />
        </Section>
    );
}

/**
 * 桌面歌词窗口的锁定行为（点击穿透）。
 * 锁定状态持久化在 localStorage，解锁只能在这里——
 * 锁定后歌词窗口自己收不到点击，靠它自己的按钮解锁是死路。
 * 背景/逐字展开等观感已迁到主题页，由共享的 LyricsWindowAppearanceFields 管理。
 */
function LyricsSettingsFields() {
    const {t} = useTranslation();
    const [lyricsLocked, setLyricsLockedState] = useState(() => windowService.desktopLyricsLocked());

    /* 先切界面状态再落盘：锁定是个开关，点下去就该立刻看到结果；
       写盘/窗口调用失败只记日志，不把开关弹回去（那会让人以为点击没生效） */
    const setLyricsLocked = useCallback((locked: boolean) => {
        setLyricsLockedState(locked);
        void windowService.setDesktopLyricsLocked(locked);
    }, []);

    return (
        <Field label={t('page.setting.lyricsLock')} hint={t('page.setting.lyricsLockHint')}>
            <UnderlineRadioGroup
                name="lyrics-lock"
                value={lyricsLocked ? 'lock' : 'free'}
                onChange={(value) => void setLyricsLocked(value === 'lock')}
                options={[
                    {value: 'free', label: t('page.setting.lyricsLockOff')},
                    {value: 'lock', label: t('page.setting.lyricsLockOn')},
                ]}
            />
        </Field>
    );
}

function PlaybackSection({mobile}: {mobile: boolean}) {
    const {t} = useTranslation();
    if (mobile) return null;

    return (
        <Section
            id="playback"
            title={t('page.setting.playbackGroup')}
            description={t('page.setting.playbackGroupHint')}
        >
            <LyricsSettingsFields/>
        </Section>
    );
}

function SourceSection() {
    const {t} = useTranslation();
    const display = useSelect((s) => s.ui.sourceDisplay);
    const filterStyle = useSelect((s) => s.ui.sourceFilterStyle);
    const preferredSource = useSelect((s) => s.ui.preferredSource);
    const preferredQuality = useSelect((s) => s.ui.preferredQuality);
    const {
        setSourceDisplay,
        setSourceFilterStyle,
        setPreferredSource,
        setPreferredQuality,
    } = useActions().ui;
    const pluginList = usePluginState().list;

    /* 可选的优先音源：store 的插件列表（桌面端来自核心），只取已启用的 */
    const activeSources = pluginList.filter((plugin) => plugin.enabled);
    /**
     * 当前生效的音源。必须经服务层拿，且返回 null 是正常状态：
     * 桌面上一个音源都没装时，这里不能抛异常，否则整页白屏。
     */
    const source = catalogService.activeSource(pluginList);

    return (
        <Section
            id="source"
            title={t('page.setting.sourceSection')}
            description={t('page.setting.sourceGroupHint')}
        >
            <ChoiceField
                label={t('page.setting.sourceDisplay')}
                value={display}
                onChange={(value) => setSourceDisplay(value as SourceDisplayMode)}
                options={DISPLAY_MODES.map((value) => ({
                    value,
                    label: t(
                        value === 'aggregate'
                            ? 'page.setting.sourceDisplayAggregate'
                            : 'page.setting.sourceDisplayPerSource',
                    ),
                }))}
            />

            <ChoiceField
                label={t('page.setting.sourceFilterStyle')}
                value={filterStyle}
                onChange={(value) => setSourceFilterStyle(value as SourceFilterStyle)}
                options={FILTER_STYLES.map((value) => ({
                    value,
                    label: t(
                        value === 'tabs'
                            ? 'page.setting.sourceFilterTabs'
                            : 'page.setting.sourceFilterDrawer',
                    ),
                }))}
            />

            <ChoiceField
                label={t('page.setting.preferredSource')}
                value={preferredSource ?? 'auto'}
                onChange={(value) => setPreferredSource(value === 'auto' ? null : value)}
                options={[
                    {value: 'auto', label: t('source.auto')},
                    ...activeSources.map((item) => ({value: item.id, label: item.name})),
                ]}
            />

            <ChoiceField
                label={t('page.setting.preferredQuality')}
                value={preferredQuality}
                onChange={(value) => setPreferredQuality(value as TrackQuality)}
                options={QUALITIES_DESC.map((value) => ({
                    value,
                    label: t(qualityLabelKey(value)),
                }))}
            />

            <Field label={t('page.setting.activeSource')}>
                {source ? (
                    <>
                        <TextCell>{source.name}</TextCell>{' '}
                        <BadgeCell tone="accent">v{source.version}</BadgeCell>
                        <TextCell tone="muted">
                            {t('source.count', {count: activeSources.length})}
                        </TextCell>
                    </>
                ) : (
                    /* 一个音源都没装：如实说「还没有安装任何插件」，不显示假音源 */
                    <TextCell tone="muted">{t('page.plugin.empty')}</TextCell>
                )}
            </Field>
        </Section>
    );
}

function DownloadSection({mobile}: {mobile: boolean}) {
    const {t} = useTranslation();
    const downloadDir = useSelect((s) => s.ui.downloadDir);
    const downloadQuality = useSelect((s) => s.ui.downloadQuality);
    const downloadQualityFallback = useSelect((s) => s.ui.downloadQualityFallback);
    const downloadMaxConcurrent = useSelect((s) => s.ui.downloadMaxConcurrent);
    const {
        setDownloadDir,
        setDownloadQuality,
        setDownloadQualityFallback,
        setDownloadMaxConcurrent,
    } = useActions().ui;

    return (
        <Section
            id="download"
            title={t('page.setting.download')}
            description={t('page.setting.downloadGroupHint')}
        >
            {/* 手机形态没有「下载目录」可填：如实说明文件落在应用私有目录 */}
            {mobile && <Hint>{t('page.setting.downloadDirMobileHint')}</Hint>}

            {/* 下载目录是一条本机路径：手机既没有可粘贴的绝对路径，也没有「在文件夹中显示」，
                所以整块不显示（文件落在应用私有目录，由系统管理）。 */}
            {!mobile && (
                <Field label={t('page.setting.downloadDir')} hint={t('page.setting.downloadDirHint')}>
                    <PathField
                        scope="download"
                        value={downloadDir}
                        onChange={setDownloadDir}
                        requireExisting
                        requireWritable
                        inputId="setting-download-dir"
                        placeholder={t('page.setting.downloadDirPlaceholder')}
                        pickerTitle={t('page.setting.downloadDir')}
                    />
                </Field>
            )}

            <ChoiceField
                label={t('page.setting.maximumConcurrentDownloads')}
                hint={t('page.setting.downloadConcurrentHint')}
                value={String(downloadMaxConcurrent)}
                onChange={(value) => setDownloadMaxConcurrent(Number(value))}
                options={appConfig.download.maxConcurrentOptions.map((value) => ({
                    value: String(value),
                    label: String(value),
                }))}
            />

            <ChoiceField
                label={t('page.setting.defaultDownloadQuality')}
                value={downloadQuality}
                onChange={(value) => setDownloadQuality(value as TrackQuality)}
                options={QUALITIES_DESC.map((value) => ({
                    value,
                    label: t(qualityLabelKey(value)),
                }))}
            />

            <ChoiceField
                label={t('page.setting.whenDownloadQualityIsMissing')}
                value={downloadQualityFallback}
                onChange={(value) => setDownloadQualityFallback(value as DownloadQualityFallback)}
                options={[
                    {value: 'lower', label: t('page.setting.downloadLowerQualityVersion')},
                    {value: 'higher', label: t('page.setting.downloadHigherQualityVersion')},
                ]}
            />
        </Section>
    );
}

function PetSection({mobile}: {mobile: boolean}) {
    const {t} = useTranslation();
    const enabled = useSelect((state) => state.ui.petEnabled);
    const {setPetEnabled} = useActions().ui;

    /* 手机还没有宠物渲染器；构建关闭时也不给假入口 */
    if (mobile || !petProductEnabled) return null;

    return (
        <Section
            id="pet"
            title={t('page.setting.petSection')}
            description={t('page.setting.petGroupHint')}
        >
            <ToggleField
                label={t('page.setting.petToggle')}
                hint={t('page.setting.petHint')}
                checked={enabled}
                onChange={setPetEnabled}
            />
            {/* 控制面板是独立窗口；入口不能只藏在宠物右键菜单里 */}
            <ActionRow>
                <Button
                    size="sm"
                    variant="ghost"
                    disabled={!enabled}
                    onClick={() => void windowService.showPetPanel()}
                >
                    {t('page.setting.petOpenPanel')}
                </Button>
                {/* 开发面板与普通宠物运行时同属 `pet` 开发态，生产构建不注册本分区。 */}
                {petDevToolsEnabled && isTauriHost() && (
                    <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => void windowService.showPetDevPanel()}
                    >
                        {t('pet.dev.open')}
                    </Button>
                )}
            </ActionRow>
            {!enabled && <Hint>{t('page.setting.petPanelNeedsEnabled')}</Hint>}
        </Section>
    );
}

/**
 * 背景的系统行为：是否跟随系统减少动态效果。背景素材、构图与展示参数在主题页。
 */
function BackgroundBehaviorFields() {
    const {t} = useTranslation();
    const playWhenReducedMotion = useSelect((s) => s.ui.background.playWhenReducedMotion);
    const {setBackgroundPlayWhenReducedMotion} = useActions().ui;

    return (
        <>
            <ChoiceField
                label={t('page.background.reducedMotionSetting')}
                value={playWhenReducedMotion ? 'play' : 'respect'}
                onChange={(value) => setBackgroundPlayWhenReducedMotion(value === 'play')}
                options={[
                    {value: 'respect', label: t('page.background.reducedMotionRespect')},
                    {value: 'play', label: t('page.background.reducedMotionPlay')},
                ]}
            />
            <Hint>{t('page.background.reducedMotionHint')}</Hint>
        </>
    );
}

function BackgroundSection({mobile}: {mobile: boolean}) {
    const {t} = useTranslation();
    return (
        <Section
            id="background"
            title={t('page.setting.backgroundGroup')}
            description={t('page.setting.backgroundGroupHint')}
        >
            <BackgroundBehaviorFields/>
            {mobile && (
                <>
                    <div className={sectionPartStyles.blockDivider}/>
                    <HomePageCard/>
                </>
            )}
        </Section>
    );
}

function StorageSection({mobile}: {mobile: boolean}) {
    const {t} = useTranslation();
    return (
        <Section
            id="storage"
            title={t('page.setting.storageGroup')}
            description={t('page.setting.storageGroupHint')}
        >
            <CacheSettings/>
            <div className={sectionPartStyles.blockDivider}/>
            <DataDirCard mobile={mobile}/>
            <div className={sectionPartStyles.blockDivider}/>
            <BackupCard/>
        </Section>
    );
}

function AboutSection() {
    const {t} = useTranslation();
    const {config} = useTheme();
    const {requestConfirm} = useActions().dialog;
    const appVersion = __APP_VERSION__;
    return (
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

            <div className={sectionPartStyles.blockDivider}/>
            <h3 className={sectionPartStyles.subTitle}>{t('page.setting.resetSection')}</h3>
            <Hint>{t('page.setting.resetHint')}</Hint>
            <ActionRow wrap>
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
            </ActionRow>
        </Section>
    );
}

function DeveloperSection() {
    const {t} = useTranslation();
    const developerMode = useSelect((state) => state.ui.developerMode);
    const {setDeveloperMode} = useActions().ui;

    return (
        <Section
            id="developer"
            title={t('page.setting.developerGroup')}
            description={t('page.setting.developerGroupHint')}
        >
            <ToggleField
                label={t('page.setting.developerMode')}
                hint={t('page.setting.developerModeHint')}
                checked={developerMode}
                onChange={setDeveloperMode}
            />
            {developerMode && (
                <>
                    <div className={sectionPartStyles.blockDivider}/>
                    <DiagnosticsCard/>
                </>
            )}
        </Section>
    );
}

export function registerSettingsContributions(): () => void {
    const disposers = [
        register(
            {
                name: 'settings.sections',
                id: 'general',
                order: 10,
                meta: {titleKey: 'page.setting.generalGroup'},
            },
            GeneralSection,
        ),
        register(
            {
                name: 'settings.sections',
                id: 'lyrics',
                order: 20,
                meta: {titleKey: 'page.setting.lyricsGroup'},
            },
            LyricsSection,
        ),
        register(
            {
                name: 'settings.sections',
                id: 'playback',
                order: 30,
                meta: {titleKey: 'page.setting.playbackGroup', desktopOnly: true},
            },
            PlaybackSection,
        ),
        register(
            {
                name: 'settings.sections',
                id: 'source',
                order: 40,
                meta: {titleKey: 'page.setting.sourceSection'},
            },
            SourceSection,
        ),
        register(
            {
                name: 'settings.sections',
                id: 'download',
                order: 50,
                meta: {titleKey: 'page.setting.download'},
            },
            DownloadSection,
        ),
        ...(petProductEnabled
            ? [
                  register(
                      {
                          name: 'settings.sections',
                          id: 'pet',
                          order: 60,
                          meta: {
                              titleKey: 'page.setting.petSection',
                              desktopOnly: true,
                          },
                      },
                      PetSection,
                  ),
              ]
            : []),
        register(
            {
                name: 'settings.sections',
                id: 'background',
                order: 70,
                meta: {titleKey: 'page.setting.backgroundGroup'},
            },
            BackgroundSection,
        ),
        register(
            {
                name: 'settings.sections',
                id: 'storage',
                order: 80,
                meta: {titleKey: 'page.setting.storageGroup'},
            },
            StorageSection,
        ),
        register(
            {
                name: 'settings.sections',
                id: 'about',
                order: 90,
                meta: {titleKey: 'page.setting.aboutGroup'},
            },
            AboutSection,
        ),
        register(
            {
                name: 'settings.sections',
                id: 'developer',
                order: 100,
                meta: {titleKey: 'page.setting.developerGroup'},
            },
            DeveloperSection,
        ),
    ];
    return () => {
        for (const dispose of disposers.reverse()) dispose();
    };
}
