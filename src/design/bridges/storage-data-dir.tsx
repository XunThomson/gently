import {DataDirCard} from '../../views/setting/components/data-dir-card';
import {register} from '../slots';

/**
 * 过渡桥：存储分区已经迁入槽位，但 DataDirCard 仍留在旧视图里的未提交实验
 * （见 docs/HANDOFF.md §9）。先用一个私有子槽位把它接回 setting.sections；
 * 等 DataDirCard 的实验定稿、正式迁入 contributions 后，删除本桥和
 * `settings.storage.dataDir` 槽位，改由 StorageSection 直接渲染。
 */
function LegacyDataDir({mobile}: {mobile: boolean}) {
    return <DataDirCard mobile={mobile}/>;
}

export function registerLegacyStorageDataDir(): () => void {
    return register({name: 'settings.storage.dataDir'}, LegacyDataDir);
}
