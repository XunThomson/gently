//! 系统目录选择器（Windows Shell `IFileOpenDialog`）。
//!
//! 为什么不引 `tauri-plugin-dialog` / `rfd`：本机离线 crate 缓存里没有它们；
//! 这里直接调 Windows Shell 已缓存的 `windows` crate，保持离线可构建。
//! 默认支持**多选文件夹**（扫描多个目录时一次选完），取消返回空数组。
//!
//! 非 Windows 平台返回 `Unsupported`，渲染层会回退到 `VITE_CUSTOM_PICKER=1` 的
//! 应用内选择器；主分支的桌面默认路径仍是系统对话框。

#[cfg(windows)]
pub fn pick_directories(multiple: bool) -> Result<Vec<String>, String> {
    use windows::core::PWSTR;
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_INPROC_SERVER,
        COINIT_APARTMENTTHREADED,
    };
    use windows::Win32::UI::Shell::{
        FileOpenDialog, IFileOpenDialog, IShellItemArray, FOS_ALLOWMULTISELECT, FOS_FORCEFILESYSTEM,
        FOS_PATHMUSTEXIST, FOS_PICKFOLDERS, SIGDN_FILESYSPATH,
    };

    /* 命令可能跑在已有 COM 初始化的线程上；失败不致命，继续尝试对话框。 */
    let initialized = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED).is_ok() };
    let result = (|| -> Result<Vec<String>, String> {
        unsafe {
            let dialog: IFileOpenDialog = CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER)
                .map_err(|err| format!("无法创建系统目录对话框：{err}"))?;

            let mut options = FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM | FOS_PATHMUSTEXIST;
            if multiple {
                options |= FOS_ALLOWMULTISELECT;
            }
            dialog
                .SetOptions(options)
                .map_err(|err| format!("无法配置系统目录对话框：{err}"))?;

            /* 取消 / 关闭都按空选择处理，不把 HRESULT 抛给界面 */
            if dialog.Show(None).is_err() {
                return Ok(Vec::new());
            }

            let items: IShellItemArray = dialog
                .GetResults()
                .map_err(|err| format!("无法读取系统目录选择结果：{err}"))?;
            let count = items.GetCount().map_err(|err| format!("无法读取选择数量：{err}"))?;
            let mut paths = Vec::with_capacity(count as usize);
            for index in 0..count {
                let item = items
                    .GetItemAt(index)
                    .map_err(|err| format!("无法读取第 {index} 个选择：{err}"))?;
                let raw: PWSTR = item
                    .GetDisplayName(SIGDN_FILESYSPATH)
                    .map_err(|err| format!("无法读取目录路径：{err}"))?;
                let text = raw.to_string().map_err(|err| format!("目录路径不是有效 UTF-16：{err}"))?;
                CoTaskMemFree(Some(raw.0 as *const core::ffi::c_void));
                if !text.is_empty() {
                    paths.push(text);
                }
            }
            Ok(paths)
        }
    })();

    if initialized {
        unsafe { CoUninitialize() };
    }
    result
}

#[cfg(not(windows))]
pub fn pick_directories(_multiple: bool) -> Result<Vec<String>, String> {
    Err("当前平台没有系统目录选择器".into())
}
