import {useTranslation} from 'react-i18next';
import {Section, ToggleField, register} from '..';
import {useActions, useSelect} from '../../store';

/**
 * 设置页内置分区的槽位贡献。
 *
 * 迁移顺序：从设置页顶部连续向下迁（lyrics → playback → …），槽位渲染点
 * 始终停在已迁移与未迁移分区的边界，保证设置页顺序与锚点导航不变。
 */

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

export function registerSettingsContributions(): () => void {
    return register({name: 'settings.sections', id: 'lyrics', order: 20}, LyricsSection);
}
