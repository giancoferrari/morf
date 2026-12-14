//! Read the frontmost file manager's selection on demand. Never copy or replace the clipboard.
#[cfg(windows)]
pub fn selected() -> Result<Vec<String>, String> {
    windows_selection::read().map_err(|_| "Select files on the desktop or in File Explorer, then try again.".into())
}

#[cfg(windows)]
mod windows_selection {
    use windows::{
        Win32::{
            System::{
                Com::{
                    CLSCTX_ALL, COINIT_APARTMENTTHREADED, CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, IServiceProvider,
                },
                Variant::VARIANT,
            },
            UI::{
                Shell::{
                    IFolderView2, IShellBrowser, IShellWindows, IWebBrowserApp, SID_STopLevelBrowser, SIGDN_FILESYSPATH, SWC_DESKTOP,
                    SWFO_NEEDDISPATCH, ShellWindows,
                },
                WindowsAndMessaging::{GetClassNameW, GetForegroundWindow, IsWindowVisible},
            },
        },
        core::{Interface, Result},
    };

    struct Apartment;
    impl Drop for Apartment {
        fn drop(&mut self) {
            unsafe { CoUninitialize() }
        }
    }

    // Runs on a dedicated thread. All interface pointers die before the apartment does.
    pub fn read() -> Result<Vec<String>> {
        unsafe {
            let foreground = GetForegroundWindow();
            let mut class = [0; 128];
            let len = GetClassNameW(foreground, &mut class) as usize;
            let name = String::from_utf16_lossy(&class[..len]);
            let desktop = matches!(name.as_str(), "WorkerW" | "Progman");
            if !desktop && !matches!(name.as_str(), "CabinetWClass" | "ExploreWClass") {
                return Ok(vec![]);
            }
            CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok()?;
            let _apt = Apartment;
            let shell: IShellWindows = CoCreateInstance(&ShellWindows, None, CLSCTX_ALL)?;
            let count = if desktop { 1 } else { shell.Count()? };
            for i in 0..count {
                let dispatch = if desktop {
                    let mut hwnd = 0;
                    let empty = VARIANT::default();
                    shell.FindWindowSW(&empty, &empty, SWC_DESKTOP, &mut hwnd, SWFO_NEEDDISPATCH)?
                } else {
                    let Ok(item) = shell.Item(&VARIANT::from(i)) else { continue };
                    let Ok(browser) = item.cast::<IWebBrowserApp>() else { continue };
                    if browser.HWND().map(|h| h.0).ok() != Some(foreground.0 as isize) {
                        continue;
                    }
                    item
                };
                let provider: IServiceProvider = dispatch.cast()?;
                let browser: IShellBrowser = provider.QueryService(&SID_STopLevelBrowser)?;
                let view = browser.QueryActiveShellView()?;
                // Explorer tabs share an HWND. Never borrow a hidden tab's selection.
                if !desktop && !IsWindowVisible(view.GetWindow()?).as_bool() {
                    continue;
                }
                if foreground != GetForegroundWindow() {
                    return Ok(vec![]);
                }
                let items = view.cast::<IFolderView2>()?.GetSelection(false)?;
                let mut paths = Vec::new();
                for index in 0..items.GetCount()? {
                    let raw = items.GetItemAt(index)?.GetDisplayName(SIGDN_FILESYSPATH)?;
                    let path = raw.to_string();
                    CoTaskMemFree(Some(raw.0.cast()));
                    paths.push(path?);
                }
                return Ok(paths);
            }
            Ok(vec![])
        }
    }
}

#[cfg(target_os = "macos")]
pub fn selected() -> Result<Vec<String>, String> {
    // JXA returns JSON, so quotes, newlines and non-ASCII names round-trip unchanged.
    // Read the selection before activating Morf. Only Finder needs Automation permission.
    let script = r#"
        ObjC.import('Foundation')
        const finder = Application('Finder')
        const paths = finder.frontmost() ? finder.selection().map(item => {
            const url = $.NSURL.URLWithString(item.url())
            if (!url.isFileURL) throw Error('Not a local file')
            return ObjC.unwrap(url.path)
        }) : []
        JSON.stringify(paths)
    "#;
    let out = std::process::Command::new("/usr/bin/osascript")
        .args(["-l", "JavaScript", "-e", script])
        .output()
        .map_err(|_| "Morf couldn't reach Finder.".to_string())?;
    if !out.status.success() {
        return Err(
            "Select local files in Finder. Allow Morf to control Finder in System Settings → Privacy & Security → Automation.".into(),
        );
    }
    serde_json::from_slice(&out.stdout).map_err(|_| "Morf couldn't read the Finder selection.".into())
}

#[cfg(not(any(windows, target_os = "macos")))]
pub fn selected() -> Result<Vec<String>, String> {
    Err("Select files on Windows or macOS.".into())
}
