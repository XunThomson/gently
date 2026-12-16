/**
 * 主题包图片素材的本地存储（IndexedDB）。
 *
 * 只存“重”数据本身，主题元数据（tokens / layers / css / assets 清单）仍走
 * ThemeSkin 文档与核心；这样主题市场列表不需要读大 Blob，CSS 又能同步注入。
 * 读取后由 `themeCss.ts` 换成 ObjectURL 并写进 CSS 变量，复用对象 URL 的生命周期。
 *
 * 与背景素材一样：清空 WebView 站点数据会丢图片；主题 JSON 还在时图片会缺失，
 * 重新导入主题包即可恢复。
 */

const DB_NAME = 'gently-theme-assets';
const DB_VERSION = 1;
const STORE = 'assets';

interface ThemeAssetRecord {
    /** `${themeId}/${name}` */
    id: string;
    themeId: string;
    name: string;
    blob: Blob;
}

export type ThemeAssetSaveFailure = 'unsupported' | 'storage';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
    if (typeof indexedDB === 'undefined') {
        return Promise.reject(new Error('indexedDB unavailable'));
    }
    if (dbPromise) return dbPromise;
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        request.onupgradeneeded = () => {
            const db = request.result;
            if (!db.objectStoreNames.contains(STORE)) {
                const store = db.createObjectStore(STORE, {keyPath: 'id'});
                store.createIndex('themeId', 'themeId', {unique: false});
            }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => {
            dbPromise = null;
            reject(request.error ?? new Error('theme assets open failed'));
        };
    });
    return dbPromise;
}

function transactionDone(tx: IDBTransaction): Promise<void> {
    return new Promise((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error ?? new Error('theme assets transaction aborted'));
        tx.onerror = () => reject(tx.error ?? new Error('theme assets transaction failed'));
    });
}

function deleteThemeAssetsInTx(store: IDBObjectStore, themeId: string): Promise<void> {
    return new Promise((resolve) => {
        const request = store.index('themeId').openCursor(IDBKeyRange.only(themeId));
        request.onsuccess = () => {
            const cursor = request.result;
            if (!cursor) {
                resolve();
                return;
            }
            cursor.delete();
            cursor.continue();
        };
        request.onerror = () => resolve();
    });
}

export const themeAssetService = {
    /** 覆盖一套主题的全部图片；空数组等于清空旧图片。 */
    async save(
        themeId: string,
        files: readonly {name: string; blob: Blob}[],
    ): Promise<{ok: true} | {ok: false; reason: ThemeAssetSaveFailure}> {
        try {
            const db = await openDb();
            const deleteTx = db.transaction(STORE, 'readwrite');
            await deleteThemeAssetsInTx(deleteTx.objectStore(STORE), themeId);
            await transactionDone(deleteTx);
            if (files.length > 0) {
                const putTx = db.transaction(STORE, 'readwrite');
                const store = putTx.objectStore(STORE);
                for (const file of files) {
                    const record: ThemeAssetRecord = {
                        id: `${themeId}/${file.name}`,
                        themeId,
                        name: file.name,
                        blob: file.blob,
                    };
                    store.put(record);
                }
                await transactionDone(putTx);
            }
            return {ok: true};
        } catch {
            return {
                ok: false,
                reason: typeof indexedDB === 'undefined' ? 'unsupported' : 'storage',
            };
        }
    },

    /** 读取指定图片的原始 Blob（主题包导出用）；缺失的图片不放进结果。 */
    async loadBlobs(themeId: string, names: readonly string[]): Promise<Record<string, Blob>> {
        if (names.length === 0) return {};
        try {
            const db = await openDb();
            const store = db.transaction(STORE, 'readonly').objectStore(STORE);
            const blobs: Record<string, Blob> = {};
            await Promise.all(
                [...new Set(names)].map(
                    (name) =>
                        new Promise<void>((resolve) => {
                            const request = store.get(`${themeId}/${name}`);
                            request.onsuccess = () => {
                                const record = request.result as ThemeAssetRecord | undefined;
                                if (record?.blob) blobs[name] = record.blob;
                                resolve();
                            };
                            request.onerror = () => resolve();
                        }),
                ),
            );
            return blobs;
        } catch {
            return {};
        }
    },

    /** 读取指定图片并生成本次 CSS 使用的 ObjectURL；调用方负责 revoke。 */
    async loadUrls(themeId: string, names: readonly string[]): Promise<Record<string, string>> {
        if (names.length === 0) return {};
        try {
            const db = await openDb();
            const store = db.transaction(STORE, 'readonly').objectStore(STORE);
            const urls: Record<string, string> = {};
            await Promise.all(
                [...new Set(names)].map(
                    (name) =>
                        new Promise<void>((resolve) => {
                            const request = store.get(`${themeId}/${name}`);
                            request.onsuccess = () => {
                                const record = request.result as ThemeAssetRecord | undefined;
                                if (record?.blob) {
                                    try {
                                        urls[name] = URL.createObjectURL(record.blob);
                                    } catch {
                                        /* 没有 URL 能力时只丢这张图，不让整套 CSS 失败 */
                                    }
                                }
                                resolve();
                            };
                            request.onerror = () => resolve();
                        }),
                ),
            );
            return urls;
        } catch {
            return {};
        }
    },

    async removeTheme(themeId: string): Promise<void> {
        try {
            const db = await openDb();
            const tx = db.transaction(STORE, 'readwrite');
            await deleteThemeAssetsInTx(tx.objectStore(STORE), themeId);
            await transactionDone(tx);
        } catch {
            /* 没装成功 / 浏览器不支持：删除主题本身不应因此失败 */
        }
    },
};
