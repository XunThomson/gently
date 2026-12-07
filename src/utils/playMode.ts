import type {RepeatMode} from '../types';

/**
 * 播放顺序：把「随机 + 循环」两个独立开关收成**一个四选一**（R149）。
 *
 * 为什么不是新增状态：store 里的 `repeat` / `shuffle` 已经被播放引擎、手机端与
 * 歌词页共用；四选一只是它们的**视图映射**，不制造第二份事实源。
 * 映射刻意保持互斥：随机播放时循环固定为 `all`（与手机歌词页现有行为一致），
 * 单曲循环时关闭随机——用户不会再同时看到「随机开 + 单曲循环」这种矛盾组合。
 */
export type PlayMode = 'sequential' | 'list' | 'one' | 'shuffle';

export const PLAY_MODES: readonly PlayMode[] = ['sequential', 'list', 'one', 'shuffle'];

/** 当前两个开关 → 四选一（随机优先，其次单曲 / 列表 / 顺序）。 */
export function playModeOf(repeat: RepeatMode, shuffle: boolean): PlayMode {
    if (shuffle) return 'shuffle';
    if (repeat === 'one') return 'one';
    if (repeat === 'all') return 'list';
    return 'sequential';
}

/** 四选一 → 两个开关（只在这里做一次映射，三个入口共用）。 */
export function applyPlayMode(mode: PlayMode): {repeat: RepeatMode; shuffle: boolean} {
    switch (mode) {
        case 'list':
            return {repeat: 'all', shuffle: false};
        case 'one':
            return {repeat: 'one', shuffle: false};
        case 'shuffle':
            return {repeat: 'all', shuffle: true};
        case 'sequential':
        default:
            return {repeat: 'off', shuffle: false};
    }
}

/** 顺序 → 下一个（键盘/无菜单场景的兜底；菜单本身直接选目标）。 */
export function nextPlayMode(mode: PlayMode): PlayMode {
    const index = PLAY_MODES.indexOf(mode);
    return PLAY_MODES[(index + 1) % PLAY_MODES.length];
}

export function playModeLabelKey(mode: PlayMode): string {
    switch (mode) {
        case 'list':
            return 'player.modeList';
        case 'one':
            return 'player.modeOne';
        case 'shuffle':
            return 'player.modeShuffle';
        case 'sequential':
        default:
            return 'player.modeSequential';
    }
}
