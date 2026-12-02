/**
 * 宠物窗口的宿主侧能力（`src-tauri/src/pet_watch.rs` 的 Electron 移植）。
 *
 * 三件事（60ms 一拍）：
 * 1. 光标相对**精灵本体中心**的 16 向角度，变化时发 `gently:pet:look`；
 * 2. 光标是否落在前端登记的可交互区域里，不在就 `setIgnoreMouseEvents(true)`；
 * 3. 走动开着时把窗口沿屏幕横向挪动，并告诉宠物「往哪边走」。
 *
 * 与 Tauri 版的差异只在单位：那边用物理像素，这里全程 DIP（渲染层适配层同样把
 * `scaleFactor()` 固定为 1），所以「CSS 像素 = DIP」直接比较，没有第二套换算。
 *
 * 边界（与 Tauri 版逐条一致）：
 * - 手动锁定优先：锁定后无论光标在哪都穿透；
 * - 拖动期间宿主不插手穿透与位置；
 * - 菜单打开时保持可点击、暂停走动；
 * - 走动受**当前动画的位移能力**门控（`pet.tick` 的 `frame.motion`）；
 * - 事件名遵守 Tauri 字符集（只允许字母数字与 `- / : _`）。
 */

import {screen} from 'electron';
import type {WindowManager} from './windows';

const POLL_MS = 60;
const PET_WINDOW = 'pet' as const;

const EVENTS = {
    look: 'gently:pet:look',
    walk: 'gently:pet:walk',
    hitbox: 'gently:pet:hitbox',
    lock: 'gently:pet:lock',
    roam: 'gently:pet:roam',
    dragging: 'gently:pet:dragging',
    menu: 'gently:pet:menu',
} as const;

interface Rect {
    x: number;
    y: number;
    width: number;
    height: number;
}

/** 当前动画的位移能力（与 `pet-core::Motion` 对应）。 */
export type PetMotion = 'none' | 'walk' | 'crawl';

const WALK_STEP_PX = 4;
const WALK_MIN_DISTANCE_PX = 120;
const REST_MIN_TICKS = 300;
const REST_MAX_TICKS = 700;
const PAUSE_AFTER_TICKS = 10;
const WALK_HOLD_LIMIT_TICKS = 100;

type WalkDecision = 'move' | 'hold' | 'give-up';

/** 纯函数：由「动画能力 + 是否允许走动 + 已被挡拍数」决定这一步怎么走（与 Rust 同规则）。 */
export function walkDecision(motion: PetMotion, roam: boolean, blockedTicks: number): WalkDecision {
    if (!roam) return 'give-up';
    if (motion === 'walk' || motion === 'crawl') return 'move';
    return blockedTicks >= WALK_HOLD_LIMIT_TICKS ? 'give-up' : 'hold';
}

/** 纯函数：光标是否落在任意一块可交互区域里。 */
export function insideAny(x: number, y: number, rects: Rect[]): boolean {
    return rects.some((rect) => insideRect(x, y, rect));
}

function insideRect(x: number, y: number, rect: Rect): boolean {
    return (
        x >= rect.x &&
        x <= rect.x + rect.width &&
        y >= rect.y &&
        y <= rect.y + rect.height
    );
}

/** 纯函数：看向方向的原点（优先精灵本体中心，没有就退回窗口中心）。 */
export function lookOrigin(body: Rect | null, width: number, height: number): {x: number; y: number} {
    if (body) return {x: body.x + body.width / 2, y: body.y + body.height / 2};
    return {x: width / 2, y: height / 2};
}

export class PetWatcher {
    private timer: NodeJS.Timeout | null = null;
    private hitbox: Rect[] | null = null;
    private body: Rect | null = null;
    private locked = false;
    private roam = false;
    private dragging = false;
    private menuOpen = false;
    private ignoring = -1;
    private lastDirection = -1;
    private walkDirection = 0;
    private motion: PetMotion = 'none';
    private insideStreak = 0;

    /* 走动状态 */
    private target: number | null = null;
    private tick = 0;
    private nextWalkAt = 120;
    private blockedWalkTicks = 0;
    private rng = 0x9e3779b9;

    constructor(private readonly windows: WindowManager) {}

    start(): void {
        if (this.timer) return;
        this.timer = setInterval(() => this.poll(), POLL_MS);
    }

    stop(): void {
        if (this.timer) {
            clearInterval(this.timer);
            this.timer = null;
        }
    }

    /** `pet.tick` 之后由主进程写入（同进程直接读，不新增命令/事件）。 */
    noteMotion(motion: PetMotion | null): void {
        this.motion = motion ?? 'none';
    }

    /** 处理渲染层发来的窗口状态事件（与 Tauri 的 `app.listen` 等价）。 */
    handleEvent(event: string, payload: unknown): void {
        const data = (payload ?? {}) as Record<string, unknown>;
        switch (event) {
            case EVENTS.hitbox: {
                const rects = Array.isArray(data.rects) ? data.rects : [];
                this.hitbox = rects
                    .filter((item): item is Rect => Boolean(item) && typeof item === 'object')
                    .map((item) => ({
                        x: Number(item.x) || 0,
                        y: Number(item.y) || 0,
                        width: Number(item.width) || 0,
                        height: Number(item.height) || 0,
                    }));
                this.body =
                    data.body && typeof data.body === 'object'
                        ? {
                              x: Number((data.body as Rect).x) || 0,
                              y: Number((data.body as Rect).y) || 0,
                              width: Number((data.body as Rect).width) || 0,
                              height: Number((data.body as Rect).height) || 0,
                          }
                        : null;
                /* 立刻按新矩形判定一次（拖动/换宠物后不用等下一拍） */
                this.poll();
                return;
            }
            case EVENTS.lock:
                this.locked = Boolean(data.locked);
                return;
            case EVENTS.roam:
                this.roam = Boolean(data.enabled);
                if (!this.roam) this.target = null;
                return;
            case EVENTS.dragging:
                this.dragging = Boolean(data.dragging);
                return;
            case EVENTS.menu:
                this.menuOpen = Boolean(data.open);
                return;
            default:
                return;
        }
    }

    private poll(): void {
        const win = this.windows.get(PET_WINDOW);
        if (!win || !win.isVisible()) return;
        const [wx, wy] = win.getPosition();
        const [width, height] = win.getContentSize();
        const cursor = screen.getCursorScreenPoint();
        const dx = cursor.x - wx;
        const dy = cursor.y - wy;

        /* 0. 用户正在拖：穿透状态与位置都归用户，宿主一律不插手 */
        if (this.dragging) {
            this.stopWalking();
            return;
        }

        /* 1. 看向哪里：以精灵本体中心为原点（HUD 预留会让窗口中心 ≠ 本体中心） */
        const origin = lookOrigin(this.body, width, height);
        const cx = dx - origin.x;
        const cy = dy - origin.y;
        let direction = Math.round(Math.atan2(cx, -cy) / (Math.PI * 2 / 16)) % 16;
        if (direction < 0) direction += 16;
        if (direction !== this.lastDirection) {
            this.lastDirection = direction;
            this.windows.send(PET_WINDOW, EVENTS.look, direction);
        }

        /* 2. 只有可交互区域吃点击：不在任何一块里（或手动锁定）就穿透 */
        const inside = this.hitbox ? insideAny(dx, dy, this.hitbox) : true;
        const ignore = this.locked || (!this.menuOpen && !inside);
        const ignoreCode = ignore ? 1 : 0;
        if (ignoreCode !== this.ignoring) {
            this.ignoring = ignoreCode;
            win.setIgnoreMouseEvents(ignore, {forward: true});
        }

        /* 3. 走动：慢慢把窗口挪到屏幕上的另一个位置（光标停在身上时先停） */
        this.walkStep(win, inside);
    }

    private walkStep(win: Electron.BrowserWindow, cursorInside: boolean): void {
        if (this.menuOpen) {
            this.stopWalking();
            return;
        }
        if (!this.roam) {
            this.stopWalking();
            return;
        }
        /* 光标连续待在宠物身上才暂停：擦一下就走不该让走动停下来 */
        if (cursorInside) {
            this.insideStreak += 1;
            if (this.insideStreak >= PAUSE_AFTER_TICKS) {
                this.stopWalking();
                return;
            }
        } else {
            this.insideStreak = 0;
        }

        const [wx, wy] = win.getPosition();
        const [width] = win.getContentSize();
        const bounds = {x: wx, y: wy, width, height: 1};
        const display = screen.getDisplayMatching(bounds).bounds;

        /* 走的是**本体**，不是窗口：按窗口夹边界会让宠物永远离屏幕边缘差半扇窗 */
        const bodyX = this.body ? wx + Math.round(this.body.x) : wx;
        const bodyWidth = this.body ? Math.round(this.body.width) : width;
        const minX = display.x;
        const maxX = Math.max(minX, display.x + display.width - bodyWidth);

        if (this.target === null) {
            this.tick += 1;
            if (this.tick < this.nextWalkAt) {
                this.stopWalking();
                return;
            }
            const span = Math.max(1, maxX - minX);
            let candidate = minX + (this.random() % span);
            for (let attempt = 0; attempt < 4; attempt += 1) {
                if (Math.abs(candidate - bodyX) >= WALK_MIN_DISTANCE_PX) break;
                candidate = minX + (this.random() % span);
            }
            this.target = candidate;
        }

        const target = this.target;
        const delta = target - bodyX;
        const step = Math.max(-WALK_STEP_PX, Math.min(WALK_STEP_PX, delta));
        const direction = Math.sign(step);
        const decision = walkDecision(this.motion, this.roam, this.blockedWalkTicks);
        if (decision === 'hold') {
            /* 先发方向、不挪窗口：核心收到 walking 条件后会切到 run 动画，下一拍 motion 才变 */
            this.blockedWalkTicks += 1;
            if (direction !== 0) this.emitWalk(direction);
            return;
        }
        if (decision === 'give-up') {
            this.blockedWalkTicks = 0;
            this.target = null;
            this.stopWalking();
            this.nextWalkAt = this.tick + this.restTicks();
            return;
        }

        this.blockedWalkTicks = 0;
        const nextBodyX = Math.max(minX, Math.min(maxX, bodyX + step));
        win.setPosition(wx + (nextBodyX - bodyX), wy);
        this.emitWalk(direction);

        if (Math.abs(delta) <= WALK_STEP_PX) {
            this.target = null;
            this.stopWalking();
            this.nextWalkAt = this.tick + this.restTicks();
        }
    }

    private emitWalk(direction: number): void {
        if (this.walkDirection === direction) return;
        this.walkDirection = direction;
        this.windows.send(PET_WINDOW, EVENTS.walk, direction);
    }

    private stopWalking(): void {
        this.blockedWalkTicks = 0;
        this.emitWalk(0);
    }

    private restTicks(): number {
        return REST_MIN_TICKS + (this.random() % (REST_MAX_TICKS - REST_MIN_TICKS));
    }

    /** xorshift32：走动目标与歇息时长用它取随机（不需要密码学强度）。 */
    private random(): number {
        let state = this.rng;
        state ^= state << 13;
        state ^= state >>> 17;
        state ^= state << 5;
        this.rng = state >>> 0;
        return this.rng;
    }
}
