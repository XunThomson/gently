import {useEffect, useId, useRef} from 'react';
import {useTranslation} from 'react-i18next';
import * as THREE from 'three';
import {Reflector} from 'three/examples/jsm/objects/Reflector.js';
import {RectAreaLightUniformsLib} from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js';
import {EffectComposer} from 'three/examples/jsm/postprocessing/EffectComposer.js';
import {OutputPass} from 'three/examples/jsm/postprocessing/OutputPass.js';
import {RenderPass} from 'three/examples/jsm/postprocessing/RenderPass.js';
import {UnrealBloomPass} from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import {createOverlay, type VinylOverlay, type VinylOverlayAction, type VinylOverlayData, type VinylSystemData} from './overlay';
import {createSystemMenu, type SystemMenu} from './systemMenu';
import styles from './VinylStage.module.css';

/**
 * 黑胶舞台（R87 视觉稿 → R146 抽成共享组件）。
 *
 * 两个使用方：
 * - 「发现」页的 3D 演示卡：带标题 / 提示文案，并用当前曲目封面做背板；
 * - **沉浸页**：独占一块舞台，**不要任何图片背景**（用户明确删掉背板），
 *   左侧歌词、右侧唱盘 + 唱片盒，唱片盒正面与唱片中心标签都换成当前曲目封面。
 *
 * 目标不是做一台可操作的唱机，而是复现参考照片的空间关系：
 * 暖色暗房里，黑胶在下方前景、专辑封面在后景直立，唱臂从右后方压到唱片上。
 *
 * 几何与默认贴图在运行时程序化生成（Canvas 2D）；有真实封面时把封面贴到
 * 「封套正面」与「唱片中心标签」上（标签仍是圆形裁切 + 中心孔），
 * 远端封面若因 CORS 加载失败则**保留程序化封面**，不让舞台变空白。
 *
 * 场景用 raw three.js（没有 R3F），生命周期严格跟随组件挂载：
 * ResizeObserver 适配容器、DPR 上限 2、卸载时释放 geometry/material/texture/renderer。
 *
 * 交互刻意做得很轻：
 * - 拖拽 = 在很小的角度范围内环绕（不会把唱机转到背面）；
 * - 指针位置 = 极轻微的视差；
 * - **不注册 wheel 监听**，滚轮滚动照常交给页面。
 *
 * 动效尊重 `prefers-reduced-motion`：开启后唱片不再自转。
 */

export interface VinylStageProps {
    className?: string;
    /** 舞台背板（发现页用当前曲目封面做模糊背景；沉浸页**必须**关掉） */
    backgroundUrl?: string;
    /** 封面：唱片盒正面 + 唱片中心标签；缺省用程序化封面 */
    coverUrl?: string;
    /** 唱片是否自转（跟随播放态） */
    playing?: boolean;
    /** 用户是否自定义过全局背景（图片/视频/网页）：透出全局背景而不是暗房底色 */
    customBackground?: boolean;
    /** 是否显示演示文案（标题 / 提示 / 拖拽标记）；沉浸页关掉 */
    chrome?: boolean;
    /** 是否渲染图片背板；沉浸页关掉（「图片背景」是错误示范） */
    backdrop?: boolean;
    /**
     * 取景构图。
     *
     * - `center`：发现页卡片（主体居中）；
     * - `right`：沉浸页整屏（把主体推到画面右侧，左边留给歌词叠层）。
     *
     * 用相机的 `setViewOffset` 平移取景窗口，而不是移动模型：主体的灯光、反射、
     * 阴影关系保持不变，只是「镜头往左看了一点」。
     */
    composition?: 'center' | 'right';
    /**
     * 舞台状态：`ready` = WebGL 场景可用；`unavailable` = 初始化失败（调用方显示 HTML 兜底）。
     */
    onStageState?: (state: 'ready' | 'unavailable') => void;
    /** 点唱机启动键 / 两个旋钮：播放暂停、上一首、下一首 */
    onTogglePlay?: () => void;
    onPrev?: () => void;
    onNext?: () => void;
    /**
     * 3D 覆盖层数据：歌词 + SAO 系统窗口内容。**外部只传数据**，
     * 渲染（画布贴图 + Billboard 平面）全部在场景里完成。
     */
    overlay?: VinylOverlayData | null;
    /** 系统窗口命中：分类行 / 歌曲 / 播放控制 / 退出 */
    onOverlayAction?: (action: VinylOverlayAction) => void;
    /** SAO 系统窗口是否展开（受控）：触发键与窗口都在 3D 里 */
    systemOpen?: boolean;
    /** 点左下角触发键（外部切换 systemOpen） */
    onSystemToggle?: () => void;
    /** 点窗口右上角 X（或 Esc，由调用方处理） */
    onSystemClose?: () => void;
}

/** 3D 材质的颜色允许用十六进制（CSS 仍然只消费主题 token）。 */
const COLOR = {
    plinth: 0x0b0a09,
    plinthTop: 0x151311,
    metal: 0xb8ad9c,
    darkMetal: 0x2a2724,
    vinyl: 0x08080a,
    vinylEdge: 0x2b2a29,
    wall: 0x1a100c,
    tableTint: 0x5a3e2e,
    keyLight: 0xffb374,
    rimLight: 0xff6a36,
    edgeLight: 0x6d7cff,
    glow: 0xff8a4a,
    dust: 0xffc58a,
} as const;

/** 封面版式：更窄的竖向色条（上→下渐变），只表达暖色印刷品，不使用任何现成封面。 */
const COVER_BLOCKS = [
    {x: 0.0, w: 0.06, top: '#2a1412', bottom: '#170b09'},
    {x: 0.06, w: 0.07, top: '#c95b31', bottom: '#7a2a1b'},
    {x: 0.13, w: 0.055, top: '#f0d7ae', bottom: '#cfa169'},
    {x: 0.185, w: 0.08, top: '#8e2f1f', bottom: '#571a13'},
    {x: 0.265, w: 0.06, top: '#e2a144', bottom: '#b46b25'},
    {x: 0.325, w: 0.075, top: '#d06a3b', bottom: '#8f3522'},
    {x: 0.4, w: 0.055, top: '#2a1512', bottom: '#140a09'},
    {x: 0.455, w: 0.075, top: '#b84a2a', bottom: '#6a2117'},
    {x: 0.53, w: 0.06, top: '#f0d7ae', bottom: '#d1a36b'},
    {x: 0.59, w: 0.07, top: '#8e2f1f', bottom: '#4f170f'},
    {x: 0.66, w: 0.06, top: '#e2a144', bottom: '#b46b25'},
    {x: 0.72, w: 0.08, top: '#c95b31', bottom: '#7a2a1b'},
    {x: 0.8, w: 0.055, top: '#2a1512', bottom: '#160b09'},
    {x: 0.855, w: 0.07, top: '#d06a3b', bottom: '#8f3522'},
    {x: 0.925, w: 0.075, top: '#f0d7ae', bottom: '#b88452'},
] as const;

const FONT_STACK = '"Helvetica Neue", "Segoe UI", Arial, sans-serif';

function seededRandom(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (state * 1664525 + 1013904223) >>> 0;
        return state / 0xffffffff;
    };
}

function createCanvas(width: number, height: number): {
    canvas: HTMLCanvasElement;
    ctx: CanvasRenderingContext2D;
} {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas context unavailable');
    return {canvas, ctx};
}

function textureFromCanvas(
    renderer: THREE.WebGLRenderer,
    canvas: HTMLCanvasElement,
    options: {srgb?: boolean; repeat?: [number, number]} = {},
): THREE.CanvasTexture {
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = options.srgb === false ? THREE.NoColorSpace : THREE.SRGBColorSpace;
    texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    if (options.repeat) {
        texture.wrapS = THREE.RepeatWrapping;
        texture.wrapT = THREE.RepeatWrapping;
        texture.repeat.set(options.repeat[0], options.repeat[1]);
    }
    texture.needsUpdate = true;
    return texture;
}

/** 程序化专辑封面：窄竖条拼块 + 压到底部的大字排版 + 纸张颗粒。 */
function makeCoverTexture(renderer: THREE.WebGLRenderer): THREE.CanvasTexture {
    const size = 1024;
    const {canvas, ctx} = createCanvas(size, size);

    ctx.fillStyle = '#1a0d0a';
    ctx.fillRect(0, 0, size, size);

    for (let index = 0; index < COVER_BLOCKS.length; index += 1) {
        const block = COVER_BLOCKS[index];
        const x = block.x * size;
        const width = block.w * size + 1;
        const gradient = ctx.createLinearGradient(0, 0, 0, size);
        gradient.addColorStop(0, block.top);
        gradient.addColorStop(1, block.bottom);
        ctx.fillStyle = gradient;
        ctx.fillRect(x, 0, width, size);

        /* 几刀横切：像拼贴印刷，而不是整齐的纯色柱 */
        if (index % 4 === 0) {
            ctx.fillStyle = 'rgba(244, 229, 201, 0.16)';
            ctx.fillRect(x, size * 0.16, width, size * 0.2);
        }
        if (index % 5 === 2) {
            ctx.fillStyle = 'rgba(18, 9, 7, 0.18)';
            ctx.fillRect(x, size * 0.42, width, size * 0.13);
        }
    }

    /* 顶部一条米色刊头，像真实封套上的印厂信息 */
    ctx.fillStyle = 'rgba(240, 223, 195, 0.9)';
    ctx.fillRect(0, 0, size, 26);

    /* 大圆环：只做图形节奏，不抢唱片的圆形主体 */
    ctx.strokeStyle = 'rgba(244, 229, 201, 0.55)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(size * 0.83, size * 0.27, size * 0.115, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(244, 229, 201, 0.9)';
    ctx.beginPath();
    ctx.arc(size * 0.83, size * 0.27, size * 0.014, 0, Math.PI * 2);
    ctx.fill();

    /* 底部压暗：让大字贴着底边仍然可读，同时保留竖条的方向感 */
    const bottomShade = ctx.createLinearGradient(0, size * 0.5, 0, size);
    bottomShade.addColorStop(0, 'rgba(17, 9, 7, 0)');
    bottomShade.addColorStop(0.42, 'rgba(17, 9, 7, 0.52)');
    bottomShade.addColorStop(1, 'rgba(17, 9, 7, 0.94)');
    ctx.fillStyle = bottomShade;
    ctx.fillRect(0, size * 0.5, size, size * 0.5);

    ctx.fillStyle = 'rgba(244, 229, 201, 0.55)';
    ctx.fillRect(68, 622, 888, 3);

    /* 大字排版：先量宽度再定字号，保证不溢出封套 */
    let titleSize = 214;
    for (;;) {
        ctx.font = `800 ${titleSize}px ${FONT_STACK}`;
        if (ctx.measureText('SLOW').width <= 866 || titleSize <= 120) break;
        titleSize -= 4;
    }
    ctx.font = `800 ${titleSize}px ${FONT_STACK}`;

    /* 套色偏移：先印橙色，再压米色，像旧唱片的轻微错版 */
    ctx.fillStyle = 'rgba(201, 91, 49, 0.66)';
    ctx.fillText('SLOW', 78, 838);
    ctx.fillText('SPIN', 78, 1006);
    ctx.fillStyle = '#f4e5c9';
    ctx.fillText('SLOW', 70, 830);
    ctx.fillText('SPIN', 70, 998);

    /* 顶部编辑型小字 */
    ctx.font = `600 23px ${FONT_STACK}`;
    ctx.fillStyle = '#2a1412';
    ctx.fillText('GENTLY RECORDS', 66, 82);
    ctx.textAlign = 'right';
    ctx.fillText('SIDE A · 001', 958, 82);
    ctx.textAlign = 'left';

    ctx.font = `500 17px ${FONT_STACK}`;
    ctx.fillStyle = 'rgba(244, 229, 201, 0.68)';
    ctx.fillText('ANALOG STUDY', 66, 116);

    /* 左侧竖排的小字：竖条之间的一条“侧脊” */
    ctx.save();
    ctx.translate(24, 986);
    ctx.rotate(-Math.PI / 2);
    ctx.font = `500 17px ${FONT_STACK}`;
    ctx.fillStyle = 'rgba(244, 229, 201, 0.6)';
    ctx.fillText('33⅓ RPM · STEREO', 0, 0);
    ctx.restore();

    /* 纸张颗粒 */
    const random = seededRandom(7);
    for (let i = 0; i < 16000; i += 1) {
        ctx.globalAlpha = 0.018 + random() * 0.05;
        ctx.fillStyle = random() > 0.5 ? '#ffffff' : '#000000';
        ctx.fillRect(random() * size, random() * size, 1.2, 1.2);
    }
    ctx.globalAlpha = 1;

    return textureFromCanvas(renderer, canvas);
}

/** 唱片中心标签 */
function makeLabelTexture(renderer: THREE.WebGLRenderer): THREE.CanvasTexture {
    const size = 512;
    const {canvas, ctx} = createCanvas(size, size);

    ctx.fillStyle = '#b84a2a';
    ctx.fillRect(0, 0, size, size);

    ctx.strokeStyle = 'rgba(244, 229, 201, 0.65)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size * 0.45, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#f4e5c9';
    ctx.textAlign = 'center';
    ctx.font = `700 46px ${FONT_STACK}`;
    ctx.fillText('SLOW SPIN', size / 2, 164);
    ctx.font = `600 22px ${FONT_STACK}`;
    ctx.fillText('SIDE A', size / 2, 218);
    ctx.font = `500 18px ${FONT_STACK}`;
    ctx.fillText('33⅓ RPM', size / 2, 352);
    ctx.fillText('GENTLY', size / 2, 390);

    /* 中心孔（中轴会从中间穿过） */
    ctx.fillStyle = '#0a0808';
    ctx.beginPath();
    ctx.arc(size / 2, size / 2 + 8, 24, 0, Math.PI * 2);
    ctx.fill();

    ctx.textAlign = 'left';
    return textureFromCanvas(renderer, canvas);
}

/**
 * 把封面合成为唱片中心标签：圆形 + 边缘压暗 + 中心孔。
 *
 * 不直接用封面的原因是「中心孔」：中轴从唱片中心穿过，标签上必须看得见那个孔，
 * 否则唱片看起来像一块贴了贴纸的圆盘。边缘压暗顺便模拟标签纸的轻微凹陷。
 */
function makeLabelFromImage(image: CanvasImageSource): THREE.CanvasTexture {
    const size = 512;
    const {canvas, ctx} = createCanvas(size, size);

    ctx.fillStyle = '#0a0808';
    ctx.fillRect(0, 0, size, size);
    /* 封面按「居中裁成正方形」画进标签，避免非正方形封面被拉扁 */
    ctx.drawImage(image, 0, 0, size, size);

    /* 边缘压暗：让圆形边界与黑胶盘面自然衔接 */
    const shade = ctx.createRadialGradient(
        size / 2, size / 2, size * 0.18,
        size / 2, size / 2, size * 0.5,
    );
    shade.addColorStop(0, 'rgba(10, 8, 8, 0)');
    shade.addColorStop(0.78, 'rgba(10, 8, 8, 0.14)');
    shade.addColorStop(1, 'rgba(10, 8, 8, 0.72)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, size, size);

    /* 细描边：标签纸的压边 */
    ctx.strokeStyle = 'rgba(244, 229, 201, 0.28)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size * 0.47, 0, Math.PI * 2);
    ctx.stroke();

    /* 中心孔（中轴会从中间穿过） */
    ctx.fillStyle = '#0a0808';
    ctx.beginPath();
    ctx.arc(size / 2, size / 2 + 6, 26, 0, Math.PI * 2);
    ctx.fill();

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.needsUpdate = true;
    return texture;
}

/** 黑胶盘面：细密同心纹 + 极淡的径向不均（真实高光交给法线与环境反射）。 */
function makeGrooveTexture(renderer: THREE.WebGLRenderer): THREE.CanvasTexture {
    const size = 1024;
    const {canvas, ctx} = createCanvas(size, size);
    const center = size / 2;

    ctx.fillStyle = '#09090b';
    ctx.fillRect(0, 0, size, size);

    for (let radius = 150, index = 0; radius < 500; radius += 2.2, index += 1) {
        ctx.beginPath();
        ctx.arc(center, center, radius, 0, Math.PI * 2);
        ctx.strokeStyle =
            index % 11 === 0
                ? 'rgba(255, 235, 210, 0.1)'
                : index % 4 === 0
                  ? 'rgba(255, 255, 255, 0.04)'
                  : 'rgba(0, 0, 0, 0.3)';
        ctx.lineWidth = index % 7 === 0 ? 1.6 : 1;
        ctx.stroke();
    }

    /* 径向的细碎色差：压片时沟槽深浅的轻微不均 */
    const random = seededRandom(21);
    for (let i = 0; i < 54; i += 1) {
        const angle = random() * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(center + Math.cos(angle) * 160, center + Math.sin(angle) * 160);
        ctx.lineTo(center + Math.cos(angle) * 495, center + Math.sin(angle) * 495);
        ctx.strokeStyle = `rgba(255, 208, 160, ${0.008 + random() * 0.016})`;
        ctx.lineWidth = 1 + random() * 3;
        ctx.stroke();
    }

    return textureFromCanvas(renderer, canvas);
}

/**
 * 黑胶沟槽法线（切线空间）。
 *
 * 真实黑胶的高光不是一块平滑亮斑，而是被同心沟槽切开的细密环纹；
 * 沟槽旋转对称，所以唱片转动时高光**不跟着转**——发光的是灯，不是盘面。
 * 只写切线空间法线，颜色仍由 `map` 决定。
 */
function makeVinylNormalTexture(renderer: THREE.WebGLRenderer): THREE.CanvasTexture {
    const size = 1024;
    const {canvas, ctx} = createCanvas(size, size);
    const image = ctx.createImageData(size, size);
    const data = image.data;
    const center = size / 2;
    const maxRadius = size / 2;

    /* 曲目之间的空白沟：更宽、几乎无纹的环，反光时会出现分轨 */
    const gaps: number[] = [];
    for (let i = 0; i < 7; i += 1) gaps.push((0.32 + i * 0.095) * maxRadius);

    const radiusStart = 0.29 * maxRadius;
    const radiusEnd = 0.985 * maxRadius;
    const waveLength = 4.6;

    for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
            const dx = x + 0.5 - center;
            const dy = y + 0.5 - center;
            const radius = Math.hypot(dx, dy);
            let nx = 0;
            let ny = 0;
            let nz = 1;
            if (radius > radiusStart && radius < radiusEnd) {
                let inGap = false;
                for (const gap of gaps) {
                    if (Math.abs(radius - gap) < 4) {
                        inGap = true;
                        break;
                    }
                }
                if (!inGap) {
                    const theta = Math.atan2(dy, dx);
                    const wobble =
                        Math.sin(theta * 23 + radius * 0.06) * 0.3 +
                        Math.sin(theta * 7 - radius * 0.02) * 0.22;
                    const slope =
                        Math.cos(radius * (Math.PI * 2 / waveLength) + wobble) * 0.42;
                    const radial = slope * (0.72 + 0.28 * Math.sin(theta * 41 + radius * 0.015));
                    nx = -radial * (dx / radius);
                    ny = -radial * (dy / radius);
                    const length = Math.hypot(nx, ny, 1);
                    nx /= length;
                    ny /= length;
                    nz = 1 / length;
                }
            }
            const offset = (y * size + x) * 4;
            data[offset] = (nx * 0.5 + 0.5) * 255;
            data[offset + 1] = (ny * 0.5 + 0.5) * 255;
            data[offset + 2] = (nz * 0.5 + 0.5) * 255;
            data[offset + 3] = 255;
        }
    }
    ctx.putImageData(image, 0, 0);
    return textureFromCanvas(renderer, canvas, {srgb: false});
}

/**
 * 金属拉丝法线：`radial` = 车床同心纹（转盘顶面 / 旋钮），
 * `linear` = 直线拉丝（顶板）。幅度很小，只改变高光的形状，不改颜色。
 */
function makeBrushedNormalTexture(
    renderer: THREE.WebGLRenderer,
    mode: 'radial' | 'linear',
): THREE.CanvasTexture {
    const size = 512;
    const {canvas, ctx} = createCanvas(size, size);
    const image = ctx.createImageData(size, size);
    const data = image.data;
    const center = size / 2;

    for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
            let nx = 0;
            let ny = 0;
            if (mode === 'radial') {
                const dx = x + 0.5 - center;
                const dy = y + 0.5 - center;
                const radius = Math.hypot(dx, dy) || 1;
                const theta = Math.atan2(dy, dx);
                /* 极细的同心车纹 + 角度上的轻微抖动，模拟车床进刀 */
                const slope =
                    Math.cos(radius * (Math.PI * 2 / 3.6) + Math.sin(theta * 29) * 0.5) * 0.16;
                nx = -slope * (dx / radius);
                ny = -slope * (dy / radius);
            } else {
                /* 直线拉丝：细纹沿 x 方向，斜率在 y 方向 */
                const slope =
                    Math.cos(y * (Math.PI * 2 / 3.2) + Math.sin(x * 0.035) * 0.6) * 0.14;
                ny = -slope;
            }
            const length = Math.hypot(nx, ny, 1);
            const offset = (y * size + x) * 4;
            data[offset] = ((nx / length) * 0.5 + 0.5) * 255;
            data[offset + 1] = ((ny / length) * 0.5 + 0.5) * 255;
            data[offset + 2] = (0.5 + 0.5 / length) * 255;
            data[offset + 3] = 255;
        }
    }
    ctx.putImageData(image, 0, 0);
    return textureFromCanvas(renderer, canvas, {srgb: false});
}

/** 转盘边缘：细密滚花 + 一圈频闪点（黑胶唱机的标志性细节）。 */
function makeKnurlTexture(renderer: THREE.WebGLRenderer): THREE.CanvasTexture {
    const width = 2048;
    const height = 128;
    const {canvas, ctx} = createCanvas(width, height);
    const random = seededRandom(99);

    /* 铝制转盘的金属底色：上亮下暗，像车出来的倒角 */
    const base = ctx.createLinearGradient(0, 0, 0, height);
    base.addColorStop(0, '#96958f');
    base.addColorStop(0.34, '#5f5e5a');
    base.addColorStop(0.72, '#3c3b38');
    base.addColorStop(1, '#242322');
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, width, height);

    /* 竖向滚花：一圈细密的加工纹 */
    for (let i = 0; i < 720; i += 1) {
        const x = (i / 720) * width;
        const alpha = i % 18 === 0 ? 0.24 + random() * 0.12 : 0.05 + random() * 0.18;
        ctx.fillStyle =
            i % 18 === 0
                ? `rgba(255, 246, 230, ${alpha})`
                : `rgba(0, 0, 0, ${alpha * 0.75})`;
        ctx.fillRect(x, 0, i % 18 === 0 ? 2 : 1, height);
    }

    /* 一圈频闪点：转起来时能看出转速，照片里也总是最亮的一排（要小而克制，
       画大了会像电影胶片的齿孔） */
    const dots = 72;
    for (let i = 0; i < dots; i += 1) {
        const x = ((i + 0.5) / dots) * width;
        const y = height * 0.5;
        const dot = ctx.createRadialGradient(x, y, 0, x, y, 5);
        dot.addColorStop(0, 'rgba(255, 250, 236, 0.85)');
        dot.addColorStop(0.55, 'rgba(255, 244, 222, 0.34)');
        dot.addColorStop(1, 'rgba(255, 244, 222, 0)');
        ctx.fillStyle = dot;
        ctx.beginPath();
        ctx.arc(x, y, 5, 0, Math.PI * 2);
        ctx.fill();
    }

    /* 上下压边：让滚花带与转盘本体之间有一道暗缝 */
    const edge = ctx.createLinearGradient(0, 0, 0, height);
    edge.addColorStop(0, 'rgba(0, 0, 0, 0.55)');
    edge.addColorStop(0.12, 'rgba(0, 0, 0, 0)');
    edge.addColorStop(0.88, 'rgba(0, 0, 0, 0)');
    edge.addColorStop(1, 'rgba(0, 0, 0, 0.6)');
    ctx.fillStyle = edge;
    ctx.fillRect(0, 0, width, height);

    return textureFromCanvas(renderer, canvas);
}

/** 桌面木纹（叠在半透明反射上，避免整张桌子像一块镜子）。 */
function makeWoodTexture(renderer: THREE.WebGLRenderer): THREE.CanvasTexture {
    const width = 1024;
    const height = 512;
    const {canvas, ctx} = createCanvas(width, height);
    const random = seededRandom(33);

    const base = ctx.createLinearGradient(0, 0, 0, height);
    base.addColorStop(0, '#38241a');
    base.addColorStop(0.5, '#2a1911');
    base.addColorStop(1, '#190f0a');
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, width, height);

    for (let i = 0; i < 170; i += 1) {
        const baseY = (i / 170) * height + (random() - 0.5) * 10;
        ctx.beginPath();
        for (let x = 0; x <= width; x += 16) {
            const y = baseY + Math.sin(x * 0.007 + i * 1.7) * 3 + Math.sin(x * 0.021 + i) * 1.2;
            if (x === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
        }
        ctx.strokeStyle =
            i % 9 === 0 ? 'rgba(146, 96, 59, 0.17)' : 'rgba(10, 5, 3, 0.24)';
        ctx.lineWidth = i % 13 === 0 ? 2.4 : 1;
        ctx.stroke();
    }

    for (let i = 0; i < 4; i += 1) {
        const x = random() * width;
        const y = random() * height;
        const radius = 18 + random() * 42;
        const knot = ctx.createRadialGradient(x, y, 0, x, y, radius);
        knot.addColorStop(0, 'rgba(8, 4, 2, 0.5)');
        knot.addColorStop(0.55, 'rgba(30, 16, 9, 0.25)');
        knot.addColorStop(1, 'rgba(30, 16, 9, 0)');
        ctx.fillStyle = knot;
        ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    }

    return textureFromCanvas(renderer, canvas, {repeat: [3, 2]});
}

/**
 * 底座木纹：深胡桃木（近黑），长直纹 + 少量山纹。
 *
 * 纯黑大平面是「塑料感」最强的来源；真实的黑胶唱机底座要么是黑色钢琴漆，
 * 要么是深色木皮 + 清漆。这里用后者：木纹只做很低的对比度（`repeat` 按世界
 * 坐标缩放，ExtrudeGeometry 的 UV 就是形状坐标），亮面交给材质的 clearcoat。
 */
function makePlinthTexture(renderer: THREE.WebGLRenderer): THREE.CanvasTexture {
    const width = 1024;
    const height = 512;
    const {canvas, ctx} = createCanvas(width, height);
    const random = seededRandom(71);

    const base = ctx.createLinearGradient(0, 0, 0, height);
    base.addColorStop(0, '#1c110a');
    base.addColorStop(0.5, '#140c07');
    base.addColorStop(1, '#0c0604');
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, width, height);

    /* 长直纹：疏密不均的横向走线，越靠边越细 */
    for (let i = 0; i < 240; i += 1) {
        const y = random() * height;
        const light = random() > 0.74;
        ctx.strokeStyle = light
            ? `rgba(96, 58, 34, ${0.03 + random() * 0.08})`
            : `rgba(0, 0, 0, ${0.05 + random() * 0.12})`;
        ctx.lineWidth = 0.6 + random() * 1.6;
        ctx.beginPath();
        for (let x = 0; x <= width; x += 24) {
            const wave = Math.sin(x * 0.006 + i * 2.3) * 2.2 + Math.sin(x * 0.017 + i) * 1;
            if (x === 0) ctx.moveTo(x, y + wave);
            else ctx.lineTo(x, y + wave);
        }
        ctx.stroke();
    }

    /* 两条宽的浅色山纹：让木皮不是均匀的条纹布 */
    for (const [centerY, thickness] of [[height * 0.32, 34], [height * 0.74, 22]] as const) {
        const band = ctx.createLinearGradient(0, centerY - thickness, 0, centerY + thickness);
        band.addColorStop(0, 'rgba(88, 52, 30, 0)');
        band.addColorStop(0.5, 'rgba(88, 52, 30, 0.16)');
        band.addColorStop(1, 'rgba(88, 52, 30, 0)');
        ctx.fillStyle = band;
        ctx.fillRect(0, centerY - thickness, width, thickness * 2);
    }

    return textureFromCanvas(renderer, canvas, {repeat: [0.25, 0.25]});
}

/** 接触阴影 / 环境遮蔽用的软椭圆。 */
function makeContactTexture(renderer: THREE.WebGLRenderer): THREE.CanvasTexture {
    const size = 256;
    const {canvas, ctx} = createCanvas(size, size);
    const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    gradient.addColorStop(0, 'rgba(0, 0, 0, 0.88)');
    gradient.addColorStop(0.45, 'rgba(0, 0, 0, 0.42)');
    gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);
    return textureFromCanvas(renderer, canvas);
}

/** 暖色光晕 / 灰尘颗粒用的径向白色贴图（颜色由材质 tint 决定）。 */
function makeGlowTexture(renderer: THREE.WebGLRenderer, hard = false): THREE.CanvasTexture {
    const size = hard ? 64 : 256;
    const {canvas, ctx} = createCanvas(size, size);
    const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    gradient.addColorStop(0, 'rgba(255, 255, 255, 1)');
    gradient.addColorStop(hard ? 0.32 : 0.22, 'rgba(255, 255, 255, 0.72)');
    gradient.addColorStop(hard ? 0.6 : 0.6, 'rgba(255, 255, 255, 0.14)');
    gradient.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);
    return textureFromCanvas(renderer, canvas);
}

/**
 * 程序化环境贴图：暖色暗房 + 两块摄影棚柔光箱。
 *
 * 之前只有几团圆形光斑，金属和黑胶上只能看到模糊的圆点，像塑料；
 * 真实的产品照里，唱片与金属映出的是**带软边的矩形柔光箱**。
 * 这里改成矩形（`ctx.filter` 做模糊），PMREM 后会在盘面拉出长条高光。
 * 不依赖 HDR 文件，也不需要网络。
 */
function makeEnvironmentTexture(renderer: THREE.WebGLRenderer): THREE.CanvasTexture {
    const width = 2048;
    const height = 1024;
    const {canvas, ctx} = createCanvas(width, height);

    const sky = ctx.createLinearGradient(0, 0, 0, height);
    sky.addColorStop(0, '#2a1a12');
    sky.addColorStop(0.45, '#120b07');
    sky.addColorStop(1, '#050302');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, height);

    const softBox = (x: number, y: number, w: number, h: number, blur: number, color: string) => {
        ctx.save();
        ctx.filter = `blur(${blur}px)`;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.roundRect(x - w / 2, y - h / 2, w, h, Math.min(w, h) * 0.06);
        ctx.fill();
        ctx.restore();
    };

    /*
     * 柔光箱的**方位角**要和镜头一致（相机在舞台左前方）：水平盘面只会把
     * 与镜头同方位、略高于地平线的光反射进镜头。之前把主箱放在反方向，
     * 唱片上就只剩一片死黑——这是「不真实」的头号原因。
     * 纬度（画布 y）也要贴近地平线：盘面朝上，高挂的灯进不了反射。
     */
    softBox(width * 0.8, height * 0.5, width * 0.12, height * 0.36, 26, 'rgba(255, 224, 186, 0.95)');
    softBox(width * 0.62, height * 0.3, width * 0.08, height * 0.26, 26, 'rgba(255, 128, 66, 0.7)');
    /* 顶部一条长条灯：给金属件拉出细长的高光带 */
    softBox(width * 0.45, height * 0.05, width * 0.52, height * 0.05, 12, 'rgba(255, 238, 214, 0.4)');
    /* 另一侧冷色窄条：只做边缘分离（很淡，别把黑胶映成蓝色） */
    softBox(width * 0.28, height * 0.52, width * 0.05, height * 0.24, 24, 'rgba(150, 156, 210, 0.2)');

    /* 地面暖反弹：避免下半球纯黑，金属下沿才不会死板 */
    const bounce = ctx.createLinearGradient(0, height * 0.64, 0, height);
    bounce.addColorStop(0, 'rgba(96, 54, 34, 0)');
    bounce.addColorStop(1, 'rgba(96, 54, 34, 0.55)');
    ctx.fillStyle = bounce;
    ctx.fillRect(0, height * 0.64, width, height * 0.36);

    const texture = textureFromCanvas(renderer, canvas);
    texture.mapping = THREE.EquirectangularReflectionMapping;
    return texture;
}

function roundedRectShape(width: number, depth: number, radius: number): THREE.Shape {
    const x = -width / 2;
    const y = -depth / 2;
    const r = Math.min(radius, width / 2, depth / 2);
    const shape = new THREE.Shape();
    shape.moveTo(x + r, y);
    shape.lineTo(x + width - r, y);
    shape.quadraticCurveTo(x + width, y, x + width, y + r);
    shape.lineTo(x + width, y + depth - r);
    shape.quadraticCurveTo(x + width, y + depth, x + width - r, y + depth);
    shape.lineTo(x + r, y + depth);
    shape.quadraticCurveTo(x, y + depth, x, y + depth - r);
    shape.lineTo(x, y + r);
    shape.quadraticCurveTo(x, y, x + r, y);
    return shape;
}

function cylinderBetween(
    start: THREE.Vector3,
    end: THREE.Vector3,
    radiusStart: number,
    radiusEnd: number,
    material: THREE.Material,
    radialSegments = 16,
): THREE.Mesh {
    const direction = new THREE.Vector3().subVectors(end, start);
    const length = direction.length();
    const geometry = new THREE.CylinderGeometry(
        radiusEnd,
        radiusStart,
        length,
        radialSegments,
        1,
        false,
    );
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.copy(start).add(end).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
    return mesh;
}

/** 唱机主体：底座 / 转盘 / 唱片 / 唱臂 / 控件。 */
function buildTurntable(renderer: THREE.WebGLRenderer, envMap: THREE.Texture): {
    group: THREE.Group;
    record: THREE.Group;
    labelMaterial: THREE.MeshStandardMaterial;
    labelTexture: THREE.Texture;
    controls: {play: THREE.Object3D; prev: THREE.Object3D; next: THREE.Object3D};
    ledMaterial: THREE.MeshStandardMaterial;
    /* 唱臂两级转轴：swing 绕立柱摆动，lift 绕横向轴承抬落 */
    armRig: {
        swing: THREE.Group;
        lift: THREE.Group;
        playSwing: number;
        restSwing: number;
        playLift: number;
    };
} {
    const group = new THREE.Group();
    const knobs: THREE.Mesh[] = [];

    const plinthTexture = makePlinthTexture(renderer);
    const plinthMaterial = new THREE.MeshPhysicalMaterial({
        map: plinthTexture,
        envMap,
        color: 0xffffff,
        /* 深胡桃木 + 钢琴漆：木皮负责纹理，清漆层负责那片长条高光 */
        metalness: 0.04,
        roughness: 0.42,
        clearcoat: 0.85,
        clearcoatRoughness: 0.14,
        envMapIntensity: 1,
    });
    const plinthShape = roundedRectShape(4.35, 3.4, 0.34);
    const plinthGeometry = new THREE.ExtrudeGeometry(plinthShape, {
        depth: 0.28,
        bevelEnabled: true,
        bevelThickness: 0.035,
        bevelSize: 0.035,
        bevelSegments: 6,
        curveSegments: 14,
    });
    plinthGeometry.rotateX(-Math.PI / 2);
    plinthGeometry.computeBoundingBox();
    const plinthBounds = plinthGeometry.boundingBox;
    const baseTop = plinthBounds ? plinthBounds.max.y - plinthBounds.min.y : 0.35;
    if (plinthBounds) plinthGeometry.translate(0, -plinthBounds.min.y, 0);

    const plinth = new THREE.Mesh(plinthGeometry, plinthMaterial);
    plinth.position.z = 0.2;
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    group.add(plinth);

    /* 顶板接缝：给底座一点可读的层次；直线拉丝法线让高光有方向感 */
    const topPlateNormal = makeBrushedNormalTexture(renderer, 'linear');
    topPlateNormal.wrapS = THREE.RepeatWrapping;
    topPlateNormal.wrapT = THREE.RepeatWrapping;
    const topGeometry = new THREE.ExtrudeGeometry(roundedRectShape(4.02, 3.06, 0.3), {
        depth: 0.012,
        bevelEnabled: false,
        curveSegments: 14,
    });
    topGeometry.rotateX(-Math.PI / 2);
    topGeometry.computeBoundingBox();
    if (topGeometry.boundingBox) topGeometry.translate(0, -topGeometry.boundingBox.min.y, 0);
    const topPlate = new THREE.Mesh(
        topGeometry,
        new THREE.MeshPhysicalMaterial({
            normalMap: topPlateNormal,
            normalScale: new THREE.Vector2(0.35, 0.35),
            envMap,
            color: COLOR.plinthTop,
            metalness: 0.85,
            roughness: 0.36,
            clearcoat: 0.3,
            clearcoatRoughness: 0.45,
            envMapIntensity: 1.3,
        }),
    );
    topPlate.position.set(0, baseTop + 0.002, 0.2);
    topPlate.castShadow = true;
    topPlate.receiveShadow = true;
    group.add(topPlate);

    const silver = new THREE.MeshStandardMaterial({
        envMap,
        color: COLOR.metal,
        metalness: 1,
        roughness: 0.16,
        envMapIntensity: 1.5,
    });
    const darkSilver = new THREE.MeshStandardMaterial({
        envMap,
        color: 0x6d655b,
        metalness: 0.92,
        roughness: 0.28,
        envMapIntensity: 1.2,
    });

    /* 转盘：铝制本体 + 橡胶垫（唱片真正压在垫子上） */
    const platterHeight = 0.22;
    const platterY = baseTop + platterHeight / 2;
    const platter = new THREE.Mesh(
        new THREE.CylinderGeometry(1.72, 1.74, platterHeight, 128),
        new THREE.MeshStandardMaterial({
            envMap,
            color: 0x8d8c88,
            metalness: 1,
            roughness: 0.32,
            envMapIntensity: 1.4,
        }),
    );
    platter.position.set(0, platterY, 0.35);
    platter.castShadow = true;
    platter.receiveShadow = true;
    group.add(platter);

    const platterMatNormal = makeBrushedNormalTexture(renderer, 'radial');
    const platterTopMaterial = new THREE.MeshStandardMaterial({
        normalMap: platterMatNormal,
        normalScale: new THREE.Vector2(0.22, 0.22),
        envMap,
        color: 0x141313,
        metalness: 0,
        roughness: 0.88,
        envMapIntensity: 0.5,
    });
    const platterTop = new THREE.Mesh(new THREE.CircleGeometry(1.7, 96), platterTopMaterial);
    platterTop.rotation.x = -Math.PI / 2;
    platterTop.position.set(0, baseTop + platterHeight + 0.001, 0.35);
    platterTop.receiveShadow = true;
    group.add(platterTop);

    /* 转盘边缘：细密滚花 + 频闪点（铝制，最亮的一圈） */
    const knurlTexture = makeKnurlTexture(renderer);
    const knurl = new THREE.Mesh(
        new THREE.CylinderGeometry(1.735, 1.735, 0.15, 160, 1, true),
        new THREE.MeshStandardMaterial({
            map: knurlTexture,
            envMap,
            color: 0xffffff,
            metalness: 0.96,
            roughness: 0.3,
            envMapIntensity: 1.6,
        }),
    );
    knurl.position.set(0, baseTop + platterHeight - 0.075, 0.35);
    knurl.castShadow = true;
    group.add(knurl);

    for (const [radius, tube] of [
        [1.735, 0.008],
        [1.71, 0.005],
    ] as const) {
        const trim = new THREE.Mesh(new THREE.TorusGeometry(radius, tube, 6, 160), silver);
        trim.rotation.x = Math.PI / 2;
        trim.position.set(0, baseTop + platterHeight + 0.001, 0.35);
        group.add(trim);
    }

    /* 唱片 */
    const record = new THREE.Group();
    record.position.set(0, baseTop + platterHeight + 0.024, 0.35);

    const grooveTexture = makeGrooveTexture(renderer);
    const vinylNormal = makeVinylNormalTexture(renderer);
    const vinylMaterial = new THREE.MeshPhysicalMaterial({
        map: grooveTexture,
        normalMap: vinylNormal,
        normalScale: new THREE.Vector2(0.5, 0.5),
        clearcoatNormalMap: vinylNormal,
        clearcoatNormalScale: new THREE.Vector2(0.22, 0.22),
        envMap,
        color: 0xffffff,
        /* 黑胶是介质不是金属：底色吃光很少，亮度几乎全来自清漆层的镜面反射 */
        metalness: 0,
        roughness: 0.42,
        clearcoat: 1,
        clearcoatRoughness: 0.05,
        envMapIntensity: 3.2,
    });
    const vinylSideMaterial = new THREE.MeshStandardMaterial({
        envMap,
        color: COLOR.vinyl,
        metalness: 0.45,
        roughness: 0.34,
        envMapIntensity: 1,
    });
    const vinyl = new THREE.Mesh(
        new THREE.CylinderGeometry(1.55, 1.55, 0.04, 128),
        [vinylSideMaterial, vinylMaterial, vinylSideMaterial],
    );
    vinyl.castShadow = true;
    vinyl.receiveShadow = true;
    record.add(vinyl);

    const labelTexture = makeLabelTexture(renderer);
    const labelMaterial = new THREE.MeshStandardMaterial({
        map: labelTexture,
        envMap,
        metalness: 0.02,
        roughness: 0.62,
        envMapIntensity: 0.3,
    });
    const label = new THREE.Mesh(new THREE.CircleGeometry(0.5, 64), labelMaterial);
    label.rotation.x = -Math.PI / 2;
    label.position.y = 0.026;
    record.add(label);

    /* 旋转的视觉锚是标签本身（封面随盘转动）；不再放发光小贴纸/小球的假标记 */

    const vinylEdge = new THREE.Mesh(
        new THREE.TorusGeometry(1.55, 0.012, 8, 160),
        new THREE.MeshStandardMaterial({
            envMap,
            color: COLOR.vinylEdge,
            metalness: 0.72,
            roughness: 0.26,
            envMapIntensity: 1.2,
        }),
    );
    vinylEdge.rotation.x = Math.PI / 2;
    vinylEdge.position.y = 0.001;
    record.add(vinylEdge);

    group.add(record);

    /* 盘面高光不再用贴一张加法圆斑来伪造：那层暖光斑和真实照片里的
       柔光箱反射差别很大（整片橙色圆形）。现在由清漆层 + 沟槽法线 + 环境贴图
       自己产生，形状随镜头变化，才是照片里的高光。 */

    /* 银色中轴 */
    const spindle = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.046, 0.19, 32), silver);
    spindle.position.set(0, baseTop + platterHeight + 0.128, 0.35);
    spindle.castShadow = true;
    group.add(spindle);
    const spindleCap = new THREE.Mesh(new THREE.SphereGeometry(0.045, 24, 12), silver);
    spindleCap.scale.y = 0.55;
    spindleCap.position.set(0, baseTop + platterHeight + 0.224, 0.35);
    group.add(spindleCap);

    /* 唱臂：和真机同构——固定总成（底座 / 立柱 / 轴承壳 / 升降杆 / 臂架）上叠两级转轴：
       `armSwing` 绕立柱水平摆动，`armLift` 绕横向轴承抬手 / 落针。
       暂停时抬臂摆回右侧臂架，播放时落到唱片外圈起播槽（渲染循环里驱动）。 */
    const armBase = new THREE.Vector3(1.58, baseTop, -0.92);
    const gimbalY = baseTop + 0.45;
    /* 落针方位（针尖 r≈1.45 的外圈起播槽）与收臂方位（右侧臂架） */
    const ARM_PLAY_SWING = -0.12;
    const ARM_REST_SWING = 0.3;

    /* 臂管是缎面铝，不是镜面：全镜面时管身只映出暗室 + 冷色灯条，整根发黑发蓝；
       留一点漫反射、把高光揉开，才像产品照里那条暖银色的管子 */
    const armMaterial = new THREE.MeshStandardMaterial({
        envMap,
        color: 0xcdbfa8,
        metalness: 0.78,
        roughness: 0.3,
        envMapIntensity: 1.15,
    });
    /* 唱头壳是黑氧化铝：顶面朝上，主灯的镜面反射会整片糊成米色，
       所以要高粗糙度把高光揉散、环境强度压到很低，只留一层哑光轮廓 */
    const headShellMaterial = new THREE.MeshStandardMaterial({
        envMap,
        color: 0x101010,
        metalness: 0.2,
        roughness: 0.72,
        envMapIntensity: 0.15,
    });
    /* 唱头是深酒红漆面：同样是朝上的面，粗糙度不能太低，否则顶面过曝 */
    const cartridgeMaterial = new THREE.MeshStandardMaterial({
        envMap,
        color: 0x2c0e0a,
        metalness: 0.25,
        roughness: 0.5,
        envMapIntensity: 0.12,
    });
    const counterweightMaterial = new THREE.MeshStandardMaterial({
        envMap,
        color: 0x1b1917,
        metalness: 0.6,
        roughness: 0.42,
        envMapIntensity: 0.9,
    });

    const armBasePlate = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.27, 0.05, 40), darkSilver);
    armBasePlate.position.set(armBase.x, baseTop + 0.025, armBase.z);
    armBasePlate.castShadow = true;
    group.add(armBasePlate);

    const armBasePad = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.19, 0.03, 32), darkSilver);
    armBasePad.position.set(armBase.x, baseTop + 0.065, armBase.z);
    group.add(armBasePad);

    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.092, 0.36, 28), silver);
    pillar.position.set(armBase.x, baseTop + 0.26, armBase.z);
    pillar.castShadow = true;
    group.add(pillar);

    /* VTA 抱箍（立柱上的锁定环） */
    const pillarLock = new THREE.Mesh(new THREE.CylinderGeometry(0.098, 0.102, 0.045, 28), darkSilver);
    pillarLock.position.set(armBase.x, baseTop + 0.24, armBase.z);
    group.add(pillarLock);

    /* 轴承壳：竖筒 + 两片轴承耳 + 横轴盖 */
    const bearingHousing = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.115, 0.1, 32), darkSilver);
    bearingHousing.position.set(armBase.x, gimbalY, armBase.z);
    bearingHousing.castShadow = true;
    group.add(bearingHousing);

    for (const side of [-1, 1] as const) {
        const ear = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.13, 0.12), darkSilver);
        ear.position.set(armBase.x + side * 0.105, gimbalY, armBase.z);
        group.add(ear);
        const bearingCap = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.018, 20), silver);
        bearingCap.rotation.z = Math.PI / 2;
        bearingCap.position.set(armBase.x + side * 0.13, gimbalY, armBase.z);
        group.add(bearingCap);
    }

    /* 升降杆（cueing lever）：立柱前的小拨杆 + 球头 */
    const cueLever = cylinderBetween(
        new THREE.Vector3(armBase.x + 0.09, gimbalY - 0.2, armBase.z + 0.07),
        new THREE.Vector3(armBase.x + 0.25, gimbalY - 0.26, armBase.z + 0.21),
        0.012,
        0.009,
        darkSilver,
        10,
    );
    group.add(cueLever);
    const cueKnob = new THREE.Mesh(new THREE.SphereGeometry(0.032, 20, 14), headShellMaterial);
    cueKnob.position.set(armBase.x + 0.26, gimbalY - 0.265, armBase.z + 0.22);
    group.add(cueKnob);

    /* 臂架：立柱右前方一根托杆，顶上 U 形托（收臂时臂管搁在这里） */
    const armRest = new THREE.Vector3(
        armBase.x + Math.sin(ARM_REST_SWING) * 1.02,
        0,
        armBase.z + Math.cos(ARM_REST_SWING) * 1.02,
    );
    const restPost = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.026, 0.4, 14), darkSilver);
    restPost.position.set(armRest.x, baseTop + 0.2, armRest.z);
    restPost.castShadow = true;
    group.add(restPost);
    const restCradleGeometry = new THREE.TorusGeometry(0.058, 0.011, 8, 18, Math.PI);
    /* 取环的下半段当托，开口朝上 */
    restCradleGeometry.rotateZ(Math.PI);
    const restCradle = new THREE.Mesh(restCradleGeometry, darkSilver);
    restCradle.rotation.y = ARM_REST_SWING;
    restCradle.position.set(armRest.x, gimbalY + 0.012, armRest.z);
    group.add(restCradle);

    /* ---- 两级转轴 ---- */
    const armSwing = new THREE.Group();
    armSwing.position.set(armBase.x, gimbalY, armBase.z);
    group.add(armSwing);
    const armLift = new THREE.Group();
    armSwing.add(armLift);

    /* 臂管：真机是一根直管（不再两段折线），向唱头端轻微收细 */
    const armTube = cylinderBetween(
        new THREE.Vector3(0, 0, 0.02),
        new THREE.Vector3(0, 0, 1.8),
        0.055,
        0.042,
        armMaterial,
        24,
    );
    armTube.castShadow = true;
    armLift.add(armTube);

    const headCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.057, 0.07, 20), darkSilver);
    headCollar.rotation.x = Math.PI / 2;
    headCollar.position.set(0, 0, 1.79);
    headCollar.castShadow = true;
    armLift.add(headCollar);

    /* 唱头总成挂在臂轴末端。补偿角（offset angle ≈ 24°）让唱头斜指
       沟槽切线——这正是真机唱头与臂管不同轴的原因，之前那版正对臂轴看着就不对。 */
    const headGroup = new THREE.Group();
    headGroup.position.set(0, 0, 1.82);
    headGroup.rotation.y = -0.42;
    armLift.add(headGroup);

    const headPlate = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.028, 0.4), headShellMaterial);
    headPlate.position.set(0, -0.004, 0.17);
    headPlate.castShadow = true;
    headGroup.add(headPlate);

    /* 指拨环（finger lift）：抬臂时手指拎的就是它 */
    const fingerLift = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.008, 8, 18), headShellMaterial);
    fingerLift.position.set(0.15, 0.012, 0.33);
    headGroup.add(fingerLift);

    for (const offsetX of [-0.055, 0.055] as const) {
        const screw = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.014, 14), silver);
        screw.position.set(offsetX, 0.017, 0.225);
        headGroup.add(screw);
    }

    const cartridge = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.085, 0.3), cartridgeMaterial);
    cartridge.position.set(0, -0.055, 0.16);
    cartridge.castShadow = true;
    headGroup.add(cartridge);

    /* 悬臂 + 针尖：悬臂从唱头前下方斜出，针尖落到唱片面 */
    const cantilever = cylinderBetween(
        new THREE.Vector3(0, -0.098, 0.27),
        new THREE.Vector3(0, -0.146, 0.311),
        0.005,
        0.003,
        silver,
        8,
    );
    headGroup.add(cantilever);
    const stylusTip = new THREE.Mesh(new THREE.ConeGeometry(0.007, 0.012, 10), darkSilver);
    stylusTip.position.set(0, -0.15, 0.314);
    stylusTip.rotation.x = Math.PI;
    headGroup.add(stylusTip);

    /* 落针角：臂轴只比唱片面高 3mm（真机 VTA 也是这么平），针尖正好贴上记录面 */
    const stylusHang = 0.156;
    const stylusReach = 2.106;
    const recordContactY = baseTop + platterHeight + 0.046;
    const playLift = Math.asin((gimbalY - stylusHang - recordContactY) / stylusReach);

    /* 配重：尾轴 + 加重块 + 刻度环，平衡针压 */
    const counterStub = cylinderBetween(
        new THREE.Vector3(0, 0, -0.03),
        new THREE.Vector3(0, 0, -0.5),
        0.026,
        0.024,
        armMaterial,
        16,
    );
    counterStub.castShadow = true;
    armLift.add(counterStub);

    const counterweight = new THREE.Mesh(new THREE.CylinderGeometry(0.148, 0.152, 0.24, 36), counterweightMaterial);
    counterweight.rotation.x = Math.PI / 2;
    counterweight.position.set(0, 0, -0.37);
    counterweight.castShadow = true;
    armLift.add(counterweight);

    const weightBand = new THREE.Mesh(new THREE.TorusGeometry(0.149, 0.004, 8, 40), silver);
    weightBand.position.set(0, 0, -0.455);
    armLift.add(weightBand);
    const weightCap = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.036, 0.02, 20), silver);
    weightCap.rotation.x = Math.PI / 2;
    weightCap.position.set(0, 0, -0.508);
    armLift.add(weightCap);

    /* 前左侧的启动键与旋钮（材质各自克隆：悬停高亮只改这几个零件的 emissive）。
       顶面印上播放 / 上一首 / 下一首符号——它们就是控制键，不是装饰旋钮。 */
    const transportCap = (kind: 'play' | 'prev' | 'next') =>
        new THREE.MeshStandardMaterial({
            map: makeTransportTexture(renderer, kind),
            emissiveMap: makeTransportTexture(renderer, kind),
            envMap,
            emissive: 0xffffff,
            emissiveIntensity: 0.55,
            metalness: 0.35,
            roughness: 0.42,
            envMapIntensity: 0.7,
        });
    const startCapMaterial = transportCap('play');
    const startSideMaterial = darkSilver.clone();
    const startButton = new THREE.Mesh(
        new THREE.CylinderGeometry(0.085, 0.09, 0.025, 28),
        [startSideMaterial, startCapMaterial, startSideMaterial],
    );
    startButton.position.set(-1.72, baseTop + 0.014, 1.33);
    group.add(startButton);

    const ledMaterial = new THREE.MeshStandardMaterial({
        color: 0xff8a4a,
        emissive: 0xff5a1e,
        emissiveIntensity: 2.4,
        roughness: 0.35,
    });
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.026, 16, 10), ledMaterial);
    led.scale.y = 0.45;
    led.position.set(-1.52, baseTop + 0.02, 1.33);
    group.add(led);

    let knobIndex = 0;
    for (const x of [-1.28, -0.98]) {
        const capMaterial = transportCap(knobIndex === 0 ? 'prev' : 'next');
        const sideMaterial = silver.clone();
        const knob = new THREE.Mesh(
            new THREE.CylinderGeometry(0.065, 0.075, 0.035, 24),
            [sideMaterial, capMaterial, sideMaterial],
        );
        knob.position.set(x, baseTop + 0.018, 1.33);
        knob.castShadow = true;
        knobs.push(knob);
        group.add(knob);
        knobIndex += 1;
    }

    /* 顶板四角的固定螺丝：小东西，但能把「一整块塑料」拆成有装配关系的机器 */
    for (const [x, z] of [[-1.93, -1.46], [1.93, -1.46], [-1.93, 1.46], [1.93, 1.46]] as const) {
        const screw = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.018, 6), darkSilver);
        screw.position.set(x, baseTop + 0.006, z);
        screw.receiveShadow = true;
        group.add(screw);
    }

    return {
        group,
        record,
        labelMaterial,
        labelTexture,
        /* 实体开关：启动键 + 两个旋钮（播放 / 上一首 / 下一首） */
        controls: {play: startButton, prev: knobs[0], next: knobs[1]},
        ledMaterial,
        armRig: {
            swing: armSwing,
            lift: armLift,
            playSwing: ARM_PLAY_SWING,
            restSwing: ARM_REST_SWING,
            playLift,
        },
    };
}

/**
 * 播放键帽贴图（启动键 / 两个旋钮）：深色圆底 + 白色符号。
 *
 * 这三个是唱机上本来就有的实体开关；给它们印上符号，用户才知道可以按。
 */
function makeTransportTexture(
    renderer: THREE.WebGLRenderer,
    kind: 'play' | 'prev' | 'next',
): THREE.CanvasTexture {
    const size = 256;
    const {canvas, ctx} = createCanvas(size, size);
    ctx.fillStyle = '#1b1917';
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = 'rgba(244, 229, 201, 0.42)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size * 0.46, 0, Math.PI * 2);
    ctx.stroke();

    const c = size / 2;
    ctx.fillStyle = '#f4efe8';
    if (kind === 'play') {
        ctx.beginPath();
        ctx.moveTo(c - 30, c - 44);
        ctx.lineTo(c + 44, c);
        ctx.lineTo(c - 30, c + 44);
        ctx.closePath();
        ctx.fill();
    } else {
        const direction = kind === 'next' ? 1 : -1;
        ctx.fillRect(c - direction * 46 - 6, c - 42, 12, 84);
        ctx.beginPath();
        ctx.moveTo(c + direction * 36, c - 44);
        ctx.lineTo(c + direction * 36 - direction * 68, c);
        ctx.lineTo(c + direction * 36, c + 44);
        ctx.closePath();
        ctx.fill();
    }
    return textureFromCanvas(renderer, canvas);
}

/** 后景直立的专辑封套（前后两面共用同一张封面）。 */
function buildAlbum(renderer: THREE.WebGLRenderer, envMap: THREE.Texture): {group: THREE.Group; coverMaterial: THREE.MeshStandardMaterial; coverTexture: THREE.Texture} {
    const group = new THREE.Group();
    const coverTexture = makeCoverTexture(renderer);
    const coverMaterial = new THREE.MeshStandardMaterial({
        map: coverTexture,
        envMap,
        /* 封套是纸：几乎完全哑光，不要像金属一样反射暗房 */
        roughness: 0.95,
        metalness: 0,
        envMapIntensity: 0.08,
    });
    const sideMaterial = new THREE.MeshStandardMaterial({
        envMap,
        color: 0x24140f,
        roughness: 0.9,
        metalness: 0.02,
        envMapIntensity: 0.12,
    });
    const box = new THREE.Mesh(new THREE.BoxGeometry(3.0, 3.0, 0.09), [
        sideMaterial,
        sideMaterial,
        sideMaterial,
        sideMaterial,
        coverMaterial,
        coverMaterial,
    ]);
    box.position.y = 1.5;
    box.castShadow = true;
    box.receiveShadow = true;
    group.add(box);
    group.position.set(1.85, 0, -2.55);
    group.rotation.y = -0.16;
    return {group, coverMaterial, coverTexture};
}

export function VinylStage({
    className,
    backgroundUrl,
    coverUrl,
    playing = false,
    customBackground = false,
    chrome = true,
    backdrop = true,
    composition = 'center',
    onStageState,
    onTogglePlay,
    onPrev,
    onNext,
    overlay = null,
    onOverlayAction,
    systemOpen = false,
    onSystemToggle,
    onSystemClose,
}: VinylStageProps) {
    const {t} = useTranslation();
    const stageRef = useRef<HTMLDivElement | null>(null);
    const onStageStateRef = useRef(onStageState);
    onStageStateRef.current = onStageState;
    /** 3D 交互只读这里的最新回调，避免因 props 变化重建整个 WebGL 场景 */
    const actionRef = useRef({onTogglePlay, onPrev, onNext, onOverlayAction, onSystemToggle, onSystemClose});
    actionRef.current = {onTogglePlay, onPrev, onNext, onOverlayAction, onSystemToggle, onSystemClose};
    const overlayDataRef = useRef<VinylOverlayData | null>(overlay);
    overlayDataRef.current = overlay;
    const overlayApiRef = useRef<VinylOverlay | null>(null);
    const systemApiRef = useRef<SystemMenu | null>(null);
    /** 系统窗口内容与开合的最新值（场景 effect 只在挂载时读一次初始值） */
    const systemDataRef = useRef<VinylSystemData | null>(overlay?.system ?? null);
    systemDataRef.current = overlay?.system ?? null;
    const systemOpenRef = useRef(!!systemOpen);
    systemOpenRef.current = !!systemOpen;
    const keyLightRef = useRef<THREE.PointLight | null>(null);
    const ledMaterialRef = useRef<THREE.MeshStandardMaterial | null>(null);
    const playingRef = useRef(playing);
    playingRef.current = playing;
    /* 封面材质与「程序化原图」都留一份：切换曲目时换封面，切回空值时能恢复原图 */
    const coverRef = useRef<{
        album: THREE.MeshStandardMaterial | null;
        label: THREE.MeshStandardMaterial | null;
        albumOriginal: THREE.Texture | null;
        labelOriginal: THREE.Texture | null;
    }>({album: null, label: null, albumOriginal: null, labelOriginal: null});
    const activeCover = useRef<THREE.Texture | null>(null);
    /* 场景 effect 先把材质准备好；封面 effect 通过它「补一次」 */
    const applyCoverRef = useRef<(() => void) | null>(null);
    const titleId = useId();
    const hintId = useId();
    const customBackgroundRef = useRef(customBackground);
    customBackgroundRef.current = customBackground;
    /* 舞台不读 store：发现页 / 沉浸页各自把「当前曲目」与播放态传进来 */
    const artwork = backdrop && backgroundUrl ? backgroundUrl : '';

    useEffect(() => {
        const stage = stageRef.current;
        if (!stage) return;

        /* 每次 effect 用一个**全新的 canvas**（R145 修复）：
           StrictMode 会执行一遍 setup → cleanup → setup；复用同一个 canvas 时，
           第一遍 cleanup 的 forceContextLoss() 会让第二遍拿到已丢失的 context，
           WebGLRenderer 在 getShaderPrecisionFormat 处读到 null 而报
           「Cannot read properties of null (reading 'precision')」，
           最终整块 3D 变成不可用。新建 canvas 后两遍互不影响。 */
        const canvas = document.createElement('canvas');
        canvas.className = styles.canvas;
        canvas.setAttribute('aria-hidden', 'true');
        stage.insertBefore(canvas, stage.firstChild);

        let renderer: THREE.WebGLRenderer;
        try {
            renderer = new THREE.WebGLRenderer({
                canvas,
                alpha: true,
                antialias: true,
                powerPreference: 'high-performance',
            });
        } catch (error) {
            /* WebGL 不可用（老机器 / 被策略禁用 / StrictMode 二次挂载拿到已销毁的 context）
               时保留文案与 CSS 氛围，不抛错，但留日志便于排查。 */
            console.warn('[discover-demo] WebGL unavailable', error);
            stage.dataset.webgl = 'unavailable';
            stage.dataset.webglError = error instanceof Error ? error.message : String(error);
            onStageStateRef.current?.('unavailable');
            canvas.remove();
            return;
        }

        stage.dataset.webgl = 'ready';
        onStageStateRef.current?.('ready');
        renderer.setPixelRatio(1);
        renderer.setClearColor(0x000000, 0);
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.28;
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;

        const scene = new THREE.Scene();
        scene.fog = new THREE.FogExp2(0x120b08, 0.022);

        const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 80);

        /* 环境反射：程序化等距柱状图 → PMREM */
        const environmentSource = makeEnvironmentTexture(renderer);
        const pmrem = new THREE.PMREMGenerator(renderer);
        const environmentTarget = pmrem.fromEquirectangular(environmentSource);
        scene.environment = environmentTarget.texture;
        scene.environmentIntensity = 0.85;
        environmentSource.dispose();
        pmrem.dispose();

        /* ---------------- 桌面：镜面反射 + 木纹半透明叠加 + 软阴影 ---------------- */

        const reflector = new Reflector(new THREE.PlaneGeometry(80, 80), {
            clipBias: 0.003,
            textureWidth: 1024,
            textureHeight: 1024,
            color: COLOR.tableTint,
            multisample: 4,
        });
        reflector.rotation.x = -Math.PI / 2;
        reflector.position.y = 0;
        scene.add(reflector);

        const woodTexture = makeWoodTexture(renderer);
        const wood = new THREE.Mesh(
            new THREE.PlaneGeometry(80, 80),
            new THREE.MeshStandardMaterial({
                map: woodTexture,
                color: 0xffffff,
                roughness: 0.54,
                metalness: 0.04,
                transparent: true,
                opacity: 0.52,
                depthWrite: false,
            }),
        );
        wood.rotation.x = -Math.PI / 2;
        wood.position.y = 0.003;
        wood.renderOrder = 1;
        scene.add(wood);

        const shadowPlane = new THREE.Mesh(
            new THREE.PlaneGeometry(80, 80),
            new THREE.ShadowMaterial({color: 0x000000, opacity: 0.42}),
        );
        shadowPlane.rotation.x = -Math.PI / 2;
        shadowPlane.position.y = 0.006;
        shadowPlane.receiveShadow = true;
        shadowPlane.renderOrder = 2;
        scene.add(shadowPlane);

        const contactTexture = makeContactTexture(renderer);
        const addContactShadow = (x: number, z: number, sx: number, sz: number, opacity: number) => {
            const contact = new THREE.Mesh(
                new THREE.PlaneGeometry(1, 1),
                new THREE.MeshBasicMaterial({
                    map: contactTexture,
                    transparent: true,
                    opacity,
                    depthWrite: false,
                    toneMapped: false,
                }),
            );
            contact.rotation.x = -Math.PI / 2;
            contact.position.set(x, 0.008, z);
            contact.scale.set(sx, sz, 1);
            contact.renderOrder = 3;
            scene.add(contact);
        };
        addContactShadow(-0.6, 0.3, 6.3, 4.1, 0.6);
        addContactShadow(1.85, -2.5, 3.6, 1.2, 0.45);

        /* 后墙：让轮廓光和阴影有落点 */
        const wall = new THREE.Mesh(
            new THREE.PlaneGeometry(90, 36),
            new THREE.MeshStandardMaterial({
                color: COLOR.wall,
                roughness: 0.95,
                metalness: 0,
            }),
        );
        /* 整屏沉浸时墙面要盖住整个取景框（含向左平移后的缺口），所以放大到 90×36 */
        wall.position.set(0, 9, -4.4);
        wall.receiveShadow = true;
        /* 自定义背景时不要这面不透明墙，否则会把用户的视频/图片完全盖住 */
        wall.visible = !customBackgroundRef.current;
        scene.add(wall);

        /* ---------------- 主体 ---------------- */

        const hero = new THREE.Group();
        const turntable = buildTurntable(renderer, environmentTarget.texture);
        const album = buildAlbum(renderer, environmentTarget.texture);
        /* 唱机靠左前、封套靠右后：在 16:9 的卡里拉开横向关系，避免主体缩成一条竖线 */
        turntable.group.position.x = -0.55;
        hero.add(turntable.group, album.group);
        scene.add(hero);

        ledMaterialRef.current = turntable.ledMaterial;

        /**
         * 功能键的“工作灯”：面板打开 / 悬停时亮起，关闭后落回待机亮度。
         * 这是「开关驱动建模」的最小闭环——拨动的是同一个场景里的灯与材质，不是 HTML 层。
         */
        const keyLight = new THREE.PointLight(0xffc9a0, 0.5, 4.6, 2);
        keyLight.position.set(0, 0.55, 2.0);
        scene.add(keyLight);
        keyLightRef.current = keyLight;

        /**
         * 交互层：只对**放大的透明 hitbox**做 raycast（视觉模型不参与命中）。
         *
         * - hitbox 用 `opacity: 0` 而不是 `visible: false`（后者可能被跳过）；
         * - 命中后触发的是页面传进来的回调（状态真相在页面 / store），3D 自己不存开关状态；
         * - 每个 hitbox 记着自己该点亮哪个材质，悬停/激活都改 emissive，不重建场景。
         */
        const interactives: THREE.Object3D[] = [];
        const hitboxMaterial = new THREE.MeshBasicMaterial({
            transparent: true,
            opacity: 0,
            depthWrite: false,
        });
        const highlightMaterial = (object: THREE.Object3D): THREE.MeshStandardMaterial | null => {
            const material = (object as THREE.Mesh).material;
            const list = Array.isArray(material) ? material : [material];
            const standards = list.filter(
                (item): item is THREE.MeshStandardMaterial =>
                    !!item && (item as THREE.MeshStandardMaterial).isMeshStandardMaterial === true,
            );
            /* 圆柱是 [side, cap, side]：优先点**有贴图的顶面**（图标在那里），否则退到第一个 */
            return standards.find((item) => !!item.map) ?? standards[0] ?? null;
        };
        const registerHitbox = (
            target: THREE.Object3D,
            size: [number, number, number],
            action: {kind: 'transport'; value: 'play' | 'prev' | 'next'},
            material: THREE.MeshStandardMaterial | null,
        ) => {
            /* 让 hitbox 跟着目标的世界位置摆：目标本身可能带父级偏移（唱机整体左移） */
            const hitbox = new THREE.Mesh(new THREE.BoxGeometry(size[0], size[1], size[2]), hitboxMaterial);
            const world = new THREE.Vector3();
            target.getWorldPosition(world);
            hitbox.position.copy(world);
            hitbox.userData.action = action;
            hitbox.userData.material = material;
            scene.add(hitbox);
            interactives.push(hitbox);
        };

        registerHitbox(
            turntable.controls.play,
            [0.3, 0.14, 0.3],
            {kind: 'transport', value: 'play'},
            highlightMaterial(turntable.controls.play),
        );
        registerHitbox(
            turntable.controls.prev,
            [0.26, 0.14, 0.26],
            {kind: 'transport', value: 'prev'},
            highlightMaterial(turntable.controls.prev),
        );
        registerHitbox(
            turntable.controls.next,
            [0.3, 0.16, 0.3],
            {kind: 'transport', value: 'next'},
            highlightMaterial(turntable.controls.next),
        );

        /* ---- 3D 覆盖层：歌词（Billboard 画布平面） ---- */
        const overlayLayer = createOverlay();
        scene.add(overlayLayer.group);
        overlayApiRef.current = overlayLayer;
        overlayLayer.setData(overlayDataRef.current);

        /* ---- SAO 系统窗口 + 左下角触发键（只在传入 onSystemToggle 时创建） ---- */
        let systemMenu: SystemMenu | null = null;
        if (actionRef.current.onSystemToggle) {
            systemMenu = createSystemMenu();
            scene.add(systemMenu.group);
            systemMenu.setData(systemDataRef.current);
            systemMenu.setOpen(systemOpenRef.current);
            systemApiRef.current = systemMenu;
            interactives.push(systemMenu.window, systemMenu.trigger);
        }

        /* 把「可换封面的两个材质」暴露给外部 effect（切歌时只换贴图，不重建场景） */
        coverRef.current.album = album.coverMaterial;
        coverRef.current.label = turntable.labelMaterial;
        coverRef.current.albumOriginal = album.coverTexture;
        coverRef.current.labelOriginal = turntable.labelTexture;
        /* 场景就绪后补一次封面：首帧可能比封面加载先到 */
        applyCoverRef.current?.();

        /* ---------------- 灯光 ---------------- */

        scene.add(new THREE.HemisphereLight(0xffc59a, 0x140b07, 0.62));
        scene.add(new THREE.AmbientLight(0x34170e, 0.5));

        /* 大块柔光箱：RectAreaLight 会在黑胶与金属上拉出一整片长条高光——
           这是产品照里最像「照片」的一笔（环境贴图只有 1.0 亮度，镜面反射不够亮）。
           它不投影，阴影仍由下面的 SpotLight 负责。 */
        RectAreaLightUniformsLib.init();
        const softbox = new THREE.RectAreaLight(0xffd9b8, 14, 5.2, 3.0);
        /* 位置要**低**：唱片面朝上、镜头只比唱片高 9°，能映进镜头的只有低角度的光。
           灯挂高了，唱片上就只剩一片死黑（这正是之前看起来假的原因）。 */
        softbox.position.set(-3.4, 2.0, 6.0);
        softbox.lookAt(0.2, 0.55, 0.2);
        scene.add(softbox);

        /* 后墙补光：一块朝着墙的柔光板，抹掉聚光灯在墙上留下的硬锥边。
           不投影、不照主体（发光面朝墙），只做背景的平滑渐变。 */
        const wallWash = new THREE.RectAreaLight(0xff9a63, 2.4, 14, 7);
        wallWash.position.set(0.5, 5.4, -0.9);
        wallWash.lookAt(0.5, 5.2, -4.4);
        scene.add(wallWash);

        /* 主灯：范围放宽、边缘拉软——原来的锥角会在墙上切出一条硬边 */
        const key = new THREE.SpotLight(COLOR.keyLight, 420, 12, 0.72, 1, 1.65);
        key.position.set(-5.2, 6.8, 4.9);
        key.target.position.set(0.25, 0.75, 0.1);
        key.castShadow = true;
        key.shadow.mapSize.set(2048, 2048);
        key.shadow.camera.near = 1;
        key.shadow.camera.far = 30;
        key.shadow.bias = -0.0006;
        key.shadow.normalBias = 0.02;
        key.shadow.radius = 4;
        scene.add(key, key.target);

        const rim = new THREE.PointLight(COLOR.rimLight, 22, 9, 2);
        rim.position.set(3.3, 2.2, -3.5);
        scene.add(rim);

        /* 冷色只做极轻的边缘分离，主调仍是暖色 */
        const edge = new THREE.DirectionalLight(COLOR.edgeLight, 0.38);
        edge.position.set(-4, 3, -3.5);
        scene.add(edge);

        /* 后景暖光晕：也让封套边缘从墙面上“浮”出来。
           必须用**与墙平行的平面**而不是 Sprite：屏幕对齐的 Sprite 平面与墙平面相交，
           深度测试会沿两平面交线在墙上切出一道硬直边（之前排查很久的「斜线」就是它）。 */
        const glowTexture = makeGlowTexture(renderer);
        const addWallGlow = (color: number, opacity: number, x: number, y: number, size: number) => {
            const mesh = new THREE.Mesh(
                new THREE.PlaneGeometry(size, size),
                new THREE.MeshBasicMaterial({
                    map: glowTexture,
                    color,
                    transparent: true,
                    opacity,
                    depthWrite: false,
                    blending: THREE.AdditiveBlending,
                    toneMapped: false,
                }),
            );
            /* 离墙 0.04，避免与墙面 z-fighting；深度测试仍能挡住封套后面的部分 */
            mesh.position.set(x, y, -4.36);
            scene.add(mesh);
        };
        addWallGlow(COLOR.glow, 0.32, 1.95, 2.4, 7.4);
        addWallGlow(0xff5a2e, 0.13, -3.2, 2.1, 6.4);

        /* 灰尘：极少量、很淡，只负责空气感 */
        const dustTexture = makeGlowTexture(renderer, true);
        const dustRandom = seededRandom(11);
        const dustPositions: number[] = [];
        for (let i = 0; i < 120; i += 1) {
            dustPositions.push(
                (dustRandom() - 0.5) * 8,
                0.5 + dustRandom() * 3.6,
                (dustRandom() - 0.5) * 7,
            );
        }
        const dustGeometry = new THREE.BufferGeometry();
        dustGeometry.setAttribute('position', new THREE.Float32BufferAttribute(dustPositions, 3));
        const dust = new THREE.Points(
            dustGeometry,
            new THREE.PointsMaterial({
                map: dustTexture,
                color: COLOR.dust,
                size: 0.028,
                transparent: true,
                opacity: 0.55,
                depthWrite: false,
                blending: THREE.AdditiveBlending,
                sizeAttenuation: true,
                toneMapped: false,
            }),
        );
        scene.add(dust);

        /* ---------------- 交互状态 ---------------- */

        const baseTheta = -0.45;
        /* R145：参考照片是「坐在唱机前、镜头略高于唱片」的低机位；1.48 几乎与唱片
           平视，顶面完全看不到、底座像一堵黑墙。抬到 1.42（≈8.6° 俯角），
           刚好能看到一点底座木纹与转盘顶面，仍然保留低机位的压迫感。 */
        const basePhi = 1.42;
        const yawLimit = 0.3;
        const pitchMin = -0.08;
        const pitchMax = 0.13;
        let targetYaw = 0;
        let targetPitch = 0;
        let yaw = 0;
        let pitch = 0;
        let hoverX = 0;
        let hoverY = 0;
        let pointerX = 0;
        let pointerY = 0;
        let dragging = false;
        let lastPointerX = 0;
        let lastPointerY = 0;

        const focusBox = new THREE.Box3().setFromObject(hero);
        const focusSphere = focusBox.getBoundingSphere(new THREE.Sphere());
        const focusCenter = focusSphere.center.clone();
        const lookTarget = focusCenter.clone();
        const corners: THREE.Vector3[] = [];
        for (const x of [focusBox.min.x, focusBox.max.x]) {
            for (const y of [focusBox.min.y, focusBox.max.y]) {
                for (const z of [focusBox.min.z, focusBox.max.z]) {
                    corners.push(new THREE.Vector3(x, y, z));
                }
            }
        }

        const worldUp = new THREE.Vector3(0, 1, 0);
        const offsetDirection = new THREE.Vector3();
        const forward = new THREE.Vector3();
        const right = new THREE.Vector3();
        const up = new THREE.Vector3();
        const relative = new THREE.Vector3();
        let focusDistance = 8;

        const fitCameraDistance = (theta: number, phi: number): number => {
            offsetDirection.setFromSphericalCoords(1, phi, theta);
            forward.copy(offsetDirection).negate();
            right.crossVectors(forward, worldUp).normalize();
            up.crossVectors(right, forward).normalize();
            const tanVertical = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * 0.9;
            const tanHorizontal = tanVertical * camera.aspect;
            let distance = 0;
            for (const corner of corners) {
                relative.copy(corner).sub(lookTarget);
                const x = relative.dot(right);
                const y = relative.dot(up);
                const z = relative.dot(forward);
                distance = Math.max(
                    distance,
                    Math.abs(x) / tanHorizontal - z,
                    Math.abs(y) / tanVertical - z,
                );
            }
            return Math.max(3.2, distance + 0.06);
        };

        /* 后处理实例（系统窗口打开时才创建；`resize` 与渲染循环都要读它，
           所以声明必须早于首次 resize 调用） */
        let composer: EffectComposer | null = null;

        const resize = () => {
            const rect = stage.getBoundingClientRect();
            const width = Math.max(1, Math.round(rect.width));
            const height = Math.max(1, Math.round(rect.height));
            if (width < 2 || height < 2) return;

            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            renderer.setPixelRatio(dpr);
            renderer.setSize(width, height, false);
            if (composer) {
                composer.setPixelRatio(Math.min(dpr, 1.5));
                composer.setSize(width, height);
            }

            camera.aspect = width / height;
            camera.updateProjectionMatrix();

            /* 沉浸页：把取景窗口往左平移 ≈18% 宽度 → 主体落在画面右侧，左侧留给歌词。
               宽度不足时不做（窄窗口两侧都挤，居中反而更稳）。 */
            if (composition === 'right' && width >= 900) {
                camera.setViewOffset(width, height, -width * 0.18, height * 0.02, width, height);
            } else {
                camera.clearViewOffset();
            }

            /* 竖屏时把取景中心稍微抬高，给顶部文案留出空间 */
            lookTarget.copy(focusCenter);
            /* 低机位时视线略微下压到唱片上沿，不要盯着封套中心（否则又会俯视）。 */
            lookTarget.y += width < 720 ? 0.24 : 0.02;

            const reflectionSize = width < 720 ? 640 : 1024;
            const reflectionHeight = Math.max(
                256,
                Math.round(reflectionSize * (height / width)),
            );
            reflector.getRenderTarget().setSize(reflectionSize, reflectionHeight);

            focusDistance = fitCameraDistance(
                baseTheta + yaw + hoverX * 0.022,
                basePhi + pitch + hoverY * 0.014,
            );
        };

        const resizeObserver = new ResizeObserver(resize);
        resizeObserver.observe(stage);
        window.addEventListener('resize', resize);
        resize();

        /* 系统减少动态效果：停止唱片自转 */
        const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
        let reduceMotion = motionQuery.matches;
        const onMotionChange = () => {
            reduceMotion = motionQuery.matches;
        };
        motionQuery.addEventListener('change', onMotionChange);

        /* ---------------- 实体开关的拾取与反馈 ---------------- */

        const raycaster = new THREE.Raycaster();
        const pointerNdc = new THREE.Vector2();
        type PressAction =
            | {kind: 'transport'; value: 'play' | 'prev' | 'next'}
            | {kind: 'trigger'}
            | {kind: 'system'; key: string};
        let pressed: {action: PressAction; x: number; y: number; pointerId: number} | null = null;
        let hoveredMaterial: THREE.MeshStandardMaterial | null = null;
        let hoverTick = 0;

        /** 可交互材质的基准色：悬停/激活只改 emissive，离开就回到这里 */
        const materialStates: {
            material: THREE.MeshStandardMaterial;
            baseColor: THREE.Color;
            baseIntensity: number;
        }[] = [];
        const trackMaterial = (material: THREE.MeshStandardMaterial | null) => {
            if (!material) return;
            if (materialStates.some((state) => state.material === material)) return;
            materialStates.push({
                material,
                baseColor: material.emissive.clone(),
                baseIntensity: material.emissiveIntensity,
            });
        };
        trackMaterial(highlightMaterial(turntable.controls.play));
        trackMaterial(highlightMaterial(turntable.controls.prev));
        trackMaterial(highlightMaterial(turntable.controls.next));

        /** 极短的机械“咔哒”：点击本身是用户手势，可以直接 resume AudioContext */
        let clickContext: AudioContext | null = null;
        const playClick = () => {
            try {
                const Ctor = window.AudioContext ?? (window as unknown as {webkitAudioContext?: typeof AudioContext}).webkitAudioContext;
                if (!Ctor) return;
                clickContext ??= new Ctor();
                const ctx = clickContext;
                if (ctx.state === 'suspended') void ctx.resume();
                const now = ctx.currentTime;
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.type = 'triangle';
                osc.frequency.setValueAtTime(760, now);
                osc.frequency.exponentialRampToValueAtTime(240, now + 0.045);
                gain.gain.setValueAtTime(0.03, now);
                gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
                osc.connect(gain).connect(ctx.destination);
                osc.start(now);
                osc.stop(now + 0.06);
            } catch {
                /* 无声也不影响操作 */
            }
        };

        const pick = (event: PointerEvent): THREE.Intersection | null => {
            const rect = stage.getBoundingClientRect();
            if (rect.width < 2 || rect.height < 2) return null;
            pointerNdc.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
            pointerNdc.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
            raycaster.setFromCamera(pointerNdc, camera);
            const hits = raycaster.intersectObjects(interactives, false);
            /* 系统窗口在相机前方 6 个单位，比唱机实体键远；命中排序会输给键。
               窗口开着时它就是最上层 UI：指针落在窗口矩形内一律交给窗口。 */
            if (systemMenu?.isOpen()) {
                const windowHit = hits.find((item) => item.object === systemMenu?.window);
                if (windowHit) return windowHit;
            }
            return hits.length > 0 ? hits[0] : null;
        };

        const updateHover = (event: PointerEvent) => {
            const hit = pick(event);
            const object = hit?.object ?? null;
            const systemHit = systemMenu?.hit(hit) ?? null;
            systemMenu?.hover(systemHit);
            hoveredMaterial =
                !systemHit && object
                    ? ((object.userData.material as THREE.MeshStandardMaterial | null) ?? null)
                    : null;
            stage.style.cursor = systemHit || (object && !object.userData.system) ? 'pointer' : '';
        };

        const fireAction = (action: PressAction) => {
            playClick();
            if (action.kind === 'transport') {
                if (action.value === 'play') actionRef.current.onTogglePlay?.();
                else if (action.value === 'prev') actionRef.current.onPrev?.();
                else actionRef.current.onNext?.();
                return;
            }
            if (action.kind === 'trigger') {
                actionRef.current.onSystemToggle?.();
                return;
            }
            if (action.key === 'close') {
                actionRef.current.onSystemClose?.();
                return;
            }
            actionRef.current.onOverlayAction?.({kind: 'system', key: action.key});
        };

        const endDrag = (event: PointerEvent) => {
            /* 按在实体键上：抬起时没移出阈值才算一次点击（避免拖动误触） */
            if (pressed && pressed.pointerId === event.pointerId) {
                const moved = Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y);
                const action = pressed.action;
                pressed = null;
                if (stage.hasPointerCapture(event.pointerId)) stage.releasePointerCapture(event.pointerId);
                if (moved <= 10) fireAction(action);
                return;
            }
            if (!dragging) return;
            dragging = false;
            stage.dataset.dragging = 'false';
            if (stage.hasPointerCapture(event.pointerId)) stage.releasePointerCapture(event.pointerId);
        };

        const onPointerDown = (event: PointerEvent) => {
            if (event.pointerType === 'mouse' && event.button !== 0) return;
            const hit = pick(event);
            if (hit) {
                /* 系统窗口：按 uv 换算成「哪一行 / 哪个按钮」；实体键：用注册好的动作 */
                const systemHit = systemMenu?.hit(hit) ?? null;
                let action: PressAction | null = null;
                if (systemHit) {
                    systemMenu?.press(systemHit);
                    action =
                        systemHit.type === 'trigger'
                            ? {kind: 'trigger'}
                            : {kind: 'system', key: systemHit.key};
                } else if (hit.object.userData.system === 'window' && systemMenu?.isOpen()) {
                    /* 点在窗口留白：吞掉事件，避免把窗口当空白区域拖动场景 */
                    return;
                } else if (hit.object.userData.action) {
                    action = {
                        kind: 'transport',
                        value: hit.object.userData.action.value as 'play' | 'prev' | 'next',
                    };
                }
                if (action) {
                    /* 点实体键 / 窗口：不启动拖拽，按下即记录，抬起才判定点击 */
                    pressed = {
                        action,
                        x: event.clientX,
                        y: event.clientY,
                        pointerId: event.pointerId,
                    };
                    stage.setPointerCapture(event.pointerId);
                    return;
                }
            }
            dragging = true;
            lastPointerX = event.clientX;
            lastPointerY = event.clientY;
            stage.dataset.dragging = 'true';
            stage.setPointerCapture(event.pointerId);
        };

        const onPointerMove = (event: PointerEvent) => {
            const rect = stage.getBoundingClientRect();
            if (rect.width > 0 && rect.height > 0) {
                pointerX = ((event.clientX - rect.left) / rect.width) * 2 - 1;
                pointerY = ((event.clientY - rect.top) / rect.height) * 2 - 1;
            }

            /* 悬停拾取节流：每 2 次移动查一次，避免 pointermove 里疯狂 raycast */
            hoverTick = (hoverTick + 1) % 2;
            if (hoverTick === 0) updateHover(event);

            if (pressed) {
                if (Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) > 10) {
                    /* 移出阈值 = 不是点击（也**不**在这里转成拖拽，避免刚碰一下键就开始转场景） */
                    pressed = null;
                }
                return;
            }

            if (!dragging) return;
            const dx = event.clientX - lastPointerX;
            const dy = event.clientY - lastPointerY;
            lastPointerX = event.clientX;
            lastPointerY = event.clientY;

            const yawScale = 0.9 / Math.max(300, rect.width);
            const pitchScale = 0.5 / Math.max(240, rect.height);
            targetYaw = THREE.MathUtils.clamp(targetYaw + dx * yawScale, -yawLimit, yawLimit);
            targetPitch = THREE.MathUtils.clamp(
                targetPitch + dy * pitchScale,
                pitchMin,
                pitchMax,
            );
        };

        const onPointerLeave = () => {
            hoveredMaterial = null;
            systemMenu?.hover(null);
            stage.style.cursor = '';
            if (dragging) return;
            pointerX = 0;
            pointerY = 0;
        };

        stage.addEventListener('pointerdown', onPointerDown);
        stage.addEventListener('pointermove', onPointerMove);
        stage.addEventListener('pointerup', endDrag);
        stage.addEventListener('pointercancel', endDrag);
        stage.addEventListener('lostpointercapture', endDrag);
        stage.addEventListener('pointerleave', onPointerLeave);

        /* ---------------- 后处理：Bloom（只在系统窗口可见时启用） ---------------- */

        const ensureComposer = () => {
            if (composer) return composer;
            composer = new EffectComposer(renderer);
            composer.setPixelRatio(Math.min(renderer.getPixelRatio(), 1.5));
            composer.addPass(new RenderPass(scene, camera));
            /* 阈值偏高：只让青色描边 / 白色光晕泛光，暖色底片不整片发灰 */
            composer.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), 0.55, 0.6, 0.82));
            composer.addPass(new OutputPass());
            const rect = stage.getBoundingClientRect();
            composer.setSize(Math.max(1, Math.round(rect.width)), Math.max(1, Math.round(rect.height)));
            return composer;
        };

        /* ---------------- 渲染循环 ---------------- */

        const clock = new THREE.Clock();
        let disposed = false;
        const emissiveScratch = new THREE.Color();
        /* 唱臂摆位 0..1（0 收在臂架 / 1 压在唱片上）：初值直接对齐当前播放态，挂载时不甩一下 */
        const armRig = turntable.armRig;
        let armCue = playingRef.current ? 1 : 0;

        renderer.setAnimationLoop(() => {
            if (disposed) return;
            const delta = Math.min(clock.getDelta(), 0.05);

            /* 阻尼：拖拽是有惯性的，但幅度很小 */
            const easing = 1 - Math.exp(-delta * 7);
            yaw += (targetYaw - yaw) * easing;
            pitch += (targetPitch - pitch) * easing;
            hoverX += (pointerX - hoverX) * (1 - Math.exp(-delta * 4));
            hoverY += (pointerY - hoverY) * (1 - Math.exp(-delta * 4));

            /* 唱盘严格跟随播放态（33⅓ RPM ≈ 3.49 rad/s）。**不受 reduced-motion 影响**：
               转动是「正在播放」的核心表达，不是装饰动画；被它关掉会看起来像死模型。 */
            if (playingRef.current) {
                /* 33⅓ RPM ≈ 3.49 rad/s：以前写 1.05（≈10 RPM），看起来像没转 */
                turntable.record.rotation.y = (turntable.record.rotation.y - delta * 3.49) % (Math.PI * 2);
                dust.rotation.y += delta * 0.008;
            }

            /* 唱臂跟随播放态：暂停 → 抬起摆回臂架；播放 → 落到唱片外圈。
               过渡中额外叠一个 sin 半波抬臂，针尖扫过盘边时不会蹭到唱片。
               和唱盘转动一样，这是「播放 / 暂停」的实体表达，不受 reduced-motion 影响。 */
            armCue += ((playingRef.current ? 1 : 0) - armCue) * (1 - Math.exp(-delta * 3.2));
            const armEased = armCue * armCue * (3 - 2 * armCue);
            armRig.swing.rotation.y =
                armRig.restSwing + (armRig.playSwing - armRig.restSwing) * armEased;
            armRig.lift.rotation.x =
                armRig.playLift * armEased - 0.05 * Math.sin(Math.PI * armEased);

            /* ---- 开关驱动建模：实体键自发光 / 工作灯 / 唱机 LED ----
               目标值来自指针悬停与系统窗口开关，3D 自己不存业务状态；
               这里只做阻尼逼近，`prefers-reduced-motion` 时直接到位。 */
            const systemUp = systemOpenRef.current;
            const ease = reduceMotion ? 1 : 1 - Math.exp(-delta * 10);
            for (const state of materialStates) {
                const hovered = hoveredMaterial === state.material;
                const targetIntensity = hovered ? 0.9 : state.baseIntensity;
                emissiveScratch.setHex(hovered ? 0x6b4eff : state.baseColor.getHex());
                state.material.emissive.lerp(emissiveScratch, ease);
                state.material.emissiveIntensity +=
                    (targetIntensity - state.material.emissiveIntensity) * ease;
            }
            if (keyLightRef.current) {
                const lightTarget = systemUp ? 1.8 : hoveredMaterial ? 1.2 : 0.55;
                keyLightRef.current.intensity +=
                    (lightTarget - keyLightRef.current.intensity) * (reduceMotion ? 1 : 1 - Math.exp(-delta * 6));
            }
            if (ledMaterialRef.current) {
                const ledTarget = playingRef.current ? 2.4 : 0.3;
                ledMaterialRef.current.emissiveIntensity +=
                    (ledTarget - ledMaterialRef.current.emissiveIntensity) * (reduceMotion ? 1 : 1 - Math.exp(-delta * 8));
            }

            const cameraYaw = baseTheta + yaw + hoverX * 0.022;
            const cameraPitch = basePhi + pitch + hoverY * 0.014;
            focusDistance = fitCameraDistance(cameraYaw, cameraPitch);
            offsetDirection.setFromSphericalCoords(1, cameraPitch, cameraYaw);
            camera.position.copy(lookTarget).addScaledVector(offsetDirection, focusDistance);
            camera.lookAt(lookTarget);
            camera.updateMatrixWorld();

            /* 覆盖层每帧贴到相机前方（固定距离 + 朝向相机）：视角转动时大小不变 */
            overlayLayer.update(camera);
            systemMenu?.update(camera, delta);

            /* 系统窗口可见时才走后处理（Bloom 是全屏 pass，常态直出省 GPU） */
            if (systemMenu?.needsPost()) {
                ensureComposer().render();
            } else {
                renderer.render(scene, camera);
            }
        });

        return () => {
            disposed = true;
            renderer.setAnimationLoop(null);
            overlayApiRef.current = null;
            overlayLayer.dispose();
            systemApiRef.current = null;
            systemMenu?.dispose();
            composer?.dispose();
            resizeObserver.disconnect();
            window.removeEventListener('resize', resize);
            motionQuery.removeEventListener('change', onMotionChange);
            stage.removeEventListener('pointerdown', onPointerDown);
            stage.removeEventListener('pointermove', onPointerMove);
            stage.removeEventListener('pointerup', endDrag);
            stage.removeEventListener('pointercancel', endDrag);
            stage.removeEventListener('lostpointercapture', endDrag);
            stage.removeEventListener('pointerleave', onPointerLeave);

            /* 释放 GPU 资源：geometry / material / 材质里的所有 texture */
            const geometries = new Set<THREE.BufferGeometry>();
            const materials = new Set<THREE.Material>();
            scene.traverse((object) => {
                const mesh = object as THREE.Mesh;
                if (mesh.geometry) geometries.add(mesh.geometry);
                if (mesh.material) {
                    const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
                    for (const material of list) materials.add(material);
                }
                const light = object as THREE.Light;
                if (light.isLight && light.shadow?.map) light.shadow.map.dispose();
            });

            for (const geometry of geometries) geometry.dispose();
            for (const material of materials) {
                for (const value of Object.values(material)) {
                    const maybeTexture = value as THREE.Texture | null;
                    if (maybeTexture && maybeTexture.isTexture) maybeTexture.dispose();
                }
                material.dispose();
            }

            reflector.dispose();
            environmentTarget.dispose();
            scene.environment = null;
            scene.clear();

            renderer.dispose();
            renderer.forceContextLoss();
            canvas.remove();
            delete stage.dataset.webgl;
            delete stage.dataset.webglError;
            delete stage.dataset.dragging;
        };
    }, []);

    /**
     * 封面 → 封套正面 + 唱片中心标签。
     *
     * 只换贴图、不重建场景：切歌时重建整个 WebGL 场景（PMREM / 反射 / 阴影）会明显卡一下。
     * 远端封面可能没有 CORS 头，加载失败就**保留程序化封面**，不把舞台变成空白。
     * 标签不是直接把封面贴到圆片上：先合成「圆形 + 中心孔 + 边缘压暗」，
     * 否则中轴穿过的地方看不到孔（用户要求「黄色部分放封面，不包括黑色部分」）。
     */
    useEffect(() => {
        const url = coverUrl?.trim() ?? '';
        let cancelled = false;

        const restore = () => {
            const {album, label, albumOriginal, labelOriginal} = coverRef.current;
            if (!album || !label) return;
            if (activeCover.current) {
                activeCover.current.dispose();
                activeCover.current = null;
            }
            const ownLabel = label.userData.coverTexture as THREE.Texture | undefined;
            if (ownLabel) {
                ownLabel.dispose();
                delete label.userData.coverTexture;
            }
            album.map = albumOriginal;
            label.map = labelOriginal;
            album.needsUpdate = true;
            label.needsUpdate = true;
        };

        const apply = () => {
            if (!url) {
                restore();
                return;
            }
            const loader = new THREE.TextureLoader();
            loader.setCrossOrigin('anonymous');
            loader.load(
                url,
                (texture) => {
                    if (cancelled) {
                        texture.dispose();
                        return;
                    }
                    const {album, label} = coverRef.current;
                    if (!album || !label) {
                        texture.dispose();
                        return;
                    }
                    texture.colorSpace = THREE.SRGBColorSpace;
                    texture.anisotropy = 4;
                    texture.wrapS = THREE.ClampToEdgeWrapping;
                    texture.wrapT = THREE.ClampToEdgeWrapping;

                    /* 封套：整张封面 */
                    if (activeCover.current && activeCover.current !== album.map) {
                        activeCover.current.dispose();
                    }
                    album.map = texture;
                    album.needsUpdate = true;
                    activeCover.current = texture;

                    /* 唱片标签：圆形裁切 + 中心孔 */
                    const labelTexture = makeLabelFromImage(texture.image as CanvasImageSource);
                    const previousLabel = label.userData.coverTexture as THREE.Texture | undefined;
                    if (previousLabel) previousLabel.dispose();
                    label.map = labelTexture;
                    label.needsUpdate = true;
                    label.userData.coverTexture = labelTexture;
                },
                undefined,
                () => {
                    /* 加载失败：保留程序化封面（远端图没有 CORS 是常态） */
                },
            );
        };

        applyCoverRef.current = apply;
        apply();

        return () => {
            cancelled = true;
            if (applyCoverRef.current === apply) applyCoverRef.current = null;
        };
    }, [coverUrl]);

    /* 覆盖层数据变化 → 重画画布贴图（场景不重建） */
    useEffect(() => {
        overlayApiRef.current?.setData(overlay);
        systemApiRef.current?.setData(overlay?.system ?? null);
    }, [overlay]);

    /* 外部控制窗口开合（受控组件） */
    useEffect(() => {
        systemApiRef.current?.setOpen(!!systemOpen);
    }, [systemOpen]);

    return (
        <section
            className={`${styles.root}${className ? ` ${className}` : ''}`}
            aria-label={chrome ? undefined : t('page.discoverDemo.stageLabel')}
            aria-labelledby={chrome ? titleId : undefined}
            data-discover-demo=""
            data-chrome={chrome}
            data-backdrop={backdrop}
            data-custom-background={customBackground}
        >
            <div
                ref={stageRef}
                className={styles.stage}
                data-dragging="false"
                data-playing={playing}
                data-chrome={chrome}
                data-custom-background={customBackground}
                role="group"
                aria-describedby={chrome ? hintId : undefined}
            >
                {backdrop && artwork && !customBackground && (
                    <div
                        className={styles.artworkBackdrop}
                        style={{backgroundImage: `url("${artwork}")`}}
                        aria-hidden="true"
                    />
                )}
                <div className={styles.veil} aria-hidden="true"/>
                <div className={styles.glow} aria-hidden="true"/>

                {chrome && (
                    <header className={styles.copy}>
                        <h2 id={titleId} className={styles.title}>
                            {t('page.discoverDemo.title')}
                        </h2>
                        <p className={styles.subtitle}>{t('page.discoverDemo.subtitle')}</p>
                    </header>
                )}

                {chrome && (
                    <footer className={styles.footer}>
                        <p id={hintId} className={styles.hint}>
                            <span className={styles.hintDot} aria-hidden="true"/>
                            <span>{t('page.discoverDemo.hint')}</span>
                        </p>
                        <span className={styles.dragTag}>
                            <span className={styles.dragGlyph} aria-hidden="true">↔</span>
                            {t('page.discoverDemo.drag')}
                        </span>
                    </footer>
                )}
            </div>
        </section>
    );
}

export default VinylStage;
