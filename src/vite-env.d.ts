/// <reference types="vite/client" />

interface ImportMetaEnv {
    /** 构建「带开发期页面（/hot、/immersion）的预览包」时设为 `1`；生产构建不要设置。 */
    readonly VITE_DEV_PAGES?: string;
    /** 开发内容名单（逗号分隔：hot,immersion,pet）；生产构建不要设置。 */
    readonly VITE_DEV_FEATURES?: string;
    /** 只给宠物预览包用：`1` = 允许宠物进入构建。 */
    readonly VITE_DEV_PET?: string;
    readonly VITE_CUSTOM_PICKER?: string;
}

/** 由 vite.config.ts 的 define 注入，来源是 package.json 的 version */
declare const __APP_VERSION__: string;

/** 构建期常量：开发内容是否进产物（见 vite.config.ts / config/devFeatures.ts） */
declare const __GENTLY_DEV_PAGES__: boolean;
declare const __GENTLY_DEV_PET__: boolean;

/** 测试音频（m4s）以静态资源方式导入，得到可播放 URL */
declare module '*.m4s' {
    const src: string;
    export default src;
}

/**
 * 内置演示背景视频的虚拟模块（见 `vite.config.ts::bundledBackgroundPlugin`）。
 * 桌面端是 URL，**移动端构建里是 null**（那段素材不进产物）。
 */
declare module 'virtual:gently-bundled-bg' {
    const url: string | null;
    export default url;
}
