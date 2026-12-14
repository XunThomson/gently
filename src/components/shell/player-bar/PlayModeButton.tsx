import {Pressable} from '../../../design';
import {useEffect, useRef, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {useClickOutside} from '../../../hooks/useClickOutside';
import {useActions, useSelect} from '../../../store';
import {
    applyPlayMode,
    PLAY_MODES,
    playModeLabelKey,
    playModeOf,
    type PlayMode,
} from '../../../utils/playMode';
import {IconChevronDown, IconChevronRight, IconRepeat, IconRepeatOne, IconShuffle} from '../../ui/icon';
import pickerStyles from './Picker.module.css';
import styles from './PlayModeButton.module.css';

/**
 * 播放顺序：**一个**功能项（触发按钮 + 四选一菜单），替代原来的「随机」「循环」两个图标。
 *
 * 图标随当前模式变化（顺序 / 列表循环 / 单曲循环 / 随机），菜单项用
 * `role="menuitemradio"` + `aria-checked` 表达互斥选择；键盘 ↑↓ 在菜单内移动，Esc 关闭。
 */
export function PlayModeButton() {
    const {t} = useTranslation();
    const repeat = useSelect((s) => s.player.repeat);
    const shuffle = useSelect((s) => s.player.shuffle);
    const {setRepeat, setShuffle} = useActions().player;
    const [open, setOpen] = useState(false);
    const rootRef = useRef<HTMLDivElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);
    useClickOutside(rootRef, () => setOpen(false), open);

    const mode = playModeOf(repeat, shuffle);
    const label = t(playModeLabelKey(mode));

    useEffect(() => {
        if (!open) return;
        const menu = menuRef.current;
        const active = menu?.querySelector<HTMLButtonElement>('[aria-checked="true"]');
        active?.focus();
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                setOpen(false);
                return;
            }
            if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
            const items = Array.from(menu?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]') ?? []);
            if (items.length === 0) return;
            event.preventDefault();
            const index = items.indexOf(document.activeElement as HTMLButtonElement);
            const next = event.key === 'ArrowDown'
                ? (index + 1) % items.length
                : (index - 1 + items.length) % items.length;
            items[next]?.focus();
        };
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
    }, [open]);

    const choose = (next: PlayMode) => {
        const applied = applyPlayMode(next);
        setRepeat(applied.repeat);
        setShuffle(applied.shuffle);
        setOpen(false);
    };

    return (
        <div className={pickerStyles.picker} ref={rootRef}>
            <Pressable
                type="button"
                className={styles.trigger}
                title={label}
                aria-label={label}
                aria-haspopup="menu"
                aria-expanded={open}
                onClick={() => setOpen((prev) => !prev)}
            >
                {mode === 'shuffle' ? (
                    <IconShuffle size={16}/>
                ) : mode === 'one' ? (
                    <IconRepeatOne size={15}/>
                ) : mode === 'list' ? (
                    <IconRepeat size={15}/>
                ) : (
                    <IconChevronRight size={16}/>
                )}
                <IconChevronDown size={10} className={styles.caret}/>
            </Pressable>

            {open && (
                <div
                    ref={menuRef}
                    className={`${pickerStyles.menu} ${styles.menu}`}
                    role="menu"
                    aria-label={t('player.playMode')}
                >
                    <p className={pickerStyles.menuHead}>{t('player.playMode')}</p>
                    {PLAY_MODES.map((value) => (
                        <Pressable
                            key={value}
                            type="button"
                            role="menuitemradio"
                            aria-checked={value === mode}
                            className={`${pickerStyles.item}${value === mode ? ` ${pickerStyles.itemActive}` : ''}`}
                            onClick={() => choose(value)}
                        >
                            <span className={styles.itemLabel}>
                                {value === 'shuffle' ? (
                                    <IconShuffle size={14}/>
                                ) : value === 'one' ? (
                                    <IconRepeatOne size={13}/>
                                ) : value === 'list' ? (
                                    <IconRepeat size={13}/>
                                ) : (
                                    <IconChevronRight size={14}/>
                                )}
                                {t(playModeLabelKey(value))}
                            </span>
                        </Pressable>
                    ))}
                </div>
            )}
        </div>
    );
}

export default PlayModeButton;
