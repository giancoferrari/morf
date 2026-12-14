//! A warm, independently focused webview. Read Finder/Explorer *before* taking focus.
//! Session ids prevent a late release or close from acting on another selection.
use crate::{probe, selection, shortcuts};
use serde::Serialize;
use std::sync::{
    Mutex,
    atomic::{AtomicBool, Ordering},
};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, State, WebviewUrl, WebviewWindowBuilder};

const LABEL: &str = "wheel";
const SIZE: f64 = 512.0;

#[derive(Default)]
pub struct Wheel {
    enabled: AtomicBool,
    session: Mutex<Session>,
}

#[derive(Default)]
struct Session {
    id: u32,
    reading: bool,
    held: bool,
    request: Option<Request>,
}

#[derive(Serialize, Clone)]
pub struct Request {
    id: u32,
    files: Vec<probe::FileInfo>,
    error: Option<String>,
    #[serde(skip)]
    origin: (f64, f64),
}

pub fn enabled(app: &AppHandle) -> bool {
    app.state::<Wheel>().enabled.load(Ordering::Acquire)
}

fn prepare(app: &AppHandle) -> Result<(), String> {
    if app.get_webview_window(LABEL).is_some() {
        return Ok(());
    }
    WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("index.html#wheel".into()))
        .title("Morf Wheel")
        .inner_size(SIZE, SIZE)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .focused(false)
        .visible(false)
        .build()
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub async fn set_wheel_shortcut(app: AppHandle, shortcut: Option<String>) -> Result<(), String> {
    if shortcut.is_some() {
        prepare(&app)?;
    }
    shortcuts::set(&app, shortcuts::Feature::Wheel, shortcut.as_deref())?;
    app.state::<Wheel>().enabled.store(shortcut.is_some(), Ordering::Release);
    if shortcut.is_none() {
        let _ = app.emit_to(LABEL, "morf://wheel-dismiss", ());
    }
    Ok(())
}

#[tauri::command]
pub async fn wheel_preview(app: AppHandle, paths: Vec<String>) -> Result<(), String> {
    prepare(&app)?;
    begin(&app, Some(paths));
    Ok(())
}

pub fn shortcut(app: &AppHandle, down: bool) {
    if down {
        if enabled(app) {
            begin(app, None);
        }
    } else {
        let state = app.state::<Wheel>();
        let id = {
            let mut s = state.session.lock().unwrap();
            s.held = false;
            s.id
        };
        let _ = app.emit_to(LABEL, "morf://wheel-release", id);
    }
}

fn describe(paths: Vec<String>) -> Result<Vec<probe::FileInfo>, String> {
    if paths.is_empty() {
        return Err(if cfg!(target_os = "macos") {
            "Select files on the desktop or in Finder first."
        } else {
            "Select files on the desktop or in File Explorer first."
        }
        .into());
    }
    let mut files = vec![];
    for path in paths {
        let f = probe::inspect_header(&path);
        if let Some(reason) = f.problem {
            return Err(reason);
        }
        files.push(f);
    }
    Ok(files)
}

fn begin(app: &AppHandle, paths: Option<Vec<String>>) {
    let state = app.state::<Wheel>();
    let id = {
        let mut s = state.session.lock().unwrap();
        if s.reading {
            return;
        }
        if s.request.is_some() {
            drop(s);
            let _ = app.emit_to(LABEL, "morf://wheel-dismiss", ());
            return;
        }
        s.reading = true;
        s.held = paths.is_none();
        s.id = s.id.wrapping_add(1);
        s.id
    };
    let origin = app.cursor_position().map(|p| (p.x, p.y)).unwrap_or_default();
    let app = app.clone();
    std::thread::spawn(move || {
        let preview = paths.is_some();
        let selection = paths.map(Ok).unwrap_or_else(selection::selected).and_then(describe);
        let (files, error) = match selection {
            Ok(files) => (files, None),
            Err(error) => (vec![], Some(error)),
        };
        let state = app.state::<Wheel>();
        let mut s = state.session.lock().unwrap();
        s.reading = false;
        if !preview && !enabled(&app) {
            return;
        }
        s.request = Some(Request { id, files, error, origin });
        drop(s);
        let _ = app.emit_to(LABEL, "morf://wheel-open", id);
    });
}

#[tauri::command]
pub fn wheel_request(wheel: State<'_, Wheel>) -> Option<Request> {
    wheel.session.lock().unwrap().request.clone()
}

fn axis(p: f64, start: i32, span: u32, side: i32) -> i32 {
    (p.round() as i32 - side / 2).clamp(start, start + (span as i32 - side).max(0))
}

#[derive(Serialize)]
pub struct Placement {
    held: bool,
    start: (f64, f64),
}

#[tauri::command]
pub fn wheel_present(app: AppHandle, id: u32) -> Result<Placement, String> {
    let state = app.state::<Wheel>();
    let (x, y) = state
        .session
        .lock()
        .unwrap()
        .request
        .as_ref()
        .filter(|r| r.id == id)
        .map(|r| r.origin)
        .ok_or("Selection expired.")?;
    let win = app.get_webview_window(LABEL).ok_or("Wheel unavailable.")?;
    let display = app
        .monitor_from_point(x, y)
        .ok()
        .flatten()
        .or_else(|| win.primary_monitor().ok().flatten());
    let mut start = (SIZE / 2., SIZE / 2.);
    if let Some(m) = display {
        let area = m.work_area();
        let scale = m.scale_factor();
        let side = (SIZE * scale).round() as i32;
        let left = axis(x, area.position.x, area.size.width, side);
        let top = axis(y, area.position.y, area.size.height, side);
        win.set_position(PhysicalPosition::new(left, top)).map_err(|e| e.to_string())?;
        // Near a screen edge the stationary pointer may be over an action instead of the hub.
        start = ((x - left as f64) / scale, (y - top as f64) / scale);
    }
    win.show().map_err(|e| e.to_string())?;
    let _ = win.set_focus();
    let held = state.session.lock().unwrap().held;
    Ok(Placement { held, start })
}

#[tauri::command]
pub fn wheel_close(app: AppHandle, id: u32, tool: Option<String>) -> Result<(), String> {
    let state = app.state::<Wheel>();
    let request = {
        let mut s = state.session.lock().unwrap();
        if s.id != id {
            return Ok(());
        }
        s.request.take()
    };
    let Some(r) = request else { return Ok(()) };
    if let Some(win) = app.get_webview_window(LABEL) {
        let _ = win.hide();
    }
    if let Some(tool) = tool {
        let paths: Vec<_> = r.files.into_iter().map(|f| f.path).collect();
        app.emit_to("main", "morf://wheel-tool", serde_json::json!({"paths": paths,"tool": tool}))
            .map_err(|e| e.to_string())?;
        crate::show_main(&app);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn stays_in_work_area_on_offset_displays() {
        assert_eq!(axis(-12., -1920, 1920, 768), -768);
        assert_eq!(axis(2160., 1920, 1080, 512), 1920);
        assert_eq!(axis(1000., 0, 1920, 512), 744);
        assert_eq!(axis(210., 0, 400, 512), 0);
    }
    #[test]
    fn rejects_empty_or_partial_selections() {
        assert!(describe(vec![]).is_err());
        assert!(describe(vec!["Cargo.toml".into(), "non-existent-wheel-test-file".into()]).is_err());
    }
}
