import * as THREE from 'three';

/**
 * 沉浸页的 3D 覆盖层（R147）：**只剩歌词**。
 *
 * 侧栏面板 / 功能栏全部搬进了 `systemMenu.ts` 的 SAO 系统窗口；
 * 这里保留歌词 Billboard，并在系统窗口展开时把歌词压暗（窗口是主视觉）。
 *
 * 为什么不用 HTML 叠层：HTML 图层和 3D 暗房是两套透视，融入感差；歌词直接画在
 * 相机前方的画布平面上，与场景共用同一套光照观感。
 *
 * 外部只传数据（`VinylOverlayData`），这里负责画。
 */

/** 系统窗口里的一个叶子条目（歌曲 / 歌单） */
export interface VinylOverlayItem {
    /** 点击回传的键：`song:<section>:<trackId>` / `playlist:<id>` */
    key: string;
    title: string;
    subtitle?: string;
    /** 与当前播放曲目一致时高亮 */
    active?: boolean;
}

/** 系统窗口右侧树的一个一级节点 */
export interface VinylSystemSection {
    key: string;
    label: string;
    items: VinylOverlayItem[];
    empty: string;
    /** 未展示的剩余条数提示（「还有 N 首」），有值就画在子级末尾 */
    more?: string;
}

/** SAO 系统窗口的全部内容数据（绘制在 `systemMenu.ts`，外部只传数据） */
export interface VinylSystemData {
    title: string;
    eyebrow: string;
    now: {
        title: string;
        artist: string;
        album: string;
        coverUrl: string;
        elapsed: string;
        duration: string;
        /** 0..1 */
        progress: number;
    } | null;
    emptyTrack: string;
    sections: VinylSystemSection[];
    /** 当前展开的一级节点 key（null = 全部收起） */
    expanded: string | null;
    search: {placeholder: string; query: string; searching: boolean};
    playing: boolean;
    labels: {now: string; prev: string; play: string; pause: string; next: string; exit: string; close: string};
}

export interface VinylOverlayData {
    lyrics: {text: string; translation?: string}[];
    activeLyric: number;
    lyricsEmpty: string;
    /** 系统窗口数据：窗口关闭时也保留（关闭动画还要画最后一帧） */
    system?: VinylSystemData | null;
    /** 窗口是否展开 → 歌词压暗 */
    systemOpen?: boolean;
}

export type VinylOverlayAction = {kind: 'system'; key: string};

const COLORS = {
    text: '#f4efe8',
    muted: 'rgba(244, 239, 232, 0.62)',
    faint: 'rgba(244, 239, 232, 0.34)',
};
const FONT = '"Microsoft YaHei", "PingFang SC", "Segoe UI", sans-serif';

const LYRICS = {width: 1600, height: 900};

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
    if (ctx.measureText(text).width <= maxWidth) return text;
    let out = text;
    while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) {
        out = out.slice(0, -1);
    }
    return `${out}…`;
}

export interface VinylOverlay {
    /** 覆盖层根节点（加入场景后由 `update` 每帧贴到相机前方） */
    group: THREE.Object3D;
    setData(data: VinylOverlayData | null): void;
    update(camera: THREE.PerspectiveCamera): void;
    dispose(): void;
}

export function createOverlay(): VinylOverlay {
    const canvas = document.createElement('canvas');
    canvas.width = LYRICS.width;
    canvas.height = LYRICS.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas 不可用');

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    texture.needsUpdate = true;

    const material = new THREE.MeshBasicMaterial({
        map: texture,
        transparent: true,
        opacity: 1,
        depthWrite: false,
        toneMapped: false,
        fog: false,
        side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 2.025), material);
    mesh.renderOrder = 9;

    const group = new THREE.Group();
    group.add(mesh);

    let data: VinylOverlayData | null = null;
    let dimTarget = 1;

    const drawLyrics = () => {
        ctx.clearRect(0, 0, LYRICS.width, LYRICS.height);
        const lines = data?.lyrics ?? [];
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        if (lines.length === 0) {
            ctx.fillStyle = COLORS.faint;
            ctx.font = `400 40px ${FONT}`;
            ctx.fillText(data?.lyricsEmpty ?? '', LYRICS.width / 2, LYRICS.height / 2);
            return;
        }
        const active = Math.max(0, Math.min(lines.length - 1, data?.activeLyric ?? 0));
        const centerY = LYRICS.height / 2;
        for (let offset = -3; offset <= 3; offset += 1) {
            const index = active + offset;
            const line = lines[index];
            if (!line) continue;
            const distance = Math.abs(offset);
            const isActive = offset === 0;
            const y = centerY + offset * 92;
            ctx.globalAlpha = isActive ? 1 : Math.max(0, 0.42 - distance * 0.1);
            ctx.fillStyle = isActive ? COLORS.text : COLORS.muted;
            ctx.font = isActive ? `600 54px ${FONT}` : `400 36px ${FONT}`;
            ctx.fillText(fitText(ctx, line.text, LYRICS.width - 80), LYRICS.width / 2, y);
            if (isActive && line.translation) {
                ctx.font = `400 26px ${FONT}`;
                ctx.fillStyle = COLORS.muted;
                ctx.fillText(fitText(ctx, line.translation, LYRICS.width - 120), LYRICS.width / 2, y + 46);
            }
        }
        ctx.globalAlpha = 1;
    };

    let lastKey = '';

    const clock = new THREE.Clock();
    const forward = new THREE.Vector3();
    const right = new THREE.Vector3();
    const up = new THREE.Vector3();
    const worldUp = new THREE.Vector3(0, 1, 0);

    const overlay: VinylOverlay = {
        group,

        setData(next) {
            /* 只有影响绘制的数据变化时才重画（歌词行、高亮、空提示） */
            const key = next
                ? JSON.stringify({
                      active: next.activeLyric,
                      lyrics: next.lyrics.length,
                      empty: next.lyricsEmpty,
                  })
                : '';
            dimTarget = next?.systemOpen ? 0 : 1;
            if (key === lastKey) return;
            lastKey = key;
            data = next;
            drawLyrics();
            texture.needsUpdate = true;
        },

        update(camera) {
            const delta = Math.min(clock.getDelta(), 0.05);
            camera.getWorldDirection(forward);
            right.crossVectors(forward, worldUp).normalize();
            up.crossVectors(right, forward).normalize();
            const aspect = Math.max(0.6, camera.aspect);
            const distance = 6;
            const halfH = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * distance;
            const halfW = halfH * aspect;
            /**
             * 沉浸页的相机用了 `setViewOffset`（把主体推到画面右侧）。覆盖层是按世界坐标
             * 摆在相机右/左侧的，投影后也会被这个偏移整体推右——所以要先扣掉偏移量，
             * 否则左侧歌词会被推出屏幕（实测过）。
             */
            const view = camera.view;
            const viewShiftX = view ? (view.offsetX / view.fullWidth) * 2 * halfW : 0;
            const viewShiftY = view ? -(view.offsetY / view.fullHeight) * 2 * halfH : 0;
            /* 窄屏时整体缩放，保证歌词不压到唱机 */
            const scale = Math.min(1, Math.max(0.62, halfW / 3.2));
            const lyricsHalf = (3.6 * scale) / 2;

            mesh.position
                .copy(camera.position)
                .addScaledVector(forward, distance - 0.2)
                .addScaledVector(right, -halfW + lyricsHalf + 0.22 + viewShiftX)
                .addScaledVector(up, 0.02 + viewShiftY);
            mesh.quaternion.copy(camera.quaternion);
            mesh.scale.setScalar(scale);

            /* 系统窗口展开时歌词淡出（窗口是主视觉） */
            if (Math.abs(material.opacity - dimTarget) > 0.004) {
                material.opacity += (dimTarget - material.opacity) * (1 - Math.exp(-delta * 8));
            }
        },

        dispose() {
            texture.dispose();
            mesh.geometry.dispose();
            material.dispose();
        },
    };

    return overlay;
}
