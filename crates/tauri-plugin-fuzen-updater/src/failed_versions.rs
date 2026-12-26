//! Tracks versions whose apply failed (to avoid auto-apply restart loops) and the last outcome.

use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::types::UpdaterApplyResult;

pub const FAILED_VERSIONS_FILE: &str = "failed-versions.json";
pub const LAST_RESULT_FILE: &str = "last-result.json";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct FailedEntry {
    failed_at: String,
    reason: String,
}

fn read_failed_map(updates_dir: &Path) -> BTreeMap<String, FailedEntry> {
    let path = updates_dir.join(FAILED_VERSIONS_FILE);
    fs::read(&path)
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default()
}

fn write_failed_map(updates_dir: &Path, map: &BTreeMap<String, FailedEntry>) {
    if fs::create_dir_all(updates_dir).is_err() {
        return;
    }
    let path = updates_dir.join(FAILED_VERSIONS_FILE);
    if let Ok(json) = serde_json::to_vec_pretty(map) {
        let _ = fs::write(path, json);
    }
}

/// Returns true if `version` previously failed to apply and should be skipped by Auto mode.
pub fn is_failed(updates_dir: &Path, version: &str) -> bool {
    let normalized = version.trim().trim_start_matches(['v', 'V']);
    read_failed_map(updates_dir).contains_key(normalized)
}

/// Records a failed apply attempt for `version`.
pub fn record_failed(updates_dir: &Path, version: &str, reason: &str, timestamp: &str) {
    let normalized = version.trim().trim_start_matches(['v', 'V']).to_owned();
    let mut map = read_failed_map(updates_dir);
    map.insert(
        normalized,
        FailedEntry {
            failed_at: timestamp.to_owned(),
            reason: reason.to_owned(),
        },
    );
    write_failed_map(updates_dir, &map);
}

/// Clears any recorded failure for `version` (for example after a manual retry succeeds).
pub fn clear_failed(updates_dir: &Path, version: &str) {
    let normalized = version.trim().trim_start_matches(['v', 'V']);
    let mut map = read_failed_map(updates_dir);
    if map.remove(normalized).is_some() {
        write_failed_map(updates_dir, &map);
    }
}

/// Persists the outcome of the last apply attempt.
pub fn write_last_result(updates_dir: &Path, result: &UpdaterApplyResult) {
    if fs::create_dir_all(updates_dir).is_err() {
        return;
    }
    let path = updates_dir.join(LAST_RESULT_FILE);
    if let Ok(json) = serde_json::to_vec_pretty(result) {
        let _ = fs::write(path, json);
    }
}

/// Reads the last persisted apply result without deleting it.
pub fn read_last_result(updates_dir: &Path) -> Option<UpdaterApplyResult> {
    let path = updates_dir.join(LAST_RESULT_FILE);
    let bytes = fs::read(&path).ok()?;
    serde_json::from_slice(&bytes).ok()
}

/// Removes the persisted last apply result once the UI has displayed it.
pub fn clear_last_result(updates_dir: &Path) {
    let _ = fs::remove_file(updates_dir.join(LAST_RESULT_FILE));
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::UpdaterApplyOutcome;

    #[test]
    fn remembers_and_clears_failed_versions_and_last_result() {
        let dir = tempfile::tempdir().unwrap();
        assert!(!is_failed(dir.path(), "0.4.0"));

        record_failed(
            dir.path(),
            "v0.4.0",
            "locked binary",
            "2026-12-26T00:00:00Z",
        );
        assert!(is_failed(dir.path(), "0.4.0"));
        assert!(!is_failed(dir.path(), "0.4.1"));

        clear_failed(dir.path(), "0.4.0");
        assert!(!is_failed(dir.path(), "0.4.0"));

        let res = UpdaterApplyResult {
            from_version: "0.3.0".to_owned(),
            target_version: "0.4.0".to_owned(),
            outcome: UpdaterApplyOutcome::Updated,
            reason: None,
            silent: true,
            timestamp: "2026-12-26T00:00:00Z".to_owned(),
        };
        write_last_result(dir.path(), &res);
        assert_eq!(read_last_result(dir.path()), Some(res));

        clear_last_result(dir.path());
        assert_eq!(read_last_result(dir.path()), None);
    }
}
