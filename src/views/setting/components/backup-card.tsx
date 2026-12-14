import {TextInput} from '../../../design';
import {useState} from 'react';
import {useTranslation} from 'react-i18next';
import {Button} from '../../../components/ui/button';
import {PathField} from '../../../components/ui/path-field';
import {TextCell} from '../../../components/ui/data-table';
import {useConfirm} from '../../../hooks/useConfirm';
import {errorText} from '../../../i18n/errors';
import {coreBackupExport, coreBackupImport, coreAvailable, hostRestartApp} from '../../../services';
import {formatBytes} from '../../../utils/helpers';
import styles from '../setting.module.css';

/**
 * 用户数据备份 / 恢复（R149）。
 *
 * 明确的边界（都要在界面上说清楚）：
 * - **凭据不进备份**：令牌在系统凭据库，核心没有读值出口；恢复后需要重新登录；
 * - **恢复不覆盖当前数据**：解压到新目录 + 写指针，重启后生效；原数据仍在；
 * - 备份包含数据库 / 宠物库 / 插件 / 皮肤 / 订阅 / UI 偏好，不含缓存、日志与下载的媒体文件。
 */
export function BackupCard() {
    const {t} = useTranslation();
    const confirm = useConfirm();
    const available = coreAvailable();

    const [dir, setDir] = useState('');
    const [importPath, setImportPath] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [exported, setExported] = useState<{path: string; files: number; bytes: number} | null>(null);
    const [imported, setImported] = useState<{target: string; requiresRestart: boolean} | null>(null);

    if (!available) {
        return (
            <>
                <h3 className={styles.subTitle}>{t('page.setting.backupTitle')}</h3>
                <p className={styles.hint}>{t('page.setting.backupUnavailable')}</p>
            </>
        );
    }

    const uiSnapshot = (): unknown => {
        try {
            const raw = localStorage.getItem('gently:ui');
            return raw ? JSON.parse(raw) : undefined;
        } catch {
            return undefined;
        }
    };

    const doExport = async () => {
        const value = dir.trim();
        if (!value) {
            setError(t('page.setting.backupNeedDir'));
            return;
        }
        setBusy(true);
        setError(null);
        setExported(null);
        const result = await coreBackupExport(value, uiSnapshot());
        setBusy(false);
        if (!result.ok) {
            setError(errorText(t, result.error));
            return;
        }
        setExported(result.data);
    };

    const doImport = () => {
        const value = importPath.trim();
        if (!value) {
            setError(t('page.setting.backupNeedFile'));
            return;
        }
        confirm({
            titleKey: 'page.setting.backupImportConfirmTitle',
            descKey: 'page.setting.backupImportConfirmDesc',
            descParams: {path: value},
            tone: 'danger',
            onConfirm: () => {
                void (async () => {
                    setBusy(true);
                    setError(null);
                    setImported(null);
                    const result = await coreBackupImport(value);
                    setBusy(false);
                    if (!result.ok) {
                        setError(errorText(t, result.error));
                        return;
                    }
                    /* UI 偏好存在 localStorage 而不是数据目录里：恢复时顺手写回，
                       重启后主题 / 语言 / 播放偏好才会跟着回来。 */
                    if (result.data.ui !== undefined) {
                        try {
                            localStorage.setItem(
                                'gently:ui',
                                typeof result.data.ui === 'string'
                                    ? result.data.ui
                                    : JSON.stringify(result.data.ui),
                            );
                        } catch {
                            /* 存不下不影响数据恢复；重启后只是偏好回到默认 */
                        }
                    }
                    setImported(result.data);
                })();
            },
        });
    };

    return (
        <>
            <h3 className={styles.subTitle}>{t('page.setting.backupTitle')}</h3>
            <p className={styles.hint}>{t('page.setting.backupHint')}</p>

            <PathField
                scope="backup"
                value={dir}
                onChange={setDir}
                requireExisting
                requireWritable
                label={t('page.setting.backupExportDir')}
                placeholder={t('page.setting.backupExportDirPlaceholder')}
                pickerTitle={t('page.setting.backupExportDir')}
                disabled={busy}
            />
            <div className={styles.inlineActions}>
                <Button size="sm" variant="primary" disabled={busy} onClick={() => void doExport()}>
                    {busy ? t('page.setting.backupExporting') : t('page.setting.backupExport')}
                </Button>
            </div>
            {exported && (
                <TextCell tone="success">
                    {t('page.setting.backupExported', {
                        path: exported.path,
                        files: exported.files,
                        size: formatBytes(exported.bytes),
                    })}
                </TextCell>
            )}

            <div className={styles.blockDivider}/>

            <div className={styles.field}>
                <span className={styles.label}>{t('page.setting.backupImportPath')}</span>
                <span className={styles.value}>
                    <TextInput
                        className={styles.input}
                        type="text"
                        value={importPath}
                        spellCheck={false}
                        placeholder={t('page.setting.backupImportPlaceholder')}
                        aria-label={t('page.setting.backupImportPath')}
                        onChange={(event) => {
                            setImportPath(event.target.value);
                            setError(null);
                        }}
                    />
                </span>
            </div>
            <p className={styles.hint}>{t('page.setting.backupImportHint')}</p>
            <div className={styles.inlineActions}>
                <Button size="sm" variant="default" disabled={busy} onClick={doImport}>
                    {busy ? t('page.setting.backupImporting') : t('page.setting.backupImport')}
                </Button>
            </div>
            {imported && (
                <>
                    <TextCell tone="success">
                        {t('page.setting.backupImported', {path: imported.target})}
                    </TextCell>
                    {imported.requiresRestart && (
                        <div className={styles.inlineActions}>
                            <Button size="sm" variant="primary" onClick={() => void hostRestartApp()}>
                                {t('page.setting.dataDirRestartAction')}
                            </Button>
                        </div>
                    )}
                </>
            )}

            <p className={styles.hint}>{t('page.setting.backupNoCredentials')}</p>
            {error && <TextCell tone="danger">{error}</TextCell>}
        </>
    );
}

export default BackupCard;
