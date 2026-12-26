//! Verified disk staging and SemVer comparison for pending installer and portable updates.

use std::cmp::Ordering;
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::types::UpdaterError;

/// Metadata written atomically only after an update artifact is downloaded and verified.
pub const STAGED_MANIFEST_FILE: &str = "staged.json";
const STAGED_MANIFEST_TEMP_SUFFIX: &str = ".tmp";
const PART_SUFFIX: &str = ".part";

/// Metadata describing a verified staged update waiting in `<updates_dir>`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StagedMetadata {
    pub version: String,
    pub target: String,
    pub artifact_file: String,
    pub sha256: String,
    pub size_bytes: u64,
    pub notes: Option<String>,
    pub pub_date: Option<String>,
    pub staged_at: String,
}

/// Computes lowercase hex SHA-256 of `bytes`.
pub fn sha256_hex(bytes: &[u8]) -> String {
    let digest = Sha256::digest(bytes);
    let mut out = String::with_capacity(digest.len() * 2);
    for byte in digest {
        use std::fmt::Write as _;
        let _ = write!(out, "{byte:02x}");
    }
    out
}

/// Computes lowercase hex SHA-256 of a file on disk.
pub fn sha256_file_hex(path: &Path) -> Result<String, std::io::Error> {
    let mut file = File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 32 * 1024];
    loop {
        let read = file.read(&mut buf)?;
        if read == 0 {
            break;
        }
        hasher.update(&buf[..read]);
    }
    let digest = hasher.finalize();
    let mut out = String::with_capacity(digest.len() * 2);
    for byte in digest {
        use std::fmt::Write as _;
        let _ = write!(out, "{byte:02x}");
    }
    Ok(out)
}

#[derive(Debug, PartialEq, Eq)]
struct ParsedVersion {
    core: Vec<u64>,
    prerelease: Option<String>,
}

fn parse_version(raw: &str) -> ParsedVersion {
    let stripped = raw.trim().trim_start_matches(['v', 'V']);
    let without_build = stripped.split('+').next().unwrap_or(stripped);
    let (core_str, pre) = match without_build.split_once('-') {
        Some((c, p)) => (c, Some(p.to_owned())),
        None => (without_build, None),
    };
    let mut core = Vec::new();
    for segment in core_str.split('.') {
        let digits: String = segment.chars().take_while(|c| c.is_ascii_digit()).collect();
        if let Ok(num) = digits.parse::<u64>() {
            core.push(num);
        } else {
            core.push(0);
        }
    }
    while core.len() < 3 {
        core.push(0);
    }
    ParsedVersion {
        core,
        prerelease: pre,
    }
}

/// Compares two version strings (`v1.2.3`, `1.2`, `1.2.3-beta.1`, etc.).
pub fn compare_versions(left: &str, right: &str) -> Ordering {
    let a = parse_version(left);
    let b = parse_version(right);
    let max_len = a.core.len().max(b.core.len());
    for index in 0..max_len {
        let av = a.core.get(index).copied().unwrap_or(0);
        let bv = b.core.get(index).copied().unwrap_or(0);
        match av.cmp(&bv) {
            Ordering::Equal => continue,
            ord => return ord,
        }
    }
    match (&a.prerelease, &b.prerelease) {
        (None, None) => Ordering::Equal,
        (None, Some(_)) => Ordering::Greater,
        (Some(_), None) => Ordering::Less,
        (Some(ap), Some(bp)) => ap.cmp(bp),
    }
}

fn is_safe_artifact_file(name: &str) -> bool {
    !name.is_empty()
        && !name.contains('/')
        && !name.contains('\\')
        && !name.contains(':')
        && name != "."
        && name != ".."
        && name != STAGED_MANIFEST_FILE
}

/// Returns the artifact path for a staged manifest if the filename is safe.
pub fn artifact_path(updates_dir: &Path, metadata: &StagedMetadata) -> Option<PathBuf> {
    is_safe_artifact_file(&metadata.artifact_file)
        .then(|| updates_dir.join(&metadata.artifact_file))
}

/// Writes `bytes` to `<artifact>.part`, renames it into place, removes older staged artifacts,
/// and atomically writes `staged.json` last so partial downloads are never treated as ready.
pub fn write_staged_artifact(
    updates_dir: &Path,
    metadata: &StagedMetadata,
    bytes: &[u8],
) -> Result<PathBuf, UpdaterError> {
    if !is_safe_artifact_file(&metadata.artifact_file) {
        return Err(UpdaterError::IntegrityFailed(
            "invalid staged artifact filename".to_owned(),
        ));
    }
    let actual_sha = sha256_hex(bytes);
    if !actual_sha.eq_ignore_ascii_case(&metadata.sha256) {
        return Err(UpdaterError::IntegrityFailed(
            "downloaded artifact SHA-256 mismatch".to_owned(),
        ));
    }

    fs::create_dir_all(updates_dir)?;
    let final_path = updates_dir.join(&metadata.artifact_file);
    let part_path = updates_dir.join(format!("{}{PART_SUFFIX}", metadata.artifact_file));
    {
        let mut out = File::create(&part_path)?;
        let res = out.write_all(bytes).and_then(|()| out.sync_all());
        drop(out);
        if let Err(err) = res {
            let _ = fs::remove_file(&part_path);
            return Err(err.into());
        }
    }
    if final_path.exists() {
        let _ = fs::remove_file(&final_path);
    }
    fs::rename(&part_path, &final_path)?;

    let manifest_path = updates_dir.join(STAGED_MANIFEST_FILE);
    let manifest_tmp = updates_dir.join(format!(
        "{STAGED_MANIFEST_FILE}{STAGED_MANIFEST_TEMP_SUFFIX}"
    ));
    let json = serde_json::to_vec_pretty(metadata)
        .map_err(|error| UpdaterError::Other(error.to_string()))?;
    {
        let mut out = File::create(&manifest_tmp)?;
        let res = out.write_all(&json).and_then(|()| out.sync_all());
        drop(out);
        if let Err(err) = res {
            let _ = fs::remove_file(&manifest_tmp);
            return Err(err.into());
        }
    }
    if manifest_path.exists() {
        let _ = fs::remove_file(&manifest_path);
    }
    fs::rename(&manifest_tmp, &manifest_path)?;

    // Clean up any superseded staged artifacts or leftover .part files.
    if let Ok(entries) = fs::read_dir(updates_dir) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            if name == STAGED_MANIFEST_FILE || name == metadata.artifact_file {
                continue;
            }
            if name.ends_with(PART_SUFFIX)
                || name.ends_with(".zip")
                || name.ends_with(".exe")
                || name.ends_with(STAGED_MANIFEST_TEMP_SUFFIX)
            {
                let _ = fs::remove_file(entry.path());
            }
        }
    }

    Ok(final_path)
}

/// Loads and verifies `staged.json` if it is newer than `current_version` and matches SHA-256.
/// Automatically removes stale, already-installed, or corrupt staged files.
pub fn load_valid_staged(
    updates_dir: &Path,
    current_version: &str,
) -> Option<(StagedMetadata, PathBuf)> {
    let manifest_path = updates_dir.join(STAGED_MANIFEST_FILE);
    if !manifest_path.is_file() {
        cleanup_part_files(updates_dir);
        return None;
    }
    let raw = match fs::read(&manifest_path) {
        Ok(raw) => raw,
        Err(_) => {
            clear_staged(updates_dir);
            return None;
        }
    };
    let metadata: StagedMetadata = match serde_json::from_slice(&raw) {
        Ok(meta) => meta,
        Err(_) => {
            clear_staged(updates_dir);
            return None;
        }
    };
    if compare_versions(&metadata.version, current_version) != Ordering::Greater {
        clear_staged(updates_dir);
        return None;
    }
    let Some(path) = artifact_path(updates_dir, &metadata) else {
        clear_staged(updates_dir);
        return None;
    };
    if !path.is_file() {
        clear_staged(updates_dir);
        return None;
    }
    match sha256_file_hex(&path) {
        Ok(actual) if actual.eq_ignore_ascii_case(&metadata.sha256) => {
            cleanup_part_files(updates_dir);
            Some((metadata, path))
        }
        _ => {
            clear_staged(updates_dir);
            None
        }
    }
}

/// Deletes `staged.json` and any staged artifact or `.part` files inside `updates_dir`.
pub fn clear_staged(updates_dir: &Path) {
    let Ok(entries) = fs::read_dir(updates_dir) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if name == STAGED_MANIFEST_FILE
            || name.ends_with(PART_SUFFIX)
            || name.ends_with(".zip")
            || name.ends_with(".exe")
            || name.ends_with(STAGED_MANIFEST_TEMP_SUFFIX)
        {
            let _ = fs::remove_file(entry.path());
        }
    }
}

fn cleanup_part_files(updates_dir: &Path) {
    let Ok(entries) = fs::read_dir(updates_dir) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.ends_with(PART_SUFFIX) || name.ends_with(STAGED_MANIFEST_TEMP_SUFFIX) {
            let _ = fs::remove_file(entry.path());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_meta(version: &str, file: &str, bytes: &[u8]) -> StagedMetadata {
        StagedMetadata {
            version: version.to_owned(),
            target: "windows-x86_64-portable".to_owned(),
            artifact_file: file.to_owned(),
            sha256: sha256_hex(bytes),
            size_bytes: bytes.len() as u64,
            notes: Some("Release notes".to_owned()),
            pub_date: None,
            staged_at: "2026-12-26T00:00:00Z".to_owned(),
        }
    }

    #[test]
    fn compares_semver_and_legacy_versions() {
        assert_eq!(compare_versions("0.4.0", "0.3.9"), Ordering::Greater);
        assert_eq!(compare_versions("v1.2", "1.2.0"), Ordering::Equal);
        assert_eq!(compare_versions("1.2.3", "1.2.3-beta.1"), Ordering::Greater);
        assert_eq!(compare_versions("0.1.0", "0.2.0"), Ordering::Less);
    }

    #[test]
    fn stages_verifies_replaces_superseded_and_cleans_corrupt_artifacts() {
        let dir = tempfile::tempdir().unwrap();
        let old_bytes = b"old-payload";
        let old_meta = sample_meta("0.4.0", "app-0.4.0.zip", old_bytes);
        write_staged_artifact(dir.path(), &old_meta, old_bytes).unwrap();

        let (loaded, path) = load_valid_staged(dir.path(), "0.3.0").expect("valid stage");
        assert_eq!(loaded.version, "0.4.0");
        assert!(path.is_file());

        // Superseding with 0.4.1 deletes the older 0.4.0 zip cleanly.
        let new_bytes = b"new-payload";
        let new_meta = sample_meta("0.4.1", "app-0.4.1.zip", new_bytes);
        write_staged_artifact(dir.path(), &new_meta, new_bytes).unwrap();
        assert!(!dir.path().join("app-0.4.0.zip").exists());
        assert!(dir.path().join("app-0.4.1.zip").exists());

        // Already running 0.4.1 clears staged files.
        assert!(load_valid_staged(dir.path(), "0.4.1").is_none());
        assert!(!dir.path().join(STAGED_MANIFEST_FILE).exists());
        assert!(!dir.path().join("app-0.4.1.zip").exists());

        // Corrupt artifact fails SHA-256 and clears cleanly.
        write_staged_artifact(dir.path(), &new_meta, new_bytes).unwrap();
        fs::write(dir.path().join("app-0.4.1.zip"), b"tampered").unwrap();
        assert!(load_valid_staged(dir.path(), "0.3.0").is_none());
        assert!(!dir.path().join(STAGED_MANIFEST_FILE).exists());
    }
}
