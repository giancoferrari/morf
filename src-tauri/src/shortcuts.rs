//! Each feature owns exactly one binding. Register a replacement before retiring the old one.
use std::sync::Mutex;
use tauri::{AppHandle, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

#[derive(Clone, Copy)]
pub enum Feature {
    Dictate,
    Wheel,
}

#[derive(Default)]
pub struct Bindings(Mutex<[Option<Shortcut>; 2]>);

pub fn set(app: &AppHandle, feature: Feature, combo: Option<&str>) -> Result<(), String> {
    let next = combo
        .map(str::parse::<Shortcut>)
        .transpose()
        .map_err(|_| "Try a different shortcut.".to_string())?;
    let state = app.state::<Bindings>();
    let mut keys = state.0.try_lock().map_err(|_| "A shortcut is changing. Try again.".to_string())?;
    let slot = feature as usize;
    let old = keys[slot];
    if old == next {
        return Ok(());
    }
    let gs = app.global_shortcut();
    if let Some(key) = next {
        if keys[1 - slot] == Some(key) {
            return Err("Dictate and Morf Wheel need different shortcuts.".into());
        }
        gs.on_shortcut(key, move |app, _, event| {
            let down = event.state() == ShortcutState::Pressed;
            match feature {
                Feature::Wheel => crate::wheel::shortcut(app, down),
                Feature::Dictate => {
                    let d = app.state::<crate::dictate::Shared>();
                    if down { d.press() } else { d.release() }
                }
            }
        })
        .map_err(|_| "That shortcut is unavailable. Try another combination.".to_string())?;
    }
    if let Some(key) = old {
        if let Err(e) = gs.unregister(key) {
            if let Some(k) = next {
                let _ = gs.unregister(k);
            }
            return Err(e.to_string());
        }
    }
    keys[slot] = next;
    Ok(())
}
