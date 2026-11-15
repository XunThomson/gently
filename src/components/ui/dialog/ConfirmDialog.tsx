import {useCallback, useEffect, useRef} from 'react';
import * as AlertDialog from '@radix-ui/react-alert-dialog';
import {Button} from '../button';
import {IconTrash} from '../icon';
import styles from './ConfirmDialog.module.css';

export interface ConfirmDialogProps {
    title: string;
    description?: string;
    /** danger 用红色主按钮 + 危险色强调 */
    tone?: 'default' | 'danger';
    /** 「取消」按钮文案（由宿主解析 i18n） */
    cancelLabel: string;
    /** 「确认」按钮文案（由宿主解析 i18n） */
    confirmLabel: string;
    onConfirm: () => void;
    onCancel: () => void;
}

/**
 * 二次确认弹窗（Radix AlertDialog 实验版）。
 *
 * 旧实现把焦点陷阱 / Escape / 遮罩 / aria 全部手写；这版改用 Radix 的
 * AlertDialog 原语，保留原有 DOM 类名、主题 token 和文案 API：
 * - Radix 负责焦点陷阱、Escape、焦点归还；
 * - 打开后主动聚焦「取消」（危险操作的默认选择）；
 * - 点击遮罩仍然取消；
 * - Enter 仍然确认，行为与旧版一致。
 *
 * 这是 `experiment/ui-framework` 分支的迁移样板：换交互原语，不换视觉系统。
 */
export function ConfirmDialog({
    title,
    description,
    tone = 'default',
    cancelLabel,
    confirmLabel,
    onConfirm,
    onCancel,
}: ConfirmDialogProps) {
    const contentRef = useRef<HTMLDivElement>(null);
    const isDanger = tone === 'danger';

    /* 打开即聚焦「取消」；Radix 的 autoFocus 默认聚焦第一个可聚焦元素，
       这里显式压到取消按钮，保证危险操作不会一上来就落在确认上。 */
    useEffect(() => {
        contentRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
    }, []);

    const handleOpenChange = useCallback(
        (open: boolean) => {
            if (!open) onCancel();
        },
        [onCancel],
    );

    const handleScrimClick = useCallback(
        (event: React.MouseEvent<HTMLDivElement>) => {
            if (event.target !== event.currentTarget) return;
            onCancel();
        },
        [onCancel],
    );

    const handleKeyDown = useCallback(
        (event: React.KeyboardEvent<HTMLDivElement>) => {
            if (event.key !== 'Enter') return;
            if (!contentRef.current?.contains(document.activeElement)) return;
            event.preventDefault();
            onConfirm();
        },
        [onConfirm],
    );

    return (
        <AlertDialog.Root open onOpenChange={handleOpenChange}>
            <AlertDialog.Overlay
                className={styles.scrim}
                onClick={handleScrimClick}
            />
            <AlertDialog.Content
                ref={contentRef}
                className={[styles.dialog, isDanger && styles.isDanger]
                    .filter(Boolean)
                    .join(' ')}
                onKeyDown={handleKeyDown}
            >
                <div className={styles.head}>
                    {isDanger && (
                        <span className={styles.icon} aria-hidden="true">
                            <IconTrash size={20}/>
                        </span>
                    )}
                    <AlertDialog.Title className={styles.title} asChild>
                        <h2>{title}</h2>
                    </AlertDialog.Title>
                </div>

                {description && (
                    <AlertDialog.Description className={styles.desc} asChild>
                        <p>{description}</p>
                    </AlertDialog.Description>
                )}

                <div className={styles.actions}>
                    <AlertDialog.Cancel asChild>
                        <Button variant="ghost" onClick={onCancel}>
                            {cancelLabel}
                        </Button>
                    </AlertDialog.Cancel>
                    <AlertDialog.Action asChild>
                        <Button
                            variant={isDanger ? 'danger' : 'primary'}
                            className={isDanger ? styles.confirmDanger : undefined}
                            onClick={onConfirm}
                        >
                            {confirmLabel}
                        </Button>
                    </AlertDialog.Action>
                </div>
            </AlertDialog.Content>
        </AlertDialog.Root>
    );
}

export default ConfirmDialog;
