/**
 * Pet Studio 草稿持久化（本地面板偏好，不进 pet-core）。
 *
 * 整个可视化编辑模型（含素材 base64）放 IndexedDB，刷新/重启窗口后继续编辑。
 * 数据只在这台机器、这个应用里；不写 `pet.db`，也不进宠物包。
 */

import type {DraftPet} from './draft';

export interface StoredDraft {
    version: 2;
    draft: DraftPet;
    updatedAt: number;
}

const DB_NAME = 'gently-pet-studio';
const DB_VERSION = 1;
const STORE = 'drafts';
const KEY = 'current';

function openDb(): Promise<IDBDatabase | null> {
    if (typeof indexedDB === 'undefined') return Promise.resolve(null);
    return new Promise((resolve) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        request.onupgradeneeded = () => {
            const db = request.result;
            if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => resolve(null);
        request.onblocked = () => resolve(null);
    });
}

function requestResult<T>(request: IDBRequest<T>): Promise<T | null> {
    return new Promise((resolve) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => resolve(null);
    });
}

export async function loadDraft(): Promise<StoredDraft | null> {
    const db = await openDb();
    if (!db) return null;
    try {
        const tx = db.transaction(STORE, 'readonly');
        const stored = await requestResult(tx.objectStore(STORE).get(KEY));
        if (!stored || typeof stored !== 'object') return null;
        const candidate = stored as Partial<StoredDraft>;
        if (candidate.version !== 2 || !candidate.draft) return null;
        candidate.draft.animations = (candidate.draft.animations ?? []).map((animation) => ({
            ...animation,
            frameDurations: Array.isArray(animation.frameDurations) ? animation.frameDurations : [],
            anchorX: animation.anchorX || '0.5',
            anchorY: animation.anchorY || '0.5',
        }));
        candidate.draft.transitions = (candidate.draft.transitions ?? []).map((transition) => ({
            ...transition,
            id: transition.id || `transition-${Math.random().toString(36).slice(2)}`,
        }));
        candidate.draft.layout = {
            ...candidate.draft.layout,
            autoFit: candidate.draft.layout?.autoFit !== false,
            offsetX: candidate.draft.layout?.offsetX ?? '0',
            offsetY: candidate.draft.layout?.offsetY ?? '0',
            spacingX: candidate.draft.layout?.spacingX ?? '0',
            spacingY: candidate.draft.layout?.spacingY ?? '0',
        };
        return candidate as StoredDraft;
    } catch {
        return null;
    } finally {
        db.close();
    }
}

export async function saveDraft(draft: DraftPet): Promise<boolean> {
    const db = await openDb();
    if (!db) return false;
    try {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put({version: 2, draft, updatedAt: Date.now()}, KEY);
        return await new Promise((resolve) => {
            tx.oncomplete = () => resolve(true);
            tx.onerror = () => resolve(false);
            tx.onabort = () => resolve(false);
        });
    } catch {
        return false;
    } finally {
        db.close();
    }
}

export async function clearDraft(): Promise<void> {
    const db = await openDb();
    if (!db) return;
    try {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).delete(KEY);
        await new Promise<void>((resolve) => {
            tx.oncomplete = () => resolve();
            tx.onerror = () => resolve();
            tx.onabort = () => resolve();
        });
    } finally {
        db.close();
    }
}
