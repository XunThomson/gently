import type {ComponentType} from 'react';
import {
    SLOT_KINDS,
    type ChildSlotName,
    type RegisterOptions,
    type SlotComponent,
    type SlotMeta,
    type SlotName,
    type SlotPropsOf,
} from './contract';

export class SlotRegistryError extends Error {
    constructor(message: string) {
        super(`[slots] ${message}`);
        this.name = 'SlotRegistryError';
    }
}

export interface SlotEntry {
    readonly slot: SlotName;
    readonly component: ComponentType<any>;
    readonly id?: string;
    readonly order: number;
    readonly sequence: number;
    /** 该 entry 获授权渲染的子槽位（声明与授权一体）。 */
    readonly children: readonly SlotName[];
    /** owner 用来生成导航 / 标题的静态元数据。 */
    readonly meta: SlotMeta;
}

type Target = SlotEntry | null;

function isRenderable(component: unknown): boolean {
    return typeof component === 'function' || (typeof component === 'object' && component !== null);
}

function ownerLabel(value: Target): string {
    if (value === null) return '内置宿主';
    return value.id ? `${value.slot}#${value.id}` : value.slot;
}

/**
 * 组件层的单例注册表。
 *
 * 设计原则（对齐 gently 的静态代码组织，而不是运行期插件系统）：
 * 1. 一次 `register(options, Component)` 同时完成“填入槽位 / 声明子槽位 / 记录授权”；
 * 2. 没有独立的“定义槽位”调用；唯一的预声明槽位是 `root`；
 * 3. 目标槽位未声明、重复声明子槽位、单个槽位重复占用、list 同 id → 注册时抛错；
 * 4. 渲染时由最近的作用域校验子槽位授权（见 `react.tsx`）。
 */
export class SlotRegistry {
    private readonly entries = new Map<SlotName, SlotEntry[]>();
    private readonly declaredBy = new Map<SlotName, Target>();
    private sequence = 0;

    constructor() {
        /* root 是唯一由渲染宿主器直接渲染的槽位，也是唯一预声明项。 */
        this.declaredBy.set('root', null);
    }

    register<K extends SlotName>(
        options: RegisterOptions<K>,
        component: SlotComponent<K>,
    ): () => void {
        if (!options || typeof options !== 'object') {
            throw new SlotRegistryError('register 需要一个带 name 的配置对象');
        }
        const name = options.name as SlotName;
        if (typeof name !== 'string' || !(name in SLOT_KINDS)) {
            throw new SlotRegistryError(`未知槽位 "${String(name)}"`);
        }
        if (!isRenderable(component)) {
            throw new SlotRegistryError(`槽位 "${name}" 的组件不可渲染`);
        }

        const kind = SLOT_KINDS[name];
        if (name !== 'root' && !this.declaredBy.has(name)) {
            throw new SlotRegistryError(
                `槽位 "${name}" 尚未被任何父级 children 声明；不能在未声明槽位注册`,
            );
        }

        const raw = options as {id?: unknown; order?: unknown};
        const current = this.entries.get(name) ?? [];

        if (kind === 'list') {
            if (typeof raw.id !== 'string' || raw.id.trim() === '') {
                throw new SlotRegistryError(`list 槽位 "${name}" 注册必须带非空 id`);
            }
            if (raw.order !== undefined && (typeof raw.order !== 'number' || !Number.isFinite(raw.order))) {
                throw new SlotRegistryError(`槽位 "${name}" 的 order 必须是有限数字`);
            }
            if (current.some((entry) => entry.id === raw.id)) {
                throw new SlotRegistryError(`槽位 "${name}" 已有 id="${raw.id}" 的注册项`);
            }
        } else {
            if (raw.id !== undefined || raw.order !== undefined) {
                throw new SlotRegistryError(`single 槽位 "${name}" 不接受 id / order`);
            }
            if (current.length > 0) {
                throw new SlotRegistryError(`single 槽位 "${name}" 只能注册一个组件`);
            }
        }

        const children = (options.children ?? []) as readonly ChildSlotName[];
        if (!Array.isArray(children)) {
            throw new SlotRegistryError(`槽位 "${name}" 的 children 必须是数组`);
        }
        const seen = new Set<SlotName>();
        for (const rawChild of children) {
            if (typeof rawChild !== 'string' || !(rawChild in SLOT_KINDS)) {
                throw new SlotRegistryError(`槽位 "${name}" 声明了未知子槽位 "${String(rawChild)}"`);
            }
            const child = rawChild as SlotName;
            if (child === 'root') {
                throw new SlotRegistryError('root 是预声明槽位，不能被 children 再次声明');
            }
            if (seen.has(child)) {
                throw new SlotRegistryError(`槽位 "${name}" 重复声明子槽位 "${child}"`);
            }
            if (this.declaredBy.has(child)) {
                throw new SlotRegistryError(
                    `子槽位 "${child}" 已被 ${ownerLabel(this.declaredBy.get(child) ?? null)} 声明`,
                );
            }
            seen.add(child);
        }

        const rawMeta = (options as {meta?: unknown}).meta;
        if (
            rawMeta !== undefined &&
            (typeof rawMeta !== 'object' || rawMeta === null || Array.isArray(rawMeta))
        ) {
            throw new SlotRegistryError(`槽位 "${name}" 的 meta 必须是对象`);
        }
        const meta = (rawMeta ?? {}) as SlotMeta;
        if (meta.titleKey !== undefined && typeof meta.titleKey !== 'string') {
            throw new SlotRegistryError(`槽位 "${name}" 的 meta.titleKey 必须是字符串`);
        }
        if (meta.desktopOnly !== undefined && typeof meta.desktopOnly !== 'boolean') {
            throw new SlotRegistryError(`槽位 "${name}" 的 meta.desktopOnly 必须是布尔值`);
        }

        const entry: SlotEntry = {
            slot: name,
            component: component as ComponentType<any>,
            id: kind === 'list' ? (raw.id as string) : undefined,
            order: kind === 'list' ? (raw.order as number | undefined) ?? 100 : 100,
            sequence: this.sequence,
            children: [...children],
            meta: {...meta},
        };
        this.sequence += 1;
        this.entries.set(name, [...current, entry]);
        for (const child of children) {
            this.declaredBy.set(child, entry);
        }

        let disposed = false;
        const disposer = () => {
            if (disposed) return;
            disposed = true;
            const list = this.entries.get(name);
            if (list) {
                const next = list.filter((item) => item !== entry);
                if (next.length === 0) this.entries.delete(name);
                else this.entries.set(name, next);
            }
            for (const child of entry.children) {
                if (this.declaredBy.get(child) === entry) {
                    this.declaredBy.delete(child);
                }
            }
        };

        return disposer;
    }

    /** 渲染器用；list 按 order 升序、同 order 按注册顺序。 */
    getEntries(name: SlotName): readonly SlotEntry[] {
        const list = this.entries.get(name);
        if (!list) return [];
        if (SLOT_KINDS[name] === 'single') return list;
        return [...list].sort((a, b) => a.order - b.order || a.sequence - b.sequence);
    }

    getRoot(): SlotEntry | null {
        return this.entries.get('root')?.[0] ?? null;
    }

    /** 诊断/测试：当前声明关系。 */
    getDeclaredBy(name: SlotName): SlotEntry | null | undefined {
        return this.declaredBy.get(name);
    }
}

/** 应用内唯一默认实例；测试可以直接 `new SlotRegistry()` 隔离。 */
export const defaultRegistry = new SlotRegistry();

/** 唯一注册入口：默认实例上的 register。 */
export function register<K extends SlotName>(
    options: RegisterOptions<K>,
    component: SlotComponent<K>,
): () => void {
    return defaultRegistry.register(options, component);
}

export type {SlotPropsOf};
