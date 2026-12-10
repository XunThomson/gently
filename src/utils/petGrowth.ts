/**
 * 养成账本的展示映射（pet-core 的 `unlocked` 字符串 → i18n 键）。
 *
 * 核心只负责写入稳定的键名（跨语言 ABI，不翻译）；界面负责查表。未知键不隐藏，
 * 显示成「未知解锁：<键名>」——比静默丢掉更能发现核心新增了解锁而界面忘了补文案。
 */
export const PET_UNLOCK_I18N_KEYS: Readonly<Record<string, string>> = {
    'first-feed': 'pet.unlock.firstFeed',
    'feeds-50': 'pet.unlock.feeds50',
    'bond-friendly': 'pet.unlock.bondFriendly',
    'bond-close': 'pet.unlock.bondClose',
    'bond-devoted': 'pet.unlock.bondDevoted',
    'streak-7': 'pet.unlock.streak7',
};

/** 取解锁项对应的 i18n 键；不是已知键时回 `null`，调用方显示带键名的兜底文案。 */
export function petUnlockI18nKey(key: string): string | null {
    return PET_UNLOCK_I18N_KEYS[key] ?? null;
}
