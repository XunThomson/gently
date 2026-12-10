import {useEffect, useRef, useState} from 'react';
import {petDevToolsEnabled} from '../../config/devFeatures';
import {PetHost, registerCorePet} from '../../pet';
import {PET_WINDOW_EVENTS, isHost, windowService} from '../../services';
import {emitHostEvent, listenHostEvent} from '../../services/host';
import {getCurrentWindow} from '../../services/host/window';
import {publishPetWindowPayload, petWindowContext} from './pet-window-context';
import {EMPTY_PET_PAYLOAD, type PetWindowPayload} from './types';
import styles from './pet-window.module.css';

/**
 * 宠物窗口（`pet`，独立 Tauri 窗口）。
 *
 * 关键点：宠物**不再住在音乐软件的窗口里**——它是自己的置顶小窗，
 * 主窗口最小化、被别的应用盖住、或者缩到任务栏时它都还在（桌宠形态）。
 *
 * 数据从哪来：主窗口通过窗口间事件推一份**只读播放快照**（见 `usePetWindowBridge`），
 * 这里写进 `petWindowContext` 给渲染器；宠物自己的状态（好感/饥饿/动画）仍然只走 `pet-core`。
 *
 * 拖动只有一条路：**直接拖宠物本体**（渲染器里按住移动超过 5px 才开始拖窗口）。
 * R102 之前顶部还有一条透明拖动条，但它离宠物很远，拖起来像在拖一个看不见的窗口（反直觉），
 * R103 去掉了：现在窗口里唯一可交互的地方就是宠物自己，其余透明区域点击穿透。
 */
export function PetWindowApp() {
    /* 单独启动（`pnpm pet:dev`）时没有主窗口给我们推 `active/revision`：
       窗口自己进入启用态，渲染器会自己读 pet-core 并在没有宠物时装内置包。 */
    const standalone = new URLSearchParams(window.location.search).get('standalone') === '1';
    const [control, setControl] = useState({
        active: standalone || EMPTY_PET_PAYLOAD.active,
        revision: EMPTY_PET_PAYLOAD.revision,
    });

    useEffect(() => {
        if (!isHost()) return;
        let disposed = false;
        let unlisten: (() => void) | undefined;
        let unlistenReset: (() => void) | undefined;
        void (async () => {
            const off = await listenHostEvent<PetWindowPayload>(PET_WINDOW_EVENTS.update, (event) => {
                if (disposed || !event.payload) return;
                publishPetWindowPayload(event.payload);
                const {active, revision} = event.payload;
                setControl((previous) =>
                    previous.active === active && previous.revision === revision ? previous : {active, revision},
                );
            });
            if (disposed) off();
            else unlisten = off;
            /* 开发面板重装/重置宠物后，渲染器必须重新 mount 才能读到新资料（R150） */
            const offReset = await listenHostEvent(PET_WINDOW_EVENTS.reset, () => {
                if (disposed) return;
                setControl((previous) => ({...previous, revision: previous.revision + 1}));
            });
            if (disposed) offReset();
            else unlistenReset = offReset;
            void emitHostEvent(PET_WINDOW_EVENTS.ready);
        })();
        return () => {
            disposed = true;
            unlisten?.();
            unlistenReset?.();
        };
    }, []);

    /* 单独启动时把开发面板拉起来：它自己带「控制面板」入口，不需要一上来就叠两扇窗。 */
    useEffect(() => {
        if (!standalone || !petDevToolsEnabled || !isHost()) return;
        const timer = window.setTimeout(() => void windowService.showPetDevPanel(), 700);
        return () => window.clearTimeout(timer);
    }, [standalone]);

    useEffect(() => {
        if (!control.active) return;
        return registerCorePet();
    }, [control.active, control.revision]);

    /**
     * 宠物窗口的「空白看门狗」（R145）。
     *
     * 窗口可见但渲染器没挂上时，用户看到的是一个透明空窗（宠物像消失了）。
     * 常见于 WebView 首次加载失败 / 主窗口切后台后宠物窗口被丢弃资源。
     * 只重载一次，避免和真正的「没有宠物」死循环。
     */
    const reloading = useRef(false);
    useEffect(() => {
        if (!control.active || !isHost()) return;
        const timer = window.setInterval(() => {
            if (reloading.current) return;
            if (document.querySelector('[data-pet-host]')) return;
            reloading.current = true;
            console.warn('[pet] 窗口里没有渲染器，重载一次宠物窗口');
            window.location.reload();
        }, 6000);
        return () => window.clearInterval(timer);
    }, [control.active]);

    /* 用户把宠物窗口关掉时，通知主窗口把开关也关掉
       （否则会出现「设置里说开着、窗口却不见了」这种自相矛盾的状态） */
    useEffect(() => {
        if (!isHost()) return;
        let disposed = false;
        let unlisten: (() => void) | undefined;
        void (async () => {
            const win = await getCurrentWindow();
            unlisten = await win.onCloseRequested(() => {
                if (!disposed) windowService.notifyPetWindowClosed();
            });
        })();
        return () => {
            disposed = true;
            unlisten?.();
        };
    }, []);

    return (
        <div className={styles.page} data-pet-window="">
            <PetHost context={petWindowContext} />
        </div>
    );
}
