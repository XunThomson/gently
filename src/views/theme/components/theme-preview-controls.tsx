import {Field, Hint, Section, UnderlineRadioGroup} from '../../../design';
import {useEffect} from 'react';
import {useTranslation} from 'react-i18next';
import {setThemePreview, useThemePreview} from '../../../theme';
import type {ColorScheme} from '../../../theme';

/**
 * 主题页/自定义页的临时预览开关。
 *
 * 这里的浅色/深色只覆盖当前渲染快照，不写入设置页的 `ui.themeMode`；
 * 离开主题页面时清空，系统主题模式保持原样。
 */
export function ThemePreviewControls() {
    const {t} = useTranslation();
    const preview = useThemePreview();
    const value = preview?.scheme ?? 'current';

    useEffect(() => () => setThemePreview(null), []);

    return (
        <Section
            id="theme-preview"
            title={t('page.theme.previewTitle')}
            description={t('page.theme.previewHint')}
        >
            <Field label={t('page.theme.previewField')}>
                <UnderlineRadioGroup
                    name="theme-preview"
                    value={value}
                    onChange={(next) =>
                        setThemePreview(
                            next === 'current' ? null : {scheme: next as ColorScheme},
                        )
                    }
                    options={[
                        {value: 'current', label: t('page.theme.previewCurrent')},
                        {value: 'light', label: t('page.theme.previewLight')},
                        {value: 'dark', label: t('page.theme.previewDark')},
                    ]}
                />
            </Field>
            {preview?.scheme && (
                <Hint>
                    {t('page.theme.previewActive', {
                        scheme:
                            preview.scheme === 'light'
                                ? t('page.theme.previewLight')
                                : t('page.theme.previewDark'),
                    })}
                </Hint>
            )}
        </Section>
    );
}

export default ThemePreviewControls;
