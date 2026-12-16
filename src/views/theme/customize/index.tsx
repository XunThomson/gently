import {Button, LyricsWindowAppearanceFields, Page} from '../../../design';
import {useTranslation} from 'react-i18next';
import {useNavigate} from 'react-router';
import {isMobilePlatform} from '../../../utils/platform';
import {useTheme} from '../../../theme';
import {ThemeBackgroundPanel} from '../components/background-panel';
import {ThemeLayerFields} from '../components/theme-layer-fields';
import {ThemePreviewControls} from '../components/theme-preview-controls';
import {WallpaperAssistant} from '../components/wallpaper-assistant';
import styles from './customize.module.css';
import {CustomizeGroup} from './customize-group';

/**
 * 自定义主题项：主题市场下的独立编辑页。
 *
 * 这里不管理系统主题模式（那在设置页）；只编辑当前主题的可视覆盖。
 * 分组默认折叠——每个分组都有相对独立的主题域，展开一个再调整，避免页面
 * 变成另一张"设置总页"。
 */
export default function ThemeCustomizeView() {
    const {t} = useTranslation();
    const navigate = useNavigate();
    const {skin} = useTheme();
    const mobile = isMobilePlatform();

    return (
        <Page
            title={t('page.theme.customizeTitle')}
            subtitle={t('page.theme.customizeSubtitle', {name: skin.name})}
            toolbar={
                <Button size="sm" variant="ghost" onClick={() => navigate('/theme')}>
                    {t('page.theme.customizeBack')}
                </Button>
            }
        >
            <div className={styles.groups}>
                <ThemePreviewControls/>
                <CustomizeGroup
                    id="theme-layers"
                    title={t('page.theme.layersTitle')}
                    description={t('page.theme.layersHint')}
                >
                    <ThemeLayerFields/>
                </CustomizeGroup>
                <CustomizeGroup
                    id="theme-background"
                    title={t('page.theme.backgroundTitle')}
                    description={t('page.theme.backgroundHint')}
                >
                    <ThemeBackgroundPanel/>
                    {!mobile && (
                        <>
                            <div className={styles.divider}/>
                            <WallpaperAssistant/>
                        </>
                    )}
                </CustomizeGroup>

                {!mobile && (
                    <CustomizeGroup
                        id="theme-lyrics"
                        title={t('page.theme.lyricsTitle')}
                        description={t('page.theme.lyricsHint')}
                    >
                        <LyricsWindowAppearanceFields/>
                    </CustomizeGroup>
                )}
            </div>
        </Page>
    );
}
