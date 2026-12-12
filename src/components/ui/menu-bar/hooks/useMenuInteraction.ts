import {useCallback, useEffect, useRef} from 'react';

export interface MenuInteractionOptions {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** Hover 进入后的展开延迟：防止鼠标划过整条菜单栏时逐个弹出 */
    enterDelay?: number;
    /** 离开后的收起延迟：给「斜向移动到子菜单」留出容错时间 */
    leaveDelay?: number;
}

/**
 * 菜单交互：Hover 防抖 + 外部点击关闭 + 卸载清理。
 *
 * 返回的 `triggerRef` / `panelRef` 必须分别挂在触发元素与 Portal 弹层上：
 * 外部点击判定要同时排除这两块区域，否则「点菜单项」会被当成外部点击先关掉。
 */
export function useMenuInteraction({
                                       open,
                                       onOpenChange,
                                       enterDelay = 150,
                                       leaveDelay = 300,
                                   }: MenuInteractionOptions) {
    const triggerRef = useRef<HTMLDivElement>(null);
    const panelRef = useRef<HTMLDivElement>(null);
    const enterTimer = useRef<number | null>(null);
    const leaveTimer = useRef<number | null>(null);

    const clearEnter = useCallback(() => {
        if (enterTimer.current !== null) {
            window.clearTimeout(enterTimer.current);
            enterTimer.current = null;
        }
    }, []);

    const clearLeave = useCallback(() => {
        if (leaveTimer.current !== null) {
            window.clearTimeout(leaveTimer.current);
            leaveTimer.current = null;
        }
    }, []);

    const scheduleEnter = useCallback(() => {
        clearLeave();
        clearEnter();
        enterTimer.current = window.setTimeout(() => {
            enterTimer.current = null;
            onOpenChange(true);
        }, enterDelay);
    }, [clearEnter, clearLeave, enterDelay, onOpenChange]);

    const scheduleLeave = useCallback(() => {
        clearEnter();
        clearLeave();
        leaveTimer.current = window.setTimeout(() => {
            leaveTimer.current = null;
            onOpenChange(false);
        }, leaveDelay);
    }, [clearEnter, clearLeave, leaveDelay, onOpenChange]);

    const cancelTimers = useCallback(() => {
        clearEnter();
        clearLeave();
    }, [clearEnter, clearLeave]);

    /* 开合状态变化时丢弃过期计时器：否则「已关闭后 enter 定时器才触发」会把菜单重新弹开 */
    useEffect(() => {
        cancelTimers();
    }, [open, cancelTimers]);

    useEffect(() => () => cancelTimers(), [cancelTimers]);

    /* 外部点击：mousedown 捕获阶段判定，避免点击先触发别的按钮再被弹层吃掉 */
    useEffect(() => {
        if (!open) return;
        const onPointerDown = (event: MouseEvent) => {
            const target = event.target;
            if (!(target instanceof Element)) return;
            if (triggerRef.current?.contains(target)) return;
            if (panelRef.current?.contains(target)) return;
            /*
             * 子菜单是**独立 Portal**，不在父级 panel 的 DOM 里；
             * 点它时父级不能把自己关掉。所有菜单浮层都带 `data-menu-portal`，
             * 命中任意一层都按「菜单内部」处理（顶层同时只会展开一条菜单）。
             */
            if (target.closest('[data-menu-portal]')) return;
            onOpenChange(false);
        };
        document.addEventListener('mousedown', onPointerDown, true);
        return () => document.removeEventListener('mousedown', onPointerDown, true);
    }, [open, onOpenChange]);

    return {
        triggerRef,
        panelRef,
        handleTriggerEnter: scheduleEnter,
        handleTriggerLeave: scheduleLeave,
        handlePanelEnter: cancelTimers,
        handlePanelLeave: scheduleLeave,
    };
}
