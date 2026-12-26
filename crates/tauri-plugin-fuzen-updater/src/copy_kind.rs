//! Detects whether a running copy is Installed, Portable, or Other, and probes folder writability.

use std::fs::{self, File};
use std::io::Write;
use std::path::Path;

use crate::types::CopyKind;

/// Uninstaller executable placed by NSIS beside installed copies.
pub const UNINSTALLER_NAME: &str = "uninstall.exe";

/// Default portable marker file placed beside portable executables.
pub const DEFAULT_PORTABLE_MARKER: &str = ".portable.txt";

/// Prefix for temporary writability probe files.
pub const WRITE_CHECK_PREFIX: &str = ".fuzen-update-write-check.";

/// Classifies the copy in `app_root`. Installer marker wins over portable markers.
pub fn detect_copy_kind(app_root: &Path, portable_markers: &[String]) -> CopyKind {
    if app_root.join(UNINSTALLER_NAME).is_file() {
        return CopyKind::Installed;
    }
    for marker in portable_markers {
        let candidate = app_root.join(marker);
        if candidate.is_file() || candidate.is_dir() {
            return CopyKind::Portable;
        }
    }
    CopyKind::Other
}

/// Probes whether `folder` allows creating, syncing, and deleting a temporary file.
pub fn probe_writable(folder: &Path) -> Result<(), String> {
    let probe = folder.join(format!("{WRITE_CHECK_PREFIX}{}.tmp", std::process::id()));
    let mut file = File::create(&probe).map_err(|error| error.to_string())?;
    let write_result = file.write_all(b"ok").and_then(|()| file.sync_all());
    drop(file);
    let _ = fs::remove_file(&probe);
    write_result.map_err(|error| error.to_string())
}

/// Evaluates copy kind and whether self-updating is possible in this environment.
pub fn evaluate_capability(
    app_root: &Path,
    portable_markers: &[String],
    has_updater_config: bool,
) -> (CopyKind, bool, Option<String>) {
    let copy_kind = detect_copy_kind(app_root, portable_markers);
    if !has_updater_config {
        return (
            copy_kind,
            false,
            Some("This build does not have an update endpoint configured.".to_owned()),
        );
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
    use super::*;

    #[test]
    fn detects_installed_portable_and_other_with_installer_precedence() {
        let dir = tempfile::tempdir().unwrap();
        let markers = vec![".portable.txt".to_owned(), "portable-data".to_owned()];

        assert_eq!(detect_copy_kind(dir.path(), &markers), CopyKind::Other);

        fs::create_dir(dir.path().join("portable-data")).unwrap();
        assert_eq!(detect_copy_kind(dir.path(), &markers), CopyKind::Portable);

        fs::write(dir.path().join(".portable.txt"), b"").unwrap();
        assert_eq!(detect_copy_kind(dir.path(), &markers), CopyKind::Portable);

        // Installer takes precedence even if a portable marker is present.
        fs::write(dir.path().join(UNINSTALLER_NAME), b"").unwrap();
        assert_eq!(detect_copy_kind(dir.path(), &markers), CopyKind::Installed);
    }

    #[test]
    fn evaluates_capability_and_probes_writability() {
        let dir = tempfile::tempdir().unwrap();
        let markers = vec![".portable.txt".to_owned()];

        let (kind, can, reason) = evaluate_capability(dir.path(), &markers, false);
        assert_eq!(kind, CopyKind::Other);
        assert!(!can);
        assert!(reason.is_some());

        let (kind, can, reason) = evaluate_capability(dir.path(), &markers, true);
        assert_eq!(kind, CopyKind::Other);
        assert!(!can);
        assert!(reason.is_some());

        fs::write(dir.path().join(".portable.txt"), b"ok").unwrap();
        let (kind, can, reason) = evaluate_capability(dir.path(), &markers, true);
        assert_eq!(kind, CopyKind::Portable);
        assert!(can);
        assert!(reason.is_none());

        // Ensure probe left no stray files behind.
        let entries: Vec<_> = fs::read_dir(dir.path())
            .unwrap()
            .flatten()
            .map(|e| e.file_name().to_string_lossy().into_owned())
            .collect();
        assert_eq!(entries, vec![".portable.txt"]);
    }
}
