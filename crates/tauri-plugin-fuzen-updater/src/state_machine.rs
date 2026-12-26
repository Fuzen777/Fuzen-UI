//! Updater state machine, scheduling logic, and Tauri runtime orchestration.

use std::cmp::Ordering;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering as AtomicOrdering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use tauri::{AppHandle, Emitter, Manager, Runtime};
use tauri_plugin_updater::{Update, UpdaterExt};
use time::OffsetDateTime;
use time::format_description::well_known::Rfc3339;
use tokio::task::AbortHandle;

use fuzen_launch::meta::{
    DataLocationKind, migrate_legacy_portable_markers, read_meta, switch_orphaned_to_portable,
};

use crate::copy_kind::evaluate_capability;
use crate::failed_versions::{
    clear_failed, clear_last_result, is_failed, read_last_result, record_failed, write_last_result,
};
use crate::idle::{IdleTracker, allows_unobtrusive_windows_apply};
use crate::portable_swap::{
    PortableSwapConfig, cleanup_stale_files, extract_portable_payload, rollback_swap,
    swap_portable_files,
};
use crate::restore_window::{
    UPDATED_ARG_PREFIX, WAIT_PID_ARG_PREFIX, capture_window_restore_mode, launch_nsis_installer,
    launch_nsis_installer_interactive, should_defer_whats_new,
};
use crate::staging::{
    StagedMetadata, artifact_path, clear_staged, compare_versions, load_valid_staged,
    sha256_file_hex, sha256_hex, write_staged_artifact,
};
use crate::types::{
    CopyKind, UpdateMode, UpdaterApplyOutcome, UpdaterApplyResult, UpdaterError, UpdaterPhase,
    UpdaterSnapshot, WindowRestoreMode,
};

/// Dual-target platform key inside `latest.json` for portable Windows ZIPs.
pub const PORTABLE_TARGET: &str = "windows-x86_64-portable";

/// Event emitted with a full `UpdaterSnapshot` on every phase or progress transition.
pub const STATE_EVENT: &str = "fuzen-updater://state";
/// Event emitted once when a background auto-download finishes verifying and staging.
pub const READY_EVENT: &str = "fuzen-updater://ready";
/// Event emitted when a post-restart outcome (`last-result.json`) is ready.
pub const RESULT_EVENT: &str = "fuzen-updater://result";

pub const DEFAULT_IDLE_TIMEOUT: Duration = Duration::from_secs(30);
pub const CHECK_INITIAL_DELAY: Duration = Duration::from_secs(3);
pub const CHECK_SCHEDULER_TICK: Duration = Duration::from_secs(15 * 60);
pub const DAILY_CHECK_INTERVAL: Duration = Duration::from_secs(24 * 60 * 60);
pub const AUTO_RETRY_COOLDOWN: Duration = Duration::from_secs(6 * 60 * 60);
pub const IDLE_TICK_INTERVAL: Duration = Duration::from_secs(5);
const CHECK_TIMEOUT: Duration = Duration::from_secs(30);

pub type BusyCheckFn = Arc<dyn Fn() -> bool + Send + Sync>;
pub type BeforeExitFn = Arc<dyn Fn() + Send + Sync>;

/// Pure action selected by the background scheduler tick.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AutoAction {
    Check,
    Download,
    ApplyIdle,
}

/// Pure decision function for background scheduling (easy to unit test without clocks or network).
#[allow(clippy::too_many_arguments)]
pub fn next_auto_action(
    mode: UpdateMode,
    phase: UpdaterPhase,
    can_self_update: bool,
    target_version: Option<&str>,
    target_failed_before: bool,
    check_due: bool,
    download_retry_due: bool,
    idle_ready: bool,
) -> Option<AutoAction> {
    let effective = mode.effective(can_self_update);
    if matches!(
        phase,
        UpdaterPhase::Checking | UpdaterPhase::Downloading | UpdaterPhase::Applying
    ) {
        return None;
    }
    if phase == UpdaterPhase::Ready {
        if effective.allows_auto_apply() && idle_ready && !target_failed_before {
            return Some(AutoAction::ApplyIdle);
        }
        return None;
    }
    if phase == UpdaterPhase::Available
        && effective.allows_auto_download()
        && target_version.is_some()
    {
        return Some(AutoAction::Download);
    }
    if phase == UpdaterPhase::Failed
        && effective.allows_auto_download()
        && target_version.is_some()
        && !target_failed_before
        && download_retry_due
    {
        return Some(AutoAction::Download);
    }
    if effective.allows_background_check() && check_due {
        return Some(AutoAction::Check);
    }
    None
}

/// Returns `true` when a background check that found an update should immediately chain into downloading.
pub fn should_chain_download_after_check(
    snapshot: &UpdaterSnapshot,
    target_failed_before: bool,
) -> bool {
    snapshot.phase == UpdaterPhase::Available
        && snapshot
            .mode
            .effective(snapshot.can_self_update)
            .allows_auto_download()
        && snapshot.target_version.is_some()
        && !target_failed_before
}

/// Configuration captured from `Builder`.
pub struct UpdaterConfig {
    pub portable_markers: Vec<String>,
    pub swap: PortableSwapConfig,
    pub idle_timeout: Duration,
    pub initial_mode: UpdateMode,
    pub is_busy: Option<BusyCheckFn>,
    pub on_before_exit: Option<BeforeExitFn>,
    pub auth_header: Option<(String, String)>,
    pub updates_dir_override: Option<PathBuf>,
    pub main_window_label: String,
    pub updater_plugin_registered: bool,
}

impl Default for UpdaterConfig {
    fn default() -> Self {
        Self {
            portable_markers: vec![".portable.txt".to_owned()],
            swap: PortableSwapConfig::default(),
            idle_timeout: DEFAULT_IDLE_TIMEOUT,
            initial_mode: UpdateMode::Notify,
            is_busy: None,
            on_before_exit: None,
            auth_header: None,
            updates_dir_override: None,
            main_window_label: "main".to_owned(),
            updater_plugin_registered: false,
        }
    }
}

/// Managed runtime state stored in Tauri app state.
pub struct UpdaterState {
    config: UpdaterConfig,
    app_root: PathBuf,
    exe_path: PathBuf,
    updates_dir: PathBuf,
    has_updater_config: bool,
    updater_plugin_registered: AtomicBool,
    inner: Mutex<InnerState>,
}

struct InnerState {
    snapshot: UpdaterSnapshot,
    pending_update: Option<Update>,
    download_abort: Option<AbortHandle>,
    idle_tracker: IdleTracker,
    last_check_instant: Option<Instant>,
    last_download_failure: Option<Instant>,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

fn now_rfc3339() -> String {
    OffsetDateTime::now_utc()
        .format(&Rfc3339)
        .unwrap_or_else(|_| "1970-01-01T00:00:00Z".to_owned())
}

fn source_label_for(copy_kind: CopyKind) -> &'static str {
    match copy_kind {
        CopyKind::Portable => "Signed Portable Zip",
        CopyKind::Installed | CopyKind::OrphanedInstall => "Signed Installer",
        CopyKind::Other => "GitHub Release",
    }
}

fn sanitize_filename_version(version: &str) -> String {
    version
        .trim()
        .trim_start_matches(['v', 'V'])
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect()
}

/// Resolves the updates directory for this copy.
pub fn resolve_updates_dir<R: Runtime>(
    app: &AppHandle<R>,
    copy_kind: CopyKind,
    app_root: &Path,
    override_dir: Option<&Path>,
) -> PathBuf {
    if let Some(dir) = override_dir {
        return dir.to_path_buf();
    }
    if copy_kind == CopyKind::Portable {
        return app_root.join("data").join("updates");
    }
    if read_meta(app_root)
        .ok()
        .flatten()
        .and_then(|meta| meta.data_location)
        == Some(DataLocationKind::Local)
    {
        return app_root.join("data").join("updates");
    }
    app.path()
        .app_data_dir()
        .unwrap_or_else(|_| app_root.to_path_buf())
        .join("updates")
}

/// Applies any verified staged update newer than the running version before the main UI window opens.
/// Returns `true` if a handoff was started and the caller should exit immediately.
pub fn apply_staged_on_startup(
    updates_dir: &Path,
    exe_path: &Path,
    current_version: &str,
    copy_kind: CopyKind,
    swap_config: &PortableSwapConfig,
) -> bool {
    let Some((staged, artifact)) = load_valid_staged(updates_dir, current_version) else {
        return false;
    };
    if is_failed(updates_dir, &staged.version) {
        return false;
    }
    let Some(app_root) = exe_path.parent() else {
        return false;
    };
    apply_artifact_sync(
        updates_dir,
        app_root,
        exe_path,
        current_version,
        copy_kind,
        swap_config,
        &staged,
        &artifact,
        false,
        WindowRestoreMode::Normal,
    )
    .is_ok()
}

impl UpdaterState {
    pub fn initialize<R: Runtime>(app: &AppHandle<R>, config: UpdaterConfig) -> Self {
        let exe_path = std::env::current_exe().unwrap_or_else(|_| PathBuf::from("."));
        let app_root = exe_path
            .parent()
            .map(Path::to_path_buf)
            .unwrap_or_else(|| PathBuf::from("."));
        let _ = migrate_legacy_portable_markers(&app_root);
        let has_updater_config = app.config().plugins.0.contains_key("updater");
        let (copy_kind, can_self_update, blocked_reason) =
            evaluate_capability(&app_root, &config.portable_markers, has_updater_config);
        let current_version = app.package_info().version.to_string();
        let updates_dir = resolve_updates_dir(
            app,
            copy_kind,
            &app_root,
            config.updates_dir_override.as_deref(),
        );

        let exe_name = exe_path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("app.exe");
        cleanup_stale_files(&app_root, exe_name, &config.swap.companion_paths);

        let mut snapshot = UpdaterSnapshot::initial(
            current_version.clone(),
            config.initial_mode,
            copy_kind,
            can_self_update,
            blocked_reason,
        );
        snapshot.source_label = Some(source_label_for(copy_kind).to_owned());
        snapshot.should_defer_whats_new = should_defer_whats_new();
        snapshot.idle_timeout_secs = config.idle_timeout.as_secs();

        if let Some(result) = read_last_result(&updates_dir) {
            snapshot.last_result = Some(result);
        }

        if let Some((staged, _)) = load_valid_staged(&updates_dir, &current_version) {
            snapshot.phase = UpdaterPhase::Ready;
            snapshot.target_version = Some(staged.version);
            snapshot.release_date = staged.pub_date;
            snapshot.notes = staged.notes;
            snapshot.size_bytes = Some(staged.size_bytes);
            snapshot.downloaded_bytes = staged.size_bytes;
        }

        let updater_plugin_registered = AtomicBool::new(config.updater_plugin_registered);
        Self {
            config,
            app_root,
            exe_path,
            updates_dir,
            has_updater_config,
            updater_plugin_registered,
            inner: Mutex::new(InnerState {
                snapshot,
                pending_update: None,
                download_abort: None,
                idle_tracker: IdleTracker::new(true),
                last_check_instant: None,
                last_download_failure: None,
            }),
        }
    }

    pub fn snapshot(&self) -> UpdaterSnapshot {
        lock(&self.inner).snapshot.clone()
    }

    pub fn updates_dir(&self) -> &Path {
        &self.updates_dir
    }

    pub fn on_focus_changed(&self, focused: bool) {
        let mut inner = lock(&self.inner);
        inner.idle_tracker.on_focus_changed(focused);
        if focused && inner.snapshot.should_defer_whats_new {
            inner.snapshot.should_defer_whats_new = false;
        }
    }

    pub fn set_mode<R: Runtime>(&self, app: &AppHandle<R>, mode: UpdateMode) -> UpdaterSnapshot {
        let snapshot = {
            let mut inner = lock(&self.inner);
            inner.snapshot.mode = mode.effective(inner.snapshot.can_self_update);
            inner.snapshot.clone()
        };
        emit_state(app, &snapshot);
        snapshot
    }

    pub fn consume_last_result<R: Runtime>(
        &self,
        app: &AppHandle<R>,
    ) -> Option<UpdaterApplyResult> {
        let (result, snapshot) = {
            let mut inner = lock(&self.inner);
            let res = inner.snapshot.last_result.take();
            (res, inner.snapshot.clone())
        };
        if result.is_some() {
            clear_last_result(&self.updates_dir);
            emit_state(app, &snapshot);
        }
        result
    }

    pub fn cancel_download<R: Runtime>(&self, app: &AppHandle<R>) {
        let snapshot = {
            let mut inner = lock(&self.inner);
            if let Some(abort) = inner.download_abort.take() {
                abort.abort();
            }
            if inner.snapshot.phase == UpdaterPhase::Downloading {
                inner.snapshot.phase = if inner.snapshot.target_version.is_some() {
                    UpdaterPhase::Available
                } else {
                    UpdaterPhase::UpToDate
                };
                inner.snapshot.downloaded_bytes = 0;
            }
            inner.snapshot.clone()
        };
        emit_state(app, &snapshot);
    }

    fn is_busy(&self) -> bool {
        self.config.is_busy.as_ref().is_some_and(|f| f())
    }

    pub fn spawn_background_loop<R: Runtime>(&self, app: AppHandle<R>) {
        let check_app = app.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(CHECK_INITIAL_DELAY).await;
            loop {
                run_scheduler_tick(&check_app).await;
                tokio::time::sleep(IDLE_TICK_INTERVAL).await;
            }
        });
    }
}

fn emit_state<R: Runtime>(app: &AppHandle<R>, snapshot: &UpdaterSnapshot) {
    let _ = app.emit(STATE_EVENT, snapshot);
}

async fn run_scheduler_tick<R: Runtime>(app: &AppHandle<R>) {
    let Some(state) = app.try_state::<UpdaterState>() else {
        return;
    };
    let action = {
        let inner = lock(&state.inner);
        let now = Instant::now();
        let check_due = inner
            .last_check_instant
            .is_none_or(|t| now.saturating_duration_since(t) >= DAILY_CHECK_INTERVAL);
        let retry_due = inner
            .last_download_failure
            .is_none_or(|t| now.saturating_duration_since(t) >= AUTO_RETRY_COOLDOWN);
        let target_failed = inner
            .snapshot
            .target_version
            .as_deref()
            .is_some_and(|v| is_failed(&state.updates_dir, v));
        let idle_ready = inner.idle_tracker.is_idle_ready_at(
            now,
            state.config.idle_timeout,
            state.is_busy(),
            allows_unobtrusive_windows_apply(),
        );
        next_auto_action(
            inner.snapshot.mode,
            inner.snapshot.phase,
            inner.snapshot.can_self_update,
            inner.snapshot.target_version.as_deref(),
            target_failed,
            check_due,
            retry_due,
            idle_ready,
        )
    };
    match action {
        Some(AutoAction::Check) => {
            if let Ok(snap) = check_now(app, false).await {
                let target_failed = snap
                    .target_version
                    .as_deref()
                    .is_some_and(|v| is_failed(&state.updates_dir, v));
                if should_chain_download_after_check(&snap, target_failed) {
                    let _ = download_update(app, true).await;
                }
            }
        }
        Some(AutoAction::Download) => {
            let _ = download_update(app, true).await;
        }
        Some(AutoAction::ApplyIdle) => {
            let _ = apply_update(app, true).await;
        }
        None => {}
    }
}

fn ensure_updater_plugin_registered<R: Runtime>(
    app: &AppHandle<R>,
    state: &UpdaterState,
) -> Result<(), String> {
    if state
        .updater_plugin_registered
        .load(AtomicOrdering::Acquire)
    {
        return Ok(());
    }
    app.plugin(tauri_plugin_updater::Builder::new().build())
        .map_err(|error| format!("Failed to initialize updater plugin: {error}"))?;
    state
        .updater_plugin_registered
        .store(true, AtomicOrdering::Release);
    Ok(())
}

/// Checks GitHub Releases (`latest.json`) using the matching target for Installed vs Portable.
pub async fn check_now<R: Runtime>(
    app: &AppHandle<R>,
    manual: bool,
) -> Result<UpdaterSnapshot, String> {
    let state = app
        .try_state::<UpdaterState>()
        .ok_or_else(|| "Updater plugin is not initialized.".to_owned())?;

    if !state.has_updater_config {
        let snapshot = state.snapshot();
        return Ok(snapshot);
    }

    // Lazily register `tauri-plugin-updater` outside `.setup()`'s plugin-store lock when the host
    // did not register it ahead of time via `Builder::register(...)` or `.with_host_updater()`.
    ensure_updater_plugin_registered(app, &state)?;

    let (copy_kind, checking_snap) = {
        let mut inner = lock(&state.inner);
        if matches!(
            inner.snapshot.phase,
            UpdaterPhase::Checking | UpdaterPhase::Downloading | UpdaterPhase::Applying
        ) {
            return Ok(inner.snapshot.clone());
        }
        inner.snapshot.phase = UpdaterPhase::Checking;
        inner.snapshot.error_message = None;
        inner.snapshot.error_detail = None;
        (inner.snapshot.copy_kind, inner.snapshot.clone())
    };
    emit_state(app, &checking_snap);

    let mut builder = app.updater_builder().timeout(CHECK_TIMEOUT);
    if copy_kind == CopyKind::Portable {
        builder = builder.target(PORTABLE_TARGET);
    }
    if let Some((name, value)) = &state.config.auth_header {
        builder = builder
            .header(name.as_str(), value.as_str())
            .map_err(|e| e.to_string())?;
    }
    let check_result = match builder.build() {
        Ok(updater) => updater.check().await.map_err(|e| e.to_string()),
        Err(error) => Err(error.to_string()),
    };

    let (result, final_snap) = {
        let mut inner = lock(&state.inner);
        inner.last_check_instant = Some(Instant::now());
        inner.snapshot.last_checked_at = Some(now_rfc3339());
        match check_result {
            Ok(Some(update)) => {
                let is_newer_than_staged = inner.snapshot.phase_is_ready()
                    && inner
                        .snapshot
                        .target_version
                        .as_deref()
                        .is_some_and(|staged| {
                            compare_versions(&update.version, staged) == Ordering::Greater
                        });
                let preserve_ready = inner.snapshot.target_version.as_deref()
                    == Some(update.version.as_str())
                    && load_valid_staged(&state.updates_dir, &inner.snapshot.current_version)
                        .is_some();
                if preserve_ready && !is_newer_than_staged {
                    inner.snapshot.phase = UpdaterPhase::Ready;
                } else {
                    inner.snapshot.phase = UpdaterPhase::Available;
                    inner.snapshot.target_version = Some(update.version.clone());
                    inner.snapshot.notes = update.body.clone();
                    inner.snapshot.release_date = update.date.and_then(|d| d.format(&Rfc3339).ok());
                    inner.snapshot.downloaded_bytes = 0;
                    inner.snapshot.size_bytes = None;
                }
                inner.pending_update = Some(update);
                (Ok(inner.snapshot.clone()), inner.snapshot.clone())
            }
            Ok(None) => {
                inner.pending_update = None;
                if let Some((staged, _)) =
                    load_valid_staged(&state.updates_dir, &inner.snapshot.current_version)
                {
                    inner.snapshot.phase = UpdaterPhase::Ready;
                    inner.snapshot.target_version = Some(staged.version);
                } else {
                    inner.snapshot.phase = UpdaterPhase::UpToDate;
                    inner.snapshot.target_version = None;
                    inner.snapshot.notes = None;
                    inner.snapshot.release_date = None;
                    inner.snapshot.size_bytes = None;
                    inner.snapshot.downloaded_bytes = 0;
                }
                (Ok(inner.snapshot.clone()), inner.snapshot.clone())
            }
            Err(detail) => {
                // Background network errors stay silent; manual checks surface errors inline.
                if manual {
                    inner.snapshot.phase = UpdaterPhase::Failed;
                    inner.snapshot.error_message = Some("Couldn't check for updates.".to_owned());
                    inner.snapshot.error_detail = Some(detail.clone());
                    (Err(detail), inner.snapshot.clone())
                } else {
                    inner.snapshot.phase = if inner.snapshot.target_version.is_some() {
                        UpdaterPhase::Available
                    } else {
                        UpdaterPhase::UpToDate
                    };
                    (Ok(inner.snapshot.clone()), inner.snapshot.clone())
                }
            }
        }
    };
    emit_state(app, &final_snap);
    result
}

trait ReadyPhaseHelper {
    fn phase_is_ready(&self) -> bool;
}

impl ReadyPhaseHelper for UpdaterSnapshot {
    fn phase_is_ready(&self) -> bool {
        self.phase == UpdaterPhase::Ready
    }
}

/// Downloads, verifies (Minisign via `tauri-plugin-updater`), and stages the available update.
pub async fn download_update<R: Runtime>(
    app: &AppHandle<R>,
    background: bool,
) -> Result<UpdaterSnapshot, String> {
    let state = app
        .try_state::<UpdaterState>()
        .ok_or_else(|| "Updater plugin is not initialized.".to_owned())?;

    let (update, copy_kind, can_self_update, blocked_reason) = {
        let inner = lock(&state.inner);
        (
            inner.pending_update.clone(),
            inner.snapshot.copy_kind,
            inner.snapshot.can_self_update,
            inner.snapshot.blocked_reason.clone(),
        )
    };
    if !can_self_update {
        return Err(blocked_reason.unwrap_or_else(|| "This copy cannot update itself.".to_owned()));
    }
    let Some(update) = update else {
        return Err(UpdaterError::NoUpdateAvailable.to_string());
    };

    let target_version = update.version.clone();
    let dl_start = {
        let mut inner = lock(&state.inner);
        inner.snapshot.phase = UpdaterPhase::Downloading;
        inner.snapshot.downloaded_bytes = 0;
        inner.snapshot.error_message = None;
        inner.snapshot.error_detail = None;
        inner.snapshot.clone()
    };
    emit_state(app, &dl_start);

    let progress_app = app.clone();
    let dl_update = update.clone();
    let join = tauri::async_runtime::spawn(async move {
        let mut received: u64 = 0;
        let mut last_emit: u64 = 0;
        dl_update
            .download(
                |chunk_len, total| {
                    received = received.saturating_add(chunk_len as u64);
                    if received.saturating_sub(last_emit) >= 64 * 1024 || total == Some(received) {
                        last_emit = received;
                        if let Some(st) = progress_app.try_state::<UpdaterState>() {
                            let snap = {
                                let mut inner = lock(&st.inner);
                                inner.snapshot.downloaded_bytes = received;
                                inner.snapshot.size_bytes = total;
                                inner.snapshot.clone()
                            };
                            emit_state(&progress_app, &snap);
                        }
                    }
                },
                || {},
            )
            .await
    });

    {
        let mut inner = lock(&state.inner);
        inner.download_abort = Some(join.inner().abort_handle());
    }
    let join_res = join.await;
    {
        let mut inner = lock(&state.inner);
        inner.download_abort = None;
    }

    let bytes = match join_res {
        Ok(Ok(bytes)) => bytes,
        Ok(Err(err)) => {
            return fail_download(app, &state, &target_version, err.to_string(), background);
        }
        Err(tauri::Error::JoinError(err)) if err.is_cancelled() => {
            return Ok(state.snapshot());
        }
        Err(err) => {
            return fail_download(app, &state, &target_version, err.to_string(), background);
        }
    };

    let ext = if copy_kind == CopyKind::Portable {
        "zip"
    } else {
        "exe"
    };
    let artifact_file = format!(
        "update-{}.{ext}",
        sanitize_filename_version(&target_version)
    );
    let metadata = StagedMetadata {
        version: target_version.clone(),
        target: if copy_kind == CopyKind::Portable {
            PORTABLE_TARGET.to_owned()
        } else {
            "windows-x86_64".to_owned()
        },
        artifact_file,
        sha256: sha256_hex(&bytes),
        size_bytes: bytes.len() as u64,
        notes: update.body.clone(),
        pub_date: update.date.and_then(|d| d.format(&Rfc3339).ok()),
        staged_at: now_rfc3339(),
    };

    if let Err(err) = write_staged_artifact(&state.updates_dir, &metadata, &bytes) {
        return fail_download(app, &state, &target_version, err.to_string(), background);
    }

    let ready_snap = {
        let mut inner = lock(&state.inner);
        inner.last_download_failure = None;
        inner.snapshot.phase = UpdaterPhase::Ready;
        inner.snapshot.target_version = Some(metadata.version);
        inner.snapshot.size_bytes = Some(metadata.size_bytes);
        inner.snapshot.downloaded_bytes = metadata.size_bytes;
        inner.snapshot.error_message = None;
        inner.snapshot.error_detail = None;
        inner.snapshot.clone()
    };
    emit_state(app, &ready_snap);
    if background {
        let _ = app.emit(READY_EVENT, &ready_snap);
    }
    Ok(ready_snap)
}

fn fail_download<R: Runtime>(
    app: &AppHandle<R>,
    state: &UpdaterState,
    target_version: &str,
    detail: String,
    background: bool,
) -> Result<UpdaterSnapshot, String> {
    let snap = {
        let mut inner = lock(&state.inner);
        if background {
            inner.last_download_failure = Some(Instant::now());
        }
        inner.snapshot.phase = UpdaterPhase::Failed;
        inner.snapshot.error_message = Some(format!(
            "Couldn't download v{target_version}. Kept v{}.",
            inner.snapshot.current_version
        ));
        inner.snapshot.error_detail = Some(detail.clone());
        inner.snapshot.clone()
    };
    emit_state(app, &snap);
    Err(detail)
}

/// Applies the staged update (portable swap + relaunch or NSIS silent/passive launch) and exits.
pub async fn apply_update<R: Runtime>(app: &AppHandle<R>, silent: bool) -> Result<(), String> {
    let state = app
        .try_state::<UpdaterState>()
        .ok_or_else(|| "Updater plugin is not initialized.".to_owned())?;
    let (current_version, copy_kind) = {
        let mut inner = lock(&state.inner);
        if !inner.snapshot.can_self_update {
            return Err(inner
                .snapshot
                .blocked_reason
                .clone()
                .unwrap_or_else(|| "This copy cannot update itself.".to_owned()));
        }
        inner.snapshot.phase = UpdaterPhase::Applying;
        emit_state(app, &inner.snapshot);
        (
            inner.snapshot.current_version.clone(),
            inner.snapshot.copy_kind,
        )
    };

    let Some((staged, artifact)) = load_valid_staged(&state.updates_dir, &current_version) else {
        let snap = {
            let mut inner = lock(&state.inner);
            inner.snapshot.phase = UpdaterPhase::Failed;
            inner.snapshot.error_message = Some("No verified staged update found.".to_owned());
            inner.snapshot.error_detail = None;
            inner.snapshot.clone()
        };
        emit_state(app, &snap);
        return Err(UpdaterError::NoStagedUpdate.to_string());
    };

    let window = app.get_webview_window(&state.config.main_window_label);
    let restore_mode = capture_window_restore_mode(window.as_ref(), silent);

    if let Some(on_exit) = &state.config.on_before_exit {
        on_exit();
    }

    match apply_artifact_sync(
        &state.updates_dir,
        &state.app_root,
        &state.exe_path,
        &current_version,
        copy_kind,
        &state.config.swap,
        &staged,
        &artifact,
        silent,
        restore_mode,
    ) {
        Ok(()) => {
            clear_failed(&state.updates_dir, &staged.version);
            app.exit(0);
            Ok(())
        }
        Err(err) => {
            let detail = err.to_string();
            record_failed(&state.updates_dir, &staged.version, &detail, &now_rfc3339());
            let result = UpdaterApplyResult {
                from_version: current_version.clone(),
                target_version: staged.version.clone(),
                outcome: UpdaterApplyOutcome::Failed,
                reason: Some(detail.clone()),
                silent,
                timestamp: now_rfc3339(),
            };
            write_last_result(&state.updates_dir, &result);
            let snap = {
                let mut inner = lock(&state.inner);
                inner.snapshot.phase = UpdaterPhase::Failed;
                inner.snapshot.error_message = Some(format!(
                    "Couldn't install v{}. Kept v{current_version}.",
                    staged.version
                ));
                inner.snapshot.error_detail = Some(detail.clone());
                inner.snapshot.last_result = Some(result.clone());
                inner.snapshot.clone()
            };
            emit_state(app, &snap);
            let _ = app.emit(RESULT_EVENT, &result);
            Err(detail)
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn apply_artifact_sync(
    updates_dir: &Path,
    app_root: &Path,
    exe_path: &Path,
    current_version: &str,
    copy_kind: CopyKind,
    swap_config: &PortableSwapConfig,
    staged: &StagedMetadata,
    artifact: &Path,
    silent: bool,
    restore_mode: WindowRestoreMode,
) -> Result<(), UpdaterError> {
    let actual_sha = sha256_file_hex(artifact)?;
    if !actual_sha.eq_ignore_ascii_case(&staged.sha256) {
        clear_staged(updates_dir);
        return Err(UpdaterError::IntegrityFailed(
            "staged artifact checksum mismatch".to_owned(),
        ));
    }

    let outcome_record = UpdaterApplyResult {
        from_version: current_version.to_owned(),
        target_version: staged.version.clone(),
        outcome: UpdaterApplyOutcome::Updated,
        reason: None,
        silent,
        timestamp: now_rfc3339(),
    };

    if copy_kind == CopyKind::Portable {
        let exe_name = exe_path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("app.exe");
        let zip_bytes = std::fs::read(artifact)?;
        let extracted = extract_portable_payload(&zip_bytes, exe_name, app_root, swap_config)?;
        let old_exe = swap_portable_files(exe_path, app_root, &extracted)?;
        write_last_result(updates_dir, &outcome_record);
        clear_staged(updates_dir);

        let wait_arg = format!("{WAIT_PID_ARG_PREFIX}{}", std::process::id());
        let restore_arg = format!("{UPDATED_ARG_PREFIX}{}", restore_mode.as_arg_value());
        if let Err(err) = Command::new(exe_path)
            .arg(wait_arg)
            .arg(restore_arg)
            .spawn()
        {
            let _ = rollback_swap(exe_path, &old_exe);
            clear_last_result(updates_dir);
            return Err(UpdaterError::SwapFailed {
                detail: format!("couldn't relaunch updated executable: {err}"),
                rolled_back: true,
            });
        }
        return Ok(());
    }

    let Some(resolved) = artifact_path(updates_dir, staged) else {
        return Err(UpdaterError::IntegrityFailed(
            "invalid staged installer path".to_owned(),
        ));
    };
    write_last_result(updates_dir, &outcome_record);
    launch_nsis_installer(&resolved, silent, restore_mode).map_err(|err| {
        clear_last_result(updates_dir);
        UpdaterError::Io(err)
    })?;
    Ok(())
}

/// Converts an orphaned installation to `Portable` in place by writing `.meta.json` and
/// removing the orphaned `uninstall.exe`, then re-evaluates self-update capability.
pub async fn switch_to_portable<R: Runtime>(app: &AppHandle<R>) -> Result<UpdaterSnapshot, String> {
    let state = app
        .try_state::<UpdaterState>()
        .ok_or_else(|| "Updater plugin is not initialized.".to_owned())?;

    switch_orphaned_to_portable(&state.app_root)
        .map_err(|err| format!("Couldn't switch to portable mode: {err}"))?;

    let (copy_kind, can_self_update, blocked_reason) = evaluate_capability(
        &state.app_root,
        &state.config.portable_markers,
        state.has_updater_config,
    );
    let snap = {
        let mut inner = lock(&state.inner);
        inner.pending_update = None;
        inner.snapshot.copy_kind = copy_kind;
        inner.snapshot.can_self_update = can_self_update;
        inner.snapshot.blocked_reason = blocked_reason;
        inner.snapshot.mode = inner.snapshot.mode.effective(can_self_update);
        inner.snapshot.source_label = Some(source_label_for(copy_kind).to_owned());
        inner.snapshot.phase = UpdaterPhase::UpToDate;
        inner.snapshot.error_message = None;
        inner.snapshot.error_detail = None;
        inner.snapshot.clone()
    };
    emit_state(app, &snap);
    Ok(snap)
}

/// Downloads the latest signed NSIS installer (ignoring whether the remote version matches the
/// running version), launches it interactively without `/S` or `/P`, and exits the app so the
/// user can repair Windows registration and shortcuts.
pub async fn repair_installation<R: Runtime>(app: &AppHandle<R>) -> Result<(), String> {
    let state = app
        .try_state::<UpdaterState>()
        .ok_or_else(|| "Updater plugin is not initialized.".to_owned())?;

    if !state.has_updater_config {
        return Err("This build does not have an update endpoint configured.".to_owned());
    }
    ensure_updater_plugin_registered(app, &state)?;

    let checking_snap = {
        let mut inner = lock(&state.inner);
        if matches!(
            inner.snapshot.phase,
            UpdaterPhase::Checking | UpdaterPhase::Downloading | UpdaterPhase::Applying
        ) {
            return Ok(());
        }
        inner.snapshot.phase = UpdaterPhase::Checking;
        inner.snapshot.error_message = None;
        inner.snapshot.error_detail = None;
        inner.snapshot.clone()
    };
    emit_state(app, &checking_snap);

    let mut builder = app
        .updater_builder()
        .timeout(CHECK_TIMEOUT)
        .version_comparator(|_, _| true);
    if let Some((name, value)) = &state.config.auth_header {
        builder = builder
            .header(name.as_str(), value.as_str())
            .map_err(|e| e.to_string())?;
    }
    let check_result = match builder.build() {
        Ok(updater) => updater.check().await.map_err(|e| e.to_string()),
        Err(error) => Err(error.to_string()),
    };

    let update = match check_result {
        Ok(Some(update)) => update,
        Ok(None) => {
            return fail_repair(
                app,
                &state,
                "No installer was published in the latest release.".to_owned(),
            );
        }
        Err(detail) => return fail_repair(app, &state, detail),
    };

    let dl_start = {
        let mut inner = lock(&state.inner);
        inner.snapshot.phase = UpdaterPhase::Downloading;
        inner.snapshot.target_version = Some(update.version.clone());
        inner.snapshot.downloaded_bytes = 0;
        inner.snapshot.size_bytes = None;
        inner.snapshot.error_message = None;
        inner.snapshot.error_detail = None;
        inner.snapshot.clone()
    };
    emit_state(app, &dl_start);

    let progress_app = app.clone();
    let join = tauri::async_runtime::spawn(async move {
        let mut received: u64 = 0;
        let mut last_emit: u64 = 0;
        update
            .download(
                |chunk_len, total| {
                    received = received.saturating_add(chunk_len as u64);
                    if received.saturating_sub(last_emit) >= 64 * 1024 || total == Some(received) {
                        last_emit = received;
                        if let Some(st) = progress_app.try_state::<UpdaterState>() {
                            let snap = {
                                let mut inner = lock(&st.inner);
                                inner.snapshot.downloaded_bytes = received;
                                inner.snapshot.size_bytes = total;
                                inner.snapshot.clone()
                            };
                            emit_state(&progress_app, &snap);
                        }
                    }
                },
                || {},
            )
            .await
    });

    {
        let mut inner = lock(&state.inner);
        inner.download_abort = Some(join.inner().abort_handle());
    }
    let join_res = join.await;
    {
        let mut inner = lock(&state.inner);
        inner.download_abort = None;
    }

    let bytes = match join_res {
        Ok(Ok(bytes)) => bytes,
        Ok(Err(err)) => return fail_repair(app, &state, err.to_string()),
        Err(tauri::Error::JoinError(err)) if err.is_cancelled() => return Ok(()),
        Err(err) => return fail_repair(app, &state, err.to_string()),
    };

    if let Err(err) = std::fs::create_dir_all(&state.updates_dir) {
        return fail_repair(app, &state, err.to_string());
    }
    let installer_path = state.updates_dir.join("repair-installer.exe");
    if let Err(err) = std::fs::write(&installer_path, &bytes) {
        return fail_repair(app, &state, err.to_string());
    }

    let applying_snap = {
        let mut inner = lock(&state.inner);
        inner.snapshot.phase = UpdaterPhase::Applying;
        inner.snapshot.clone()
    };
    emit_state(app, &applying_snap);

    if let Some(on_exit) = &state.config.on_before_exit {
        on_exit();
    }
    if let Err(err) = launch_nsis_installer_interactive(&installer_path) {
        return fail_repair(app, &state, err.to_string());
    }
    app.exit(0);
    Ok(())
}

fn fail_repair<R: Runtime>(
    app: &AppHandle<R>,
    state: &UpdaterState,
    detail: String,
) -> Result<(), String> {
    let snap = {
        let mut inner = lock(&state.inner);
        inner.snapshot.phase = UpdaterPhase::Failed;
        inner.snapshot.error_message =
            Some("Couldn't download the installer to repair this installation.".to_owned());
        inner.snapshot.error_detail = Some(detail.clone());
        inner.snapshot.clone()
    };
    emit_state(app, &snap);
    Err(detail)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scheduler_respects_all_four_update_modes() {
        // Manual never checks, downloads, or applies.
        assert_eq!(
            next_auto_action(
                UpdateMode::Manual,
                UpdaterPhase::UpToDate,
                true,
                None,
                false,
                true,
                true,
                true
            ),
            None
        );
        assert_eq!(
            next_auto_action(
                UpdateMode::Manual,
                UpdaterPhase::Available,
                true,
                Some("0.2.0"),
                false,
                true,
                true,
                true
            ),
            None
        );

        // Notify checks when due, never downloads or applies.
        assert_eq!(
            next_auto_action(
                UpdateMode::Notify,
                UpdaterPhase::UpToDate,
                true,
                None,
                false,
                true,
                true,
                true
            ),
            Some(AutoAction::Check)
        );
        assert_eq!(
            next_auto_action(
                UpdateMode::Notify,
                UpdaterPhase::Available,
                true,
                Some("0.2.0"),
                false,
                false,
                true,
                true
            ),
            None
        );

        // Download auto-downloads, never auto-applies.
        assert_eq!(
            next_auto_action(
                UpdateMode::Download,
                UpdaterPhase::Available,
                true,
                Some("0.2.0"),
                false,
                false,
                true,
                true
            ),
            Some(AutoAction::Download)
        );
        assert_eq!(
            next_auto_action(
                UpdateMode::Download,
                UpdaterPhase::Ready,
                true,
                Some("0.2.0"),
                false,
                false,
                true,
                true
            ),
            None
        );

        // Auto applies when idle and not previously failed.
        assert_eq!(
            next_auto_action(
                UpdateMode::Auto,
                UpdaterPhase::Ready,
                true,
                Some("0.2.0"),
                false,
                false,
                true,
                true
            ),
            Some(AutoAction::ApplyIdle)
        );
        assert_eq!(
            next_auto_action(
                UpdateMode::Auto,
                UpdaterPhase::Ready,
                true,
                Some("0.2.0"),
                true,
                false,
                true,
                true
            ),
            None
        );
        assert_eq!(
            next_auto_action(
                UpdateMode::Auto,
                UpdaterPhase::Ready,
                true,
                Some("0.2.0"),
                false,
                false,
                true,
                false
            ),
            None
        );

        // Read-only copies clamp Auto down to Notify.
        assert_eq!(
            next_auto_action(
                UpdateMode::Auto,
                UpdaterPhase::Available,
                false,
                Some("0.2.0"),
                false,
                false,
                true,
                true
            ),
            None
        );
    }

    #[test]
    fn failed_download_retries_only_after_cooldown() {
        assert_eq!(
            next_auto_action(
                UpdateMode::Download,
                UpdaterPhase::Failed,
                true,
                Some("0.2.0"),
                false,
                false,
                false,
                false
            ),
            None
        );
        assert_eq!(
            next_auto_action(
                UpdateMode::Download,
                UpdaterPhase::Failed,
                true,
                Some("0.2.0"),
                false,
                false,
                true,
                false
            ),
            Some(AutoAction::Download)
        );
    }

    #[test]
    fn timing_defaults_and_download_chaining_match_contract() {
        assert_eq!(CHECK_INITIAL_DELAY, Duration::from_secs(3));
        assert_eq!(DEFAULT_IDLE_TIMEOUT, Duration::from_secs(30));
        assert_eq!(IDLE_TICK_INTERVAL, Duration::from_secs(5));

        let mut snap = UpdaterSnapshot::initial(
            "0.1.0".to_owned(),
            UpdateMode::Auto,
            CopyKind::Installed,
            true,
            None,
        );
        assert_eq!(snap.idle_timeout_secs, 30);

        snap.phase = UpdaterPhase::Available;
        snap.target_version = Some("0.2.0".to_owned());
        assert!(should_chain_download_after_check(&snap, false));
        assert!(!should_chain_download_after_check(&snap, true));

        snap.mode = UpdateMode::Download;
        assert!(should_chain_download_after_check(&snap, false));

        snap.mode = UpdateMode::Notify;
        assert!(!should_chain_download_after_check(&snap, false));

        snap.mode = UpdateMode::Manual;
        assert!(!should_chain_download_after_check(&snap, false));

        snap.mode = UpdateMode::Auto;
        snap.can_self_update = false;
        assert!(!should_chain_download_after_check(&snap, false));

        snap.can_self_update = true;
        snap.phase = UpdaterPhase::UpToDate;
        assert!(!should_chain_download_after_check(&snap, false));
    }
}
