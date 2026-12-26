//! Startup handoff flags (`--fuzen-wait-pid`, `--fuzen-updated`), focus-free window restoration,
//! and NSIS installer launching (silent `/S` for Auto mode vs passive `/P` for manual clicks).

use std::path::Path;
use std::process::Command;
use std::sync::OnceLock;
use std::time::Duration;

use tauri::{Runtime, WebviewWindow};

use crate::types::WindowRestoreMode;

pub const WAIT_PID_ARG_PREFIX: &str = "--fuzen-wait-pid=";
pub const UPDATED_ARG_PREFIX: &str = "--fuzen-updated=";

const DEFAULT_WAIT_TIMEOUT: Duration = Duration::from_secs(15);

/// Parsed early-startup arguments emitted during a restart-to-update handoff.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct StartupArgs {
    pub wait_pid: Option<u32>,
    pub restore_mode: WindowRestoreMode,
}

static PROCESS_RESTORE_MODE: OnceLock<WindowRestoreMode> = OnceLock::new();

/// Parses `--fuzen-wait-pid=<pid>` and `--fuzen-updated=<mode>` from CLI args.
pub fn parse_startup_args(args: &[String]) -> StartupArgs {
    let wait_pid = args.iter().find_map(|arg| {
        arg.strip_prefix(WAIT_PID_ARG_PREFIX)?
            .trim()
            .parse::<u32>()
            .ok()
            .filter(|pid| *pid > 0)
    });
    let restore_mode = args
        .iter()
        .find_map(|arg| {
            arg.strip_prefix(UPDATED_ARG_PREFIX)
                .map(WindowRestoreMode::from_arg_value)
        })
        .unwrap_or(WindowRestoreMode::Normal);
    StartupArgs {
        wait_pid,
        restore_mode,
    }
}

/// Call before acquiring the single-instance lock: waits for the exiting instance to finish
/// releasing its lock and records the requested post-update window restore mode.
pub fn handle_startup_args() -> StartupArgs {
    let args: Vec<String> = std::env::args().collect();
    let parsed = parse_startup_args(&args);
    let _ = PROCESS_RESTORE_MODE.set(parsed.restore_mode);
    if let Some(pid) = parsed.wait_pid {
        wait_for_exiting_pid(pid, DEFAULT_WAIT_TIMEOUT);
    }
    parsed
}

/// Returns the restore mode captured by `handle_startup_args`.
pub fn current_restore_mode() -> WindowRestoreMode {
    PROCESS_RESTORE_MODE
        .get()
        .copied()
        .unwrap_or(WindowRestoreMode::Normal)
}

/// True when the app restarted silently in the background and should defer What's New until focus.
pub fn should_defer_whats_new() -> bool {
    current_restore_mode().defers_whats_new()
}

/// Waits up to `timeout` for `pid` to exit.
pub fn wait_for_exiting_pid(pid: u32, timeout: Duration) {
    #[cfg(windows)]
    {
        use windows::Win32::Foundation::CloseHandle;
        use windows::Win32::System::Threading::{
            OpenProcess, PROCESS_SYNCHRONIZE, WaitForSingleObject,
        };
        let ms = u32::try_from(timeout.as_millis()).unwrap_or(u32::MAX);
        // SAFETY: `OpenProcess` returns Err if the process already exited or access is denied;
        // valid handles are waited on and closed immediately.
        unsafe {
            if let Ok(handle) = OpenProcess(PROCESS_SYNCHRONIZE, false, pid) {
                let _ = WaitForSingleObject(handle, ms);
                let _ = CloseHandle(handle);
            }
        }
    }
    #[cfg(not(windows))]
    {
        let _ = (pid, timeout);
    }
}

/// Determines which restore mode should be passed to the relaunched process.
pub fn capture_window_restore_mode<R: Runtime>(
    window: Option<&WebviewWindow<R>>,
    silent: bool,
) -> WindowRestoreMode {
    if !silent {
        return WindowRestoreMode::Normal;
    }
    let Some(win) = window else {
        return WindowRestoreMode::Hidden;
    };
    if !win.is_visible().unwrap_or(true) {
        return WindowRestoreMode::Hidden;
    }
    if win.is_minimized().unwrap_or(false) {
        return WindowRestoreMode::Minimized;
    }
    if win.is_focused().unwrap_or(false) {
        return WindowRestoreMode::Normal;
    }
    WindowRestoreMode::Background
}

/// Restores `window` according to `--fuzen-updated=<mode>`.
/// Returns `Ok(true)` if handled silently (caller must NOT call `show()`/`set_focus()`).
pub fn restore_window_after_update<R: Runtime>(window: &WebviewWindow<R>) -> tauri::Result<bool> {
    let mode = current_restore_mode();
    match mode {
        WindowRestoreMode::Normal => Ok(false),
        WindowRestoreMode::Hidden => Ok(true),
        WindowRestoreMode::Minimized => {
            #[cfg(windows)]
            {
                use windows::Win32::Foundation::HWND;
                use windows::Win32::UI::WindowsAndMessaging::{SW_SHOWMINNOACTIVE, ShowWindow};
                let raw = window.hwnd()?;
                // SAFETY: `raw.0` is a valid HWND owned by this window.
                unsafe {
                    let _ = ShowWindow(HWND(raw.0), SW_SHOWMINNOACTIVE);
                }
            }
            #[cfg(not(windows))]
            {
                let _ = window.minimize();
            }
            Ok(true)
        }
        WindowRestoreMode::Background => {
            #[cfg(windows)]
            {
                use windows::Win32::Foundation::HWND;
                use windows::Win32::UI::WindowsAndMessaging::{
                    GetForegroundWindow, SW_SHOWNOACTIVATE, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE,
                    SetWindowPos, ShowWindow,
                };
                let raw = window.hwnd()?;
                // SAFETY: standard Win32 calls showing our window behind the active foreground HWND.
                unsafe {
                    let fg = GetForegroundWindow();
                    let hwnd = HWND(raw.0);
                    let _ = ShowWindow(hwnd, SW_SHOWNOACTIVATE);
                    if !fg.0.is_null() && fg != hwnd {
                        let _ = SetWindowPos(
                            hwnd,
                            Some(fg),
                            0,
                            0,
                            0,
                            0,
                            SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE,
                        );
                    }
                }
            }
            #[cfg(not(windows))]
            {
                let _ = window.show();
            }
            Ok(true)
        }
    }
}

/// Formats NSIS CLI arguments for manual (`Passive`) vs silent (`Quiet`) updates.
pub fn nsis_installer_args(silent: bool, restore_mode: WindowRestoreMode) -> Vec<String> {
    if silent {
        vec![
            "/S".to_owned(),
            "/UPDATE".to_owned(),
            "/R".to_owned(),
            "/ARGS".to_owned(),
            format!("{UPDATED_ARG_PREFIX}{}", restore_mode.as_arg_value()),
        ]
    } else {
        vec!["/P".to_owned(), "/UPDATE".to_owned(), "/R".to_owned()]
    }
}

/// Launches the verified per-user NSIS installer.
pub fn launch_nsis_installer(
    installer_path: &Path,
    silent: bool,
    restore_mode: WindowRestoreMode,
) -> std::io::Result<()> {
    let args = nsis_installer_args(silent, restore_mode);
    let mut cmd = Command::new(installer_path);
    cmd.args(&args);
    #[cfg(windows)]
    if silent {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd.spawn().map(|_| ())
}

/// Launches the verified NSIS installer interactively (no `/S` or `/P`) so the user can choose
/// the target folder and re-register Windows Uninstall metadata and shortcuts.
pub fn launch_nsis_installer_interactive(installer_path: &Path) -> std::io::Result<()> {
    Command::new(installer_path).spawn().map(|_| ())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_startup_args_and_nsis_modes() {
        let args = vec![
            "App.exe".to_owned(),
            "--fuzen-wait-pid=1234".to_owned(),
            "--fuzen-updated=background".to_owned(),
        ];
        let parsed = parse_startup_args(&args);
        assert_eq!(parsed.wait_pid, Some(1234));
        assert_eq!(parsed.restore_mode, WindowRestoreMode::Background);
        assert!(parsed.restore_mode.defers_whats_new());

        let normal = parse_startup_args(&["App.exe".to_owned()]);
        assert_eq!(normal.wait_pid, None);
        assert_eq!(normal.restore_mode, WindowRestoreMode::Normal);
        assert!(!normal.restore_mode.defers_whats_new());

        let silent_nsis = nsis_installer_args(true, WindowRestoreMode::Minimized);
        assert_eq!(
            silent_nsis,
            vec!["/S", "/UPDATE", "/R", "/ARGS", "--fuzen-updated=minimized"]
        );
        let passive_nsis = nsis_installer_args(false, WindowRestoreMode::Normal);
        assert_eq!(passive_nsis, vec!["/P", "/UPDATE", "/R"]);
    }
}
