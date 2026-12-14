import {useCallback, useEffect, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {useNavigate} from 'react-router';
import {
    IconBulb,
    IconGear,
    IconLyrics,
    IconPalette,
    IconPip,
    ToolbarAction,
    register,
} from '..';
import {isHost, windowService} from '../../services';
import {useActions, useSelect} from '../../store';

/**
 * 标题栏默认动作的内置贡献。
 *
 * 以前这五个动作写在 `TitleBar.defaultItemList` 里；现在它们只是
 * `shell.titlebar.actions` 槽位上的普通 occupant，新增动作不再需要改标题栏。
 */

function ThemeToggleAction() {
    const {t} = useTranslation();
    const scheme = useSelect((s) => s.ui.scheme);
    const {setThemeMode} = useActions().ui;
    const lightOn = scheme === 'light';
    const toggleScheme = useCallback(() => {
        setThemeMode(scheme === 'dark' ? 'light' : 'dark');
    }, [scheme, setThemeMode]);
    return (
        <ToolbarAction
            label={lightOn ? t('toolbar.switchToDark') : t('toolbar.switchToLight')}
            icon={<IconBulb size={18}/>}
            onClick={toggleScheme}
            pressed={lightOn}
            tone={lightOn ? 'on' : 'off'}
            dataSlot="scheme"
        />
    );
}

function ThemeMarketAction() {
    const {t} = useTranslation();
    const navigate = useNavigate();
    return (
        <ToolbarAction
            label={t('toolbar.themeMarket')}
            icon={<IconPalette size={18}/>}
            onClick={() => navigate('/theme')}
            dataSlot="theme"
        />
    );
}

function SettingsAction() {
    const {t} = useTranslation();
    const navigate = useNavigate();
    return (
        <ToolbarAction
            label={t('toolbar.settings')}
            icon={<IconGear size={18}/>}
            onClick={() => navigate('/setting')}
            dataSlot="settings"
        />
    );
}

function PipAction() {
    const {t} = useTranslation();
    const host = isHost();
    const [pressed, setPressed] = useState(false);

    /* 挂载时同步真实置顶态：用户可能先点画中画、再手动把窗口拖大 */
    useEffect(() => {
        if (!host) return;
        let alive = true;
        void windowService.isAlwaysOnTop().then((value) => {
            if (alive) setPressed(value);
        });
        return () => {
            alive = false;
        };
    }, [host]);

    const toggle = useCallback(() => {
        setPressed((prev) => {
            void windowService.setCompact(!prev);
            return !prev;
        });
    }, []);

    return (
        <ToolbarAction
            label={t('toolbar.pip')}
            icon={<IconPip size={18}/>}
            onClick={host ? toggle : undefined}
            pressed={pressed}
            disabled={!host}
            dividerBefore
            dataSlot="pip"
        />
    );
}

function DesktopLyricsAction() {
    const {t} = useTranslation();
    const host = isHost();
    const open = useSelect((s) => s.ui.desktopLyricsOpen);
    const {setDesktopLyricsOpen} = useActions().ui;

    /* 挂载时同步一次可见性：歌词窗口自己关掉时会推事件回来，标题栏重新挂载也要跟上 */
    useEffect(() => {
        if (!host) return;
        let alive = true;
        void windowService.desktopLyricsVisible().then((visible) => {
            if (alive) setDesktopLyricsOpen(visible);
        });
        return () => {
            alive = false;
        };
    }, [host, setDesktopLyricsOpen]);

    const toggle = useCallback(async () => {
        const next = await windowService.toggleDesktopLyrics();
        if (next !== null) setDesktopLyricsOpen(next);
    }, [setDesktopLyricsOpen]);

    return (
        <ToolbarAction
            label={t('toolbar.desktopLyrics')}
            icon={<IconLyrics size={18}/>}
            onClick={host ? () => void toggle() : undefined}
            pressed={open}
            disabled={!host}
            dataSlot="lyrics"
        />
    );
}

export function registerTitlebarContributions(): () => void {
    const disposers = [
        register({name: 'shell.titlebar.actions', id: 'scheme', order: 10}, ThemeToggleAction),
        register({name: 'shell.titlebar.actions', id: 'theme', order: 20}, ThemeMarketAction),
        register({name: 'shell.titlebar.actions', id: 'settings', order: 30}, SettingsAction),
        register({name: 'shell.titlebar.actions', id: 'pip', order: 40}, PipAction),
        register({name: 'shell.titlebar.actions', id: 'lyrics', order: 50}, DesktopLyricsAction),
    ];
    return () => {
        for (const dispose of disposers.reverse()) dispose();
    };
}
