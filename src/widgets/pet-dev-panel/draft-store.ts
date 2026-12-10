/**
 * Pet Studio 草稿持久化（本地面板偏好，不进 pet-core）。
 *
 * `pet.json` 是文本，素材是 base64 二进制；两者一起放进 IndexedDB，刷新/重启窗口后
 * 仍能继续编辑。数据只在这台机器、这个应用里；不写 `pet.db`，也不进宠物包。
 */

export type DraftSlot = 'idle' | 'clicked' | 'hungry';

export interface StoredDraftAsset {
    file: string;
    kind: 'gif' | 'apng' | 'webp';
    dataBase64: string;
    size: number;
}

export interface StoredDraft {
    version: 1;
    id: string;
    name: string;
    spec: string;
    slots: Record<DraftSlot, StoredDraftAsset | null>;
    template?: 'animated-single' | 'animated-multi';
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
        const draft = stored as Partial<StoredDraft>;
        if (draft.version !== 1 || typeof draft.spec !== 'string') return null;
        return {
            version: 1,
            id: typeof draft.id === 'string' ? draft.id : 'gif-pet',
            name: typeof draft.name === 'string' ? draft.name : 'GIF 小宠',
            spec: draft.spec,
            slots: {
                idle: draft.slots?.idle ?? null,
                clicked: draft.slots?.clicked ?? null,
                hungry: draft.slots?.hungry ?? null,
            },
            template: draft.template === 'animated-single' ? 'animated-single' : 'animated-multi',
            updatedAt: typeof draft.updatedAt === 'number' ? draft.updatedAt : 0,
        };
    } catch {
        return null;
    } finally {
        db.close();
    }
}

export async function saveDraft(draft: StoredDraft): Promise<boolean> {
    const db = await openDb();
    if (!db) return false;
    try {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put(draft, KEY);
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
