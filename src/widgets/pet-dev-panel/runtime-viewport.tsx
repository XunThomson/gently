import {useEffect, useRef, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {
    atlasUrl,
    dataUrl,
    type DraftAnimation,
    type DraftAsset,
    type DraftAtlas,
    type DraftLayout,
} from './draft';
import styles from './runtime-viewport.module.css';

interface Props {
    animation: DraftAnimation;
    animationIndex: number;
    assets: DraftAsset[];
    atlas: DraftAtlas | null;
    layout: DraftLayout;
    onFitChange: (patch: Partial<DraftAnimation>) => void;
    onDurationChange: (durations: string[]) => void;
    onFixLayout?: (frameWidth: number, frameHeight: number) => void;
    onLayoutChange?: (patch: Partial<DraftLayout>) => void;
}

interface Box {
    x: number;
    y: number;
    width: number;
    height: number;
}

interface AlphaBounds {
    x: number;
    y: number;
    width: number;
    height: number;
}

function clamp(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, value));
}

function handlePoints(box: Box) {
    const mx = box.x + box.width / 2;
    const my = box.y + box.height / 2;
    const x2 = box.x + box.width;
    const y2 = box.y + box.height;
    return [
        {name: 'nw', x: box.x, y: box.y, anchorX: 1, anchorY: 1, dx: -1, dy: -1},
        {name: 'n', x: mx, y: box.y, anchorX: 0.5, anchorY: 1, dx: 0, dy: -1},
        {name: 'ne', x: x2, y: box.y, anchorX: 0, anchorY: 1, dx: 1, dy: -1},
        {name: 'e', x: x2, y: my, anchorX: 0, anchorY: 0.5, dx: 1, dy: 0},
        {name: 'se', x: x2, y: y2, anchorX: 0, anchorY: 0, dx: 1, dy: 1},
        {name: 's', x: mx, y: y2, anchorX: 0.5, anchorY: 0, dx: 0, dy: 1},
        {name: 'sw', x: box.x, y: y2, anchorX: 1, anchorY: 0, dx: -1, dy: 1},
        {name: 'w', x: box.x, y: my, anchorX: 1, anchorY: 0.5, dx: -1, dy: 0},
    ];
}

function alphaBounds(
    image: HTMLImageElement,
    sx: number,
    sy: number,
    sw: number,
    sh: number,
): AlphaBounds | null {
    const width = Math.max(1, Math.round(sw));
    const height = Math.max(1, Math.round(sh));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', {willReadFrequently: true});
    if (!ctx) return null;
    ctx.drawImage(image, sx, sy, sw, sh, 0, 0, width, height);
    const data = ctx.getImageData(0, 0, width, height).data;
    let left = width;
    let top = height;
    let right = -1;
    let bottom = -1;
    for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
            if (data[(y * width + x) * 4 + 3] <= 8) continue;
            if (x < left) left = x;
            if (y < top) top = y;
            if (x > right) right = x;
            if (y > bottom) bottom = y;
        }
    }
    if (right < left || bottom < top) return null;
    return {x: left, y: top, width: right - left + 1, height: bottom - top + 1};
}

/**
 * 2D 运行时视口：按当前动画的帧长播放、拖拽本体改 fit.offset、角柄改 fit.scale。
 *
 * 这不是"表单预览"：画布用真实图集格子 / 媒体自然尺寸绘制，叠加网格、选中框、
 * 透明像素命中框与帧时间轴；对 sprite 动画按 frameMs 实时推进。
 */
export function RuntimeViewport({
    animation,
    animationIndex,
    assets,
    atlas,
    layout,
    onFitChange,
    onDurationChange,
    onFixLayout,
    onLayoutChange,
}: Props) {
    const {t} = useTranslation();
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const wrapRef = useRef<HTMLDivElement>(null);
    const imageRef = useRef<HTMLImageElement | null>(null);
    const bodyRef = useRef<Box | null>(null);
    const boundsCache = useRef(new Map<string, AlphaBounds | null>());
    const [image, setImage] = useState<HTMLImageElement | null>(null);
    const [frame, setFrame] = useState(0);
    const [bodyBox, setBodyBox] = useState<Box | null>(null);
    const [playing, setPlaying] = useState(true);
    const [zoom, setZoom] = useState(1);
    const [pan, setPan] = useState({x: 0, y: 0});
    const [showGrid, setShowGrid] = useState(true);
    const [showHitbox, setShowHitbox] = useState(true);
    const [sheetMode, setSheetMode] = useState(false);
    const [cropDrag, setCropDrag] = useState<null | 'offset' | 'width' | 'height'>(null);
    const [drag, setDrag] = useState<null | {
        mode: 'move' | 'scale' | 'pan' | 'anchor';
        startX: number;
        startY: number;
        offsetX: number;
        offsetY: number;
        scale: number;
        panX: number;
        panY: number;
        handle?: string;
        anchorX?: number;
        anchorY?: number;
        startBox?: Box;
    }>(null);
    const [viewport, setViewport] = useState({width: 720, height: 340});

    const asset = animation.mediaFile
        ? assets.find((item) => item.file === animation.mediaFile) ?? null
        : null;
    const source = asset ? dataUrl(asset) : atlas ? atlasUrl(atlas) : null;
    const gridColumns = Math.max(1, Number(layout.columns) || 1);
    const gridRows = Math.max(1, Number(layout.rows) || 1);
    const derivedCellWidth = image ? image.naturalWidth / gridColumns : 0;
    const derivedCellHeight = image ? image.naturalHeight / gridRows : 0;
    const configuredCellWidth = Number(layout.frameWidth) || derivedCellWidth;
    const configuredCellHeight = Number(layout.frameHeight) || derivedCellHeight;
    const layoutMismatch =
        Boolean(image) &&
        layout.enabled &&
        (Math.abs(configuredCellWidth * gridColumns - (image?.naturalWidth ?? 0)) > 1 ||
            Math.abs(configuredCellHeight * gridRows - (image?.naturalHeight ?? 0)) > 1);
    const cellWidth =
        layout.autoFit && layoutMismatch ? derivedCellWidth : configuredCellWidth;
    const cellHeight =
        layout.autoFit && layoutMismatch ? derivedCellHeight : configuredCellHeight;
    const cellOriginX = layout.autoFit && layoutMismatch ? 0 : Math.max(0, Number(layout.offsetX) || 0);
    const cellOriginY = layout.autoFit && layoutMismatch ? 0 : Math.max(0, Number(layout.offsetY) || 0);
    const cellSpacingX = layout.autoFit && layoutMismatch ? 0 : Math.max(0, Number(layout.spacingX) || 0);
    const cellSpacingY = layout.autoFit && layoutMismatch ? 0 : Math.max(0, Number(layout.spacingY) || 0);
    const sheetScale = image
        ? Math.min(
              (viewport.width - 32) / Math.max(1, image.naturalWidth),
              (viewport.height - 32) / Math.max(1, image.naturalHeight),
          ) * zoom
        : 0;
    const sheetX = image
        ? viewport.width / 2 - (image.naturalWidth * sheetScale) / 2 + pan.x
        : 0;
    const sheetY = image
        ? viewport.height / 2 - (image.naturalHeight * sheetScale) / 2 + pan.y
        : 0;
    const selectedRow = Math.max(
        0,
        Math.min(
            gridRows - 1,
            animation.row.trim() === '' ? animationIndex : Number(animation.row) || 0,
        ),
    );
    const cellScreen = {
        x: sheetX + (cellOriginX + (frame % gridColumns) * (cellWidth + cellSpacingX)) * sheetScale,
        y: sheetY + (cellOriginY + selectedRow * (cellHeight + cellSpacingY)) * sheetScale,
        width: cellWidth * sheetScale,
        height: cellHeight * sheetScale,
    };

    useEffect(() => {
        if (!source) {
            imageRef.current = null;
            setImage(null);
            return;
        }
        const next = new Image();
        next.onload = () => {
            imageRef.current = next;
            boundsCache.current.clear();
            setImage(next);
        };
        next.onerror = () => {
            imageRef.current = null;
            setImage(null);
        };
        next.src = source;
        return () => {
            next.onload = null;
            next.onerror = null;
        };
    }, [source]);

    useEffect(() => {
        setFrame(0);
        boundsCache.current.clear();
    }, [animation.id]);

    useEffect(() => {
        const element = wrapRef.current;
        if (!element) return;
        const observer = new ResizeObserver((entries) => {
            const rect = entries[0]?.contentRect;
            if (rect) setViewport({width: Math.max(240, rect.width), height: Math.max(240, rect.height)});
        });
        observer.observe(element);
        return () => observer.disconnect();
    }, []);

    useEffect(() => {
        if (!playing || !image || asset) return;
        const count = Math.max(1, Math.round(Number(animation.frames) || 1));
        if (count <= 1) return;
        const baseMs = Math.max(16, Number(animation.frameMs) || 120);
        const durations = Array.from({length: count}, (_, index) => {
            const value = animation.frameDurations?.[index];
            return Math.max(16, Number(value) || baseMs);
        });
        const offsets: number[] = [0];
        for (let index = 0; index < count; index += 1) {
            offsets.push(offsets[index] + durations[index]);
        }
        const total = offsets[count];
        const start = performance.now() - offsets[Math.min(frame, count - 1)];
        let raf = 0;
        const tick = (now: number) => {
            let elapsed = now - start;
            if (animation.loop) {
                elapsed %= total;
            } else {
                elapsed = Math.min(elapsed, total - 1);
            }
            let next = 0;
            while (next < count - 1 && elapsed >= offsets[next + 1]) next += 1;
            setFrame(next);
            if (!animation.loop && now - start >= total) {
                setFrame(count - 1);
                return;
            }
            raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
        // frame intentionally not in deps: the ticker owns progression.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [
        playing,
        image,
        asset,
        animation.frames,
        animation.frameMs,
        animation.frameDurations,
        animation.loop,
        animation.id,
    ]);

    useEffect(() => {
        const count = asset ? 1 : Math.max(1, Math.round(Number(animation.frames) || 1));
        setFrame((value) => Math.min(value, count - 1));
    }, [asset, animation.frames]);

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const width = viewport.width;
        const height = viewport.height;
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, width, height);

        /* 背景网格：与缩放无关的 24px 方格，用来判断位置。 */
        ctx.fillStyle = '#171a21';
        ctx.fillRect(0, 0, width, height);
        ctx.strokeStyle = '#232833';
        ctx.lineWidth = 1;
        for (let x = 0; x < width; x += 24) {
            ctx.beginPath();
            ctx.moveTo(x + 0.5, 0);
            ctx.lineTo(x + 0.5, height);
            ctx.stroke();
        }
        for (let y = 0; y < height; y += 24) {
            ctx.beginPath();
            ctx.moveTo(0, y + 0.5);
            ctx.lineTo(width, y + 0.5);
            ctx.stroke();
        }

        const centerX = width / 2 + pan.x;
        const centerY = height / 2 + pan.y;
        ctx.strokeStyle = '#3b4352';
        ctx.beginPath();
        ctx.moveTo(centerX - 12, centerY + 0.5);
        ctx.lineTo(centerX + 12, centerY + 0.5);
        ctx.moveTo(centerX + 0.5, centerY - 12);
        ctx.lineTo(centerX + 0.5, centerY + 12);
        ctx.stroke();

        if (!image) {
            bodyRef.current = null;
            setBodyBox(null);
            return;
        }

        if (sheetMode) {
            bodyRef.current = null;
            setBodyBox(null);
            ctx.imageSmoothingEnabled = false;
            ctx.drawImage(
                image,
                sheetX,
                sheetY,
                image.naturalWidth * sheetScale,
                image.naturalHeight * sheetScale,
            );
            const gridWidth =
                (cellWidth * gridColumns + cellSpacingX * Math.max(0, gridColumns - 1)) *
                sheetScale;
            const gridHeight =
                (cellHeight * gridRows + cellSpacingY * Math.max(0, gridRows - 1)) *
                sheetScale;
            const originScreenX = sheetX + cellOriginX * sheetScale;
            const originScreenY = sheetY + cellOriginY * sheetScale;
            if (showGrid) {
                ctx.strokeStyle = 'rgba(139, 107, 255, 0.55)';
                ctx.lineWidth = 1;
                for (let column = 0; column <= gridColumns; column += 1) {
                    const x =
                        originScreenX +
                        column * (cellWidth + cellSpacingX) * sheetScale;
                    ctx.beginPath();
                    ctx.moveTo(x, originScreenY);
                    ctx.lineTo(x, originScreenY + gridHeight);
                    ctx.stroke();
                }
                for (let row = 0; row <= gridRows; row += 1) {
                    const y =
                        originScreenY +
                        row * (cellHeight + cellSpacingY) * sheetScale;
                    ctx.beginPath();
                    ctx.moveTo(originScreenX, y);
                    ctx.lineTo(originScreenX + gridWidth, y);
                    ctx.stroke();
                }
            }
            ctx.fillStyle = 'rgba(139, 107, 255, 0.18)';
            ctx.fillRect(cellScreen.x, cellScreen.y, cellScreen.width, cellScreen.height);
            ctx.strokeStyle = '#8b6bff';
            ctx.lineWidth = 2;
            ctx.strokeRect(cellScreen.x, cellScreen.y, cellScreen.width, cellScreen.height);
            if (showHitbox) {
                ctx.strokeStyle = 'rgba(255, 110, 110, 0.9)';
                ctx.setLineDash([4, 3]);
                ctx.strokeRect(cellScreen.x, cellScreen.y, cellScreen.width, cellScreen.height);
                ctx.setLineDash([]);
            }
            /* 裁切控制点：偏移（左上）、格宽（右中）、格高（下中）。 */
            const cropHandles = [
                {name: 'offset', x: originScreenX, y: originScreenY},
                {name: 'width', x: originScreenX + cellWidth * sheetScale, y: originScreenY + (cellHeight * sheetScale) / 2},
                {name: 'height', x: originScreenX + (cellWidth * sheetScale) / 2, y: originScreenY + cellHeight * sheetScale},
            ];
            for (const handle of cropHandles) {
                ctx.fillStyle = handle.name === 'offset' ? '#ffd166' : '#8b6bff';
                ctx.beginPath();
                ctx.arc(handle.x, handle.y, 7, 0, Math.PI * 2);
                ctx.fill();
                ctx.strokeStyle = '#171a21';
                ctx.lineWidth = 2;
                ctx.stroke();
            }
            return;
        }

        const frames = Math.max(1, Math.round(Number(animation.frames) || 1));
        let sourceWidth = image.naturalWidth;
        let sourceHeight = image.naturalHeight;
        let sourceX = 0;
        let sourceY = 0;
        if (!asset) {
            if (layout.enabled) {
                const columns = gridColumns;
                const rows = gridRows;
                const row = Math.max(
                    0,
                    Math.min(rows - 1, animation.row.trim() === '' ? animationIndex : Number(animation.row) || 0),
                );
                sourceWidth = Math.max(1, cellWidth || sourceWidth);
                sourceHeight = Math.max(1, cellHeight || sourceHeight);
                sourceX = cellOriginX + (frame % columns) * (sourceWidth + cellSpacingX);
                sourceY = cellOriginY + row * (sourceHeight + cellSpacingY);
            } else {
                sourceWidth = image.naturalWidth / frames;
                sourceHeight = image.naturalHeight;
                sourceX = frame * sourceWidth;
                sourceY = 0;
            }
        }

        const fitScale = Math.max(0.05, Number(animation.fitScale) || 1);
        const drawScale = fitScale * zoom;
        const drawWidth = sourceWidth * drawScale;
        const drawHeight = sourceHeight * drawScale;
        const offsetX = (Number(animation.fitOffsetX) || 0) * zoom;
        const offsetY = (Number(animation.fitOffsetY) || 0) * zoom;
        const box: Box = {
            x: centerX - drawWidth / 2 + offsetX,
            y: centerY - drawHeight / 2 + offsetY,
            width: drawWidth,
            height: drawHeight,
        };
        bodyRef.current = box;
        setBodyBox(box);

        if (!asset) {
            ctx.imageSmoothingEnabled = true;
            ctx.drawImage(
                image,
                sourceX,
                sourceY,
                sourceWidth,
                sourceHeight,
                box.x,
                box.y,
                box.width,
                box.height,
            );
        } else {
            ctx.fillStyle = '#202631';
            ctx.fillRect(box.x, box.y, box.width, box.height);
        }

        if (showGrid && !asset) {
            ctx.strokeStyle = 'rgba(139, 107, 255, 0.35)';
            ctx.lineWidth = 1;
            const columns = layout.enabled ? Math.max(1, Number(layout.columns) || 1) : frames;
            for (let i = 1; i < columns; i += 1) {
                const x = box.x + (box.width / columns) * i;
                ctx.beginPath();
                ctx.moveTo(x, box.y);
                ctx.lineTo(x, box.y + box.height);
                ctx.stroke();
            }
            if (layout.enabled) {
                const rows = Math.max(1, Number(layout.rows) || 1);
                for (let i = 1; i < rows; i += 1) {
                    const y = box.y + (box.height / rows) * i;
                    ctx.beginPath();
                    ctx.moveTo(box.x, y);
                    ctx.lineTo(box.x + box.width, y);
                    ctx.stroke();
                }
            }
        }

        if (showHitbox) {
            const key = `${sourceX}:${sourceY}:${sourceWidth}:${sourceHeight}:${image.naturalWidth}x${image.naturalHeight}`;
            let bounds = boundsCache.current.get(key);
            if (bounds === undefined) {
                bounds = alphaBounds(image, sourceX, sourceY, sourceWidth, sourceHeight);
                if (boundsCache.current.size > 64) boundsCache.current.clear();
                boundsCache.current.set(key, bounds);
            }
            if (bounds) {
                const sx = box.width / sourceWidth;
                const sy = box.height / sourceHeight;
                ctx.strokeStyle = 'rgba(255, 110, 110, 0.9)';
                ctx.lineWidth = 1;
                ctx.setLineDash([4, 3]);
                ctx.strokeRect(
                    box.x + bounds.x * sx,
                    box.y + bounds.y * sy,
                    bounds.width * sx,
                    bounds.height * sy,
                );
                ctx.setLineDash([]);
            }
        }

        /* 选中框、八个边界柄与锚点。 */
        ctx.strokeStyle = '#8b6bff';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(box.x, box.y, box.width, box.height);
        ctx.fillStyle = '#8b6bff';
        for (const handle of handlePoints(box)) {
            ctx.fillRect(handle.x - 4, handle.y - 4, 8, 8);
        }
        const anchorX = clamp(Number(animation.anchorX) || 0.5, 0, 1);
        const anchorY = clamp(Number(animation.anchorY) || 0.5, 0, 1);
        const anchorScreenX = box.x + box.width * anchorX;
        const anchorScreenY = box.y + box.height * anchorY;
        ctx.strokeStyle = '#ffd166';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(anchorScreenX, anchorScreenY, 7, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(anchorScreenX - 11, anchorScreenY);
        ctx.lineTo(anchorScreenX + 11, anchorScreenY);
        ctx.moveTo(anchorScreenX, anchorScreenY - 11);
        ctx.lineTo(anchorScreenX, anchorScreenY + 11);
        ctx.stroke();
    }, [
        image,
        frame,
        viewport,
        zoom,
        pan,
        showGrid,
        showHitbox,
        sheetMode,
        layout.enabled,
        layout.autoFit,
        layout.frameWidth,
        layout.frameHeight,
        layout.columns,
        layout.rows,
        layout.offsetX,
        layout.offsetY,
        layout.spacingX,
        layout.spacingY,
        animation,
        animationIndex,
        asset,
    ]);

    const clampZoom = (value: number) => clamp(value, 0.25, 4);

    const handleWheel = (event: React.WheelEvent<HTMLCanvasElement>) => {
        event.preventDefault();
        setZoom((value) => clampZoom(value * (event.deltaY > 0 ? 0.9 : 1.1)));
    };

    const onPointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
        const canvas = canvasRef.current;
        const box = bodyRef.current;
        if (!canvas) return;
        canvas.setPointerCapture(event.pointerId);
        const rect = canvas.getBoundingClientRect();
        const x = event.clientX - rect.left;
        const y = event.clientY - rect.top;
        const offsetX = Number(animation.fitOffsetX) || 0;
        const offsetY = Number(animation.fitOffsetY) || 0;
        const fitScale = Number(animation.fitScale) || 1;
        if (sheetMode) {
            const originScreenX = sheetX + cellOriginX * sheetScale;
            const originScreenY = sheetY + cellOriginY * sheetScale;
            const cropHandle = [
                {name: 'offset' as const, x: originScreenX, y: originScreenY},
                {
                    name: 'width' as const,
                    x: originScreenX + cellWidth * sheetScale,
                    y: originScreenY + (cellHeight * sheetScale) / 2,
                },
                {
                    name: 'height' as const,
                    x: originScreenX + (cellWidth * sheetScale) / 2,
                    y: originScreenY + cellHeight * sheetScale,
                },
            ].find((item) => Math.hypot(x - item.x, y - item.y) <= 14);
            if (cropHandle) {
                setCropDrag(cropHandle.name);
                return;
            }
            setDrag({
                mode: 'pan',
                startX: x,
                startY: y,
                offsetX,
                offsetY,
                scale: fitScale,
                panX: pan.x,
                panY: pan.y,
            });
            return;
        }
        if (event.button === 1 || event.altKey) {
            setDrag({
                mode: 'pan',
                startX: x,
                startY: y,
                offsetX,
                offsetY,
                scale: fitScale,
                panX: pan.x,
                panY: pan.y,
            });
            return;
        }
        if (box) {
            const ax = clamp(Number(animation.anchorX) || 0.5, 0, 1);
            const ay = clamp(Number(animation.anchorY) || 0.5, 0, 1);
            const anchorScreenX = box.x + box.width * ax;
            const anchorScreenY = box.y + box.height * ay;
            if (Math.hypot(x - anchorScreenX, y - anchorScreenY) <= 12) {
                setDrag({
                    mode: 'anchor',
                    startX: x,
                    startY: y,
                    offsetX,
                    offsetY,
                    scale: fitScale,
                    panX: pan.x,
                    panY: pan.y,
                    anchorX: ax,
                    anchorY: ay,
                    startBox: box,
                });
                return;
            }
            const handle = handlePoints(box).find(
                (item) => Math.abs(x - item.x) <= 12 && Math.abs(y - item.y) <= 12,
            );
            if (handle) {
                setDrag({
                    mode: 'scale',
                    startX: x,
                    startY: y,
                    offsetX,
                    offsetY,
                    scale: fitScale,
                    panX: pan.x,
                    panY: pan.y,
                    handle: handle.name,
                    anchorX: handle.anchorX,
                    anchorY: handle.anchorY,
                    startBox: box,
                });
                return;
            }
            if (x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height) {
                setDrag({
                    mode: 'move',
                    startX: x,
                    startY: y,
                    offsetX,
                    offsetY,
                    scale: fitScale,
                    panX: pan.x,
                    panY: pan.y,
                    anchorX: ax,
                    anchorY: ay,
                    startBox: box,
                });
                return;
            }
        }
        setDrag({
            mode: 'pan',
            startX: x,
            startY: y,
            offsetX,
            offsetY,
            scale: fitScale,
            panX: pan.x,
            panY: pan.y,
        });
    };

    const onPointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
        if (cropDrag) {
            const rect = event.currentTarget.getBoundingClientRect();
            const x = event.clientX - rect.left;
            const y = event.clientY - rect.top;
            const imageX = (x - sheetX) / Math.max(0.0001, sheetScale);
            const imageY = (y - sheetY) / Math.max(0.0001, sheetScale);
            if (cropDrag === 'offset') {
                onLayoutChange?.({
                    offsetX: String(Math.max(0, Math.round(imageX))),
                    offsetY: String(Math.max(0, Math.round(imageY))),
                });
            } else if (cropDrag === 'width') {
                onLayoutChange?.({
                    frameWidth: String(
                        Math.max(1, Math.round(imageX - cellOriginX)),
                    ),
                });
            } else {
                onLayoutChange?.({
                    frameHeight: String(
                        Math.max(1, Math.round(imageY - cellOriginY)),
                    ),
                });
            }
            return;
        }
        if (!drag) return;
        const rect = event.currentTarget.getBoundingClientRect();
        const x = event.clientX - rect.left;
        const y = event.clientY - rect.top;
        const dx = x - drag.startX;
        const dy = y - drag.startY;
        if (drag.mode === 'move') {
            onFitChange({
                fitOffsetX: String(Math.round(drag.offsetX + dx / zoom)),
                fitOffsetY: String(Math.round(drag.offsetY + dy / zoom)),
            });
        } else if (drag.mode === 'scale' && drag.startBox) {
            const handle = handlePoints(drag.startBox).find((item) => item.name === drag.handle);
            const dirX = handle?.dx ?? 0;
            const dirY = handle?.dy ?? 0;
            const delta = (dx * dirX + dy * dirY) / 180;
            const next = clamp(drag.scale + delta, 0.1, 4);
            const ratio = next / drag.scale;
            const anchorX = drag.anchorX ?? 0.5;
            const anchorY = drag.anchorY ?? 0.5;
            const box = drag.startBox;
            onFitChange({
                fitScale: next.toFixed(3),
                fitOffsetX: String(
                    Math.round(drag.offsetX + (box.width * (ratio - 1) * (0.5 - anchorX)) / zoom),
                ),
                fitOffsetY: String(
                    Math.round(drag.offsetY + (box.height * (ratio - 1) * (0.5 - anchorY)) / zoom),
                ),
            });
        } else if (drag.mode === 'anchor' && drag.startBox) {
            const box = drag.startBox;
            onFitChange({
                anchorX: clamp((x - box.x) / Math.max(1, box.width), 0, 1).toFixed(3),
                anchorY: clamp((y - box.y) / Math.max(1, box.height), 0, 1).toFixed(3),
            });
        } else {
            setPan({x: drag.panX + dx, y: drag.panY + dy});
        }
    };

    const onPointerUp = (event: React.PointerEvent<HTMLCanvasElement>) => {
        setDrag(null);
        setCropDrag(null);
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
        }
    };

    const frameCount = asset ? 1 : Math.max(1, Math.round(Number(animation.frames) || 1));
    const currentFrameMs = animation.frameDurations?.[frame] ?? animation.frameMs;
    const setFrameDuration = (value: string) => {
        const durations = Array.from({length: frameCount}, (_, index) =>
            animation.frameDurations?.[index] ?? animation.frameMs,
        );
        durations[Math.min(frame, frameCount - 1)] = value;
        onDurationChange(durations);
    };

    return (
        <section className={styles.viewportCard}>
            <header className={styles.header}>
                <div className={styles.heading}>
                    <strong>{animation.name || t('pet.studio.unnamed')}</strong>
                    <span>
                        {asset ? t('pet.studio.mediaLabel', {file: asset.file}) : t('pet.studio.spriteLabel')}
                    </span>
                </div>
                <div className={styles.controls}>
                    <label className={styles.check}>
                        <input type="checkbox" checked={showGrid} onChange={(event) => setShowGrid(event.target.checked)}/>
                        {t('pet.studio.grid')}
                    </label>
                    <label className={styles.check}>
                        <input type="checkbox" checked={showHitbox} onChange={(event) => setShowHitbox(event.target.checked)}/>
                        {t('pet.studio.hitbox')}
                    </label>
                    <button type="button" className={styles.iconButton} onClick={() => setZoom((value) => clampZoom(value / 1.2))} aria-label={t('pet.studio.zoomOut')}>−</button>
                    <span className={styles.zoom}>{Math.round(zoom * 100)}%</span>
                    <button type="button" className={styles.iconButton} onClick={() => setZoom((value) => clampZoom(value * 1.2))} aria-label={t('pet.studio.zoomIn')}>+</button>
                    <button type="button" className={styles.button} onClick={() => { setZoom(1); setPan({x: 0, y: 0}); }}>
                        {t('pet.studio.resetView')}
                    </button>
                    <button type="button" className={styles.button} onClick={() => setSheetMode((value) => !value)}>
                        {t(sheetMode ? 'pet.studio.previewMode' : 'pet.studio.sheetMode')}
                    </button>
                </div>
            </header>
            {layoutMismatch && image && (
                <div className={styles.warning}>
                    <span>
                        {t(
                            layout.autoFit ? 'pet.studio.layoutMismatch' : 'pet.studio.layoutMismatchManual',
                            {
                                actualW: Math.round(derivedCellWidth),
                                actualH: Math.round(derivedCellHeight),
                                configuredW: Math.round(configuredCellWidth),
                                configuredH: Math.round(configuredCellHeight),
                            },
                        )}
                    </span>
                    <button
                        type="button"
                        className={styles.button}
                        onClick={() =>
                            onFixLayout?.(
                                Math.round(derivedCellWidth),
                                Math.round(derivedCellHeight),
                            )
                        }
                    >
                        {t('pet.studio.layoutFix')}
                    </button>
                </div>
            )}
            <div ref={wrapRef} className={styles.stage}>
                <canvas
                    ref={canvasRef}
                    className={styles.canvas}
                    style={{width: viewport.width, height: viewport.height}}
                    onWheel={handleWheel}
                    onPointerDown={onPointerDown}
                    onPointerMove={onPointerMove}
                    onPointerUp={onPointerUp}
                    onPointerCancel={onPointerUp}
                />
                {asset && image && bodyBox && (
                    <img
                        className={styles.mediaOverlay}
                        src={dataUrl(asset)}
                        alt={asset.file}
                        style={{
                            left: bodyBox.x,
                            top: bodyBox.y,
                            width: bodyBox.width,
                            height: bodyBox.height,
                        }}
                    />
                )}
            </div>
            <footer className={styles.timeline}>
                <button type="button" className={styles.iconButton} onClick={() => setFrame((value) => (value - 1 + frameCount) % frameCount)} aria-label={t('pet.studio.prevFrame')}>‹</button>
                <button type="button" className={styles.playButton} onClick={() => setPlaying((value) => !value)}>
                    {playing && !asset ? '❚❚' : '▶'}
                </button>
                <button type="button" className={styles.iconButton} onClick={() => setFrame((value) => (value + 1) % frameCount)} aria-label={t('pet.studio.nextFrame')}>›</button>
                <div className={styles.frames}>
                    {Array.from({length: frameCount}, (_, index) => (
                        <button
                            key={index}
                            type="button"
                            className={styles.frameDot}
                            data-active={frame === index}
                            data-key={Boolean(animation.frameDurations?.[index])}
                            onClick={() => {
                                setFrame(index);
                                setPlaying(false);
                            }}
                            aria-label={t('pet.studio.frame', {index: index + 1})}
                        >
                            {index + 1}
                        </button>
                    ))}
                </div>
                <label className={styles.keyframeField}>
                    <span>{t('pet.studio.frameKey')}</span>
                    <input
                        type="number"
                        min={16}
                        value={currentFrameMs}
                        onChange={(event) => setFrameDuration(event.target.value)}
                    />
                </label>
                <span className={styles.frameInfo}>
                    {t('pet.studio.frameInfo', {frame: frame + 1, count: frameCount, ms: currentFrameMs})}
                </span>
            </footer>
        </section>
    );
}
