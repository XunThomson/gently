import {useEffect, useId, useRef} from 'react';
import {useTranslation} from 'react-i18next';
import * as THREE from 'three';
import {Reflector} from 'three/examples/jsm/objects/Reflector.js';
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

/** 唱机上可用的实体按键种类（功能键）。 */
export type VinylRailKey = 'favorites' | 'recent' | 'playlists' | 'search' | 'local' | 'exit';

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
    /** 点唱机上的六个功能键（收藏 / 最近 / 歌单 / 搜索 / 本地 / 退出） */
    onRailAction?: (key: VinylRailKey) => void;
    /** 当前打开的面板：对应功能键保持点亮（**单一真相在页面**，3D 只做视图） */
    railActiveKey?: VinylRailKey | null;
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
    tableTint: 0x4a3226,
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

/** 黑胶盘面：细密同心纹 + 两道柔和的弧形反光。 */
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
                ? 'rgba(255, 235, 210, 0.12)'
                : index % 4 === 0
                  ? 'rgba(255, 255, 255, 0.045)'
                  : 'rgba(0, 0, 0, 0.3)';
        ctx.lineWidth = index % 7 === 0 ? 1.6 : 1;
        ctx.stroke();
    }

    /* 径向的细碎反光，让盘面不是纯黑 */
    const random = seededRandom(21);
    for (let i = 0; i < 54; i += 1) {
        const angle = random() * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(center + Math.cos(angle) * 160, center + Math.sin(angle) * 160);
        ctx.lineTo(center + Math.cos(angle) * 495, center + Math.sin(angle) * 495);
        ctx.strokeStyle = `rgba(255, 208, 160, ${0.012 + random() * 0.025})`;
        ctx.lineWidth = 1 + random() * 3;
        ctx.stroke();
    }

    ctx.strokeStyle = 'rgba(255, 198, 150, 0.08)';
    ctx.lineWidth = 42;
    ctx.beginPath();
    ctx.arc(center, center, 378, -2.65, -1.45);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.035)';
    ctx.lineWidth = 88;
    ctx.beginPath();
    ctx.arc(center, center, 430, 0.45, 1.4);
    ctx.stroke();

    return textureFromCanvas(renderer, canvas);
}

/** 转盘边缘的细密滚花：用 360 根竖线模拟一圈高光。 */
function makeKnurlTexture(renderer: THREE.WebGLRenderer): THREE.CanvasTexture {
    const width = 2048;
    const height = 64;
    const {canvas, ctx} = createCanvas(width, height);
    const random = seededRandom(99);

    ctx.fillStyle = '#0c0c0d';
    ctx.fillRect(0, 0, width, height);

    for (let i = 0; i < 360; i += 1) {
        const x = (i / 360) * width;
        const alpha = i % 18 === 0 ? 0.55 + random() * 0.25 : 0.12 + random() * 0.3;
        ctx.fillStyle = `rgba(214, 199, 176, ${alpha})`;
        ctx.fillRect(x, 0, i % 18 === 0 ? 2 : 1, height);
    }

    const sheen = ctx.createLinearGradient(0, 0, 0, height);
    sheen.addColorStop(0, 'rgba(255, 255, 255, 0.08)');
    sheen.addColorStop(0.45, 'rgba(255, 255, 255, 0)');
    sheen.addColorStop(1, 'rgba(0, 0, 0, 0.22)');
    ctx.fillStyle = sheen;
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
    base.addColorStop(0, '#2b1a12');
    base.addColorStop(0.5, '#22140e');
    base.addColorStop(1, '#160d09');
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
 * 程序化环境贴图：暖色暗房里几块柔光，作为金属 / 黑胶的反射源。
 * 不依赖 HDR 文件，也不需要网络。
 */
function makeEnvironmentTexture(renderer: THREE.WebGLRenderer): THREE.CanvasTexture {
    const width = 1024;
    const height = 512;
    const {canvas, ctx} = createCanvas(width, height);

    const sky = ctx.createLinearGradient(0, 0, 0, height);
    sky.addColorStop(0, '#1a0e09');
    sky.addColorStop(0.52, '#0c0705');
    sky.addColorStop(1, '#040302');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, height);

    const blobs: Array<[number, number, number, string]> = [
        [0.2, 0.56, 0.16, 'rgba(255, 186, 126, 0.88)'],
        [0.72, 0.38, 0.11, 'rgba(255, 106, 54, 0.62)'],
        [0.52, 0.72, 0.2, 'rgba(126, 80, 52, 0.42)'],
        [0.9, 0.5, 0.08, 'rgba(109, 124, 255, 0.3)'],
    ];
    for (const [x, y, radius, color] of blobs) {
        const gradient = ctx.createRadialGradient(
            x * width,
            y * height,
            0,
            x * width,
            y * height,
            radius * width,
        );
        gradient.addColorStop(0, color);
        gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, width, height);
    }

    /* 一条低低的水平亮带：在金属边缘拉出细长高光 */
    const strip = ctx.createLinearGradient(0, height * 0.58, 0, height * 0.66);
    strip.addColorStop(0, 'rgba(255, 206, 158, 0)');
    strip.addColorStop(0.5, 'rgba(255, 206, 158, 0.42)');
    strip.addColorStop(1, 'rgba(255, 206, 158, 0)');
    ctx.fillStyle = strip;
    ctx.fillRect(0, height * 0.58, width, height * 0.08);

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
function buildTurntable(renderer: THREE.WebGLRenderer): {
    group: THREE.Group;
    record: THREE.Group;
    labelMaterial: THREE.MeshStandardMaterial;
    labelTexture: THREE.Texture;
    controls: {play: THREE.Object3D; prev: THREE.Object3D; next: THREE.Object3D};
    rail: Partial<Record<VinylRailKey, THREE.Object3D>>;
    railMaterials: Partial<Record<VinylRailKey, THREE.MeshStandardMaterial>>;
    ledMaterial: THREE.MeshStandardMaterial;
} {
    const group = new THREE.Group();
    const knobs: THREE.Mesh[] = [];
    const rail: Partial<Record<VinylRailKey, THREE.Object3D>> = {};

    const plinthMaterial = new THREE.MeshPhysicalMaterial({
        color: COLOR.plinth,
        metalness: 0.55,
        roughness: 0.34,
        clearcoat: 0.4,
        clearcoatRoughness: 0.34,
        envMapIntensity: 0.9,
    });
    const plinthShape = roundedRectShape(4.35, 3.4, 0.34);
    const plinthGeometry = new THREE.ExtrudeGeometry(plinthShape, {
        depth: 0.28,
        bevelEnabled: true,
        bevelThickness: 0.035,
        bevelSize: 0.035,
        bevelSegments: 4,
        curveSegments: 10,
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

    /* 顶板接缝：给纯黑底座一点可读的层次 */
    const topGeometry = new THREE.ExtrudeGeometry(roundedRectShape(4.02, 3.06, 0.3), {
        depth: 0.012,
        bevelEnabled: false,
        curveSegments: 10,
    });
    topGeometry.rotateX(-Math.PI / 2);
    topGeometry.computeBoundingBox();
    if (topGeometry.boundingBox) topGeometry.translate(0, -topGeometry.boundingBox.min.y, 0);
    const topPlate = new THREE.Mesh(
        topGeometry,
        new THREE.MeshStandardMaterial({
            color: COLOR.plinthTop,
            metalness: 0.55,
            roughness: 0.46,
            envMapIntensity: 0.8,
        }),
    );
    topPlate.position.set(0, baseTop + 0.002, 0.2);
    topPlate.castShadow = true;
    topPlate.receiveShadow = true;
    group.add(topPlate);

    const silver = new THREE.MeshStandardMaterial({
        color: COLOR.metal,
        metalness: 1,
        roughness: 0.16,
        envMapIntensity: 1.15,
    });
    const darkSilver = new THREE.MeshStandardMaterial({
        color: 0x6d655b,
        metalness: 0.92,
        roughness: 0.28,
        envMapIntensity: 1,
    });

    /* 转盘 */
    const platterHeight = 0.22;
    const platterY = baseTop + platterHeight / 2;
    const platter = new THREE.Mesh(
        new THREE.CylinderGeometry(1.72, 1.74, platterHeight, 96),
        new THREE.MeshStandardMaterial({
            color: 0x161616,
            metalness: 0.86,
            roughness: 0.28,
            envMapIntensity: 1,
        }),
    );
    platter.position.set(0, platterY, 0.35);
    platter.castShadow = true;
    platter.receiveShadow = true;
    group.add(platter);

    const platterTopMaterial = new THREE.MeshStandardMaterial({
        color: 0x0e0e0f,
        metalness: 0.6,
        roughness: 0.38,
        envMapIntensity: 0.8,
    });
    const platterTop = new THREE.Mesh(new THREE.CircleGeometry(1.7, 96), platterTopMaterial);
    platterTop.rotation.x = -Math.PI / 2;
    platterTop.position.set(0, baseTop + platterHeight + 0.001, 0.35);
    platterTop.receiveShadow = true;
    group.add(platterTop);

    /* 转盘边缘：细密滚花 + 上下两道金属压边 */
    const knurlTexture = makeKnurlTexture(renderer);
    const knurl = new THREE.Mesh(
        new THREE.CylinderGeometry(1.735, 1.735, 0.15, 160, 1, true),
        new THREE.MeshStandardMaterial({
            map: knurlTexture,
            color: 0xffffff,
            metalness: 0.95,
            roughness: 0.24,
            envMapIntensity: 1.2,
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
    const vinylMaterial = new THREE.MeshPhysicalMaterial({
        map: grooveTexture,
        color: 0xffffff,
        metalness: 0.12,
        roughness: 0.32,
        clearcoat: 1,
        clearcoatRoughness: 0.12,
        envMapIntensity: 0.9,
    });
    const vinylSideMaterial = new THREE.MeshStandardMaterial({
        color: COLOR.vinyl,
        metalness: 0.45,
        roughness: 0.34,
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
        metalness: 0.06,
        roughness: 0.5,
    });
    const label = new THREE.Mesh(new THREE.CircleGeometry(0.5, 64), labelMaterial);
    label.rotation.x = -Math.PI / 2;
    label.position.y = 0.021;
    record.add(label);

    /* 标签上的偏心贴纸：黑胶的同心纹旋转几乎看不出来，这颗亮点是「在转」的视觉锚 */
    const sticker = new THREE.Mesh(
        new THREE.CircleGeometry(0.085, 24),
        new THREE.MeshStandardMaterial({
            color: 0xffe1b0,
            emissive: 0x8a4a26,
            emissiveIntensity: 0.7,
            roughness: 0.55,
        }),
    );
    sticker.rotation.x = -Math.PI / 2;
    sticker.position.set(0.33, 0.026, 0.12);
    record.add(sticker);

    /* 外圈再放一颗更亮的标记：盘面与标签都偏暗时，边缘的移动更容易被眼睛捕捉 */
    const edgeMark = new THREE.Mesh(
        new THREE.SphereGeometry(0.055, 16, 10),
        new THREE.MeshStandardMaterial({
            color: 0xfff1cf,
            emissive: 0xa65a2a,
            emissiveIntensity: 0.8,
            roughness: 0.4,
        }),
    );
    edgeMark.position.set(1.24, 0.06, 0.35);
    record.add(edgeMark);

    const vinylEdge = new THREE.Mesh(
        new THREE.TorusGeometry(1.55, 0.012, 8, 160),
        new THREE.MeshStandardMaterial({
            color: COLOR.vinylEdge,
            metalness: 0.72,
            roughness: 0.26,
        }),
    );
    vinylEdge.rotation.x = Math.PI / 2;
    vinylEdge.position.y = 0.001;
    record.add(vinylEdge);

    group.add(record);

    /* 盘面高光：不随唱片旋转——它属于灯，而不是唱片 */
    const sheenTexture = makeGlowTexture(renderer);
    const sheenMaterial = new THREE.MeshBasicMaterial({
        map: sheenTexture,
        color: 0xffc28a,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
    });
    const sheen = new THREE.Mesh(new THREE.CircleGeometry(1.53, 96), sheenMaterial);
    sheen.rotation.x = -Math.PI / 2;
    sheen.position.set(0, baseTop + platterHeight + 0.048, 0.35);
    group.add(sheen);

    /* 银色中轴 */
    const spindle = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.046, 0.19, 32), silver);
    spindle.position.set(0, baseTop + platterHeight + 0.128, 0.35);
    spindle.castShadow = true;
    group.add(spindle);
    const spindleCap = new THREE.Mesh(new THREE.SphereGeometry(0.045, 24, 12), silver);
    spindleCap.scale.y = 0.55;
    spindleCap.position.set(0, baseTop + platterHeight + 0.224, 0.35);
    group.add(spindleCap);

    /* 唱臂：右后方立柱 → 两段臂管 → 唱头，压在唱片右半侧 */
    const armBase = new THREE.Vector3(1.58, baseTop, -0.92);
    const pivot = new THREE.Mesh(
        new THREE.CylinderGeometry(0.24, 0.27, 0.09, 40),
        darkSilver,
    );
    pivot.position.set(armBase.x, baseTop + 0.045, armBase.z);
    pivot.castShadow = true;
    group.add(pivot);

    const pivotColumn = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.075, 0.3, 24), silver);
    pivotColumn.position.set(armBase.x, baseTop + 0.22, armBase.z);
    pivotColumn.castShadow = true;
    group.add(pivotColumn);

    const pivotTop = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.16, 0.07, 32), darkSilver);
    pivotTop.position.set(armBase.x, baseTop + 0.405, armBase.z);
    pivotTop.castShadow = true;
    group.add(pivotTop);

    const armStart = new THREE.Vector3(armBase.x, baseTop + 0.45, armBase.z);
    const armMid = new THREE.Vector3(1.16, baseTop + 0.41, -0.12);
    const armHead = new THREE.Vector3(0.66, baseTop + 0.35, 0.58);
    const armMaterial = new THREE.MeshStandardMaterial({
        color: 0x8a8175,
        metalness: 1,
        roughness: 0.2,
        envMapIntensity: 1.2,
    });
    const armOne = cylinderBetween(armStart, armMid, 0.03, 0.026, armMaterial, 20);
    const armTwo = cylinderBetween(armMid, armHead, 0.026, 0.022, armMaterial, 20);
    armOne.castShadow = true;
    armTwo.castShadow = true;
    group.add(armOne, armTwo);

    const joint = new THREE.Mesh(new THREE.SphereGeometry(0.045, 20, 12), armMaterial);
    joint.position.copy(armMid);
    group.add(joint);

    /* 配重 */
    const counterweight = cylinderBetween(
        new THREE.Vector3(armBase.x + 0.02, baseTop + 0.45, armBase.z - 0.03),
        new THREE.Vector3(armBase.x + 0.32, baseTop + 0.45, armBase.z - 0.36),
        0.105,
        0.115,
        new THREE.MeshStandardMaterial({
            color: 0x1b1917,
            metalness: 0.6,
            roughness: 0.42,
        }),
        24,
    );
    counterweight.castShadow = true;
    group.add(counterweight);

    const counterweightCap = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.03, 24), silver);
    counterweightCap.position.set(armBase.x + 0.33, baseTop + 0.45, armBase.z - 0.37);
    counterweightCap.quaternion.setFromUnitVectors(
        new THREE.Vector3(0, 1, 0),
        new THREE.Vector3(0.3, 0, -0.33).normalize(),
    );
    group.add(counterweightCap);

    /* 唱头：小盒 + 卡座 + 针尖 */
    const headShell = new THREE.Mesh(
        new THREE.BoxGeometry(0.22, 0.05, 0.17),
        new THREE.MeshStandardMaterial({
            color: 0x161413,
            metalness: 0.68,
            roughness: 0.32,
        }),
    );
    headShell.position.copy(armHead);
    headShell.rotation.y = Math.atan2(armHead.x - armMid.x, armHead.z - armMid.z);
    headShell.castShadow = true;
    group.add(headShell);

    const cartridge = new THREE.Mesh(
        new THREE.BoxGeometry(0.15, 0.07, 0.12),
        new THREE.MeshStandardMaterial({
            color: 0x6d2419,
            metalness: 0.2,
            roughness: 0.52,
        }),
    );
    cartridge.position.copy(armHead).add(new THREE.Vector3(0, -0.055, 0.015));
    cartridge.rotation.y = headShell.rotation.y;
    cartridge.castShadow = true;
    group.add(cartridge);

    const stylusTop = armHead.clone().add(new THREE.Vector3(0, -0.09, 0.035));
    const stylusBottom = new THREE.Vector3(0.64, baseTop + platterHeight + 0.05, 0.64);
    const stylus = cylinderBetween(stylusTop, stylusBottom, 0.008, 0.003, silver, 8);
    group.add(stylus);

    /* 前左侧的启动键与旋钮（材质各自克隆：悬停高亮只改这几个零件的 emissive）。
       顶面印上播放 / 上一首 / 下一首符号——它们就是控制键，不是装饰旋钮。 */
    const transportCap = (kind: 'play' | 'prev' | 'next') =>
        new THREE.MeshStandardMaterial({
            map: makeTransportTexture(renderer, kind),
            emissiveMap: makeTransportTexture(renderer, kind),
            emissive: 0xffffff,
            emissiveIntensity: 0.35,
            metalness: 0.35,
            roughness: 0.42,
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

    /* 功能键：键帽是实体建模（圆柱 + 图标贴图），装在**正面板**上而不是台面——
       台面中央被转盘盖住，放内侧会看不见；正面板朝镜头，六个键一排，像真实前级。 */
    const railLayout: {key: VinylRailKey; x: number}[] = [
        {key: 'favorites', x: -1.8},
        {key: 'recent', x: -1.25},
        {key: 'playlists', x: -0.7},
        {key: 'search', x: 0.7},
        {key: 'local', x: 1.25},
        {key: 'exit', x: 1.8},
    ];
    const railMaterials: Partial<Record<VinylRailKey, THREE.MeshStandardMaterial>> = {};
    for (const item of railLayout) {
        const capTexture = makeKeycapTexture(renderer, item.key);
        const capMaterial = new THREE.MeshStandardMaterial({
            map: capTexture,
            /* 图标自发光：左右两端在阴影里也能读清（暗场里靠工作灯不够） */
            emissiveMap: capTexture,
            emissive: 0xffffff,
            emissiveIntensity: 0.5,
            metalness: 0.12,
            roughness: 0.5,
        });
        const sideMaterial = new THREE.MeshStandardMaterial({
            color: 0x1b1917,
            metalness: 0.7,
            roughness: 0.34,
        });
        const key = new THREE.Mesh(
            new THREE.CylinderGeometry(0.075, 0.08, 0.03, 32),
            [sideMaterial, capMaterial, sideMaterial],
        );
        /* 圆面朝 +Z（正面板方向）：绕 X 轴转 90°，键帽是“嵌在面板上”的圆钮。
           底座外沿 z≈1.9（3.4 深 + 0.2 偏移），键帽中心放 1.94 才是**凸出面板**而不是陷在机身里。 */
        key.position.set(item.x, baseTop * 0.46, 1.94);
        key.rotation.x = Math.PI / 2;
        key.castShadow = true;
        key.receiveShadow = true;
        group.add(key);
        rail[item.key] = key;
        railMaterials[item.key] = capMaterial;
    }

    return {
        group,
        record,
        labelMaterial,
        labelTexture,
        /* 实体开关：沉浸页把播放控制贴在这三个位置（启动键 + 两个旋钮） */
        controls: {play: startButton, prev: knobs[0], next: knobs[1]},
        /* 功能键：收藏 / 最近 / 歌单 / 搜索 / 本地 / 退出 */
        rail,
        railMaterials,
        ledMaterial,
    };
}

/**
 * 功能键键帽贴图：深色圆底 + 暖色描边 + 图标。
 *
 * 图标是**画在贴图上的**（不是 HTML 叠层）：这样功能项真的是模型上的一排实体键，
 * 镜头转动 / 反射 / 阴影都跟按钮一起动。
 */
function makeKeycapTexture(renderer: THREE.WebGLRenderer, kind: VinylRailKey): THREE.CanvasTexture {
    const size = 256;
    const {canvas, ctx} = createCanvas(size, size);
    ctx.fillStyle = '#141210';
    ctx.fillRect(0, 0, size, size);

    /* 键帽压边 */
    ctx.strokeStyle = 'rgba(244, 229, 201, 0.5)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size * 0.46, 0, Math.PI * 2);
    ctx.stroke();

    const c = size / 2;
    ctx.strokeStyle = '#f4efe8';
    ctx.fillStyle = '#f4efe8';
    ctx.lineWidth = 12;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    switch (kind) {
        case 'favorites': {
            ctx.beginPath();
            ctx.moveTo(c, 176);
            ctx.bezierCurveTo(58, 122, 78, 66, c, 96);
            ctx.bezierCurveTo(178, 66, 198, 122, c, 176);
            ctx.stroke();
            break;
        }
        case 'recent': {
            ctx.beginPath();
            ctx.arc(c, c, 52, 0, Math.PI * 2);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(c, c - 30);
            ctx.lineTo(c, c);
            ctx.lineTo(c + 26, c + 14);
            ctx.stroke();
            break;
        }
        case 'playlists': {
            for (const offset of [-32, 0, 32]) {
                ctx.beginPath();
                ctx.moveTo(c - 34, c + offset);
                ctx.lineTo(c + 52, c + offset);
                ctx.stroke();
                ctx.beginPath();
                ctx.arc(c - 58, c + offset, 7, 0, Math.PI * 2);
                ctx.fill();
            }
            break;
        }
        case 'search': {
            ctx.beginPath();
            ctx.arc(c - 12, c - 12, 38, 0, Math.PI * 2);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(c + 16, c + 16);
            ctx.lineTo(c + 56, c + 56);
            ctx.stroke();
            break;
        }
        case 'local': {
            ctx.beginPath();
            ctx.moveTo(c - 64, c - 26);
            ctx.lineTo(c - 16, c - 26);
            ctx.lineTo(c - 2, c - 44);
            ctx.lineTo(c + 64, c - 44);
            ctx.lineTo(c + 64, c + 54);
            ctx.lineTo(c - 64, c + 54);
            ctx.closePath();
            ctx.stroke();
            break;
        }
        case 'exit': {
            ctx.beginPath();
            ctx.moveTo(c - 42, c - 42);
            ctx.lineTo(c + 42, c + 42);
            ctx.moveTo(c + 42, c - 42);
            ctx.lineTo(c - 42, c + 42);
            ctx.stroke();
            break;
        }
    }

    return textureFromCanvas(renderer, canvas);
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
function buildAlbum(renderer: THREE.WebGLRenderer): {group: THREE.Group; coverMaterial: THREE.MeshStandardMaterial; coverTexture: THREE.Texture} {
    const group = new THREE.Group();
    const coverTexture = makeCoverTexture(renderer);
    const coverMaterial = new THREE.MeshStandardMaterial({
        map: coverTexture,
        roughness: 0.82,
        metalness: 0.02,
        envMapIntensity: 0.35,
    });
    const sideMaterial = new THREE.MeshStandardMaterial({
        color: 0x24140f,
        roughness: 0.9,
        metalness: 0.02,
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
    onRailAction,
    railActiveKey = null,
}: VinylStageProps) {
    const {t} = useTranslation();
    const stageRef = useRef<HTMLDivElement | null>(null);
    const onStageStateRef = useRef(onStageState);
    onStageStateRef.current = onStageState;
    /** 3D 交互只读这里的最新回调，避免因 props 变化重建整个 WebGL 场景 */
    const actionRef = useRef({onTogglePlay, onPrev, onNext, onRailAction});
    actionRef.current = {onTogglePlay, onPrev, onNext, onRailAction};
    const railActiveRef = useRef<VinylRailKey | null>(railActiveKey);
    railActiveRef.current = railActiveKey;
    /** 场景里的功能键材质：light 效果与 active 高亮都改它，不重建场景 */
    const keyMaterialsRef = useRef<Partial<Record<VinylRailKey, THREE.MeshStandardMaterial>>>({});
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
        renderer.toneMappingExposure = 1.15;
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;

        const scene = new THREE.Scene();
        scene.fog = new THREE.FogExp2(0x120b08, 0.026);

        const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 80);

        /* 环境反射：程序化等距柱状图 → PMREM */
        const environmentSource = makeEnvironmentTexture(renderer);
        const pmrem = new THREE.PMREMGenerator(renderer);
        const environmentTarget = pmrem.fromEquirectangular(environmentSource);
        scene.environment = environmentTarget.texture;
        scene.environmentIntensity = 0.62;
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
                roughness: 0.58,
                metalness: 0.04,
                transparent: true,
                opacity: 0.4,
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
        const turntable = buildTurntable(renderer);
        const album = buildAlbum(renderer);
        /* 唱机靠左前、封套靠右后：在 16:9 的卡里拉开横向关系，避免主体缩成一条竖线 */
        turntable.group.position.x = -0.55;
        hero.add(turntable.group, album.group);
        scene.add(hero);

        keyMaterialsRef.current = turntable.railMaterials;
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
            action: {kind: 'transport'; value: 'play' | 'prev' | 'next'} | {kind: 'rail'; value: VinylRailKey},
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
            [0.26, 0.14, 0.26],
            {kind: 'transport', value: 'next'},
            highlightMaterial(turntable.controls.next),
        );
        for (const key of Object.keys(turntable.rail) as VinylRailKey[]) {
            const target = turntable.rail[key];
            if (!target) continue;
            registerHitbox(
                target,
                [0.24, 0.14, 0.24],
                {kind: 'rail', value: key},
                turntable.railMaterials[key] ?? null,
            );
        }

        /* 把「可换封面的两个材质」暴露给外部 effect（切歌时只换贴图，不重建场景） */
        coverRef.current.album = album.coverMaterial;
        coverRef.current.label = turntable.labelMaterial;
        coverRef.current.albumOriginal = album.coverTexture;
        coverRef.current.labelOriginal = turntable.labelTexture;
        /* 场景就绪后补一次封面：首帧可能比封面加载先到 */
        applyCoverRef.current?.();

        /* ---------------- 灯光 ---------------- */

        scene.add(new THREE.HemisphereLight(0xffc59a, 0x140b07, 0.52));
        scene.add(new THREE.AmbientLight(0x34170e, 0.42));

        const key = new THREE.SpotLight(COLOR.keyLight, 300, 30, 0.5, 0.88, 1.65);
        key.position.set(-5.2, 6.8, 4.9);
        key.target.position.set(0.25, 0.75, 0.1);
        key.castShadow = true;
        key.shadow.mapSize.set(1024, 1024);
        key.shadow.camera.near = 1;
        key.shadow.camera.far = 30;
        key.shadow.bias = -0.0006;
        key.shadow.normalBias = 0.02;
        key.shadow.radius = 3;
        scene.add(key, key.target);

        const rim = new THREE.PointLight(COLOR.rimLight, 18, 9, 2);
        rim.position.set(3.3, 2.2, -3.5);
        scene.add(rim);

        /* 冷色只做极轻的边缘分离，主调仍是暖色 */
        const edge = new THREE.DirectionalLight(COLOR.edgeLight, 0.32);
        edge.position.set(-4, 3, -3.5);
        scene.add(edge);

        /* 后景暖光晕：也让封套边缘从墙面上“浮”出来 */
        const glowTexture = makeGlowTexture(renderer);
        const glow = new THREE.Sprite(
            new THREE.SpriteMaterial({
                map: glowTexture,
                color: COLOR.glow,
                transparent: true,
                opacity: 0.32,
                depthWrite: false,
                blending: THREE.AdditiveBlending,
                toneMapped: false,
            }),
        );
        glow.position.set(1.95, 2.4, -3.95);
        glow.scale.set(7.4, 7.4, 1);
        scene.add(glow);

        const backGlow = new THREE.Sprite(
            new THREE.SpriteMaterial({
                map: glowTexture,
                color: 0xff5a2e,
                transparent: true,
                opacity: 0.13,
                depthWrite: false,
                blending: THREE.AdditiveBlending,
                toneMapped: false,
            }),
        );
        backGlow.position.set(-3.2, 2.1, -3.8);
        backGlow.scale.set(6.4, 6.4, 1);
        scene.add(backGlow);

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
        /* R145：参考照片是「坐在唱机前、镜头略高于唱片」的低机位；
           1.1 太俯（能看到整块转盘顶面），1.48 几乎与唱片平视，封套更直立、唱片更前景。 */
        const basePhi = 1.48;        const yawLimit = 0.3;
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

        const resize = () => {
            const rect = stage.getBoundingClientRect();
            const width = Math.max(1, Math.round(rect.width));
            const height = Math.max(1, Math.round(rect.height));
            if (width < 2 || height < 2) return;

            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            renderer.setPixelRatio(dpr);
            renderer.setSize(width, height, false);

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
        let pressed:
            | {
                  action: {kind: 'transport'; value: 'play' | 'prev' | 'next'} | {kind: 'rail'; value: VinylRailKey};
                  x: number;
                  y: number;
                  pointerId: number;
              }
            | null = null;
        let hoveredMaterial: THREE.MeshStandardMaterial | null = null;
        let hoverTick = 0;

        /** 可交互材质的基准色：悬停/激活只改 emissive，离开就回到这里 */
        const materialStates: {
            material: THREE.MeshStandardMaterial;
            baseColor: THREE.Color;
            baseIntensity: number;
            railKey?: VinylRailKey;
        }[] = [];
        const trackMaterial = (
            material: THREE.MeshStandardMaterial | null,
            railKey?: VinylRailKey,
        ) => {
            if (!material) return;
            if (materialStates.some((state) => state.material === material)) return;
            materialStates.push({
                material,
                baseColor: material.emissive.clone(),
                baseIntensity: material.emissiveIntensity,
                railKey,
            });
        };
        for (const key of Object.keys(turntable.railMaterials) as VinylRailKey[]) {
            trackMaterial(turntable.railMaterials[key] ?? null, key);
        }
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

        const pick = (event: PointerEvent) => {
            const rect = stage.getBoundingClientRect();
            if (rect.width < 2 || rect.height < 2) return null;
            pointerNdc.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
            pointerNdc.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
            raycaster.setFromCamera(pointerNdc, camera);
            const hits = raycaster.intersectObjects(interactives, false);
            return hits.length > 0 ? hits[0].object : null;
        };

        const updateHover = (event: PointerEvent) => {
            const hit = pick(event);
            hoveredMaterial = hit ? ((hit.userData.material as THREE.MeshStandardMaterial | null) ?? null) : null;
            stage.style.cursor = hit ? 'pointer' : '';
        };

        const fireAction = (action: {kind: 'transport'; value: 'play' | 'prev' | 'next'} | {kind: 'rail'; value: VinylRailKey}) => {
            playClick();
            if (action.kind === 'transport') {
                if (action.value === 'play') actionRef.current.onTogglePlay?.();
                else if (action.value === 'prev') actionRef.current.onPrev?.();
                else actionRef.current.onNext?.();
                return;
            }
            actionRef.current.onRailAction?.(action.value);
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
                /* 点实体键：不启动拖拽，按下即记录，抬起才判定点击 */
                pressed = {
                    action: hit.userData.action as
                        | {kind: 'transport'; value: 'play' | 'prev' | 'next'}
                        | {kind: 'rail'; value: VinylRailKey},
                    x: event.clientX,
                    y: event.clientY,
                    pointerId: event.pointerId,
                };
                stage.setPointerCapture(event.pointerId);
                return;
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

        /* ---------------- 渲染循环 ---------------- */

        const clock = new THREE.Clock();
        let disposed = false;
        const emissiveScratch = new THREE.Color();

        renderer.setAnimationLoop(() => {
            if (disposed) return;
            const delta = Math.min(clock.getDelta(), 0.05);

            /* 阻尼：拖拽是有惯性的，但幅度很小 */
            const easing = 1 - Math.exp(-delta * 7);
            yaw += (targetYaw - yaw) * easing;
            pitch += (targetPitch - pitch) * easing;
            hoverX += (pointerX - hoverX) * (1 - Math.exp(-delta * 4));
            hoverY += (pointerY - hoverY) * (1 - Math.exp(-delta * 4));

            if (!reduceMotion && playingRef.current) {
                /* 唱盘严格跟随播放态：暂停/未播放时停在当前角度（预备接口，
                   后续接主播放器时不需要再改场景）。速度比旧版更快，标签与
                   贴纸的偏心才看得出来。 */
                turntable.record.rotation.y = (turntable.record.rotation.y - delta * 1.05) % (Math.PI * 2);
                dust.rotation.y += delta * 0.008;
            }

            /* ---- 开关驱动建模：材质自发光 / 功能键工作灯 / 唱机 LED ----
               目标值全部来自页面（`railActiveKey`）或指针悬停，3D 自己不存状态；
               这里只做阻尼逼近，`prefers-reduced-motion` 时直接到位。 */
            const activeKey = railActiveRef.current;
            const ease = reduceMotion ? 1 : 1 - Math.exp(-delta * 10);
            for (const state of materialStates) {
                const active = !!state.railKey && state.railKey === activeKey;
                const hovered = hoveredMaterial === state.material;
                const targetIntensity = active ? 1.15 : hovered ? 0.85 : state.baseIntensity;
                emissiveScratch.setHex(active || hovered ? 0x6b4eff : state.baseColor.getHex());
                state.material.emissive.lerp(emissiveScratch, ease);
                state.material.emissiveIntensity +=
                    (targetIntensity - state.material.emissiveIntensity) * ease;
            }
            if (keyLightRef.current) {
                const lightTarget = activeKey ? 1.5 : hoveredMaterial ? 0.9 : 0.35;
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

            renderer.render(scene, camera);
        });

        return () => {
            disposed = true;
            renderer.setAnimationLoop(null);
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
