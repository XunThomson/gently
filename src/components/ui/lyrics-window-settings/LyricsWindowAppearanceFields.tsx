import {useEffect, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {Field} from '../field';
import {UnderlineRadioGroup} from '../radio-group';
import {
    readLyricsWindowSettings,
    subscribeLyricsWindowSettings,
    writeLyricsWindowSettings,
    type LyricsBackground,
} from '../../../utils/lyricsWindowSettings';

/**
 * 桌面歌词窗口的观感字段（背景 / 逐字展开）。
 *
 * 从设置页抽出来，供未来的 pet 控制面板直接复用：写入仍然只经同一个
 * `lyricsWindowSettings` localStorage + `subscribeLyricsWindowSettings`，主窗口桥接
 * 会收到跨窗口 storage 事件并立刻把它推给独立歌词窗口。
 */
export function LyricsWindowAppearanceFields() {
    const {t} = useTranslation();
    const [settings, setSettings] = useState(readLyricsWindowSettings);

    /* 设置页 / pet 面板 / 歌词窗口里的写入都走同一通知；其他窗口的写入由 storage 事件补上 */
    useEffect(() => subscribeLyricsWindowSettings(setSettings), []);

    return (
        <>
            {/* 背景三档：透明背景在浅色壁纸上可能看不清字，所以默认仍是不透明 */}
            <Field label={t('page.setting.lyricsBackground')}>
                <UnderlineRadioGroup
                    name="lyrics-background"
                    value={settings.background}
                    onChange={(value) =>
                        setSettings(
                            writeLyricsWindowSettings({background: value as LyricsBackground}),
                        )
                    }
                    options={[
                        {value: 'solid', label: t('page.setting.lyricsBgSolid')},
                        {value: 'translucent', label: t('page.setting.lyricsBgTranslucent')},
                        {value: 'transparent', label: t('page.setting.lyricsBgTransparent')},
                    ]}
                />
            </Field>

            {/* 逐字展开（卡拉 OK 式）：默认关闭，用户显式打开 */}
            <Field label={t('page.setting.lyricsSweep')} hint={t('page.setting.lyricsSweepHint')}>
                <UnderlineRadioGroup
                    name="lyrics-sweep"
                    value={settings.sweep ? 'on' : 'off'}
                    onChange={(value) =>
                        setSettings(writeLyricsWindowSettings({sweep: value === 'on'}))
                    }
                    options={[
                        {value: 'off', label: t('page.setting.lyricsSweepOff')},
                        {value: 'on', label: t('page.setting.lyricsSweepOn')},
                    ]}
                />
            </Field>
        </>
    );
}
