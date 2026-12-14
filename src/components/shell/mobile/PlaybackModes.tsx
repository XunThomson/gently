import {Pressable} from '../../../design';
import {useTranslation} from 'react-i18next';
import {useActions, usePlayerState} from '../../../store';
import {
    applyPlayMode,
    nextPlayMode,
    playModeLabelKey,
    playModeOf,
} from '../../../utils/playMode';
import {SleepTimerButton} from '../../ui/sleep-timer/SleepTimerSheet';
import {
    IconChevronRight,
    IconNext,
    IconPause,
    IconPlay,
    IconPrev,
    IconRepeat,
    IconRepeatOne,
    IconShuffle,
} from '../../ui/icon';
import styles from './PlaybackModes.module.css';

/**
 * 移动端的播放模式与传输控制（随机 / 循环 / 播放 / 上一首 / 下一首 / 定时关闭）。
 *
 * 为什么单独抽出来：手机播放条只留 4 个功能位（最后一个还是抽屉），
 * 其余功能既要能从抽屉用，也要能在歌曲详情（歌词页）里用。共用一份实现，
 * 两处的「按下态 / 文案 / 行为」才不会再分叉。
 */
export function PlaybackModes({showTransport = false}: {showTransport?: boolean}) {
    const {t} = useTranslation();
    const {playing, repeat, shuffle, playbackError} = usePlayerState();
    const {toggle, next, prev, setRepeat, setShuffle, retryPlayback} = useActions().player;

    /* 与桌面播放条同一份四选一映射：手机不再单独摆两个开关。 */
    const mode = playModeOf(repeat, shuffle);
    const modeLabel = t(playModeLabelKey(mode));
    const cycleMode = () => {
        const applied = applyPlayMode(nextPlayMode(mode));
        setRepeat(applied.repeat);
        setShuffle(applied.shuffle);
    };
    const mainLabel = playbackError
        ? t('player.retry')
        : playing
          ? t('common.pause')
          : t('common.play');

    return (
        <div className={styles.root}>
            {showTransport && (
                <div className={styles.transport}>
                    <Pressable
                        type="button"
                        className={styles.transportButton}
                        aria-label={t('common.prev')}
                        title={t('common.prev')}
                        onClick={prev}
                    >
                        <IconPrev size={18}/>
                    </Pressable>
                    <Pressable
                        type="button"
                        className={styles.transportMain}
                        aria-label={mainLabel}
                        title={mainLabel}
                        onClick={playbackError ? retryPlayback : toggle}
                    >
                        {playing ? <IconPause size={18}/> : <IconPlay size={18}/>}
                    </Pressable>
                    <Pressable
                        type="button"
                        className={styles.transportButton}
                        aria-label={t('common.next')}
                        title={t('common.next')}
                        onClick={next}
                    >
                        <IconNext size={18}/>
                    </Pressable>
                </div>
            )}

            <div className={styles.modes}>
                <Pressable
                    type="button"
                    className={styles.mode}
                    data-active={mode !== 'sequential' || undefined}
                    aria-pressed={mode !== 'sequential'}
                    title={modeLabel}
                    aria-label={t('player.playMode')}
                    onClick={cycleMode}
                >
                    {mode === 'shuffle' ? (
                        <IconShuffle size={16}/>
                    ) : mode === 'one' ? (
                        <IconRepeatOne size={16}/>
                    ) : mode === 'list' ? (
                        <IconRepeat size={16}/>
                    ) : (
                        <IconChevronRight size={16}/>
                    )}
                    <span>{modeLabel}</span>
                </Pressable>

                <SleepTimerButton withLabel/>
            </div>
        </div>
    );
}

export default PlaybackModes;
