import {ActionRow, Button, Hint, RangeField} from '../../../design';
import {useTranslation} from 'react-i18next';
import {appConfig} from '../../../config/app.config';
import {useActions, useSelect} from '../../../store';
import {useTheme} from '../../../theme';
import styles from './theme-layer-fields.module.css';

const LAYER_ORDER = ['chrome', 'content', 'overlay', 'modal'] as const;

const LAYER_LABEL_KEYS: Record<string, string> = {
    chrome: 'page.theme.layerChrome',
    content: 'page.theme.layerContent',
    overlay: 'page.theme.layerOverlay',
    modal: 'page.theme.layerModal',
};

/**
 * 层级表面的用户覆盖。主题包给出默认值，本机只保存用户显式改过的层；
 * 背景未开启时仍可保存，启用后生效。
 */
export function ThemeLayerFields() {
    const {t} = useTranslation();
    const {config} = useTheme();
    const overlays = useSelect((state) => state.ui.themeLayers);
    const backgroundEnabled = useSelect((state) => state.ui.background.enabled);
    const {setThemeLayer, resetThemeLayers} = useActions().ui;

    const layerIds = Object.keys(config.layers)
        .filter((layer) => layer !== 'canvas')
        .sort((a, b) => {
            const ai = LAYER_ORDER.indexOf(a as (typeof LAYER_ORDER)[number]);
            const bi = LAYER_ORDER.indexOf(b as (typeof LAYER_ORDER)[number]);
            return (ai < 0 ? LAYER_ORDER.length : ai) - (bi < 0 ? LAYER_ORDER.length : bi);
        });

    const labelFor = (layer: string) =>
        LAYER_LABEL_KEYS[layer] ? t(LAYER_LABEL_KEYS[layer]) : layer;

    return (
        <div className={styles.root}>
            {!backgroundEnabled && <Hint>{t('page.theme.layersBackgroundOff')}</Hint>}
            {layerIds.map((layer) => {
                const tokens = config.layers[layer];
                const opacity = overlays[layer]?.opacity ?? tokens.opacity;
                const blurPx = overlays[layer]?.blurPx ?? tokens.blurPx;
                return (
                    <div key={layer} className={styles.layer}>
                        <h4 className={styles.layerTitle}>{labelFor(layer)}</h4>
                        <RangeField
                            label={t('page.theme.layerOpacity')}
                            min={0}
                            max={100}
                            step={1}
                            value={Math.round(opacity * 100)}
                            valueText={`${Math.round(opacity * 100)}%`}
                            onChange={(value) => setThemeLayer(layer, {opacity: value / 100})}
                        />
                        <RangeField
                            label={t('page.theme.layerBlur')}
                            min={0}
                            max={appConfig.background.maxBlurPx}
                            step={1}
                            value={Math.round(blurPx)}
                            valueText={`${Math.round(blurPx)}px`}
                            onChange={(value) => setThemeLayer(layer, {blurPx: value})}
                        />
                    </div>
                );
            })}
            <Hint>{t('page.theme.layerBlurHint')}</Hint>
            <ActionRow>
                <Button size="sm" variant="ghost" onClick={resetThemeLayers}>
                    {t('page.theme.layerReset')}
                </Button>
            </ActionRow>
        </div>
    );
}

export default ThemeLayerFields;
