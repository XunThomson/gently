import * as THREE from 'three';
import type {VinylOverlayItem, VinylSystemData, VinylSystemSection} from './overlay';

/**
 * SAO 风格系统窗口（R147）+ 左下角触发键。
 *
 * 用户诉求：把**所有功能项**（播放控制 + 原来的右侧侧栏）从 HTML/侧栏收进 3D 里的
 * 一个「系统窗口」，和唱机同一空间，不再出现两套透视。
 *
 * 结构：
 * - 触发键：画面左下的白色发光圆钮（Billboard 画布平面，raycast 可点，再点关闭）；
 * - 窗口：深蓝黑半透明玻璃 + 青色发光描边 + 细网格 + 扫描线 + 四角科技括号；
 *   标题栏（标题 + 关闭 X）/ 左列「正在播放」信息 / 右列树形菜单（一级分类，叶子是歌曲）/
 *   底部操作条（上一首 / 播放暂停 / 下一首 / 退出沉浸）。
 * - 动效：打开 = 中心缩放 + 淡入 + 短暂 glitch（着色器做切片抖动 + RGB 分离），
 *   关闭 = 反向；悬停行高亮、按下闪一下。
 *
 * 为什么用 ShaderMaterial：glitch 需要按扫描行偏移 UV + 通道错位，
 * 纯 CanvasTexture 每帧重画 2048×1280 太贵；内容画一次，动效在着色器里做。
 *
 * 命中：raycast 平面后用 `uv` 换算回画布坐标，与绘制的行矩形比对——
 * 和画面永远一致（行高、按钮位置只在这里定义一次）。
 */

export type SystemHit = {type: 'trigger'} | {type: 'window'; key: string};

export interface SystemMenu {
    /** 窗口 + 触发键的根节点 */
    group: THREE.Object3D;
    /** raycast 目标：触发键（常驻） */
    trigger: THREE.Object3D;
    /** raycast 目标：窗口（浮到相机前方） */
    window: THREE.Object3D;
    setData(data: VinylSystemData | null): void;
    setOpen(open: boolean): void;
    isOpen(): boolean;
    /** 窗口可见 / 正在动画：需要 Bloom 后处理 */
    needsPost(): boolean;
    hover(hit: SystemHit | null): void;
    press(hit: SystemHit | null): void;
    update(camera: THREE.PerspectiveCamera, delta: number): void;
    hit(intersection: THREE.Intersection | null): SystemHit | null;
    dispose(): void;
}

/** 每个分类最多展示多少条（放不下用「更多」提示，完整列表去对应页面） */
export const SYSTEM_ITEMS_PER_SECTION = 5;

const W = 2048;
const H = 1280;

/* ---------- 画面布局（画布坐标，绘制与命中共用） ---------- */

const PAD = 22;
const TITLE_SEP_Y = 162;
const TREE_X = 812;
const TREE_W = W - PAD - 56 - TREE_X;
const TREE_RIGHT = TREE_X + TREE_W;
const TREE_TOP = 180;
const SECTION_H = 78;
const ITEM_H = 58;
const MORE_H = 32;
const SEARCH_ROW_H = 50;
const DIVIDER_X = 772;
const FOOTER_SEP_Y = 1056;
const BUTTON_Y = 1106;
const BUTTON_H = 96;
const COVER_X = 68;
const COVER_W = 600;

const SAO = {
    text: '#eaf8ff',
    muted: 'rgba(196, 226, 240, 0.62)',
    faint: 'rgba(196, 226, 240, 0.34)',
    cyan: '#63dcff',
    cyanBright: 'rgba(140, 235, 255, 0.95)',
    cyanLine: 'rgba(104, 222, 255, 0.85)',
    hover: 'rgba(99, 220, 255, 0.10)',
    press: 'rgba(99, 220, 255, 0.20)',
    glassTop: 'rgba(13, 28, 43, 0.88)',
    glassMid: 'rgba(8, 18, 30, 0.87)',
    glassBottom: 'rgba(4, 10, 17, 0.90)',
    buttonBg: 'rgba(10, 26, 40, 0.55)',
} as const;

const FONT = '"Segoe UI", "Microsoft YaHei", "PingFang SC", sans-serif';

type SpacedCtx = CanvasRenderingContext2D & {letterSpacing?: string};

function track(ctx: CanvasRenderingContext2D, px: number) {
    (ctx as SpacedCtx).letterSpacing = px > 0 ? `${px}px` : '0px';
}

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

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
    if (ctx.measureText(text).width <= maxWidth) return text;
    let out = text;
    while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) {
        out = out.slice(0, -1);
    }
    return `${out}…`;
}

const WINDOW_VERTEX = `
    varying vec2 vUv;
    void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
`;

const WINDOW_FRAGMENT = `
    uniform sampler2D uMap;
    uniform float uOpacity;
    uniform float uGlitch;
    uniform float uTime;
    varying vec2 vUv;

    float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
    }

    void main() {
        vec2 uv = vUv;
        float glitch = clamp(uGlitch, 0.0, 1.0);
        if (glitch > 0.001) {
            /* 按扫描行切片抖动：每帧随机若干条水平带横向错位 */
            float band = floor(uv.y * 46.0);
            float pick = step(0.66, hash(vec2(band, floor(uTime * 26.0))));
            float shift = (hash(vec2(band * 1.7, floor(uTime * 30.0))) - 0.5) * 0.09 * glitch * pick;
            uv.x = clamp(uv.x + shift, 0.0, 1.0);
        }
        vec4 base = texture2D(uMap, uv);
        vec2 split = vec2(0.0055 * glitch, 0.0);
        float red = texture2D(uMap, uv + split).r;
        float green = texture2D(uMap, uv - split).g;
        vec3 color = vec3(red, green, base.b);
        color += vec3(0.05, 0.38, 0.55) * glitch * base.a * 0.55;
        gl_FragColor = vec4(color, base.a * uOpacity);
    }
`;

function drawGlyph(
    ctx: CanvasRenderingContext2D,
    kind: 'prev' | 'play' | 'pause' | 'next' | 'exit',
    cx: number,
    cy: number,
    size: number,
    color: string,
) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const s = size / 2;
    switch (kind) {
        case 'prev':
            ctx.beginPath();
            ctx.moveTo(-s * 0.2, 0);
            ctx.lineTo(s * 0.7, -s * 0.75);
            ctx.lineTo(s * 0.7, s * 0.75);
            ctx.closePath();
            ctx.fill();
            ctx.fillRect(-s * 0.9, -s * 0.75, s * 0.28, s * 1.5);
            break;
        case 'next':
            ctx.beginPath();
            ctx.moveTo(s * 0.2, 0);
            ctx.lineTo(-s * 0.7, -s * 0.75);
            ctx.lineTo(-s * 0.7, s * 0.75);
            ctx.closePath();
            ctx.fill();
            ctx.fillRect(s * 0.62, -s * 0.75, s * 0.28, s * 1.5);
            break;
        case 'play':
            ctx.beginPath();
            ctx.moveTo(-s * 0.42, -s * 0.8);
            ctx.lineTo(s * 0.82, 0);
            ctx.lineTo(-s * 0.42, s * 0.8);
            ctx.closePath();
            ctx.fill();
            break;
        case 'pause':
            ctx.fillRect(-s * 0.55, -s * 0.8, s * 0.34, s * 1.6);
            ctx.fillRect(s * 0.2, -s * 0.8, s * 0.34, s * 1.6);
            break;
        case 'exit':
            ctx.beginPath();
            ctx.moveTo(-s * 0.8, -s * 0.85);
            ctx.lineTo(-s * 0.15, -s * 0.85);
            ctx.lineTo(-s * 0.15, s * 0.85);
            ctx.lineTo(-s * 0.8, s * 0.85);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.lineTo(s * 0.82, 0);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(s * 0.45, -s * 0.38);
            ctx.lineTo(s * 0.85, 0);
            ctx.lineTo(s * 0.45, s * 0.38);
            ctx.stroke();
            break;
    }
    ctx.restore();
}

export function createSystemMenu(): SystemMenu {
    /* ---------- 画布与贴图 ---------- */

    const windowCanvas = document.createElement('canvas');
    windowCanvas.width = W;
    windowCanvas.height = H;
    const ctx = windowCanvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas 不可用');

    const triggerCanvas = document.createElement('canvas');
    triggerCanvas.width = 256;
    triggerCanvas.height = 256;
    const tctx = triggerCanvas.getContext('2d');
    if (!tctx) throw new Error('2D canvas 不可用');

    const windowTexture = new THREE.CanvasTexture(windowCanvas);
    windowTexture.colorSpace = THREE.SRGBColorSpace;
    windowTexture.anisotropy = 8;
    const triggerTexture = new THREE.CanvasTexture(triggerCanvas);
    triggerTexture.colorSpace = THREE.SRGBColorSpace;
    triggerTexture.anisotropy = 4;

    const uniforms = {
        uMap: {value: windowTexture},
        uOpacity: {value: 0},
        uGlitch: {value: 0},
        uTime: {value: 0},
    };
    const windowMaterial = new THREE.ShaderMaterial({
        uniforms,
        vertexShader: WINDOW_VERTEX,
        fragmentShader: WINDOW_FRAGMENT,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
    });
    const triggerMaterial = new THREE.MeshBasicMaterial({
        map: triggerTexture,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        fog: false,
        side: THREE.DoubleSide,
    });

    const windowMesh = new THREE.Mesh(new THREE.PlaneGeometry(3.3, 2.0625), windowMaterial);
    windowMesh.renderOrder = 13;
    windowMesh.visible = false;
    windowMesh.userData.system = 'window';

    const triggerMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.58, 0.58), triggerMaterial);
    triggerMesh.renderOrder = 12;
    triggerMesh.userData.system = 'trigger';

    const group = new THREE.Group();
    group.add(windowMesh, triggerMesh);

    /* ---------- 状态 ---------- */

    let data: VinylSystemData | null = null;
    let lastDataKey = '';
    let openTarget = false;
    let progress = 0;
    let glitch = 0;
    let hoverKey: string | null = null;
    let pressKey: string | null = null;
    let dirty = true;
    let pressTimer: number | null = null;
    let triggerHoverScale = 1;
    let coverImage: HTMLImageElement | null = null;
    let coverRequested = '';

    type RowHit = {key: string; x: number; y: number; w: number; h: number};
    let rowHits: RowHit[] = [];

    const ensureCover = (url: string) => {
        if (!url || url === coverRequested) return;
        coverRequested = url;
        coverImage = null;
        const image = new Image();
        image.crossOrigin = 'anonymous';
        image.onload = () => {
            if (coverRequested === url) {
                coverImage = image;
                dirty = true;
            }
        };
        image.onerror = () => {
            /* 远端封面没有 CORS 是常态：保留程序化占位 */
        };
        image.src = url;
    };

    /* ---------- 绘制：窗口 ---------- */

    const drawCover = (x: number, y: number, size: number) => {
        ctx.save();
        roundRect(ctx, x, y, size, size, 16);
        ctx.clip();
        if (coverImage) {
            ctx.drawImage(coverImage, x, y, size, size);
            const vignette = ctx.createRadialGradient(
                x + size / 2,
                y + size / 2,
                size * 0.22,
                x + size / 2,
                y + size / 2,
                size * 0.78,
            );
            vignette.addColorStop(0, 'rgba(0, 0, 0, 0)');
            vignette.addColorStop(1, 'rgba(0, 0, 0, 0.38)');
            ctx.fillStyle = vignette;
            ctx.fillRect(x, y, size, size);
        } else {
            ctx.fillStyle = 'rgba(8, 20, 32, 0.85)';
            ctx.fillRect(x, y, size, size);
            const cx = x + size / 2;
            const cy = y + size / 2;
            ctx.beginPath();
            ctx.arc(cx, cy, size * 0.34, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(3, 7, 11, 0.9)';
            ctx.fill();
            ctx.strokeStyle = 'rgba(99, 220, 255, 0.30)';
            ctx.lineWidth = 3;
            for (const radius of [0.24, 0.17, 0.10]) {
                ctx.beginPath();
                ctx.arc(cx, cy, size * radius, 0, Math.PI * 2);
                ctx.stroke();
            }
            ctx.beginPath();
            ctx.arc(cx, cy, size * 0.035, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(140, 235, 255, 0.9)';
            ctx.fill();
        }
        ctx.restore();
        roundRect(ctx, x, y, size, size, 16);
        ctx.strokeStyle = 'rgba(99, 220, 255, 0.35)';
        ctx.lineWidth = 2;
        ctx.stroke();
    };

    const drawGlassPanel = () => {
        ctx.save();
        ctx.shadowColor = 'rgba(70, 200, 255, 0.40)';
        ctx.shadowBlur = 48;
        roundRect(ctx, PAD, PAD, W - PAD * 2, H - PAD * 2, 26);
        const base = ctx.createLinearGradient(0, PAD, 0, H - PAD);
        base.addColorStop(0, SAO.glassTop);
        base.addColorStop(0.52, SAO.glassMid);
        base.addColorStop(1, SAO.glassBottom);
        ctx.fillStyle = base;
        ctx.fill();
        ctx.restore();

        /* 顶部高光：玻璃有一层反光 */
        const gloss = ctx.createLinearGradient(0, PAD, 0, PAD + 240);
        gloss.addColorStop(0, 'rgba(160, 235, 255, 0.10)');
        gloss.addColorStop(1, 'rgba(160, 235, 255, 0)');
        roundRect(ctx, PAD, PAD, W - PAD * 2, 240, 26);
        ctx.fillStyle = gloss;
        ctx.fill();

        /* 细网格 + 扫描线：只在面板内部（clip 掉圆角外） */
        ctx.save();
        roundRect(ctx, PAD + 2, PAD + 2, W - PAD * 2 - 4, H - PAD * 2 - 4, 24);
        ctx.clip();
        ctx.strokeStyle = 'rgba(120, 210, 255, 0.05)';
        ctx.lineWidth = 1;
        for (let x = PAD + 64; x < W - PAD; x += 64) {
            ctx.beginPath();
            ctx.moveTo(x, PAD);
            ctx.lineTo(x, H - PAD);
            ctx.stroke();
        }
        for (let y = PAD + 64; y < H - PAD; y += 64) {
            ctx.beginPath();
            ctx.moveTo(PAD, y);
            ctx.lineTo(W - PAD, y);
            ctx.stroke();
        }
        ctx.fillStyle = 'rgba(190, 235, 255, 0.02)';
        for (let y = PAD; y < H - PAD; y += 4) {
            ctx.fillRect(PAD, y, W - PAD * 2, 1);
        }
        ctx.restore();

        /* 描边：外圈发光青线 + 内圈细线 + 四角科技括号 */
        roundRect(ctx, PAD, PAD, W - PAD * 2, H - PAD * 2, 26);
        ctx.strokeStyle = SAO.cyanLine;
        ctx.lineWidth = 3;
        ctx.shadowColor = 'rgba(104, 222, 255, 0.85)';
        ctx.shadowBlur = 26;
        ctx.stroke();
        ctx.shadowBlur = 0;
        roundRect(ctx, PAD + 12, PAD + 12, W - PAD * 2 - 24, H - PAD * 2 - 24, 18);
        ctx.strokeStyle = 'rgba(104, 222, 255, 0.16)';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        const bracket = 46;
        const inset = 30;
        const corners: [number, number, number, number][] = [
            [PAD + inset, PAD + inset, 1, 1],
            [W - PAD - inset, PAD + inset, -1, 1],
            [PAD + inset, H - PAD - inset, 1, -1],
            [W - PAD - inset, H - PAD - inset, -1, -1],
        ];
        ctx.strokeStyle = SAO.cyanBright;
        ctx.lineWidth = 5;
        for (const [x, y, dx, dy] of corners) {
            ctx.beginPath();
            ctx.moveTo(x, y + dy * bracket);
            ctx.lineTo(x, y);
            ctx.lineTo(x + dx * bracket, y);
            ctx.stroke();
        }
    };

    const drawTitleBar = () => {
        if (!data) return;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        track(ctx, 6);
        ctx.font = `500 26px ${FONT}`;
        ctx.fillStyle = 'rgba(150, 220, 245, 0.55)';
        ctx.fillText(fitText(ctx, data.eyebrow, 900), 70, 68);
        track(ctx, 3);
        ctx.font = `600 56px ${FONT}`;
        ctx.fillStyle = SAO.text;
        ctx.fillText(fitText(ctx, data.title, 1100), 66, 120);
        track(ctx, 0);
        ctx.fillStyle = 'rgba(99, 220, 255, 0.9)';
        ctx.fillRect(70, 148, 110, 3);

        /* 关闭 X：右上角方框 */
        const hovered = hoverKey === 'close';
        roundRect(ctx, W - 122, 46, 72, 72, 10);
        ctx.fillStyle = hovered ? SAO.press : 'rgba(10, 26, 40, 0.45)';
        ctx.fill();
        ctx.strokeStyle = hovered ? SAO.cyanBright : 'rgba(99, 220, 255, 0.42)';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.strokeStyle = hovered ? '#ffffff' : 'rgba(196, 226, 240, 0.8)';
        ctx.lineWidth = 4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(W - 99, 68);
        ctx.lineTo(W - 73, 94);
        ctx.moveTo(W - 73, 68);
        ctx.lineTo(W - 99, 94);
        ctx.stroke();
        rowHits.push({key: 'close', x: W - 132, y: 36, w: 92, h: 92});

        ctx.strokeStyle = 'rgba(99, 220, 255, 0.2)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(PAD + 30, TITLE_SEP_Y);
        ctx.lineTo(W - PAD - 30, TITLE_SEP_Y);
        ctx.stroke();
    };

    const drawNowColumn = () => {
        if (!data) return;
        ensureCover(data.now?.coverUrl ?? '');

        track(ctx, 5);
        ctx.font = `500 24px ${FONT}`;
        ctx.fillStyle = SAO.muted;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(fitText(ctx, data.labels.now, COVER_W), COVER_X, 194);
        track(ctx, 0);
        ctx.fillStyle = 'rgba(99, 220, 255, 0.9)';
        ctx.fillRect(COVER_X, 208, 48, 2);

        const coverSize = 560;
        drawCover(COVER_X + (COVER_W - coverSize) / 2, 224, coverSize);

        if (!data.now) {
            ctx.font = `400 30px ${FONT}`;
            ctx.fillStyle = SAO.faint;
            ctx.textAlign = 'center';
            ctx.fillText(fitText(ctx, data.emptyTrack, COVER_W), COVER_X + COVER_W / 2, 858);
            ctx.textAlign = 'left';
            return;
        }

        ctx.font = `600 44px ${FONT}`;
        ctx.fillStyle = SAO.text;
        ctx.fillText(fitText(ctx, data.now.title, COVER_W), COVER_X, 848);
        ctx.font = `400 30px ${FONT}`;
        ctx.fillStyle = SAO.muted;
        ctx.fillText(fitText(ctx, data.now.artist, COVER_W), COVER_X, 894);
        if (data.now.album) {
            ctx.font = `400 26px ${FONT}`;
            ctx.fillStyle = SAO.faint;
            ctx.fillText(fitText(ctx, data.now.album, COVER_W), COVER_X, 932);
        }

        ctx.font = `500 28px ${FONT}`;
        ctx.fillStyle = SAO.text;
        ctx.fillText(data.now.elapsed, COVER_X, 994);
        ctx.textAlign = 'right';
        ctx.fillStyle = SAO.muted;
        ctx.fillText(data.now.duration, COVER_X + COVER_W, 994);
        ctx.textAlign = 'left';

        const barY = 1014;
        roundRect(ctx, COVER_X, barY, COVER_W, 7, 3.5);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
        ctx.fill();
        const fillW = Math.max(0, Math.min(1, data.now.progress)) * COVER_W;
        if (fillW > 2) {
            roundRect(ctx, COVER_X, barY, fillW, 7, 3.5);
            ctx.fillStyle = SAO.cyan;
            ctx.shadowColor = 'rgba(99, 220, 255, 0.9)';
            ctx.shadowBlur = 14;
            ctx.fill();
            ctx.shadowBlur = 0;
            ctx.beginPath();
            ctx.arc(COVER_X + fillW, barY + 3.5, 6, 0, Math.PI * 2);
            ctx.fillStyle = '#dff8ff';
            ctx.fill();
        }
    };

    const drawDivider = () => {
        ctx.strokeStyle = 'rgba(99, 220, 255, 0.14)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(DIVIDER_X, TREE_TOP - 12);
        ctx.lineTo(DIVIDER_X, FOOTER_SEP_Y - 24);
        ctx.stroke();
    };

    const drawSearchRow = (y: number) => {
        if (!data) return;
        const x = TREE_X + 18;
        const w = TREE_W - 18;
        roundRect(ctx, x, y + 3, w, SEARCH_ROW_H - 8, 8);
        ctx.fillStyle = 'rgba(99, 220, 255, 0.06)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(99, 220, 255, 0.28)';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.strokeStyle = 'rgba(160, 235, 255, 0.75)';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(x + 30, y + SEARCH_ROW_H / 2 - 3, 9, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(x + 37, y + SEARCH_ROW_H / 2 + 4);
        ctx.lineTo(x + 45, y + SEARCH_ROW_H / 2 + 12);
        ctx.stroke();

        ctx.font = `400 28px ${FONT}`;
        ctx.fillStyle = data.search.query ? SAO.text : SAO.faint;
        const text = data.search.query ? `「${data.search.query}」` : data.search.placeholder;
        ctx.fillText(fitText(ctx, text, w - 240), x + 58, y + SEARCH_ROW_H / 2);

        if (data.search.searching) {
            ctx.fillStyle = SAO.cyan;
            for (let i = 0; i < 3; i += 1) {
                const phase = (uniforms.uTime.value * 2.4 + i * 0.5) % 2;
                ctx.globalAlpha = phase < 1 ? 0.9 : 0.25;
                ctx.beginPath();
                ctx.arc(x + w - 54 + i * 18, y + SEARCH_ROW_H / 2, 4.5, 0, Math.PI * 2);
                ctx.fill();
            }
            ctx.globalAlpha = 1;
        }
        rowHits.push({key: 'search:focus', x, y, w, h: SEARCH_ROW_H});
    };

    const drawItemRow = (item: VinylOverlayItem, y: number) => {
        const hovered = hoverKey === item.key;
        const pressed = pressKey === item.key;
        if (hovered || pressed || item.active) {
            const x = TREE_X + 18;
            const w = TREE_W - 18;
            roundRect(ctx, x, y + 3, w, ITEM_H - 8, 8);
            ctx.fillStyle = pressed ? SAO.press : item.active ? 'rgba(99, 220, 255, 0.07)' : SAO.hover;
            ctx.fill();
        }
        /* 树形引导线：竖线 + 横向肘部 */
        ctx.strokeStyle = 'rgba(99, 220, 255, 0.22)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(TREE_X + 24, y - 4);
        ctx.lineTo(TREE_X + 24, y + ITEM_H / 2 - 10);
        ctx.lineTo(TREE_X + 40, y + ITEM_H / 2 - 10);
        ctx.stroke();

        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        ctx.font = `400 30px ${FONT}`;
        ctx.fillStyle = item.active ? SAO.cyan : hovered ? '#ffffff' : SAO.text;
        if (hovered) {
            ctx.shadowColor = 'rgba(140, 235, 255, 0.8)';
            ctx.shadowBlur = 12;
        }
        ctx.fillText(fitText(ctx, item.title, TREE_W - 330), TREE_X + 54, y + ITEM_H / 2 - 5);
        ctx.shadowBlur = 0;
        if (item.subtitle) {
            ctx.font = `400 22px ${FONT}`;
            ctx.fillStyle = item.active ? 'rgba(99, 220, 255, 0.66)' : SAO.faint;
            ctx.textAlign = 'right';
            ctx.fillText(fitText(ctx, item.subtitle, 320), TREE_RIGHT - 12, y + ITEM_H / 2 - 5);
            ctx.textAlign = 'left';
        }
        rowHits.push({key: item.key, x: TREE_X + 14, y, w: TREE_W + 10, h: ITEM_H});
    };

    const drawSectionNode = (section: VinylSystemSection, y: number): boolean => {
        if (!data) return false;
        const expanded = data.expanded === section.key;
        const hovered = hoverKey === `section:${section.key}`;
        const pressed = pressKey === `section:${section.key}`;
        if (hovered || pressed || expanded) {
            roundRect(ctx, TREE_X - 14, y + 3, TREE_W + 28, SECTION_H - 8, 10);
            ctx.fillStyle = pressed ? SAO.press : expanded ? 'rgba(99, 220, 255, 0.07)' : SAO.hover;
            ctx.fill();
        }

        /* 折叠箭头 */
        const cx = TREE_X + 10;
        const cy = y + SECTION_H / 2;
        ctx.fillStyle = expanded ? SAO.cyan : 'rgba(196, 226, 240, 0.55)';
        ctx.beginPath();
        if (expanded) {
            ctx.moveTo(cx - 8, cy - 4);
            ctx.lineTo(cx + 8, cy - 4);
            ctx.lineTo(cx, cy + 6);
        } else {
            ctx.moveTo(cx - 4, cy - 8);
            ctx.lineTo(cx - 4, cy + 8);
            ctx.lineTo(cx + 6, cy);
        }
        ctx.fill();

        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        ctx.font = `500 38px ${FONT}`;
        ctx.fillStyle = expanded ? SAO.cyan : hovered ? '#ffffff' : SAO.text;
        if (hovered) {
            ctx.shadowColor = 'rgba(140, 235, 255, 0.8)';
            ctx.shadowBlur = 14;
        }
        track(ctx, 1.5);
        ctx.fillText(fitText(ctx, section.label, TREE_W - 150), TREE_X + 36, cy);
        ctx.shadowBlur = 0;
        track(ctx, 0);

        ctx.font = `400 24px ${FONT}`;
        ctx.fillStyle = SAO.faint;
        ctx.textAlign = 'right';
        const count = section.items.length;
        if (count > 0) ctx.fillText(`${count}${section.more ? '+' : ''}`, TREE_RIGHT - 4, cy);
        ctx.textAlign = 'left';

        ctx.strokeStyle = 'rgba(99, 220, 255, 0.10)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(TREE_X + 34, y + SECTION_H - 6);
        ctx.lineTo(TREE_RIGHT, y + SECTION_H - 6);
        ctx.stroke();

        rowHits.push({key: `section:${section.key}`, x: TREE_X - 14, y, w: TREE_W + 28, h: SECTION_H});
        return expanded;
    };

    const drawTree = () => {
        if (!data) return;
        let y = TREE_TOP;
        for (const section of data.sections) {
            const expanded = drawSectionNode(section, y);
            y += SECTION_H;
            if (!expanded) continue;
            if (section.key === 'search') {
                drawSearchRow(y);
                y += SEARCH_ROW_H + 4;
            }
            if (section.items.length === 0) {
                ctx.font = `400 26px ${FONT}`;
                ctx.fillStyle = SAO.faint;
                ctx.textBaseline = 'middle';
                ctx.textAlign = 'left';
                ctx.fillText(fitText(ctx, section.empty, TREE_W - 80), TREE_X + 62, y + 24);
                y += 52;
            } else {
                for (const item of section.items) {
                    drawItemRow(item, y);
                    y += ITEM_H;
                }
            }
            if (section.more) {
                ctx.font = `400 22px ${FONT}`;
                ctx.fillStyle = 'rgba(196, 226, 240, 0.4)';
                ctx.textBaseline = 'middle';
                ctx.textAlign = 'left';
                ctx.fillText(section.more, TREE_X + 62, y + 12);
                y += MORE_H;
            }
        }
    };

    const drawButton = (
        x: number,
        y: number,
        w: number,
        h: number,
        key: string,
        glyph: 'prev' | 'play' | 'pause' | 'next' | 'exit',
        label: string,
        accent: boolean,
    ) => {
        const hovered = hoverKey === key;
        const pressed = pressKey === key;
        roundRect(ctx, x, y, w, h, 12);
        ctx.fillStyle = pressed
            ? SAO.press
            : accent
              ? 'rgba(99, 220, 255, 0.14)'
              : hovered
                ? SAO.hover
                : SAO.buttonBg;
        ctx.fill();
        ctx.strokeStyle = accent
            ? 'rgba(120, 230, 255, 0.85)'
            : hovered
              ? 'rgba(140, 230, 255, 0.55)'
              : 'rgba(99, 220, 255, 0.32)';
        ctx.lineWidth = 2;
        ctx.stroke();

        const color = accent ? '#dff8ff' : hovered ? '#ffffff' : SAO.text;
        drawGlyph(ctx, glyph, x + 48, y + h / 2, 34, color);
        ctx.font = `500 30px ${FONT}`;
        ctx.fillStyle = color;
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        ctx.fillText(fitText(ctx, label, w - 96), x + 82, y + h / 2);
        rowHits.push({key, x, y, w, h});
    };

    const drawFooter = () => {
        if (!data) return;
        ctx.strokeStyle = 'rgba(99, 220, 255, 0.2)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(PAD + 30, FOOTER_SEP_Y);
        ctx.lineTo(W - PAD - 30, FOOTER_SEP_Y);
        ctx.stroke();

        drawButton(640, BUTTON_Y, 200, BUTTON_H, 'prev', 'prev', data.labels.prev, false);
        drawButton(
            868,
            BUTTON_Y,
            280,
            BUTTON_H,
            'play',
            data.playing ? 'pause' : 'play',
            data.playing ? data.labels.pause : data.labels.play,
            true,
        );
        drawButton(1176, BUTTON_Y, 200, BUTTON_H, 'next', 'next', data.labels.next, false);
        drawButton(1750, BUTTON_Y, 248, BUTTON_H, 'exit', 'exit', data.labels.exit, false);
    };

    const drawWindow = () => {
        ctx.clearRect(0, 0, W, H);
        rowHits = [];
        if (!data) return;
        drawGlassPanel();
        drawTitleBar();
        drawNowColumn();
        drawDivider();
        drawTree();
        drawFooter();
        windowTexture.needsUpdate = true;
    };

    /* ---------- 绘制：左下角触发键 ---------- */

    const drawTrigger = () => {
        tctx.clearRect(0, 0, 256, 256);
        const cx = 128;
        const cy = 118;
        const r = 82;
        const hovered = hoverKey === '__trigger__';
        const active = openTarget;

        tctx.save();
        tctx.shadowColor = active ? 'rgba(99, 220, 255, 0.95)' : 'rgba(225, 242, 255, 0.85)';
        tctx.shadowBlur = hovered || active ? 44 : 26;
        tctx.beginPath();
        tctx.arc(cx, cy, r, 0, Math.PI * 2);
        tctx.fillStyle = active ? 'rgba(10, 30, 44, 0.92)' : 'rgba(10, 16, 22, 0.88)';
        tctx.fill();
        tctx.lineWidth = 5;
        tctx.strokeStyle = active ? 'rgba(120, 230, 255, 0.95)' : 'rgba(255, 255, 255, 0.92)';
        tctx.stroke();
        tctx.restore();

        tctx.beginPath();
        tctx.arc(cx, cy, r - 10, 0, Math.PI * 2);
        tctx.strokeStyle = active ? 'rgba(99, 220, 255, 0.5)' : 'rgba(255, 255, 255, 0.25)';
        tctx.lineWidth = 2;
        tctx.stroke();

        /* 唱片图形：双圈纹路 + 中心孔 + 一小截唱针 */
        const ink = active ? 'rgba(160, 238, 255, 1)' : 'rgba(255, 255, 255, 0.95)';
        tctx.strokeStyle = ink;
        tctx.fillStyle = ink;
        tctx.lineCap = 'round';
        tctx.lineWidth = 4;
        tctx.beginPath();
        tctx.arc(cx, cy, 42, 0, Math.PI * 2);
        tctx.stroke();
        tctx.globalAlpha = 0.5;
        tctx.lineWidth = 2.5;
        for (const radius of [31, 20]) {
            tctx.beginPath();
            tctx.arc(cx, cy, radius, 0, Math.PI * 2);
            tctx.stroke();
        }
        tctx.globalAlpha = 1;
        tctx.beginPath();
        tctx.arc(cx, cy, 7, 0, Math.PI * 2);
        tctx.fill();
        tctx.lineWidth = 5;
        tctx.beginPath();
        tctx.moveTo(cx + 44, cy - 44);
        tctx.lineTo(cx + 16, cy - 16);
        tctx.stroke();

        if (hovered) {
            tctx.beginPath();
            tctx.arc(cx, cy, r + 9, 0, Math.PI * 2);
            tctx.strokeStyle = active ? 'rgba(99, 220, 255, 0.35)' : 'rgba(255, 255, 255, 0.30)';
            tctx.lineWidth = 2;
            tctx.stroke();
        }
        triggerTexture.needsUpdate = true;
    };

    /* ---------- 每帧：进度 / 摆位 / 着色器 ---------- */

    const forward = new THREE.Vector3();
    const right = new THREE.Vector3();
    const up = new THREE.Vector3();
    const worldUp = new THREE.Vector3(0, 1, 0);

    const placeBillboard = (
        mesh: THREE.Mesh,
        camera: THREE.PerspectiveCamera,
        fx: number,
        fy: number,
        distance: number,
        scale: number,
        halfW: number,
        halfH: number,
        viewShiftX: number,
        viewShiftY: number,
    ) => {
        mesh.position
            .copy(camera.position)
            .addScaledVector(forward, distance)
            .addScaledVector(right, (fx - 0.5) * 2 * halfW + viewShiftX)
            .addScaledVector(up, (0.5 - fy) * 2 * halfH + viewShiftY);
        mesh.quaternion.copy(camera.quaternion);
        mesh.scale.setScalar(scale);
    };

    const menu: SystemMenu = {
        group,
        trigger: triggerMesh,
        window: windowMesh,

        setData(next) {
            const key = next ? JSON.stringify(next) : '';
            if (key === lastDataKey) return;
            lastDataKey = key;
            data = next;
            if (!next) {
                openTarget = false;
                progress = 0;
                windowMesh.visible = false;
                uniforms.uOpacity.value = 0;
            }
            dirty = true;
        },

        setOpen(open) {
            const next = !!open && !!data;
            if (next === openTarget) return;
            openTarget = next;
            glitch = next ? 1 : 0.55;
            hoverKey = null;
            dirty = true;
        },

        isOpen() {
            return openTarget;
        },

        needsPost() {
            return openTarget || progress > 0.004 || glitch > 0.02;
        },

        hover(hit) {
            const key = !hit ? null : hit.type === 'trigger' ? '__trigger__' : hit.key;
            if (key === hoverKey) return;
            hoverKey = key;
            dirty = true;
        },

        press(hit) {
            if (!hit || hit.type === 'trigger') return;
            pressKey = hit.key;
            dirty = true;
            if (pressTimer !== null) window.clearTimeout(pressTimer);
            pressTimer = window.setTimeout(() => {
                pressKey = null;
                dirty = true;
            }, 150);
        },

        update(camera, delta) {
            uniforms.uTime.value += delta;

            /* 开关进度：打开略快；压暗由 overlay 负责 */
            /* 收回略慢于展开：反向动画也要能看见故障闪烁，否则像直接消失 */
            const step = delta * (openTarget ? 5.4 : 4.4);
            progress = openTarget ? Math.min(1, progress + step) : Math.max(0, progress - step);
            const eased = progress * progress * (3 - 2 * progress);
            glitch = Math.max(0, glitch - delta * 3.2);
            uniforms.uOpacity.value = eased;
            uniforms.uGlitch.value = Math.max(
                glitch * 0.85,
                openTarget && progress < 0.85 ? (1 - progress) * 0.22 : 0,
            );
            windowMesh.visible = progress > 0.004;

            camera.getWorldDirection(forward);
            right.crossVectors(forward, worldUp).normalize();
            up.crossVectors(right, forward).normalize();
            const aspect = Math.max(0.6, camera.aspect);
            const distance = 6;
            const halfH = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * distance;
            const halfW = halfH * aspect;
            const view = camera.view;
            const viewShiftX = view ? (view.offsetX / view.fullWidth) * 2 * halfW : 0;
            const viewShiftY = view ? -(view.offsetY / view.fullHeight) * 2 * halfH : 0;

            /* 窗口按屏幕比例摆位：略偏左，避开唱机主体，又能压住海报一角 */
            const windowScale = THREE.MathUtils.clamp(halfW / 2.7, 0.8, 1.18) * (0.9 + 0.1 * eased);
            placeBillboard(windowMesh, camera, 0.42, 0.5, distance, windowScale, halfW, halfH, viewShiftX, viewShiftY);

            /* 触发键：左下角常驻 */
            const hoverTarget = hoverKey === '__trigger__' ? 1.06 : 1;
            triggerHoverScale += (hoverTarget - triggerHoverScale) * (1 - Math.exp(-delta * 10));
            placeBillboard(triggerMesh, camera, 0.095, 0.875, 5.6, triggerHoverScale, halfW, halfH, viewShiftX, viewShiftY);

            if (dirty) {
                dirty = false;
                drawWindow();
                drawTrigger();
            }
        },

        hit(intersection) {
            if (!intersection) return null;
            const kind = intersection.object.userData.system as 'trigger' | 'window' | undefined;
            if (kind === 'trigger') return {type: 'trigger'};
            if (kind !== 'window') return null;
            /* 窗口收起 / 收起的半程内不可命中（raycast 不看 visible） */
            if (!openTarget || progress < 0.55) return null;
            const uv = intersection.uv;
            if (!uv) return null;
            const x = uv.x * W;
            const y = (1 - uv.y) * H;
            const row = rowHits.find(
                (item) => x >= item.x && x < item.x + item.w && y >= item.y && y < item.y + item.h,
            );
            return row ? {type: 'window', key: row.key} : null;
        },

        dispose() {
            if (pressTimer !== null) window.clearTimeout(pressTimer);
            windowTexture.dispose();
            triggerTexture.dispose();
            windowMesh.geometry.dispose();
            triggerMesh.geometry.dispose();
            windowMaterial.dispose();
            triggerMaterial.dispose();
        },
    };

    return menu;
}
