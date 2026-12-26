//! Unified `.meta.json` metadata, legacy marker migration, Windows Uninstall registry checks,
//! and standardized `data\` folder resolution (`APPS-019`).

use std::fs::{self, File};
use std::io::{self, Write};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::win32;

/// Hidden metadata dotfile beside the app root (`schemaVersion`, `installKind`, `dataLocation`, `_note`, extensible).
pub const META_FILE_NAME: &str = ".meta.json";

/// Current schema version for `.meta.json`.
pub const META_SCHEMA_VERSION: u32 = 1;

/// Default inline human-readable note written when creating `.meta.json`.
pub const META_DEFAULT_NOTE: &str =
    "Managed by Fuzen-Kit. Controls install metadata and data storage location.";

/// Standardized adjacent portable data folder name.
pub const DATA_FOLDER_NAME: &str = "data";

/// Uninstaller executable placed beside NSIS-installed copies.
pub const UNINSTALLER_NAME: &str = "uninstall.exe";

/// Legacy marker files auto-migrated into `.meta.json` and deleted once persisted.
pub const LEGACY_PORTABLE_MARKERS: &[&str] = &[".portable.txt", "Portable.txt"];

/// Prefix for temporary writability probe files.
pub const WRITE_CHECK_PREFIX: &str = ".fuzen-write-check.";

/// Recorded installation classification inside `.meta.json`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum InstallKind {
    Installed,
    Portable,
    Other,
}

/// Where user data lives for this copy.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum DataLocationKind {
    Local,
    #[serde(rename = "appdata")]
    AppData,
}

/// Effective installation status after checking `uninstall.exe`, Windows registry, and `.meta.json`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum InstallStatus {
    Installed,
    Portable,
    /// `uninstall.exe` exists on disk, but Windows has no matching Uninstall registry entry.
    OrphanedInstall,
    Other,
}

/// Extensible `.meta.json` schema preserving unknown fields on read-modify-write.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppMeta {
    #[serde(default = "default_schema_version")]
    pub schema_version: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub install_kind: Option<InstallKind>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub data_location: Option<DataLocationKind>,
    #[serde(rename = "_note", skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

fn default_schema_version() -> u32 {
    META_SCHEMA_VERSION
}

impl Default for AppMeta {
    fn default() -> Self {
        Self {
            schema_version: META_SCHEMA_VERSION,
            install_kind: None,
            data_location: None,
            note: Some(META_DEFAULT_NOTE.to_owned()),
            extra: Map::new(),
        }
    }
}

/// Options for finding the true app root when a binary lives inside a nested folder (`cli\` / `lib\`).
#[derive(Debug, Clone)]
pub struct AppRootOptions {
    pub launcher_names: Vec<String>,
    pub nested_subdirs: Vec<String>,
}

impl Default for AppRootOptions {
    fn default() -> Self {
        Self {
            launcher_names: Vec::new(),
            nested_subdirs: vec!["cli".to_owned(), "lib".to_owned()],
        }
    }
}

/// Fully resolved runtime paths and install state for an app copy.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ResolvedLocation {
    pub app_root: PathBuf,
    pub install_status: InstallStatus,
    pub data_location: DataLocationKind,
    pub data_dir: PathBuf,
    pub other_data_dir: PathBuf,
    pub can_use_local_data: bool,
    pub meta_path: PathBuf,
}

/// Reads and parses `.meta.json` from `app_root`, returning `Ok(None)` if absent.
pub fn read_meta(app_root: &Path) -> io::Result<Option<AppMeta>> {
    let path = app_root.join(META_FILE_NAME);
    if !path.is_file() {
        return Ok(None);
    }
    let content = fs::read_to_string(&path)?;
    let parsed: AppMeta = serde_json::from_str(&content)
        .map_err(|error| io::Error::new(io::ErrorKind::InvalidData, error))?;
    Ok(Some(parsed))
}

/// Atomically writes `.meta.json` to `app_root`, syncing before renaming into place.
pub fn write_meta_atomic(app_root: &Path, meta: &AppMeta) -> io::Result<()> {
    fs::create_dir_all(app_root)?;
    let mut normalized = meta.clone();
    if normalized.schema_version == 0 {
        normalized.schema_version = META_SCHEMA_VERSION;
    }
    if normalized.note.is_none() {
        normalized.note = Some(META_DEFAULT_NOTE.to_owned());
    }
    let mut json = serde_json::to_string_pretty(&normalized)
        .map_err(|error| io::Error::new(io::ErrorKind::InvalidData, error))?;
    json.push('\n');

    let target = app_root.join(META_FILE_NAME);
    let tmp = app_root.join(format!("{META_FILE_NAME}.{}.tmp", std::process::id()));
    let mut file = File::create(&tmp)?;
    let write_res = file
        .write_all(json.as_bytes())
        .and_then(|()| file.sync_all());
    drop(file);
    if let Err(error) = write_res {
        let _ = fs::remove_file(&tmp);
        return Err(error);
    }
    if let Err(error) = fs::rename(&tmp, &target) {
        let _ = fs::remove_file(&tmp);
        return Err(error);
    }
    Ok(())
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

/// Normalizes a filesystem path for case-insensitive, slash-agnostic equality comparison.
pub fn normalize_comparable_path(path: &Path) -> String {
    let resolved = if path.exists() {
        win32::long_path(path)
            .or_else(|| fs::canonicalize(path).ok())
            .unwrap_or_else(|| path.to_path_buf())
    } else {
        path.to_path_buf()
    };
    let mut raw = resolved.to_string_lossy().replace('/', "\\");
    if let Some(stripped) = raw.strip_prefix(r"\\?\UNC\") {
        raw = format!(r"\\{stripped}");
    } else if let Some(stripped) = raw.strip_prefix(r"\\?\") {
        raw = stripped.to_owned();
    }
    while raw.len() > 3 && raw.ends_with('\\') {
        raw.pop();
    }
    if cfg!(windows) {
        raw.to_ascii_lowercase()
    } else {
        raw
    }
}

/// Extracts the executable path from a Windows `UninstallString` (quoted or unquoted with arguments).
pub fn extract_exe_from_uninstall_string(raw: &str) -> Option<PathBuf> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    if let Some(rest) = trimmed.strip_prefix('"') {
        let end = rest.find('"')?;
        let candidate = rest[..end].trim();
        return (!candidate.is_empty()).then(|| PathBuf::from(candidate));
    }
    let lower = trimmed.to_ascii_lowercase();
    if let Some(idx) = lower.find(".exe") {
        let end = idx + 4;
        let next = trimmed.as_bytes().get(end).copied();
        if next.is_none() || next == Some(b' ') || next == Some(b'\t') {
            return Some(PathBuf::from(trimmed[..end].trim()));
        }
    }
    trimmed.split_whitespace().next().map(PathBuf::from)
}

/// Checks whether a single Uninstall registry entry (`InstallLocation` / `UninstallString`) points to `app_root`.
pub fn uninstall_entry_matches_root(
    app_root: &Path,
    install_location: Option<&str>,
    uninstall_string: Option<&str>,
) -> bool {
    let target = normalize_comparable_path(app_root);
    if target.is_empty() {
        return false;
    }
    if let Some(location) = install_location {
        let trimmed = location.trim().trim_matches('"');
        if !trimmed.is_empty() && normalize_comparable_path(Path::new(trimmed)) == target {
            return true;
        }
    }
    if let Some(uninstall) = uninstall_string
        && let Some(exe_path) = extract_exe_from_uninstall_string(uninstall)
        && let Some(parent) = exe_path.parent()
        && normalize_comparable_path(parent) == target
    {
        return true;
    }
    false
}

/// Checks Windows `HKCU` and `HKLM` Uninstall registry keys (64-bit and 32-bit views) for an entry
/// pointing to `app_root`. Always returns `false` on non-Windows platforms.
pub fn is_registered_windows_install(app_root: &Path) -> bool {
    #[cfg(windows)]
    {
        windows_is_registered_install(app_root)
    }
    #[cfg(not(windows))]
    {
        let _ = app_root;
        false
    }
}

#[cfg(windows)]
fn windows_is_registered_install(app_root: &Path) -> bool {
    use windows::Win32::System::Registry::{
        HKEY, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_ENUMERATE_SUB_KEYS, KEY_QUERY_VALUE,
        KEY_WOW64_32KEY, KEY_WOW64_64KEY, REG_EXPAND_SZ, REG_SZ, RegCloseKey, RegEnumKeyExW,
        RegOpenKeyExW, RegQueryValueExW,
    };
    use windows::core::{PCWSTR, PWSTR};

    use crate::win32::wide_text;

    struct OwnedRegKey(HKEY);
    impl Drop for OwnedRegKey {
        fn drop(&mut self) {
            if !self.0.is_invalid() && !self.0.0.is_null() {
                // SAFETY: `OwnedRegKey` owns `self.0` exclusively and closes it once.
                unsafe {
                    let _ = RegCloseKey(self.0);
                }
            }
        }
    }

    fn read_reg_string(key: HKEY, value_name: &str) -> Option<String> {
        let wide_name = wide_text(value_name);
        let mut reg_type = 0u32;
        let mut byte_len = 0u32;
        // SAFETY: Queries required buffer length first.
        let status = unsafe {
            RegQueryValueExW(
                key,
                PCWSTR(wide_name.as_ptr()),
                None,
                Some(&mut reg_type as *mut u32 as *mut _),
                None,
                Some(&mut byte_len),
            )
        };
        if status.is_err() || (reg_type != REG_SZ.0 && reg_type != REG_EXPAND_SZ.0) || byte_len == 0
        {
            return None;
        }
        let word_len = (byte_len as usize).div_ceil(2);
        let mut buf = vec![0u16; word_len];
        // SAFETY: Reads into `buf` with matching byte size.
        let status = unsafe {
            RegQueryValueExW(
                key,
                PCWSTR(wide_name.as_ptr()),
                None,
                None,
                Some(buf.as_mut_ptr().cast()),
                Some(&mut byte_len),
            )
        };
        if status.is_err() {
            return None;
        }
        let actual_words = (byte_len as usize) / 2;
        let slice = &buf[..actual_words.min(buf.len())];
        let trimmed_len = slice.iter().position(|c| *c == 0).unwrap_or(slice.len());
        Some(String::from_utf16_lossy(&slice[..trimmed_len]))
    }

    let uninstall_path = wide_text(r"Software\Microsoft\Windows\CurrentVersion\Uninstall");
    let roots = [HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE];
    let views = [KEY_WOW64_64KEY, KEY_WOW64_32KEY];

    for root in roots {
        for view in views {
            let mut raw_parent = HKEY::default();
            let access = KEY_ENUMERATE_SUB_KEYS | KEY_QUERY_VALUE | view;
            // SAFETY: Opens the standard Uninstall key read-only; handle is wrapped in `OwnedRegKey`.
            if unsafe {
                RegOpenKeyExW(
                    root,
                    PCWSTR(uninstall_path.as_ptr()),
                    Some(0),
                    access,
                    &mut raw_parent,
                )
            }
            .is_err()
            {
                continue;
            }
            let parent = OwnedRegKey(raw_parent);
            let mut index = 0u32;
            loop {
                let mut name_buf = [0u16; 512];
                let mut name_len = name_buf.len() as u32;
                // SAFETY: Enumerates subkey names into `name_buf`.
                let res = unsafe {
                    RegEnumKeyExW(
                        parent.0,
                        index,
                        Some(PWSTR(name_buf.as_mut_ptr())),
                        &mut name_len,
                        None,
                        None,
                        None,
                        None,
                    )
                };
                if res.is_err() {
                    break;
                }
                index += 1;

                let mut sub_name = name_buf[..name_len as usize].to_vec();
                sub_name.push(0);
                let mut raw_sub = HKEY::default();
                // SAFETY: Opens enumerated subkey read-only; wrapped in `OwnedRegKey`.
                if unsafe {
                    RegOpenKeyExW(
                        parent.0,
                        PCWSTR(sub_name.as_ptr()),
                        Some(0),
                        KEY_QUERY_VALUE | view,
                        &mut raw_sub,
                    )
                }
                .is_err()
                {
                    continue;
                }
                let sub = OwnedRegKey(raw_sub);
                let install_loc = read_reg_string(sub.0, "InstallLocation");
                let uninstall_str = read_reg_string(sub.0, "UninstallString");
                if uninstall_entry_matches_root(
                    app_root,
                    install_loc.as_deref(),
                    uninstall_str.as_deref(),
                ) {
                    return true;
                }
            }
        }
    }
    false
}

fn has_any_marker(app_root: &Path, extra_markers: &[String]) -> bool {
    LEGACY_PORTABLE_MARKERS.iter().any(|marker| {
        let candidate = app_root.join(marker);
        candidate.is_file() || candidate.is_dir()
    }) || extra_markers.iter().any(|marker| {
        let candidate = app_root.join(marker);
        candidate.is_file() || candidate.is_dir()
    })
}

/// Detects effective `InstallStatus` using the live Windows Uninstall registry.
pub fn detect_install_status(app_root: &Path, extra_portable_markers: &[String]) -> InstallStatus {
    detect_install_status_with_registry(app_root, extra_portable_markers, |root| {
        is_registered_windows_install(root)
    })
}

/// Testable variant of `detect_install_status` accepting an injectable registry check.
pub fn detect_install_status_with_registry(
    app_root: &Path,
    extra_portable_markers: &[String],
    is_registered: impl FnOnce(&Path) -> bool,
) -> InstallStatus {
    let meta = read_meta(app_root).ok().flatten();
    if app_root.join(UNINSTALLER_NAME).is_file() {
        if is_registered(app_root) {
            return InstallStatus::Installed;
        }
        if meta.as_ref().and_then(|m| m.install_kind) == Some(InstallKind::Portable) {
            return InstallStatus::Portable;
        }
        return InstallStatus::OrphanedInstall;
    }
    if meta.as_ref().and_then(|m| m.install_kind) == Some(InstallKind::Portable) {
        return InstallStatus::Portable;
    }
    if has_any_marker(app_root, extra_portable_markers) {
        return InstallStatus::Portable;
    }
    InstallStatus::Other
}

/// Migrates legacy `.portable.txt` / `Portable.txt` marker files in `app_root` into `.meta.json`,
/// deleting each legacy marker file only after `.meta.json` is atomically persisted.
/// Returns `Ok(true)` if any legacy marker was migrated.
pub fn migrate_legacy_portable_markers(app_root: &Path) -> io::Result<bool> {
    migrate_legacy_portable_markers_with_registry(app_root, |root| {
        is_registered_windows_install(root)
    })
}

/// Testable variant of `migrate_legacy_portable_markers` accepting an injectable registry check.
pub fn migrate_legacy_portable_markers_with_registry(
    app_root: &Path,
    is_registered: impl FnOnce(&Path) -> bool,
) -> io::Result<bool> {
    let found_files: Vec<PathBuf> = LEGACY_PORTABLE_MARKERS
        .iter()
        .map(|name| app_root.join(name))
        .filter(|path| path.is_file())
        .collect();
    if found_files.is_empty() {
        return Ok(false);
    }
    let registered = is_registered(app_root);
    let mut meta = read_meta(app_root)?.unwrap_or_default();
    if meta.install_kind.is_none() {
        meta.install_kind = Some(if registered {
            InstallKind::Installed
        } else {
            InstallKind::Portable
        });
    }
    if meta.data_location.is_none() {
        meta.data_location = Some(DataLocationKind::Local);
    }
    write_meta_atomic(app_root, &meta)?;
    for marker_file in found_files {
        let _ = fs::remove_file(marker_file);
    }
    Ok(true)
}

/// Transitions an orphaned installation to `Portable`: writes `.meta.json` with
/// `installKind: "portable"` (preserving `dataLocation` and unknown keys) and deletes the
/// orphaned `uninstall.exe` if present.
pub fn switch_orphaned_to_portable(app_root: &Path) -> io::Result<AppMeta> {
    let mut meta = read_meta(app_root).ok().flatten().unwrap_or_default();
    meta.install_kind = Some(InstallKind::Portable);
    if meta.data_location.is_none() {
        meta.data_location = Some(if app_root.join(DATA_FOLDER_NAME).is_dir() {
            DataLocationKind::Local
        } else {
            DataLocationKind::AppData
        });
    }
    write_meta_atomic(app_root, &meta)?;

    let uninstaller = app_root.join(UNINSTALLER_NAME);
    if uninstaller.is_file() {
        let _ = fs::remove_file(&uninstaller);
    }
    Ok(meta)
}

/// Resolves the app root directory when an executable lives inside a nested folder (`cli\` or `lib\`).
pub fn find_app_root(program_dir: &Path, options: &AppRootOptions) -> PathBuf {
    let is_nested = program_dir
        .file_name()
        .and_then(|name| name.to_str())
        .is_some_and(|name| {
            options
                .nested_subdirs
                .iter()
                .any(|sub| sub.eq_ignore_ascii_case(name))
        });
    if !is_nested {
        return program_dir.to_path_buf();
    }
    let Some(parent) = program_dir.parent() else {
        return program_dir.to_path_buf();
    };
    let parent_is_root = parent.join(META_FILE_NAME).is_file()
        || parent.join(UNINSTALLER_NAME).is_file()
        || LEGACY_PORTABLE_MARKERS
            .iter()
            .any(|m| parent.join(m).exists())
        || options
            .launcher_names
            .iter()
            .any(|launcher| parent.join(launcher).is_file());
    if parent_is_root {
        parent.to_path_buf()
    } else {
        program_dir.to_path_buf()
    }
}

/// Resolves the active data folder and switcher state for `app_root` using the live Windows registry.
pub fn resolve_data_location(
    app_root: &Path,
    app_data_dir: &Path,
    extra_portable_markers: &[String],
) -> ResolvedLocation {
    resolve_data_location_with_registry(app_root, app_data_dir, extra_portable_markers, |root| {
        is_registered_windows_install(root)
    })
}

/// Testable variant of `resolve_data_location` accepting an injectable registry check.
pub fn resolve_data_location_with_registry(
    app_root: &Path,
    app_data_dir: &Path,
    extra_portable_markers: &[String],
    is_registered: impl FnOnce(&Path) -> bool,
) -> ResolvedLocation {
    let meta = read_meta(app_root).ok().flatten();
    let install_status =
        detect_install_status_with_registry(app_root, extra_portable_markers, is_registered);
    let local_dir = app_root.join(DATA_FOLDER_NAME);

    let data_location = match meta.as_ref().and_then(|m| m.data_location) {
        Some(loc) => loc,
        None => {
            if local_dir.is_dir() || has_any_marker(app_root, extra_portable_markers) {
                DataLocationKind::Local
            } else {
                DataLocationKind::AppData
            }
        }
    };

    let (data_dir, other_data_dir) = match data_location {
        DataLocationKind::Local => (local_dir, app_data_dir.to_path_buf()),
        DataLocationKind::AppData => (app_data_dir.to_path_buf(), local_dir),
    };
    let can_use_local_data =
        data_location == DataLocationKind::Local || probe_writable(app_root).is_ok();

    ResolvedLocation {
        app_root: app_root.to_path_buf(),
        install_status,
        data_location,
        data_dir,
        other_data_dir,
        can_use_local_data,
        meta_path: app_root.join(META_FILE_NAME),
    }
}

/// Returns `%LOCALAPPDATA%` on Windows.
pub fn local_app_data_dir() -> io::Result<PathBuf> {
    #[cfg(windows)]
    {
        use windows::Win32::UI::Shell::FOLDERID_LocalAppData;
        win32::known_folder_path(&FOLDERID_LocalAppData)
    }
    #[cfg(not(windows))]
    {
        std::env::var_os("XDG_DATA_HOME")
            .map(PathBuf::from)
            .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".local/share")))
            .ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "local data dir unavailable"))
    }
}

/// Returns `%APPDATA%` on Windows.
pub fn roaming_app_data_dir() -> io::Result<PathBuf> {
    #[cfg(windows)]
    {
        use windows::Win32::UI::Shell::FOLDERID_RoamingAppData;
        win32::known_folder_path(&FOLDERID_RoamingAppData)
    }
    #[cfg(not(windows))]
    {
        std::env::var_os("XDG_CONFIG_HOME")
            .map(PathBuf::from)
            .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".config")))
            .ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "roaming data dir unavailable"))
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn meta_round_trip_preserves_unknown_fields() {
        let dir = tempfile::tempdir().unwrap();
        let meta_path = dir.path().join(META_FILE_NAME);
        fs::write(
            &meta_path,
            r#"{
  "schemaVersion": 1,
  "installKind": "portable",
  "dataLocation": "local",
  "updateChannel": "beta",
  "mockUpdaterUrl": "http://127.0.0.1:9999/latest.json"
}"#,
        )
        .unwrap();

        let mut loaded = read_meta(dir.path()).unwrap().unwrap();
        assert_eq!(loaded.install_kind, Some(InstallKind::Portable));
        assert_eq!(loaded.data_location, Some(DataLocationKind::Local));
        assert_eq!(loaded.extra.get("updateChannel"), Some(&json!("beta")));

        loaded.data_location = Some(DataLocationKind::AppData);
        write_meta_atomic(dir.path(), &loaded).unwrap();

        let reloaded = read_meta(dir.path()).unwrap().unwrap();
        assert_eq!(reloaded.data_location, Some(DataLocationKind::AppData));
        assert_eq!(reloaded.install_kind, Some(InstallKind::Portable));
        assert_eq!(reloaded.extra.get("updateChannel"), Some(&json!("beta")));
        assert_eq!(
            reloaded.extra.get("mockUpdaterUrl"),
            Some(&json!("http://127.0.0.1:9999/latest.json"))
        );
        assert!(reloaded.note.is_some());
    }

    #[test]
    fn migrates_legacy_portable_markers_and_deletes_them() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join(".portable.txt"), b"portable").unwrap();
        fs::write(dir.path().join("Portable.txt"), b"legacy").unwrap();

        assert!(migrate_legacy_portable_markers_with_registry(dir.path(), |_| false).unwrap());
        assert!(!dir.path().join(".portable.txt").exists());
        assert!(!dir.path().join("Portable.txt").exists());

        let meta = read_meta(dir.path()).unwrap().unwrap();
        assert_eq!(meta.install_kind, Some(InstallKind::Portable));
        assert_eq!(meta.data_location, Some(DataLocationKind::Local));

        // Second run is a no-op.
        assert!(!migrate_legacy_portable_markers_with_registry(dir.path(), |_| false).unwrap());
    }

    #[test]
    fn matches_uninstall_registry_entries_accurately() {
        let root = Path::new(r"D:\Installed Apps\My App");
        assert!(uninstall_entry_matches_root(
            root,
            Some(r"D:\Installed Apps\My App\"),
            None
        ));
        assert!(uninstall_entry_matches_root(
            root,
            None,
            Some(r#""D:\Installed Apps\My App\uninstall.exe" /S"#)
        ));
        assert!(uninstall_entry_matches_root(
            root,
            None,
            Some(r"d:/installed apps/my app/uninstall.exe /currentuser")
        ));
        assert!(!uninstall_entry_matches_root(
            root,
            Some(r"C:\Users\Fuzen\AppData\Local\My App"),
            Some(r#""C:\Users\Fuzen\AppData\Local\My App\uninstall.exe""#)
        ));
    }

    #[test]
    fn detects_all_four_install_statuses() {
        let dir = tempfile::tempdir().unwrap();
        let extra = vec!["portable-data".to_owned()];

        assert_eq!(
            detect_install_status_with_registry(dir.path(), &extra, |_| false),
            InstallStatus::Other
        );

        fs::create_dir(dir.path().join("portable-data")).unwrap();
        assert_eq!(
            detect_install_status_with_registry(dir.path(), &extra, |_| false),
            InstallStatus::Portable
        );

        // Uninstaller with no registry entry -> OrphanedInstall.
        fs::write(dir.path().join(UNINSTALLER_NAME), b"").unwrap();
        assert_eq!(
            detect_install_status_with_registry(dir.path(), &extra, |_| false),
            InstallStatus::OrphanedInstall
        );

        // Uninstaller WITH matching registry entry -> Installed.
        assert_eq!(
            detect_install_status_with_registry(dir.path(), &extra, |_| true),
            InstallStatus::Installed
        );

        // Switching orphaned install to portable preserves extra fields and deletes uninstall.exe.
        let mut meta = AppMeta::default();
        meta.extra.insert("customFlag".to_owned(), json!(true));
        write_meta_atomic(dir.path(), &meta).unwrap();
        let updated = switch_orphaned_to_portable(dir.path()).unwrap();
        assert_eq!(updated.install_kind, Some(InstallKind::Portable));
        assert_eq!(updated.data_location, Some(DataLocationKind::AppData));
        assert_eq!(updated.extra.get("customFlag"), Some(&json!(true)));
        assert!(!dir.path().join(UNINSTALLER_NAME).exists());
        assert_eq!(
            detect_install_status_with_registry(dir.path(), &extra, |_| false),
            InstallStatus::Portable
        );
    }

    #[test]
    fn finds_app_root_for_nested_cli_and_lib_layouts() {
        let root = tempfile::tempdir().unwrap();
        let cli_dir = root.path().join("cli");
        let lib_dir = root.path().join("lib");
        fs::create_dir_all(&cli_dir).unwrap();
        fs::create_dir_all(&lib_dir).unwrap();

        let opts = AppRootOptions {
            launcher_names: vec!["IconPicker.exe".to_owned()],
            ..AppRootOptions::default()
        };
        assert_eq!(find_app_root(&cli_dir, &opts), cli_dir);
        assert_eq!(find_app_root(&lib_dir, &opts), lib_dir);

        fs::write(root.path().join(META_FILE_NAME), b"{}").unwrap();
        assert_eq!(find_app_root(&cli_dir, &opts), root.path());
        assert_eq!(find_app_root(&lib_dir, &opts), root.path());
    }

    #[test]
    fn resolves_data_location_defaults_and_overrides() {
        let root = tempfile::tempdir().unwrap();
        let appdata = tempfile::tempdir().unwrap();

        let initial =
            resolve_data_location_with_registry(root.path(), appdata.path(), &[], |_| false);
        assert_eq!(initial.data_location, DataLocationKind::AppData);
        assert_eq!(initial.data_dir, appdata.path());
        assert_eq!(initial.other_data_dir, root.path().join(DATA_FOLDER_NAME));
        assert!(initial.can_use_local_data);

        fs::create_dir(root.path().join(DATA_FOLDER_NAME)).unwrap();
        let with_data =
            resolve_data_location_with_registry(root.path(), appdata.path(), &[], |_| false);
        assert_eq!(with_data.data_location, DataLocationKind::Local);
        assert_eq!(with_data.data_dir, root.path().join(DATA_FOLDER_NAME));
        assert_eq!(with_data.other_data_dir, appdata.path());
    }
}
