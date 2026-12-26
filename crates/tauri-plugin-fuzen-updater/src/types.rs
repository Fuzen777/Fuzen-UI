//! Public data types shared across `tauri-plugin-fuzen-updater` commands, events, and state.

use serde::{Deserialize, Serialize};
use thiserror::Error;

/// The 4-step update automation ladder persisted by each host app.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum UpdateMode {
    /// Only check when the user explicitly triggers a check.
    Manual,
    /// Check daily in the background and notify without downloading.
    #[default]
    Notify,
    /// Download and verify updates in the background; apply on click or next launch.
    Download,
    /// Download in the background and apply quietly when unfocused and idle.
    Auto,
}

impl UpdateMode {
    /// Clamps `Download` and `Auto` down to `Notify` when the copy cannot self-update.
    pub fn effective(self, can_self_update: bool) -> Self {
        if !can_self_update && matches!(self, Self::Download | Self::Auto) {
            Self::Notify
        } else {
            self
        }
    }

    pub fn allows_background_check(self) -> bool {
        !matches!(self, Self::Manual)
    }

    pub fn allows_auto_download(self) -> bool {
        matches!(self, Self::Download | Self::Auto)
    }

    pub fn allows_auto_apply(self) -> bool {
        matches!(self, Self::Auto)
    }
}

/// How this running copy was installed.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum CopyKind {
    Installed,
    Portable,
    /// `uninstall.exe` exists beside the app, but Windows has no matching Uninstall registry entry.
    OrphanedInstall,
    /// Development checkout or loose binary without an installer or portable marker.
    Other,
}

/// Lifecycle phase of the shared updater.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum UpdaterPhase {
    #[default]
    UpToDate,
    Checking,
    Available,
    Downloading,
    Ready,
    Applying,
    Failed,
}

/// How the main window should be restored after a restart-to-update handoff.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum WindowRestoreMode {
    #[default]
    Normal,
    Hidden,
    Minimized,
    Background,
}

impl WindowRestoreMode {
    pub fn as_arg_value(self) -> &'static str {
        match self {
            Self::Normal => "normal",
            Self::Hidden => "hidden",
            Self::Minimized => "minimized",
            Self::Background => "background",
        }
    }

    pub fn from_arg_value(value: &str) -> Self {
        match value.trim().to_ascii_lowercase().as_str() {
            "hidden" => Self::Hidden,
            "minimized" => Self::Minimized,
            "background" => Self::Background,
            _ => Self::Normal,
        }
    }

    /// True when the restart happened silently and What's New should wait until window focus.
    pub fn defers_whats_new(self) -> bool {
        !matches!(self, Self::Normal)
    }
}

/// Outcome of the most recent apply attempt.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum UpdaterApplyOutcome {
    Updated,
    Failed,
}

/// Persisted result of the last update apply attempt, consumed once after restart.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdaterApplyResult {
    pub from_version: String,
    pub target_version: String,
    pub outcome: UpdaterApplyOutcome,
    pub reason: Option<String>,
    pub silent: bool,
    pub timestamp: String,
}

/// Byte progress emitted while downloading an update package.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadProgress {
    pub received: u64,
    pub total: Option<u64>,
}

/// Full updater snapshot sent from `get_state` and `fuzen-updater://state` events.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdaterSnapshot {
    pub phase: UpdaterPhase,
    pub mode: UpdateMode,
    pub copy_kind: CopyKind,
    pub can_self_update: bool,
    pub blocked_reason: Option<String>,
    pub current_version: String,
    pub target_version: Option<String>,
    pub release_date: Option<String>,
    pub notes: Option<String>,
    pub size_bytes: Option<u64>,
    pub downloaded_bytes: u64,
    pub source_label: Option<String>,
    pub last_checked_at: Option<String>,
    pub error_message: Option<String>,
    pub error_detail: Option<String>,
    pub last_result: Option<UpdaterApplyResult>,
    pub should_defer_whats_new: bool,
    pub idle_timeout_secs: u64,
}

impl UpdaterSnapshot {
    pub fn initial(
        current_version: String,
        mode: UpdateMode,
        copy_kind: CopyKind,
        can_self_update: bool,
        blocked_reason: Option<String>,
    ) -> Self {
        Self {
            phase: UpdaterPhase::UpToDate,
            mode: mode.effective(can_self_update),
            copy_kind,
            can_self_update,
            blocked_reason,
            current_version,
            target_version: None,
            release_date: None,
            notes: None,
            size_bytes: None,
            downloaded_bytes: 0,
            source_label: None,
            last_checked_at: None,
            error_message: None,
            error_detail: None,
            last_result: None,
            should_defer_whats_new: false,
            idle_timeout_secs: 30,
        }
    }
}

/// Errors returned by updater core operations.
#[derive(Debug, Error)]
pub enum UpdaterError {
    #[error("This copy cannot update itself: {0}")]
    NotUpdatable(String),
    #[error("The target folder ({folder}) is not writable: {detail}")]
    NotWritable { folder: String, detail: String },
    #[error("No update is currently available.")]
    NoUpdateAvailable,
    #[error("No verified update is staged on disk.")]
    NoStagedUpdate,
    #[error("Staged update integrity check failed: {0}")]
    IntegrityFailed(String),
    #[error("Invalid update archive: {0}")]
    InvalidArchive(String),
    #[error("Couldn't swap portable files ({detail}). Rolled back: {rolled_back}.")]
    SwapFailed { detail: String, rolled_back: bool },
    #[error("Updater error: {0}")]
    Other(String),
    #[error(transparent)]
    Io(#[from] std::io::Error),
}
