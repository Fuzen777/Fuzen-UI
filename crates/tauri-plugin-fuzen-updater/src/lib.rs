//! Shared signed dual-target updater plugin for Installed (per-user NSIS) and Portable Fuzen
//! Tauri apps (`@fuzen/ui/tauri/react`, `@fuzen/ui/tauri/vanilla`).

pub mod commands;
pub mod copy_kind;
pub mod failed_versions;
pub mod idle;
pub mod portable_swap;
pub mod restore_window;
pub mod staging;
pub mod state_machine;
pub mod types;

pub use copy_kind::{DEFAULT_PORTABLE_MARKER, UNINSTALLER_NAME, detect_copy_kind, probe_writable};
pub use portable_swap::{PortableSwapConfig, cleanup_stale_files};
pub use restore_window::{
    StartupArgs, UPDATED_ARG_PREFIX, WAIT_PID_ARG_PREFIX, current_restore_mode,
    handle_startup_args, restore_window_after_update, should_defer_whats_new,
};
pub use state_machine::{
    BeforeExitFn, BusyCheckFn, PORTABLE_TARGET, READY_EVENT, RESULT_EVENT, STATE_EVENT,
    UpdaterConfig, UpdaterState, apply_staged_on_startup,
};
pub use types::{
    CopyKind, DownloadProgress, UpdateMode, UpdaterApplyOutcome, UpdaterApplyResult, UpdaterError,
    UpdaterPhase, UpdaterSnapshot, WindowRestoreMode,
};

use std::path::PathBuf;
use std::time::Duration;

use tauri::{
    AppHandle, Manager, RunEvent, Runtime, WindowEvent,
    plugin::{Builder as PluginBuilder, TauriPlugin},
};

/// Configures and builds `tauri-plugin-fuzen-updater`.
#[derive(Default)]
pub struct Builder {
    config: UpdaterConfig,
}

impl Builder {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn portable_markers<I, S>(mut self, markers: I) -> Self
    where
        I: IntoIterator<Item = S>,
        S: Into<String>,
    {
        self.config.portable_markers = markers.into_iter().map(Into::into).collect();
        self
    }

    pub fn preserve_paths<I, S>(mut self, paths: I) -> Self
    where
        I: IntoIterator<Item = S>,
        S: Into<String>,
    {
        self.config.swap.preserve_paths = paths.into_iter().map(Into::into).collect();
        self
    }

    pub fn companion_paths<I, S>(mut self, paths: I) -> Self
    where
        I: IntoIterator<Item = S>,
        S: Into<String>,
    {
        self.config.swap.companion_paths = paths.into_iter().map(Into::into).collect();
        self
    }

    pub fn allow_locked_rename_paths<I, S>(mut self, paths: I) -> Self
    where
        I: IntoIterator<Item = S>,
        S: Into<String>,
    {
        self.config.swap.allow_locked_rename_paths = paths.into_iter().map(Into::into).collect();
        self
    }

    pub fn idle_timeout(mut self, timeout: Duration) -> Self {
        self.config.idle_timeout = timeout;
        self
    }

    pub fn initial_mode(mut self, mode: UpdateMode) -> Self {
        self.config.initial_mode = mode;
        self
    }

    pub fn is_busy<F>(mut self, predicate: F) -> Self
    where
        F: Fn() -> bool + Send + Sync + 'static,
    {
        self.config.is_busy = Some(std::sync::Arc::new(predicate));
        self
    }

    pub fn on_before_exit<F>(mut self, hook: F) -> Self
    where
        F: Fn() + Send + Sync + 'static,
    {
        self.config.on_before_exit = Some(std::sync::Arc::new(hook));
        self
    }

    pub fn auth_header(mut self, name: impl Into<String>, value: impl Into<String>) -> Self {
        self.config.auth_header = Some((name.into(), value.into()));
        self
    }

    pub fn updates_dir(mut self, dir: PathBuf) -> Self {
        self.config.updates_dir_override = Some(dir);
        self
    }

    pub fn main_window_label(mut self, label: impl Into<String>) -> Self {
        self.config.main_window_label = label.into();
        self
    }

    pub fn build<R: Runtime>(self) -> TauriPlugin<R> {
        let main_label = self.config.main_window_label.clone();
        let mut config_slot = Some(self.config);
        PluginBuilder::new("fuzen-updater")
            .invoke_handler(tauri::generate_handler![
                commands::get_state,
                commands::set_mode,
                commands::check_now,
                commands::download_update,
                commands::cancel_download,
                commands::apply_update,
                commands::consume_last_result,
            ])
            .setup(move |app, _api| {
                let config = config_slot.take().unwrap_or_default();
                let state = UpdaterState::initialize(app, config);
                let has_updater_cfg = app.config().plugins.0.contains_key("updater");
                if has_updater_cfg {
                    // Register tauri-plugin-updater when configured and not already added by host.
                    let _ = app.plugin(tauri_plugin_updater::Builder::new().build());
                }
                let state_app = app.clone();
                app.manage(state);
                if let Some(managed) = app.try_state::<UpdaterState>() {
                    managed.spawn_background_loop(state_app);
                }
                Ok(())
            })
            .on_event(move |app, event| {
                if let RunEvent::WindowEvent {
                    label,
                    event: WindowEvent::Focused(focused),
                    ..
                } = event
                    && label == &main_label
                    && let Some(state) = app.try_state::<UpdaterState>()
                {
                    state.on_focus_changed(*focused);
                }
            })
            .build()
    }
}

/// Convenience extension methods on `AppHandle` for interacting with `tauri-plugin-fuzen-updater`.
pub trait FuzenUpdaterExt<R: Runtime> {
    fn fuzen_updater_snapshot(&self) -> Option<UpdaterSnapshot>;
    fn fuzen_updater_set_mode(&self, mode: UpdateMode) -> Option<UpdaterSnapshot>;
    fn fuzen_updater_on_focus(&self, focused: bool);
}

impl<R: Runtime> FuzenUpdaterExt<R> for AppHandle<R> {
    fn fuzen_updater_snapshot(&self) -> Option<UpdaterSnapshot> {
        self.try_state::<UpdaterState>().map(|s| s.snapshot())
    }

    fn fuzen_updater_set_mode(&self, mode: UpdateMode) -> Option<UpdaterSnapshot> {
        self.try_state::<UpdaterState>()
            .map(|s| s.set_mode(self, mode))
    }

    fn fuzen_updater_on_focus(&self, focused: bool) {
        if let Some(state) = self.try_state::<UpdaterState>() {
            state.on_focus_changed(focused);
        }
    }
}
