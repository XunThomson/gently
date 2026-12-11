/**
 * Pet Studio 的可视化编辑模型。
 *
 * 这里只描述 `pet.json` 的**通用结构**，不预设动画名、动作名或交互槽位：
 * - 动画是任意名字的列表；
 * - 行为是「条件 → 动作」的列表；
 * - 素材是任意文件名的库，动画通过 `media.file` 引用。
 *
 * `toSpecJson` 是唯一序列化入口；UI 不直接拼 JSON 字符串（除非用户切到原始模式）。
 */

export type MediaKind = 'gif' | 'apng' | 'webp';
export type Motion = 'none' | 'walk' | 'crawl';
export type BondTier = 'shy' | 'friendly' | 'close' | 'devoted';

export const CONDITION_KINDS = [
    'idle',
    'playing',
    'silentFor',
    'lyricActive',
    'pointerNear',
    'clicked',
    'trackChanged',
    'hungry',
    'bondAtLeast',
    'walking',
] as const;

export const ACTION_KINDS = ['play', 'say', 'face', 'anchor'] as const;

export type ConditionKind = (typeof CONDITION_KINDS)[number];
export type ActionKind = (typeof ACTION_KINDS)[number];

export interface DraftCondition {
    kind: ConditionKind;
    ms: string;
    tier: BondTier;
    dir: string;
}

export interface DraftAction {
    kind: ActionKind;
    animation: string;
    textKey: string;
    dir: string;
    interrupt: boolean;
}

export interface DraftBehavior {
    id: string;
    when: DraftCondition;
    then: DraftAction;
    cooldownMs: string;
}

export interface DraftTransition {
    id: string;
    from: string;
    to: string;
    animation: string;
}

export interface DraftAnimation {
    id: string;
    name: string;
    frames: string;
    frameMs: string;
    /** 每帧时长关键帧（毫秒）；空数组 = 全部用 frameMs */
    frameDurations: string[];
    loop: boolean;
    row: string;
    motion: Motion | '';
    mediaFile: string;
    fitScale: string;
    fitOffsetX: string;
    fitOffsetY: string;
    /** 编辑器锚点（0–1，相对本体盒）；不写入 pet.json，缩放时用它保持视觉锚点 */
    anchorX: string;
    anchorY: string;
}

export interface DraftAsset {
    id: string;
    file: string;
    kind: MediaKind;
    dataBase64: string;
    size: number;
}

export interface DraftAtlas {
    file: string;
    dataBase64: string;
    size: number;
    kind: 'png' | 'webp';
}

export interface DraftLayout {
    enabled: boolean;
    autoFit: boolean;
    frameWidth: string;
    frameHeight: string;
    columns: string;
    rows: string;
    offsetX: string;
    offsetY: string;
    spacingX: string;
    spacingY: string;
}

export interface DraftLook {
    enabled: boolean;
    first: string;
    second: string;
}

export interface DraftPet {
    id: string;
    name: string;
    version: string;
    author: string;
    minPetCoreVersion: string;
    atlas: DraftAtlas | null;
    layout: DraftLayout;
    look: DraftLook;
    assets: DraftAsset[];
    animations: DraftAnimation[];
    behaviors: DraftBehavior[];
    transitions: DraftTransition[];
}

let seq = 0;

export function newId(prefix: string): string {
    seq += 1;
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return `${prefix}-${crypto.randomUUID()}`;
    }
    return `${prefix}-${Date.now().toString(36)}-${seq}`;
}

export function emptyDraft(): DraftPet {
    return {
        id: 'my-pet',
        name: 'My Pet',
        version: '1.0.0',
        author: '',
        minPetCoreVersion: '1.1.0',
        atlas: null,
        layout: {
            enabled: false,
            autoFit: true,
            frameWidth: '',
            frameHeight: '',
            columns: '',
            rows: '',
            offsetX: '0',
            offsetY: '0',
            spacingX: '0',
            spacingY: '0',
        },
        look: {enabled: false, first: '', second: ''},
        assets: [],
        animations: [],
        behaviors: [],
        transitions: [],
    };
}

export function newAnimation(index: number): DraftAnimation {
    return {
        id: newId('anim'),
        name: `animation-${index}`,
        frames: '1',
        frameMs: '120',
        frameDurations: [],
        loop: true,
        row: '',
        motion: '',
        mediaFile: '',
        fitScale: '1',
        fitOffsetX: '0',
        fitOffsetY: '0',
        anchorX: '0.5',
        anchorY: '0.5',
    };
}

export function newBehavior(): DraftBehavior {
    return {
        id: newId('behavior'),
        when: {kind: 'idle', ms: '1000', tier: 'shy', dir: '1'},
        then: {kind: 'play', animation: '', textKey: '', dir: '1', interrupt: false},
        cooldownMs: '0',
    };
}

export function newTransition(animations: DraftAnimation[]): DraftTransition {
    const names = animations.map((animation) => animation.name);
    return {
        id: newId('transition'),
        from: names[0] ?? '',
        to: names[1] ?? names[0] ?? '',
        animation: names[2] ?? names[0] ?? '',
    };
}

function numberValue(value: string, fallback: number): number {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
}

function conditionJson(condition: DraftCondition): Record<string, unknown> {
    switch (condition.kind) {
        case 'silentFor':
            return {kind: condition.kind, ms: Math.max(0, Math.round(numberValue(condition.ms, 0)))};
        case 'bondAtLeast':
            return {kind: condition.kind, tier: condition.tier};
        case 'walking':
            return {kind: condition.kind, dir: numberValue(condition.dir, 1) < 0 ? -1 : 1};
        default:
            return {kind: condition.kind};
    }
}

function actionJson(action: DraftAction): Record<string, unknown> {
    switch (action.kind) {
        case 'play':
            return {
                kind: action.kind,
                animation: action.animation.trim(),
                interrupt: action.interrupt,
            };
        case 'say':
            return {kind: action.kind, textKey: action.textKey.trim()};
        case 'face':
            return {kind: action.kind, dir: numberValue(action.dir, 1) < 0 ? -1 : 1};
        default:
            return {kind: action.kind};
    }
}

function animationJson(animation: DraftAnimation, hasAtlas: boolean): Record<string, unknown> {
    const frames = animation.mediaFile ? 1 : Math.max(1, Math.round(numberValue(animation.frames, 1)));
    const result: Record<string, unknown> = {
        name: animation.name.trim(),
        frames,
        frameMs: Math.max(1, Math.round(numberValue(animation.frameMs, 120))),
        loop: animation.loop,
    };
    if (!animation.mediaFile && animation.frameDurations.length === frames) {
        const durations = animation.frameDurations.map((value) =>
            Math.max(1, Math.round(numberValue(value, 120))),
        );
        if (durations.some((value) => value !== Math.max(1, Math.round(numberValue(animation.frameMs, 120))))) {
            result.frameDurations = durations;
        }
    }
    if (hasAtlas && animation.row.trim() !== '') {
        result.row = Math.max(0, Math.round(numberValue(animation.row, 0)));
    }
    if (animation.motion) result.motion = animation.motion;
    if (animation.mediaFile) {
        result.media = {file: animation.mediaFile, loop: animation.loop};
    }
    const fitScale = numberValue(animation.fitScale, 1);
    const offsetX = numberValue(animation.fitOffsetX, 0);
    const offsetY = numberValue(animation.fitOffsetY, 0);
    if (fitScale !== 1 || offsetX !== 0 || offsetY !== 0) {
        result.fit = {scale: fitScale, offsetX: Math.round(offsetX), offsetY: Math.round(offsetY)};
    }
    return result;
}

export function toSpec(draft: DraftPet): Record<string, unknown> {
    const spec: Record<string, unknown> = {
        id: draft.id.trim(),
        name: draft.name.trim(),
        version: draft.version.trim(),
        author: draft.author.trim(),
        minPetCoreVersion: draft.minPetCoreVersion.trim(),
        atlas: draft.atlas?.file ?? '',
        assets: draft.assets.map((asset) => ({file: asset.file, kind: asset.kind})),
        animations: draft.animations.map((animation) => animationJson(animation, Boolean(draft.atlas))),
        behaviors: draft.behaviors.map((behavior) => ({
            when: conditionJson(behavior.when),
            then: actionJson(behavior.then),
            cooldownMs: Math.max(0, Math.round(numberValue(behavior.cooldownMs, 0))),
        })),
    };
    if (draft.transitions.length > 0) {
        spec.transitions = draft.transitions.map((transition) => ({
            from: transition.from,
            to: transition.to,
            animation: transition.animation,
        }));
    }
    if (draft.layout.enabled) {
        const layout: Record<string, number> = {
            frameWidth: Math.max(1, Math.round(numberValue(draft.layout.frameWidth, 1))),
            frameHeight: Math.max(1, Math.round(numberValue(draft.layout.frameHeight, 1))),
            columns: Math.max(1, Math.round(numberValue(draft.layout.columns, 1))),
            rows: Math.max(1, Math.round(numberValue(draft.layout.rows, 1))),
        };
        const offsetX = Math.max(0, Math.round(numberValue(draft.layout.offsetX, 0)));
        const offsetY = Math.max(0, Math.round(numberValue(draft.layout.offsetY, 0)));
        const spacingX = Math.max(0, Math.round(numberValue(draft.layout.spacingX, 0)));
        const spacingY = Math.max(0, Math.round(numberValue(draft.layout.spacingY, 0)));
        if (offsetX) layout.offsetX = offsetX;
        if (offsetY) layout.offsetY = offsetY;
        if (spacingX) layout.spacingX = spacingX;
        if (spacingY) layout.spacingY = spacingY;
        spec.atlasLayout = layout;
    }
    if (draft.look.enabled) {
        spec.lookRows = [
            Math.max(0, Math.round(numberValue(draft.look.first, 0))),
            Math.max(0, Math.round(numberValue(draft.look.second, 0))),
        ];
    }
    return spec;
}

export function toSpecText(draft: DraftPet): string {
    return JSON.stringify(toSpec(draft), null, 2);
}

export function assetPayload(draft: DraftPet): Array<{file: string; kind: MediaKind; dataBase64: string}> {
    return draft.assets.map((asset) => ({
        file: asset.file,
        kind: asset.kind,
        dataBase64: asset.dataBase64,
    }));
}

export function atlasPayload(draft: DraftPet): {file: string; dataBase64: string} | undefined {
    return draft.atlas ? {file: draft.atlas.file, dataBase64: draft.atlas.dataBase64} : undefined;
}

export function mediaMime(kind: MediaKind): string {
    if (kind === 'gif') return 'image/gif';
    if (kind === 'webp') return 'image/webp';
    return 'image/png';
}

export function dataUrl(asset: {kind: MediaKind; dataBase64: string}): string {
    return `data:${mediaMime(asset.kind)};base64,${asset.dataBase64}`;
}

export function atlasUrl(atlas: DraftAtlas): string {
    return `data:image/${atlas.kind};base64,${atlas.dataBase64}`;
}

export function readFileBase64(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            const result = String(reader.result ?? '');
            const comma = result.indexOf(',');
            resolve(comma >= 0 ? result.slice(comma + 1) : '');
        };
        reader.onerror = () => reject(reader.error ?? new Error('read file'));
        reader.readAsDataURL(file);
    });
}

export function kindFromFileName(name: string): MediaKind | null {
    const lower = name.toLowerCase();
    if (lower.endsWith('.gif')) return 'gif';
    if (lower.endsWith('.webp')) return 'webp';
    if (lower.endsWith('.png')) return 'apng';
    return null;
}
