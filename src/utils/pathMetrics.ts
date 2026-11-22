/**
 * 路径选择的**本机**埋点（R146）。
 *
 * 验收要求「具备手动输入占比 / 选择成功率 / 降级触发率 / 完成时长等埋点指标」，
 * 但项目是**无服务器、无遥测**的（ADR 0003）：这些计数只落在本机 localStorage，
 * 不上报、不联网，主要用于「我们自己的验收」与设置页诊断展示。
 *
 * 指标口径（互相独立，不做除法以外的推断）：
 * - `pickerOpen`：打开过交互式选择器；
 * - `pickerPick`：在选择器里确认了一个目录；
 * - `pickerCancel`：打开后取消/关闭；
 * - `pickerFail`：选择器加载失败（权限/IO）；
 * - `manualOpen`：展开了「手动输入路径」；
 * - `manualSubmit`：手动输入被提交（成功与否分别计 `manualAccepted` / `manualRejected`）；
 * - `fallback`：因为「选择器不可用」而自动降级到手动输入；
 * - `pickMs` / `manualMs`：从开始到完成的累计时长（毫秒）。
 *
 * 派生值由 `pathMetricsSnapshot()` 给出：手动输入占比、选择成功率、降级触发率。
 */

export type PathMetricEvent =
    | 'pickerOpen'
    | 'pickerPick'
    | 'pickerCancel'
    | 'pickerFail'
    | 'manualOpen'
    | 'manualSubmit'
    | 'manualAccepted'
    | 'manualRejected'
    | 'fallback';

export interface PathMetricCounters {
    pickerOpen: number;
    pickerPick: number;
    pickerCancel: number;
    pickerFail: number;
    manualOpen: number;
    manualSubmit: number;
    manualAccepted: number;
    manualRejected: number;
    fallback: number;
    pickMs: number;
    manualMs: number;
}

export interface PathMetricsSnapshot extends PathMetricCounters {
    /** 手动提交 / (手动提交 + 选择器确认)；分母为 0 时为 0 */
    manualRatio: number;
    /** 选择器确认 / 打开；分母为 0 时为 0 */
    pickerSuccessRate: number;
    /** 自动降级次数 / 打开选择器的次数；分母为 0 时为 0 */
    fallbackRate: number;
    /** 选择器平均完成时长（ms） */
    avgPickMs: number;
    /** 手动输入平均完成时长（ms） */
    avgManualMs: number;
}

const STORAGE_KEY = 'gently:path-metrics:v1';

const EMPTY: PathMetricCounters = {
    pickerOpen: 0,
    pickerPick: 0,
    pickerCancel: 0,
    pickerFail: 0,
    manualOpen: 0,
    manualSubmit: 0,
    manualAccepted: 0,
    manualRejected: 0,
    fallback: 0,
    pickMs: 0,
    manualMs: 0,
};

function readCounters(): PathMetricCounters {
    if (typeof localStorage === 'undefined') return {...EMPTY};
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return {...EMPTY};
        const parsed = JSON.parse(raw) as Partial<PathMetricCounters>;
        const out = {...EMPTY};
        for (const key of Object.keys(EMPTY) as (keyof PathMetricCounters)[]) {
            const value = Number(parsed[key]);
            if (Number.isFinite(value) && value > 0) out[key] = Math.floor(value);
        }
        return out;
    } catch {
        /* 存储损坏 / 隐私模式：从零开始，不影响功能 */
        return {...EMPTY};
    }
}

function writeCounters(counters: PathMetricCounters): void {
    if (typeof localStorage === 'undefined') return;
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(counters));
    } catch {
        /* 写不进去就放弃统计：它不该影响路径选择本身 */
    }
}

/** 记一次事件；`durationMs` 只对「完成」类事件有意义（确认 / 提交）。 */
export function recordPathMetric(event: PathMetricEvent, durationMs?: number): void {
    const counters = readCounters();
    counters[event] += 1;
    if (event === 'pickerPick' && Number.isFinite(durationMs)) {
        counters.pickMs += Math.max(0, Math.round(durationMs ?? 0));
    }
    if (event === 'manualAccepted' && Number.isFinite(durationMs)) {
        counters.manualMs += Math.max(0, Math.round(durationMs ?? 0));
    }
    writeCounters(counters);
}

/** 清空本机统计（设置页诊断里的「重置」用）。 */
export function resetPathMetrics(): void {
    writeCounters({...EMPTY});
}

/** 读派生指标。 */
export function pathMetricsSnapshot(): PathMetricsSnapshot {
    const counters = readCounters();
    const manualTotal = counters.manualSubmit;
    const pickTotal = counters.pickerOpen;
    return {
        ...counters,
        manualRatio: manualTotal > 0 ? counters.manualSubmit / (counters.manualSubmit + counters.pickerPick) : 0,
        pickerSuccessRate: pickTotal > 0 ? counters.pickerPick / pickTotal : 0,
        fallbackRate: pickTotal > 0 ? counters.fallback / pickTotal : 0,
        avgPickMs: counters.pickerPick > 0 ? Math.round(counters.pickMs / counters.pickerPick) : 0,
        avgManualMs:
            counters.manualAccepted > 0 ? Math.round(counters.manualMs / counters.manualAccepted) : 0,
    };
}
