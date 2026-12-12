import type {TFunction} from 'i18next';
import {
    IconCheck,
    IconClock,
    IconClose,
    IconDownload,
    IconFolder,
    IconFolderOpen,
    IconMaximize,
    IconMinimize,
    IconNext,
    IconPause,
    IconPlay,
    IconPlus,
    IconPrev,
    IconPuzzle,
    IconRestore,
    IconTree,
    IconTrash,
} from '../../components/ui/icon';
import type {MenuNode, TopLevelMenu} from '../../components/ui/menu-bar';

/**
 * 菜单构建所需的界面状态。
 *
 * 只传「影响可用性 / 勾选态」的字段，菜单本身不读 store、也不持有业务函数：
 * 叶子项只产出命令 id，由 `PetDevPanelApp` 统一分发。
 */
export interface PetStudioMenuState {
    layoutMode: 'engine' | 'code';
    sceneOpen: boolean;
    filesOpen: boolean;
    sidebarLeftVisible: boolean;
    sidebarRightVisible: boolean;
    animationCount: number;
    /** 当前选中动画在列表中的下标；-1 表示没有选中 */
    selectedIndex: number;
    maximized: boolean;
    /** 是否处在能操作原生窗口的宿主里（浏览器预览下窗口项置灰） */
    windowControlsEnabled: boolean;
}

const divider = (id: string): MenuNode => ({id, type: 'divider'});

/**
 * Pet Studio 的顶级菜单。
 *
 * 结构对齐参考截图（File / Edit / View / … / Help），内容按宠物工程映射；
 * 当前没有对应能力的项**显式置灰**，不留「点了没反应」的入口。
 */
export function buildPetStudioMenus(t: TFunction, state: PetStudioMenuState): TopLevelMenu[] {
    const hasSelection = state.selectedIndex >= 0;
    const canMoveUp = state.selectedIndex > 0;
    const canMoveDown = hasSelection && state.selectedIndex < state.animationCount - 1;
    const singleAnimation = state.animationCount <= 1;

    return [
        {
            id: 'file',
            label: t('pet.studio.menu.file'),
            items: [
                {
                    id: 'file.new',
                    label: t('pet.studio.menu.fileNew'),
                    icon: <IconPlus size={14}/>,
                    children: [
                        {
                            id: 'file.newDraft',
                            label: t('pet.studio.menu.fileNewDraft'),
                            icon: <IconPlus size={14}/>,
                        },
                        {
                            id: 'file.loadCurrent',
                            label: t('pet.studio.menu.fileLoadCurrent'),
                            icon: <IconDownload size={14}/>,
                        },
                        divider('file.sep.import'),
                        {
                            id: 'file.import',
                            label: t('pet.studio.menu.fileImport'),
                            icon: <IconFolderOpen size={14}/>,
                        },
                    ],
                },
                {
                    id: 'file.recent',
                    label: t('pet.studio.menu.fileRecent'),
                    icon: <IconClock size={14}/>,
                    children: [
                        {
                            id: 'file.noRecent',
                            label: t('pet.studio.menu.fileNoRecent'),
                            disabled: true,
                        },
                    ],
                },
                divider('file.sep.save'),
                {
                    id: 'file.save',
                    label: t('pet.studio.menu.fileSave'),
                    icon: <IconCheck size={14}/>,
                    shortcut: 'Ctrl+S',
                },
                {
                    id: 'file.reload',
                    label: t('pet.studio.menu.fileReload'),
                    icon: <IconDownload size={14}/>,
                },
                divider('file.sep.export'),
                {
                    id: 'file.exportDir',
                    label: t('pet.studio.menu.fileExportDir'),
                    icon: <IconFolderOpen size={14}/>,
                },
                {
                    id: 'file.export',
                    label: t('pet.studio.menu.fileExport'),
                    icon: <IconDownload size={14}/>,
                },
                divider('file.sep.close'),
                {
                    id: 'file.close',
                    label: t('pet.studio.menu.fileClose'),
                    icon: <IconClose size={14}/>,
                    disabled: !state.windowControlsEnabled,
                },
            ],
        },
        {
            id: 'edit',
            label: t('pet.studio.menu.edit'),
            items: [
                {
                    id: 'edit.addAnimation',
                    label: t('pet.studio.menu.editAddAnimation'),
                    icon: <IconPlus size={14}/>,
                },
                {
                    id: 'edit.addBehavior',
                    label: t('pet.studio.menu.editAddBehavior'),
                    icon: <IconPuzzle size={14}/>,
                },
                divider('edit.sep.remove'),
                {
                    id: 'edit.removeAnimation',
                    label: t('pet.studio.menu.editRemoveAnimation'),
                    icon: <IconTrash size={14}/>,
                    disabled: !hasSelection,
                },
                {
                    id: 'edit.clear',
                    label: t('pet.studio.menu.editClear'),
                    icon: <IconTrash size={14}/>,
                },
                divider('edit.sep.history'),
                {
                    id: 'edit.undo',
                    label: t('pet.studio.menu.editUndo'),
                    disabled: true,
                },
                {
                    id: 'edit.redo',
                    label: t('pet.studio.menu.editRedo'),
                    disabled: true,
                },
            ],
        },
        {
            id: 'view',
            label: t('pet.studio.menu.view'),
            items: [
                {
                    id: 'view.sidebarLeft',
                    label: t('pet.studio.menu.viewLeftSidebar'),
                    checked: state.sidebarLeftVisible,
                },
                {
                    id: 'view.sidebarRight',
                    label: t('pet.studio.menu.viewRightSidebar'),
                    checked: state.sidebarRightVisible,
                },
                divider('view.sep.layout'),
                {
                    id: 'view.layout',
                    label: t('pet.studio.menu.viewLayout'),
                    icon: <IconTree size={14}/>,
                    children: [
                        {
                            id: 'view.engine',
                            label: t('pet.studio.menu.viewEngine'),
                            checked: state.layoutMode === 'engine',
                        },
                        {
                            id: 'view.code',
                            label: t('pet.studio.menu.viewCode'),
                            checked: state.layoutMode === 'code',
                        },
                    ],
                },
                divider('view.sep.panels'),
                {
                    id: 'view.scene',
                    label: t('pet.studio.menu.viewScene'),
                    icon: <IconTree size={14}/>,
                    checked: state.sceneOpen,
                },
                {
                    id: 'view.files',
                    label: t('pet.studio.menu.viewFiles'),
                    icon: <IconFolder size={14}/>,
                    checked: state.filesOpen,
                },
                divider('view.sep.reset'),
                {
                    id: 'view.reset',
                    label: t('pet.studio.menu.viewReset'),
                },
            ],
        },
        {
            id: 'navigate',
            label: t('pet.studio.menu.navigate'),
            items: [
                {
                    id: 'navigate.next',
                    label: t('pet.studio.menu.navNext'),
                    icon: <IconNext size={14}/>,
                    disabled: singleAnimation,
                },
                {
                    id: 'navigate.prev',
                    label: t('pet.studio.menu.navPrev'),
                    icon: <IconPrev size={14}/>,
                    disabled: singleAnimation,
                },
                divider('navigate.sep.ends'),
                {
                    id: 'navigate.first',
                    label: t('pet.studio.menu.navFirst'),
                    disabled: singleAnimation,
                },
                {
                    id: 'navigate.last',
                    label: t('pet.studio.menu.navLast'),
                    disabled: singleAnimation,
                },
            ],
        },
        {
            id: 'code',
            label: t('pet.studio.menu.code'),
            items: [
                {
                    id: 'build.validate',
                    label: t('pet.studio.menu.codeValidate'),
                    icon: <IconCheck size={14}/>,
                },
                {
                    id: 'code.inspect',
                    label: t('pet.studio.menu.codeInspect'),
                    disabled: true,
                },
                divider('code.sep.format'),
                {
                    id: 'code.format',
                    label: t('pet.studio.menu.codeFormat'),
                    disabled: true,
                },
            ],
        },
        {
            id: 'refactor',
            label: t('pet.studio.menu.refactor'),
            items: [
                {
                    id: 'refactor.duplicate',
                    label: t('pet.studio.menu.refactorDuplicate'),
                    icon: <IconPuzzle size={14}/>,
                    disabled: !hasSelection,
                },
                {
                    id: 'refactor.up',
                    label: t('pet.studio.menu.refactorUp'),
                    disabled: !canMoveUp,
                },
                {
                    id: 'refactor.down',
                    label: t('pet.studio.menu.refactorDown'),
                    disabled: !canMoveDown,
                },
                divider('refactor.sep.rename'),
                {
                    id: 'refactor.rename',
                    label: t('pet.studio.menu.refactorRename'),
                    disabled: true,
                },
            ],
        },
        {
            id: 'build',
            label: t('pet.studio.menu.build'),
            items: [
                {
                    id: 'build.validate',
                    label: t('pet.studio.menu.buildValidate'),
                    icon: <IconCheck size={14}/>,
                },
                {
                    id: 'file.export',
                    label: t('pet.studio.menu.fileExport'),
                    icon: <IconDownload size={14}/>,
                },
                divider('build.sep.install'),
                {
                    id: 'build.install',
                    label: t('pet.studio.menu.buildInstall'),
                    icon: <IconDownload size={14}/>,
                },
            ],
        },
        {
            id: 'run',
            label: t('pet.studio.menu.run'),
            items: [
                {
                    id: 'run.show',
                    label: t('pet.studio.menu.runShow'),
                    icon: <IconPlay size={14}/>,
                },
                {
                    id: 'run.hide',
                    label: t('pet.studio.menu.runHide'),
                    icon: <IconPause size={14}/>,
                },
                divider('run.sep.install'),
                {
                    id: 'build.install',
                    label: t('pet.studio.menu.buildInstall'),
                    icon: <IconDownload size={14}/>,
                },
            ],
        },
        {
            id: 'tools',
            label: t('pet.studio.menu.tools'),
            items: [
                {
                    id: 'file.import',
                    label: t('pet.studio.menu.fileImport'),
                    icon: <IconFolderOpen size={14}/>,
                },
                {
                    id: 'file.loadCurrent',
                    label: t('pet.studio.menu.fileLoadCurrent'),
                    icon: <IconDownload size={14}/>,
                },
                divider('tools.sep.clear'),
                {
                    id: 'edit.clear',
                    label: t('pet.studio.menu.editClear'),
                    icon: <IconTrash size={14}/>,
                },
                {
                    id: 'tools.devtools',
                    label: t('pet.studio.menu.toolsDevtools'),
                    disabled: true,
                },
            ],
        },
        {
            id: 'git',
            label: t('pet.studio.menu.git'),
            items: [
                {id: 'git.commit', label: t('pet.studio.menu.gitCommit'), disabled: true},
                {id: 'git.pull', label: t('pet.studio.menu.gitPull'), disabled: true},
                {id: 'git.push', label: t('pet.studio.menu.gitPush'), disabled: true},
                divider('git.sep.log'),
                {id: 'git.log', label: t('pet.studio.menu.gitLog'), disabled: true},
            ],
        },
        {
            id: 'window',
            label: t('pet.studio.menu.window'),
            items: [
                {
                    id: 'window.minimize',
                    label: t('pet.studio.menu.windowMinimize'),
                    icon: <IconMinimize size={14}/>,
                    disabled: !state.windowControlsEnabled,
                },
                {
                    id: 'window.maximize',
                    label: state.maximized
                        ? t('pet.studio.menu.windowRestore')
                        : t('pet.studio.menu.windowMaximize'),
                    icon: state.maximized ? <IconRestore size={14}/> : <IconMaximize size={14}/>,
                    disabled: !state.windowControlsEnabled,
                },
                divider('window.sep.close'),
                {
                    id: 'window.close',
                    label: t('pet.studio.menu.windowClose'),
                    icon: <IconClose size={14}/>,
                    disabled: !state.windowControlsEnabled,
                },
            ],
        },
        {
            id: 'help',
            label: t('pet.studio.menu.help'),
            items: [
                {id: 'help.docs', label: t('pet.studio.menu.helpDocs'), disabled: true},
                {id: 'help.shortcuts', label: t('pet.studio.menu.helpShortcuts'), disabled: true},
                divider('help.sep.about'),
                {id: 'help.about', label: t('pet.studio.menu.helpAbout'), disabled: true},
            ],
        },
    ];
}
