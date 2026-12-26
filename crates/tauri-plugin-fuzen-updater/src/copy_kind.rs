//! Detects whether a running copy is Installed, Portable, OrphanedInstall, or Other, and probes
//! folder writability by delegating to `fuzen_launch::meta`.

use std::path::Path;

use fuzen_launch::meta::{
    InstallStatus, detect_install_status, detect_install_status_with_registry,
    is_registered_windows_install,
};

use crate::types::CopyKind;

/// Uninstaller executable placed by NSIS beside installed copies.
pub use fuzen_launch::meta::UNINSTALLER_NAME;

/// Shared metadata dotfile placed beside the app root.
pub use fuzen_launch::meta::META_FILE_NAME;

/// Default legacy portable marker file placed beside portable executables.
pub const DEFAULT_PORTABLE_MARKER: &str = ".portable.txt";

/// Prefix for temporary writability probe files.
pub use fuzen_launch::meta::WRITE_CHECK_PREFIX;

/// Reason surfaced when `uninstall.exe` exists without a matching Windows Uninstall registry entry.
pub const ORPHANED_INSTALL_REASON: &str = "This folder has an uninstaller, but Windows no longer lists it as installed (for example after reinstalling Windows or moving the folder).";

fn status_to_copy_kind(status: InstallStatus) -> CopyKind {
    match status {
        InstallStatus::Installed => CopyKind::Installed,
        InstallStatus::Portable => CopyKind::Portable,
        InstallStatus::OrphanedInstall => CopyKind::OrphanedInstall,
        InstallStatus::Other => CopyKind::Other,
    }
}

/// Classifies the copy in `app_root`. Installer marker + Windows registry wins over portable markers.
pub fn detect_copy_kind(app_root: &Path, portable_markers: &[String]) -> CopyKind {
    status_to_copy_kind(detect_install_status(app_root, portable_markers))
}

/// Testable variant of `detect_copy_kind` accepting an injectable Windows registry check.
pub fn detect_copy_kind_with_registry(
    app_root: &Path,
    portable_markers: &[String],
    is_registered: impl FnOnce(&Path) -> bool,
) -> CopyKind {
    status_to_copy_kind(detect_install_status_with_registry(
        app_root,
        portable_markers,
        is_registered,
    ))
}

/// Probes whether `folder` allows creating, syncing, and deleting a temporary file.
pub fn probe_writable(folder: &Path) -> Result<(), String> {
    fuzen_launch::meta::probe_writable(folder)
}

/// Evaluates copy kind and whether self-updating is possible in this environment.
pub fn evaluate_capability(
    app_root: &Path,
    portable_markers: &[String],
    has_updater_config: bool,
) -> (CopyKind, bool, Option<String>) {
    evaluate_capability_with_registry(app_root, portable_markers, has_updater_config, |root| {
        is_registered_windows_install(root)
    })
}

/// Testable variant of `evaluate_capability` accepting an injectable Windows registry check.
pub fn evaluate_capability_with_registry(
    app_root: &Path,
    portable_markers: &[String],
    has_updater_config: bool,
    is_registered: impl FnOnce(&Path) -> bool,
) -> (CopyKind, bool, Option<String>) {
    let copy_kind = detect_copy_kind_with_registry(app_root, portable_markers, is_registered);
    if !has_updater_config {
        return (
            copy_kind,
            false,
            Some("This build does not have an update endpoint configured.".to_owned()),
        );
    }
    if copy_kind == CopyKind::OrphanedInstall {
        return (copy_kind, false, Some(ORPHANED_INSTALL_REASON.to_owned()));
    }
    if copy_kind == CopyKind::Other {
        return (
            copy_kind,
            false,
            Some(
                "Self-update is unavailable for development or loose builds without a portable marker."
                    .to_owned(),
            ),
        );
    }
    if let Err(detail) = probe_writable(app_root) {
        return (
            copy_kind,
            false,
            Some(format!(
                "Folder {} is not writable ({detail}). Download new releases from GitHub instead.",
                app_root.display()
            )),
        );
    }
    (copy_kind, true, None)
}

#[cfg(test)]
mod tests {
    use std::fs;

    use fuzen_launch::meta::{AppMeta, InstallKind, write_meta_atomic};

    use super::*;

    #[test]
    fn detects_installed_orphaned_portable_and_other_with_precedence() {
        let dir = tempfile::tempdir().unwrap();
        let markers = vec![".portable.txt".to_owned(), "portable-data".to_owned()];

        assert_eq!(
            detect_copy_kind_with_registry(dir.path(), &markers, |_| false),
            CopyKind::Other
        );

        fs::create_dir(dir.path().join("portable-data")).unwrap();
        assert_eq!(
            detect_copy_kind_with_registry(dir.path(), &markers, |_| false),
            CopyKind::Portable
        );

        fs::write(dir.path().join(".portable.txt"), b"").unwrap();
        assert_eq!(
            detect_copy_kind_with_registry(dir.path(), &markers, |_| false),
            CopyKind::Portable
        );

        // Uninstaller without registry entry -> OrphanedInstall.
        fs::write(dir.path().join(UNINSTALLER_NAME), b"").unwrap();
        assert_eq!(
            detect_copy_kind_with_registry(dir.path(), &markers, |_| false),
            CopyKind::OrphanedInstall
        );

        // Registered installer wins even if portable marker is present.
        assert_eq!(
            detect_copy_kind_with_registry(dir.path(), &markers, |_| true),
            CopyKind::Installed
        );

        // Explicit `.meta.json` portable overrides orphaned uninstaller.
        let meta = AppMeta {
            install_kind: Some(InstallKind::Portable),
            ..AppMeta::default()
        };
        write_meta_atomic(dir.path(), &meta).unwrap();
        assert_eq!(
            detect_copy_kind_with_registry(dir.path(), &markers, |_| false),
            CopyKind::Portable
        );
    }

    #[test]
    fn evaluates_capability_and_probes_writability() {
        let dir = tempfile::tempdir().unwrap();
        let markers = vec![".portable.txt".to_owned()];

        let (kind, can, reason) =
            evaluate_capability_with_registry(dir.path(), &markers, false, |_| false);
        assert_eq!(kind, CopyKind::Other);
        assert!(!can);
        assert!(reason.is_some());

        let (kind, can, reason) =
            evaluate_capability_with_registry(dir.path(), &markers, true, |_| false);
        assert_eq!(kind, CopyKind::Other);
        assert!(!can);
        assert!(reason.is_some());

        fs::write(dir.path().join(UNINSTALLER_NAME), b"").unwrap();
        let (kind, can, reason) =
            evaluate_capability_with_registry(dir.path(), &markers, true, |_| false);
        assert_eq!(kind, CopyKind::OrphanedInstall);
        assert!(!can);
        assert_eq!(reason.as_deref(), Some(ORPHANED_INSTALL_REASON));

        let (kind, can, reason) =
            evaluate_capability_with_registry(dir.path(), &markers, true, |_| true);
        assert_eq!(kind, CopyKind::Installed);
        assert!(can);
        assert!(reason.is_none());

        fs::remove_file(dir.path().join(UNINSTALLER_NAME)).unwrap();
        let meta = AppMeta {
            install_kind: Some(InstallKind::Portable),
            ..AppMeta::default()
        };
        write_meta_atomic(dir.path(), &meta).unwrap();
        let (kind, can, reason) =
            evaluate_capability_with_registry(dir.path(), &markers, true, |_| false);
        assert_eq!(kind, CopyKind::Portable);
        assert!(can);
        assert!(reason.is_none());

        // Ensure probe left no stray files behind.
        let entries: Vec<_> = fs::read_dir(dir.path())
            .unwrap()
            .flatten()
            .map(|e| e.file_name().to_string_lossy().into_owned())
            .collect();
        assert_eq!(entries, vec![META_FILE_NAME]);
    }
}
