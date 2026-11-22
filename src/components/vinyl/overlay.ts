import * as THREE from 'three';
import type {VinylRailKey} from './VinylStage';

/**
 * 沉浸页的 3D 覆盖层（R146）：歌词 / 侧栏 / 功能栏全部画在 Three.js 平面上。
 *
 * 为什么不再用 HTML 叠层：HTML 图层和 3D 暗房是两套透视，融入感差；这里统一成
 * **始终朝向相机的 Billboard 平面**（VR 悬浮窗效果），贴在相机前方固定距离：
 * - `quaternion.copy(camera.quaternion)` → 正面永远正对相机，不侧翻、不露背面；
 * - 位置 = 相机位置 + 前向 × 固定距离 → 视角旋转/移动时大小不变；
 * - 半透明玻璃材质 + 圆角面板 + 轻描边，叠在场景上但仍属于 3D 空间；
 * - 命中：raycast 平面后用 `uv` 换算到画布坐标 → 行 / 按钮，不需要 HTML 命中区。
 *
 * 外部只传数据（`VinylOverlayData`），这里负责画与点。
 */

export interface VinylOverlayItem {
    key: string;
    title: string;
    subtitle?: string;
    active?: boolean;
}

export interface VinylOverlayData {
    lyrics: {text: string; translation?: string}[];
    activeLyric: number;
    panel: {
        title: string;
        items: VinylOverlayItem[];
        empty?: string;
        hint?: string;
        /** 条目放不下：分页（多级 card 的第一级入口） */
        more?: boolean;
        back?: boolean;
    } | null;
    rail: {key: VinylRailKey; label: string; active: boolean}[];
}

export type VinylOverlayAction =
    | {kind: 'panel'; key: string}
    | {kind: 'rail'; key: VinylRailKey};

const COLORS = {
    text: '#f4efe8',
    muted: 'rgba(244, 239, 232, 0.62)',
    faint: 'rgba(244, 239, 232, 0.34)',
    brand: '#7c62ff',
    glass: 'rgba(12, 12, 16, 0.68)',
    glassStrong: 'rgba(10, 10, 13, 0.72)',
    border: 'rgba(255, 255, 255, 0.18)',
    highlight: 'rgba(255, 255, 255, 0.10)',
};
const FONT = '"Microsoft YaHei", "PingFang SC", "Segoe UI", sans-serif';

const PANEL = {width: 1024, height: 1280};
const LYRICS = {width: 1600, height: 900};
const RAIL = {width: 256, height: 960};

function roundRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    width: number,
    height: number,
    radius: number,
) {
    const r = Math.min(radius, width / 2, height / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + width, y, x + width, y + height, r);
    ctx.arcTo(x + width, y + height, x, y + height, r);
    ctx.arcTo(x, y + height, x, y, r);
    ctx.arcTo(x, y, x + width, y, r);
    ctx.closePath();
}

/** 画一块玻璃面板：半透明底 + 高光 + 描边 + 投影 */
function drawGlass(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    width: number,
    height: number,
    radius: number,
) {
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = 48;
    roundRect(ctx, x, y, width, height, radius);
    ctx.fillStyle = COLORS.glass;
    ctx.fill();
    ctx.restore();

    const gloss = ctx.createLinearGradient(0, y, 0, y + height * 0.5);
    gloss.addColorStop(0, COLORS.highlight);
    gloss.addColorStop(1, 'rgba(255, 255, 255, 0)');
    roundRect(ctx, x, y, width, height, radius);
    ctx.fillStyle = gloss;
    ctx.fill();

    roundRect(ctx, x, y, width, height, radius);
    ctx.strokeStyle = COLORS.border;
    ctx.lineWidth = 2;
    ctx.stroke();
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
    if (ctx.measureText(text).width <= maxWidth) return text;
    let out = text;
    while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) {
        out = out.slice(0, -1);
    }
    return `${out}…`;
}

function drawGlyph(ctx: CanvasRenderingContext2D, kind: VinylRailKey, cx: number, cy: number, size: number) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = COLORS.text;
    ctx.fillStyle = COLORS.text;
    ctx.lineWidth = size * 0.1;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const s = size / 2;
    switch (kind) {
        case 'favorites':
            ctx.beginPath();
            ctx.moveTo(0, s * 0.9);
            ctx.bezierCurveTo(-s * 1.1, s * 0.1, -s * 0.7, -s, 0, -s * 0.4);
            ctx.bezierCurveTo(s * 0.7, -s, s * 1.1, s * 0.1, 0, s * 0.9);
            ctx.stroke();
            break;
        case 'recent':
            ctx.beginPath();
            ctx.arc(0, 0, s * 0.85, 0, Math.PI * 2);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(0, -s * 0.5);
            ctx.lineTo(0, 0);
            ctx.lineTo(s * 0.45, s * 0.25);
            ctx.stroke();
            break;
        case 'playlists':
            for (const offset of [-0.5, 0, 0.5]) {
                ctx.beginPath();
                ctx.moveTo(-s * 0.45, s * offset);
                ctx.lineTo(s * 0.8, s * offset);
                ctx.stroke();
                ctx.beginPath();
                ctx.arc(-s * 0.8, s * offset, s * 0.1, 0, Math.PI * 2);
                ctx.fill();
            }
            break;
        case 'search':
            ctx.beginPath();
            ctx.arc(-s * 0.15, -s * 0.15, s * 0.6, 0, Math.PI * 2);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(s * 0.3, s * 0.3);
            ctx.lineTo(s * 0.9, s * 0.9);
            ctx.stroke();
            break;
        case 'local':
            ctx.beginPath();
            ctx.moveTo(-s, -s * 0.4);
            ctx.lineTo(-s * 0.2, -s * 0.4);
            ctx.lineTo(0, -s * 0.72);
            ctx.lineTo(s, -s * 0.72);
            ctx.lineTo(s, s * 0.8);
            ctx.lineTo(-s, s * 0.8);
            ctx.closePath();
            ctx.stroke();
            break;
        case 'exit':
            ctx.beginPath();
            ctx.moveTo(-s * 0.65, -s * 0.65);
            ctx.lineTo(s * 0.65, s * 0.65);
            ctx.moveTo(s * 0.65, -s * 0.65);
            ctx.lineTo(-s * 0.65, s * 0.65);
            ctx.stroke();
            break;
    }
    ctx.restore();
}

export interface VinylOverlay {
    /** 覆盖层根节点（加入场景后由 `update` 每帧贴到相机前方） */
    group: THREE.Object3D;
    /** 参与 raycast 的平面（面板 / 功能栏；歌词只显示，不参与命中） */
    interactives: THREE.Object3D[];
    setData(data: VinylOverlayData | null): void;
    update(camera: THREE.PerspectiveCamera): void;
    /** raycast 命中后换算成动作；不是覆盖层则返回 null */
    hit(intersection: THREE.Intersection): VinylOverlayAction | null;
    dispose(): void;
}

export function createOverlay(): VinylOverlay {
    const makeCanvas = (size: {width: number; height: number}) => {
        const canvas = document.createElement('canvas');
        canvas.width = size.width;
        canvas.height = size.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('2D canvas 不可用');
        return {canvas, ctx};
    };
    const panelCanvas = makeCanvas(PANEL);
    const lyricsCanvas = makeCanvas(LYRICS);
    const railCanvas = makeCanvas(RAIL);

    const toTexture = (canvas: HTMLCanvasElement) => {
        const texture = new THREE.CanvasTexture(canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = 4;
        texture.needsUpdate = true;
        return texture;
    };
    const panelTexture = toTexture(panelCanvas.canvas);
    const lyricsTexture = toTexture(lyricsCanvas.canvas);
    const railTexture = toTexture(railCanvas.canvas);

    const glassMaterial = (map: THREE.Texture) =>
        new THREE.MeshBasicMaterial({
            map,
            transparent: true,
            depthWrite: false,
            toneMapped: false,
            fog: false,
            side: THREE.DoubleSide,
        });

    /* 世界尺寸（相机距离固定，所以屏幕大小稳定） */
    const panelMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 2.0), glassMaterial(panelTexture));
    const lyricsMesh = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 2.025), glassMaterial(lyricsTexture));
    const railMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 1.35), glassMaterial(railTexture));
    panelMesh.renderOrder = 10;
    lyricsMesh.renderOrder = 9;
    railMesh.renderOrder = 11;
    panelMesh.visible = false;

    panelMesh.userData.overlay = 'panel';
    railMesh.userData.overlay = 'rail';

    const group = new THREE.Group();
    group.add(panelMesh, lyricsMesh, railMesh);

    let data: VinylOverlayData | null = null;
    let panelRows: {top: number; bottom: number; key: string}[] = [];
    let railButtons: {y: number; key: VinylRailKey}[] = [];

    const drawPanel = () => {
        const {ctx} = panelCanvas;
        ctx.clearRect(0, 0, PANEL.width, PANEL.height);
        if (!data?.panel) return;
        const pad = 44;
        drawGlass(ctx, 12, 12, PANEL.width - 24, PANEL.height - 24, 40);

        /* 科技感：细网格 + 四角品牌括号 + 左侧标题 + 品牌短横线 */
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.03)';
        ctx.lineWidth = 1;
        for (let x = 64; x < PANEL.width; x += 64) {
            ctx.beginPath();
            ctx.moveTo(x, 30);
            ctx.lineTo(x, PANEL.height - 30);
            ctx.stroke();
        }
        for (let y = 64; y < PANEL.height; y += 64) {
            ctx.beginPath();
            ctx.moveTo(30, y);
            ctx.lineTo(PANEL.width - 30, y);
            ctx.stroke();
        }
        ctx.strokeStyle = COLORS.brand;
        ctx.lineWidth = 4;
        const bracket = 34;
        const margin = 34;
        const corners: [number, number, number, number][] = [
            [margin, margin, 1, 1],
            [PANEL.width - margin, margin, -1, 1],
            [margin, PANEL.height - margin, 1, -1],
            [PANEL.width - margin, PANEL.height - margin, -1, -1],
        ];
        for (const [x, y, dx, dy] of corners) {
            ctx.beginPath();
            ctx.moveTo(x, y + dy * bracket);
            ctx.lineTo(x, y);
            ctx.lineTo(x + dx * bracket, y);
            ctx.stroke();
        }
        ctx.restore();

        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = COLORS.faint;
        ctx.font = `600 22px ${FONT}`;
        ctx.fillText('IMMERSION / PANEL', pad + 16, 76);
        ctx.fillStyle = COLORS.text;
        ctx.font = `600 40px ${FONT}`;
        ctx.fillText(fitText(ctx, data.panel.title, PANEL.width - pad * 2 - 40), pad + 16, 126);
        ctx.fillStyle = COLORS.brand;
        ctx.fillRect(pad + 16, 158, 120, 3);

        const top = 200;
        const bottom = PANEL.height - 120;
        const items = data.panel.items;
        const rowHeight = 88;
        const maxRows = Math.floor((bottom - top) / rowHeight);
        panelRows = [];
        ctx.textAlign = 'center';
        if (items.length === 0) {
            ctx.fillStyle = COLORS.faint;
            ctx.font = `400 34px ${FONT}`;
            ctx.fillText(data.panel.empty ?? '', PANEL.width / 2, top + 60);
            if (data.panel.hint) {
                ctx.font = `400 26px ${FONT}`;
                ctx.fillText(data.panel.hint, PANEL.width / 2, top + 130);
            }
        } else {
            items.slice(0, maxRows).forEach((item, index) => {
                const rowTop = top + index * rowHeight;
                ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.moveTo(pad + 18, rowTop + rowHeight);
                ctx.lineTo(PANEL.width - pad - 18, rowTop + rowHeight);
                ctx.stroke();
                if (item.active) {
                    ctx.fillStyle = COLORS.brand;
                    ctx.fillRect(pad + 10, rowTop + 20, 4, rowHeight - 40);
                }
                ctx.fillStyle = item.active ? COLORS.brand : COLORS.text;
                ctx.font = `500 38px ${FONT}`;
                ctx.fillText(fitText(ctx, item.title, PANEL.width - pad * 2 - 60), PANEL.width / 2, rowTop + 36);
                if (item.subtitle) {
                    ctx.fillStyle = item.active ? 'rgba(124, 98, 255, 0.78)' : COLORS.muted;
                    ctx.font = `400 24px ${FONT}`;
                    ctx.fillText(fitText(ctx, item.subtitle, PANEL.width - pad * 2 - 60), PANEL.width / 2, rowTop + 68);
                }
                panelRows.push({top: rowTop, bottom: rowTop + rowHeight, key: item.key});
            });
        }

        /* 多级 card：上一页 / 下一页 */
        const footerY = PANEL.height - 62;
        ctx.font = `500 30px ${FONT}`;
        if (data.panel.back) {
            ctx.fillStyle = COLORS.muted;
            ctx.textAlign = 'left';
            ctx.fillText('◂ 返回', pad + 30, footerY);
            panelRows.push({top: footerY - 30, bottom: footerY + 30, key: '__back__'});
        }
        if (data.panel.more) {
            ctx.fillStyle = COLORS.brand;
            ctx.textAlign = 'right';
            ctx.fillText('更多 ▸', PANEL.width - pad - 30, footerY);
            panelRows.push({top: footerY - 30, bottom: footerY + 30, key: '__more__'});
        }
        if (data.panel.hint) {
            ctx.fillStyle = COLORS.faint;
            ctx.textAlign = 'center';
            ctx.font = `400 24px ${FONT}`;
            ctx.fillText(fitText(ctx, data.panel.hint, PANEL.width - pad * 2), PANEL.width / 2, PANEL.height - 26);
        }
    };

    const drawLyrics = () => {
        const {ctx} = lyricsCanvas;
        ctx.clearRect(0, 0, LYRICS.width, LYRICS.height);
        const lines = data?.lyrics ?? [];
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        if (lines.length === 0) {
            ctx.fillStyle = COLORS.faint;
            ctx.font = `400 40px ${FONT}`;
            ctx.fillText('暂无歌词', LYRICS.width / 2, LYRICS.height / 2);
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

    const drawRail = () => {
        const {ctx} = railCanvas;
        ctx.clearRect(0, 0, RAIL.width, RAIL.height);
        railButtons = [];
        const items = data?.rail ?? [];
        if (items.length === 0) return;
        const spacing = 138;
        const start = (RAIL.height - (items.length - 1) * spacing) / 2;
        items.forEach((item, index) => {
            const y = start + index * spacing;
            ctx.beginPath();
            ctx.arc(RAIL.width / 2, y, 50, 0, Math.PI * 2);
            ctx.fillStyle = item.active ? 'rgba(124, 98, 255, 0.28)' : COLORS.glassStrong;
            ctx.fill();
            ctx.strokeStyle = item.active ? COLORS.brand : COLORS.border;
            ctx.lineWidth = 2.5;
            ctx.stroke();
            drawGlyph(ctx, item.key, RAIL.width / 2, y, 46);
            railButtons.push({y, key: item.key});
        });
    };

    const redraw = (next: VinylOverlayData | null) => {
        data = next;
        panelMesh.visible = !!next?.panel;
        drawPanel();
        drawLyrics();
        drawRail();
        panelTexture.needsUpdate = true;
        lyricsTexture.needsUpdate = true;
        railTexture.needsUpdate = true;
    };

    let lastKey = '';

    const forward = new THREE.Vector3();
    const right = new THREE.Vector3();
    const up = new THREE.Vector3();
    const target = new THREE.Vector3();

    const overlay: VinylOverlay = {
        group,
        interactives: [panelMesh, railMesh],

        setData(next) {
            /* 只有影响绘制的数据变化时才重画（歌词行、面板内容、高亮） */
            const key = next
                ? JSON.stringify({
                      active: next.activeLyric,
                      lyrics: next.lyrics.length,
                      panel: next.panel
                          ? {
                                title: next.panel.title,
                                empty: next.panel.empty,
                                hint: next.panel.hint,
                                items: next.panel.items.map((item) => [item.key, item.title, item.subtitle, item.active]),
                            }
                          : null,
                      rail: next.rail.map((item) => [item.key, item.active]),
                  })
                : '';
            if (key === lastKey) return;
            lastKey = key;
            redraw(next);
        },

        update(camera) {
            camera.getWorldDirection(forward);
            right.crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
            up.crossVectors(right, forward).normalize();
            const aspect = Math.max(0.6, camera.aspect);
            const distance = 6;
            const halfH = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * distance;
            const halfW = halfH * aspect;
            /**
             * 沉浸页的相机用了 `setViewOffset`（把主体推到画面右侧）。覆盖层是按世界坐标
             * 摆在相机右/左侧的，投影后也会被这个偏移整体推右——所以要先扣掉偏移量，
             * 否则右侧功能栏会被推出屏幕（实测过）。
             */
            const view = camera.view;
            const viewShift = view ? (view.offsetX / view.fullWidth) * 2 * halfW : 0;
            /* 窄屏时整体缩放，保证面板不互相压住 */
            const scale = Math.min(1, Math.max(0.62, halfW / 3.2));

            const place = (mesh: THREE.Mesh, dx: number, dy: number, dz = 0) => {
                mesh.position
                    .copy(camera.position)
                    .addScaledVector(forward, distance + dz)
                    .addScaledVector(right, dx + viewShift)
                    .addScaledVector(up, dy);
                mesh.quaternion.copy(camera.quaternion);
                mesh.scale.setScalar(scale);
            };

            const panelHalf = (1.6 * scale) / 2;
            const railHalf = (0.36 * scale) / 2;
            const lyricsHalf = (3.6 * scale) / 2;

            place(panelMesh, halfW - panelHalf - 0.22, -0.06);
            place(railMesh, halfW - railHalf - 0.06, 0, -0.35);
            place(lyricsMesh, -halfW + lyricsHalf + 0.22, 0.02, -0.2);
            void target;
        },

        hit(intersection) {
            if (!data) return null;
            const uv = intersection.uv;
            if (!uv) return null;
            const kind = intersection.object.userData.overlay as 'panel' | 'rail' | undefined;
            if (kind === 'panel' && data.panel) {
                const y = (1 - uv.y) * PANEL.height;
                const row = panelRows.find((item) => y >= item.top && y < item.bottom);
                return row ? {kind: 'panel', key: row.key} : null;
            }
            if (kind === 'rail') {
                const y = (1 - uv.y) * RAIL.height;
                let closest: {y: number; key: VinylRailKey} | null = null;
                for (const button of railButtons) {
                    if (!closest || Math.abs(button.y - y) < Math.abs(closest.y - y)) closest = button;
                }
                return closest && Math.abs(closest.y - y) <= 70 ? {kind: 'rail', key: closest.key} : null;
            }
            return null;
        },

        dispose() {
            panelTexture.dispose();
            lyricsTexture.dispose();
            railTexture.dispose();
            panelMesh.geometry.dispose();
            lyricsMesh.geometry.dispose();
            railMesh.geometry.dispose();
            (panelMesh.material as THREE.Material).dispose();
            (lyricsMesh.material as THREE.Material).dispose();
            (railMesh.material as THREE.Material).dispose();
        },
    };

    return overlay;
}
