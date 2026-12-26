//! Safe multi-file portable ZIP extraction and atomic `.new`/`.old` swap with rollback.

use std::fs::{self, File};
use std::io::{Cursor, Read};
use std::path::{Component, Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use zip::ZipArchive;

use crate::copy_kind::WRITE_CHECK_PREFIX;
use crate::types::UpdaterError;

const MAX_FILE_BYTES: u64 = 512 * 1024 * 1024;

/// Rules governing which archive entries are extracted, preserved, or allowed to stay locked.
#[derive(Debug, Clone)]
pub struct PortableSwapConfig {
    pub preserve_paths: Vec<String>,
    pub companion_paths: Vec<String>,
    pub allow_locked_rename_paths: Vec<String>,
}

impl Default for PortableSwapConfig {
    fn default() -> Self {
        Self {
            preserve_paths: vec![
                ".meta.json".to_owned(),
                ".portable.txt".to_owned(),
                "Portable.txt".to_owned(),
                "data".to_owned(),
                "Data".to_owned(),
                "portable-data".to_owned(),
            ],
            companion_paths: Vec::new(),
            allow_locked_rename_paths: Vec::new(),
        }
    }
}

/// Extracted staging plan ready for atomic swapping into `dest_root`.
#[derive(Debug)]
pub struct StagedPortableFiles {
    pub staged_exe: PathBuf,
    pub companions: Vec<StagedCompanion>,
}

#[derive(Debug)]
pub struct StagedCompanion {
    pub rel_path: PathBuf,
    pub staged_path: PathBuf,
    pub allow_locked_rename: bool,
}

/// Checks whether a raw archive path is safe against traversal, drive prefixes, and absolute paths.
pub fn is_safe_archive_path(name: &str) -> bool {
    if name.contains(':') || name.starts_with('/') || name.starts_with('\\') {
        return false;
    }
    let normalized = name.replace('\\', "/");
    !normalized.split('/').any(|part| part == "..")
}

fn normalize_rel(path: &Path) -> String {
    path.components()
        .filter_map(|c| match c {
            Component::Normal(part) => Some(part.to_string_lossy().to_ascii_lowercase()),
            _ => None,
        })
        .collect::<Vec<_>>()
        .join("/")
}

fn matches_prefix(rel_norm: &str, patterns: &[String]) -> bool {
    patterns.iter().any(|raw| {
        let p = raw
            .replace('\\', "/")
            .trim_matches('/')
            .to_ascii_lowercase();
        if p.is_empty() {
            return false;
        }
        rel_norm == p || rel_norm.starts_with(&format!("{p}/"))
    })
}

fn temp_old_path(target: &Path) -> PathBuf {
    let parent = target.parent().unwrap_or(target);
    let name = target
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("binary");
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    parent.join(format!("{name}.{}-{stamp}.old", std::process::id()))
}

fn write_entry_to_file(
    entry: zip::read::ZipFile<'_, Cursor<&[u8]>>,
    dest: &Path,
) -> Result<(), UpdaterError> {
    if entry.size() > MAX_FILE_BYTES {
        return Err(UpdaterError::InvalidArchive(format!(
            "entry exceeds maximum allowed size ({} bytes)",
            entry.size()
        )));
    }
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent)?;
    }
    let mut out = File::create(dest)?;
    let mut limited = entry.take(MAX_FILE_BYTES + 1);
    let copied = std::io::copy(&mut limited, &mut out).map_err(|error| {
        let _ = fs::remove_file(dest);
        UpdaterError::InvalidArchive(error.to_string())
    })?;
    if copied > MAX_FILE_BYTES {
        let _ = fs::remove_file(dest);
        return Err(UpdaterError::InvalidArchive(
            "entry exceeded maximum allowed size".to_owned(),
        ));
    }
    out.sync_all().map_err(|error| {
        let _ = fs::remove_file(dest);
        UpdaterError::Io(error)
    })?;
    Ok(())
}

/// Validates every archive entry, rejects unsafe paths and symlinks, preserves user-data paths,
/// and extracts `exe_name` (root or single top-level wrapper folder) plus configured companions
/// to `<dest>.new` files inside `dest_root`.
pub fn extract_portable_payload(
    zip_bytes: &[u8],
    exe_name: &str,
    dest_root: &Path,
    config: &PortableSwapConfig,
) -> Result<StagedPortableFiles, UpdaterError> {
    let mut archive = ZipArchive::new(Cursor::new(zip_bytes))
        .map_err(|error| UpdaterError::InvalidArchive(error.to_string()))?;

    let mut entries_info: Vec<(usize, PathBuf)> = Vec::new();
    for index in 0..archive.len() {
        let entry = archive
            .by_index(index)
            .map_err(|error| UpdaterError::InvalidArchive(error.to_string()))?;
        let raw_name = entry.name().to_owned();
        if !is_safe_archive_path(&raw_name) {
            return Err(UpdaterError::InvalidArchive(format!(
                "unsafe path in archive: {raw_name}"
            )));
        }
        let Some(enclosed) = entry.enclosed_name() else {
            return Err(UpdaterError::InvalidArchive(format!(
                "unsafe path in archive: {raw_name}"
            )));
        };
        if entry.is_symlink() {
            return Err(UpdaterError::InvalidArchive(format!(
                "unexpected symlink in archive: {raw_name}"
            )));
        }
        if entry.is_file() {
            entries_info.push((index, enclosed));
        }
    }

    let mut exe_match: Option<(usize, Option<PathBuf>)> = None;
    for (index, path) in &entries_info {
        let components: Vec<Component<'_>> = path.components().collect();
        let is_target_name = path
            .file_name()
            .and_then(|n| n.to_str())
            .is_some_and(|n| n.eq_ignore_ascii_case(exe_name));
        if is_target_name && components.len() <= 2 {
            if exe_match.is_some() {
                return Err(UpdaterError::InvalidArchive(format!(
                    "archive contains multiple {exe_name} entries"
                )));
            }
            let prefix = if components.len() == 2 {
                path.parent().map(Path::to_path_buf)
            } else {
                None
            };
            exe_match = Some((*index, prefix));
        }
    }

    let Some((exe_index, wrapper_prefix)) = exe_match else {
        return Err(UpdaterError::InvalidArchive(format!(
            "archive does not contain {exe_name}"
        )));
    };

    let staged_exe = dest_root.join(format!("{exe_name}.new"));
    let exe_entry = archive
        .by_index(exe_index)
        .map_err(|error| UpdaterError::InvalidArchive(error.to_string()))?;
    write_entry_to_file(exe_entry, &staged_exe)?;

    let mut companions = Vec::new();
    for (index, full_path) in entries_info {
        if index == exe_index {
            continue;
        }
        let rel_path = match &wrapper_prefix {
            Some(prefix) => match full_path.strip_prefix(prefix) {
                Ok(stripped) => stripped.to_path_buf(),
                Err(_) => continue,
            },
            None => full_path,
        };
        let rel_norm = normalize_rel(&rel_path);
        if matches_prefix(&rel_norm, &config.preserve_paths) {
            continue;
        }
        if !config.companion_paths.is_empty() && !matches_prefix(&rel_norm, &config.companion_paths)
        {
            continue;
        }
        if config.companion_paths.is_empty() {
            continue;
        }
        let dest = dest_root.join(&rel_path);
        let staged_path = {
            let mut os = dest.as_os_str().to_owned();
            os.push(".new");
            PathBuf::from(os)
        };
        let entry = archive
            .by_index(index)
            .map_err(|error| UpdaterError::InvalidArchive(error.to_string()))?;
        if let Err(error) = write_entry_to_file(entry, &staged_path) {
            cleanup_staged_files(&staged_exe, &companions);
            return Err(error);
        }
        let allow_locked_rename = matches_prefix(&rel_norm, &config.allow_locked_rename_paths);
        companions.push(StagedCompanion {
            rel_path,
            staged_path,
            allow_locked_rename,
        });
    }

    Ok(StagedPortableFiles {
        staged_exe,
        companions,
    })
}

fn cleanup_staged_files(staged_exe: &Path, companions: &[StagedCompanion]) {
    let _ = fs::remove_file(staged_exe);
    for companion in companions {
        let _ = fs::remove_file(&companion.staged_path);
    }
}

struct SwappedRecord {
    live: PathBuf,
    staged: PathBuf,
    backup: Option<PathBuf>,
}

/// Atomically swaps `current_exe` and all staged companion files into place, rolling back
/// cleanly on failure. Returns the `.old` backup path of the main executable.
pub fn swap_portable_files(
    current_exe: &Path,
    dest_root: &Path,
    staged: &StagedPortableFiles,
) -> Result<PathBuf, UpdaterError> {
    let mut swapped: Vec<SwappedRecord> = Vec::new();
    let exe_old = temp_old_path(current_exe);

    fs::rename(current_exe, &exe_old).map_err(|error| UpdaterError::SwapFailed {
        detail: format!("couldn't rename running executable: {error}"),
        rolled_back: false,
    })?;
    if let Err(error) = fs::rename(&staged.staged_exe, current_exe) {
        let rolled_back = fs::rename(&exe_old, current_exe).is_ok();
        let _ = fs::remove_file(&staged.staged_exe);
        return Err(UpdaterError::SwapFailed {
            detail: format!("couldn't move staged executable into place: {error}"),
            rolled_back,
        });
    }
    swapped.push(SwappedRecord {
        live: current_exe.to_path_buf(),
        staged: staged.staged_exe.clone(),
        backup: Some(exe_old.clone()),
    });

    for companion in &staged.companions {
        let live = dest_root.join(&companion.rel_path);
        if let Some(parent) = live.parent()
            && let Err(error) = fs::create_dir_all(parent)
        {
            let rolled_back = rollback_records(&swapped);
            return Err(UpdaterError::SwapFailed {
                detail: format!("couldn't create companion directory: {error}"),
                rolled_back,
            });
        }
        let backup = if live.exists() {
            let old_path = temp_old_path(&live);
            if let Err(error) = fs::rename(&live, &old_path) {
                let rolled_back = rollback_records(&swapped);
                return Err(UpdaterError::SwapFailed {
                    detail: format!(
                        "couldn't move {} aside: {error}",
                        companion.rel_path.display()
                    ),
                    rolled_back,
                });
            }
            Some(old_path)
        } else {
            None
        };
        if let Err(error) = fs::rename(&companion.staged_path, &live) {
            if let Some(old_path) = &backup {
                let _ = fs::rename(old_path, &live);
            }
            let _ = fs::remove_file(&companion.staged_path);
            let rolled_back = rollback_records(&swapped);
            return Err(UpdaterError::SwapFailed {
                detail: format!(
                    "couldn't move staged {} into place: {error}",
                    companion.rel_path.display()
                ),
                rolled_back,
            });
        }
        if !companion.allow_locked_rename
            && let Some(old_path) = &backup
        {
            let _ = fs::remove_file(old_path);
        }
        swapped.push(SwappedRecord {
            live,
            staged: companion.staged_path.clone(),
            backup,
        });
    }

    Ok(exe_old)
}

fn rollback_records(records: &[SwappedRecord]) -> bool {
    let mut all_ok = true;
    for record in records.iter().rev() {
        if record.live.exists() && fs::rename(&record.live, &record.staged).is_err() {
            all_ok = false;
        }
        if let Some(backup) = &record.backup
            && backup.exists()
            && fs::rename(backup, &record.live).is_err()
        {
            all_ok = false;
        }
    }
    all_ok
}

/// Restores `old_exe` back onto `current_exe` when relaunching the new executable fails.
pub fn rollback_swap(current_exe: &Path, old_exe: &Path) -> std::io::Result<()> {
    let _ = fs::remove_file(current_exe);
    fs::rename(old_exe, current_exe)
}

/// Removes leftover `.new`, `.old`, and write-check `.tmp` files recursively inside `root`
/// (ignoring any `.old` file still locked by a companion process such as an MCP client).
pub fn cleanup_stale_files(root: &Path, exe_name: &str, companion_paths: &[String]) {
    cleanup_dir(root, Some(exe_name));
    for companion in companion_paths {
        let candidate = root.join(companion);
        if candidate.is_dir() {
            cleanup_dir(&candidate, None);
        }
    }
}

fn cleanup_dir(dir: &Path, exe_name: Option<&str>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    let lower_exe = exe_name.map(|n| n.to_ascii_lowercase());
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() && exe_name.is_none() {
            cleanup_dir(&path, None);
            continue;
        }
        let name = entry.file_name().to_string_lossy().into_owned();
        let lower = name.to_ascii_lowercase();
        let is_exe_stale = lower_exe.as_deref().is_some_and(|exe| {
            lower == format!("{exe}.new")
                || lower == format!("{exe}.old")
                || (lower.starts_with(&format!("{exe}.")) && lower.ends_with(".old"))
        });
        let is_generic_stale = lower.ends_with(".new")
            || lower.ends_with(".old")
            || (lower.starts_with(WRITE_CHECK_PREFIX) && lower.ends_with(".tmp"));
        if is_exe_stale || is_generic_stale {
            let _ = fs::remove_file(&path);
        }
    }
}

#[cfg(test)]
mod tests {
    use std::io::Write;

    use zip::ZipWriter;
    use zip::write::SimpleFileOptions;

    use super::*;

    fn make_zip(entries: &[(&str, &[u8])]) -> Vec<u8> {
        let mut writer = ZipWriter::new(Cursor::new(Vec::new()));
        let opts = SimpleFileOptions::default();
        for (name, data) in entries {
            writer.start_file(*name, opts).unwrap();
            writer.write_all(data).unwrap();
        }
        writer.finish().unwrap().into_inner()
    }

    #[test]
    fn rejects_unsafe_paths_and_duplicates() {
        let dir = tempfile::tempdir().unwrap();
        let cfg = PortableSwapConfig::default();

        let traversal = make_zip(&[("../evil.exe", b"bad"), ("App.exe", b"ok")]);
        assert!(extract_portable_payload(&traversal, "App.exe", dir.path(), &cfg).is_err());

        let drive = make_zip(&[("C:/Windows/bad.exe", b"bad"), ("App.exe", b"ok")]);
        assert!(extract_portable_payload(&drive, "App.exe", dir.path(), &cfg).is_err());

        let dup = make_zip(&[("App.exe", b"a"), ("sub/App.exe", b"b")]);
        assert!(extract_portable_payload(&dup, "App.exe", dir.path(), &cfg).is_err());

        let missing = make_zip(&[(".portable.txt", b"marker")]);
        assert!(extract_portable_payload(&missing, "App.exe", dir.path(), &cfg).is_err());
    }

    #[test]
    fn extracts_wrapper_folder_preserves_data_and_swaps_companions() {
        let dir = tempfile::tempdir().unwrap();
        let exe = dir.path().join("Koma.exe");
        let cli_dir = dir.path().join("cli");
        let data_dir = dir.path().join("data");
        fs::create_dir_all(&cli_dir).unwrap();
        fs::create_dir_all(&data_dir).unwrap();
        fs::write(&exe, b"old-app").unwrap();
        fs::write(cli_dir.join("koma.exe"), b"old-cli").unwrap();
        fs::write(dir.path().join(".meta.json"), b"keep-meta").unwrap();
        fs::write(dir.path().join(".portable.txt"), b"keep-marker").unwrap();
        fs::write(data_dir.join("settings.json"), b"user-data").unwrap();

        let zip = make_zip(&[
            ("Koma/Koma.exe", b"new-app"),
            ("Koma/cli/koma.exe", b"new-cli"),
            ("Koma/data/settings.json", b"should-skip"),
            ("Koma/.meta.json", b"should-skip"),
            ("Koma/.portable.txt", b"should-skip"),
        ]);

        let cfg = PortableSwapConfig {
            companion_paths: vec!["cli".to_owned()],
            allow_locked_rename_paths: vec!["cli/koma.exe".to_owned()],
            ..PortableSwapConfig::default()
        };

        let staged = extract_portable_payload(&zip, "Koma.exe", dir.path(), &cfg).unwrap();
        assert_eq!(staged.companions.len(), 1);
        assert!(staged.companions[0].allow_locked_rename);

        let old_exe = swap_portable_files(&exe, dir.path(), &staged).unwrap();
        assert_eq!(fs::read(&exe).unwrap(), b"new-app");
        assert_eq!(fs::read(&old_exe).unwrap(), b"old-app");
        assert_eq!(fs::read(cli_dir.join("koma.exe")).unwrap(), b"new-cli");
        assert_eq!(
            fs::read(dir.path().join(".meta.json")).unwrap(),
            b"keep-meta"
        );
        assert_eq!(
            fs::read(dir.path().join(".portable.txt")).unwrap(),
            b"keep-marker"
        );
        assert_eq!(
            fs::read(data_dir.join("settings.json")).unwrap(),
            b"user-data"
        );

        // Cleanup removes .old backups from root and cli/.
        cleanup_stale_files(dir.path(), "Koma.exe", &cfg.companion_paths);
        assert!(!old_exe.exists());
        let cli_files: Vec<_> = fs::read_dir(&cli_dir)
            .unwrap()
            .flatten()
            .map(|e| e.file_name().to_string_lossy().into_owned())
            .collect();
        assert_eq!(cli_files, vec!["koma.exe"]);
    }

    #[test]
    fn rolls_back_when_staged_exe_is_missing() {
        let dir = tempfile::tempdir().unwrap();
        let exe = dir.path().join("App.exe");
        fs::write(&exe, b"original").unwrap();

        let staged = StagedPortableFiles {
            staged_exe: dir.path().join("missing.new"),
            companions: Vec::new(),
        };
        let err = swap_portable_files(&exe, dir.path(), &staged).unwrap_err();
        assert!(matches!(
            err,
            UpdaterError::SwapFailed {
                rolled_back: true,
                ..
            }
        ));
        assert_eq!(fs::read(&exe).unwrap(), b"original");
    }
}
