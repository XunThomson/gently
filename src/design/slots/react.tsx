import {createContext, useContext, useMemo, type ReactNode} from 'react';
import type {SlotName, SlotOwnerProps} from './contract';
import {defaultRegistry, SlotRegistryError, type SlotEntry, type SlotRegistry} from './registry';

interface SlotRuntime {
    readonly registry: SlotRegistry;
    /** 当前 entry（由它的 children 声明）获授权渲染的子槽位。 */
    readonly allowed: ReadonlySet<SlotName>;
}

const SlotRuntimeContext = createContext<SlotRuntime | null>(null);

/**
 * 渲染器内部 / 测试用的作用域入口。业务组件不要直接使用它来“解锁”槽位；
 * 生产作用域只由 `<SlotRoot>` 和每个 entry 的渲染包装建立。
 */
export interface SlotScopeProps {
    allowed: readonly SlotName[];
    registry?: SlotRegistry;
    children: ReactNode;
}

export function SlotScope({allowed, registry = defaultRegistry, children}: SlotScopeProps) {
    const runtime = useMemo<SlotRuntime>(
        () => ({registry, allowed: new Set(allowed)}),
        [registry, allowed],
    );
    return <SlotRuntimeContext.Provider value={runtime}>{children}</SlotRuntimeContext.Provider>;
}

type SlotOutletProps<K extends SlotName> = keyof SlotOwnerProps[K] extends never
    ? {name: K; props?: never}
    : {name: K; props: SlotOwnerProps[K]};

/**
 * 渲染一个槽位。必须在声明它的 owner 子树内（作用域由 `<SlotRoot>` / entry 包装建立），
 * 否则直接抛错——渲染未声明的槽位不会悄悄变成空 DOM。
 */
export function Slot<K extends SlotName>({name, props}: SlotOutletProps<K>) {
    const runtime = useContext(SlotRuntimeContext);
    if (!runtime) {
        throw new SlotRegistryError(
            `<Slot name="${String(name)}"> 不在槽位作用域内；请确保它渲染在 <SlotRoot>（或测试用 SlotScope）之下`,
        );
    }
    if (!runtime.allowed.has(name)) {
        throw new SlotRegistryError(
            `槽位 "${String(name)}" 未在当前 owner 的 children 中声明，禁止渲染`,
        );
    }

    const entries = runtime.registry.getEntries(name);
    if (entries.length === 0) return null;
    const ownerProps = (props ?? {}) as Record<string, unknown>;
    return (
        <>
            {entries.map((entry) => (
                <SlotEntryView
                    key={`${entry.slot}:${entry.id ?? entry.sequence}`}
                    entry={entry}
                    ownerProps={ownerProps}
                    registry={runtime.registry}
                />
            ))}
        </>
    );
}

function SlotEntryView({
    entry,
    ownerProps,
    registry,
}: {
    entry: SlotEntry;
    ownerProps: Record<string, unknown>;
    registry: SlotRegistry;
}) {
    const allowed = useMemo(() => new Set(entry.children), [entry]);
    const runtime = useMemo<SlotRuntime>(() => ({registry, allowed}), [registry, allowed]);
    const Component = entry.component;
    return (
        <SlotRuntimeContext.Provider value={runtime}>
            <Component {...ownerProps}/>
        </SlotRuntimeContext.Provider>
    );
}

export interface SlotRootProps {
    /** 测试可传隔离实例；应用默认用全局注册表。 */
    registry?: SlotRegistry;
}

/**
 * 宿主渲染入口：整棵 UI 只从这里进入 `root`。
 * 根 entry 的 children 构成顶层授权；之后每个 occupant 只能渲染自己声明的 child slots。
 */
export function SlotRoot({registry = defaultRegistry}: SlotRootProps) {
    const root = registry.getRoot();
    const allowed = useMemo(() => new Set(root?.children ?? []), [root]);
    const runtime = useMemo<SlotRuntime>(() => ({registry, allowed}), [registry, allowed]);
    if (!root) {
        throw new SlotRegistryError('root 槽位尚未注册；入口需先调用 installBuiltinSlots()');
    }
    const Root = root.component;
    return (
        <SlotRuntimeContext.Provider value={runtime}>
            <Root/>
        </SlotRuntimeContext.Provider>
    );
}
