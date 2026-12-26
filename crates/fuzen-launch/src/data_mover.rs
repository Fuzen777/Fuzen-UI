//! Safe restart-to-move data folder switcher between `%APPDATA%`/`%LOCALAPPDATA%` and `<appRoot>\data\`
//! (`APPS-019`).

use std::ffi::OsStr;
use std::fs::{self, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::thread;
use std::time::{Duration, Instant};

use thiserror::Error;

use crate::meta::{
    AppMeta, DATA_FOLDER_NAME, DataLocationKind, probe_writable, read_meta, write_meta_atomic,
};
use crate::win32;

/// CLI flag instructing the restarted instance to move data before opening its UI.
pub const MOVE_DATA_FLAG: &str = "--move-data";

/// Default timeout waiting for the previous instance and WebView2 cache locks to close.
pub const DEFAULT_MOVE_TIMEOUT: Duration = Duration::from_secs(30);

const FILE_ATTRIBUTE_DIRECTORY: u32 = 0x10;
const FILE_ATTRIBUTE_READONLY: u32 = 0x01;
const FILE_ATTRIBUTE_SYSTEM: u32 = 0x04;

/// Parsed `--move-data local|appdata <pid>` restart request.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct DataMoveRequest {
    pub to_local: bool,
    pub previous_pid: u32,
}

impl DataMoveRequest {
    /// Parses `--move-data local|appdata <pid>` from a slice of CLI arguments.
    pub fn parse_args(args: &[String]) -> Option<Self> {
        let index = args.iter().position(|arg| arg == MOVE_DATA_FLAG)?;
        let target = args.get(index + 1)?;
        let to_local = match target.to_ascii_lowercase().as_str() {
            "local" | "portable" => true,
            "appdata" | "installed" => false,
            _ => return None,
        };
        let previous_pid = args.get(index + 2)?.parse::<u32>().ok()?;
        (previous_pid > 0).then_some(Self {
            to_local,
            previous_pid,
        })
    }

    /// Formats this request as CLI arguments to spawn the restarted process.
    pub fn to_args(self) -> Vec<String> {
        vec![
            MOVE_DATA_FLAG.to_owned(),
            if self.to_local { "local" } else { "appdata" }.to_owned(),
            self.previous_pid.to_string(),
        ]
    }
}

/// Customizable behavior for moving app data directories.
#[derive(Debug, Clone)]
pub struct DataMoveOptions {
    pub timeout: Duration,
    pub webview_folders: Vec<String>,
    pub excluded_top_level_dirs: Vec<String>,
    pub append_merge_files: Vec<String>,
}

impl Default for DataMoveOptions {
    fn default() -> Self {
        Self {
            timeout: DEFAULT_MOVE_TIMEOUT,
            webview_folders: vec!["EBWebView".to_owned(), "WebView".to_owned()],
            excluded_top_level_dirs: vec![
                "EBWebView".to_owned(),
                "WebView".to_owned(),
                "jobs".to_owned(),
            ],
            append_merge_files: vec!["error.log".to_owned()],
        }
    }
}

/// Errors produced during a restart-to-move handoff.
#[derive(Debug, Error)]
pub enum DataMoveError {
    #[error("The previous window did not close in time.")]
    PreviousCopyStillOpen,
    #[error("Target folder is not writable: {0}")]
    TargetNotWritable(String),
    #[error(transparent)]
    Io(#[from] io::Error),
}

fn with_suffix(folder: &Path, suffix: &str) -> PathBuf {
    let mut os = folder.as_os_str().to_owned();
    os.push(suffix);
    PathBuf::from(os)
}

/// Waits up to `timeout` for `pid` to exit, checking `expected_exe_name` so recycled PIDs never stall.
pub fn wait_for_process_exit(
    pid: u32,
    expected_exe_name: Option<&OsStr>,
    timeout: Duration,
) -> bool {
    #[cfg(not(windows))]
    {
        let _ = (pid, expected_exe_name, timeout);
        true
    }
    #[cfg(windows)]
    {
        let deadline = Instant::now() + timeout;
        loop {
            let is_open = win32::list_processes().into_iter().any(|(id, name)| {
                if id != pid {
                    return false;
                }
                match expected_exe_name {
                    Some(expected) => name.eq_ignore_ascii_case(expected),
                    None => true,
                }
            });
            if !is_open {
                return true;
            }
            if Instant::now() >= deadline {
                return false;
            }
            thread::sleep(Duration::from_millis(50));
        }
    }
}

/// Deletes WebView2 cache folder(s) inside `data_dir`, retrying while WebView child processes release locks.
pub fn delete_webview_folders(
    data_dir: &Path,
    webview_folders: &[String],
    timeout: Duration,
) -> io::Result<()> {
    let deadline = Instant::now() + timeout;
    for folder_name in webview_folders {
        let target = data_dir.join(folder_name);
        loop {
            match delete_folder(&target) {
                Err(_) if Instant::now() < deadline => thread::sleep(Duration::from_millis(100)),
                result => {
                    result?;
                    break;
                }
            }
        }
    }
    Ok(())
}

/// Moves `source` into `destination` safely: missing destinations stage via `.partial` and atomic rename;
/// existing destinations merge cleanly (appending configured logs, skipping `.tmp` and excluded top-level dirs).
pub fn move_folder_contents(
    source: &Path,
    destination: &Path,
    options: &DataMoveOptions,
) -> io::Result<()> {
    if !source.is_dir() {
        return Ok(());
    }
    if destination.is_dir() {
        copy_contents(source, destination, true, options)?;
    } else {
        if let Some(parent) = destination.parent() {
            fs::create_dir_all(parent)?;
        }
        let partial = with_suffix(destination, ".partial");
        delete_folder(&partial)?;
        fs::create_dir_all(&partial)?;
        let result = copy_contents(source, &partial, true, options)
            .and_then(|()| fs::rename(&partial, destination));
        if let Err(error) = result {
            let _ = delete_folder(&partial);
            return Err(error);
        }
    }
    remove_folder(source)
}

fn copy_contents(
    source: &Path,
    destination: &Path,
    is_top_level: bool,
    options: &DataMoveOptions,
) -> io::Result<()> {
    if !source.is_dir() {
        return Ok(());
    }
    for entry in fs::read_dir(source)? {
        let entry = entry?;
        let path = entry.path();
        let name = entry.file_name();
        let name_str = name.to_string_lossy();
        let target = destination.join(&name);

        if path.is_dir() {
            let is_excluded = is_top_level
                && options
                    .excluded_top_level_dirs
                    .iter()
                    .any(|dir| name_str.eq_ignore_ascii_case(dir));
            if !is_excluded {
                copy_folder(&path, &target, options)?;
            }
            continue;
        }
        if name_str.to_ascii_lowercase().ends_with(".tmp") {
            continue;
        }
        if target.is_file() {
            let should_append = is_top_level
                && options
                    .append_merge_files
                    .iter()
                    .any(|file| name_str.eq_ignore_ascii_case(file));
            if should_append {
                let mut log = OpenOptions::new().append(true).open(&target)?;
                log.write_all(&fs::read(&path)?)?;
                continue;
            }
            win32::clear_file_attributes(&target)?;
        }
        fs::copy(&path, &target)?;
    }
    Ok(())
}

fn copy_folder(source: &Path, destination: &Path, options: &DataMoveOptions) -> io::Result<()> {
    fs::create_dir_all(destination)?;
    copy_contents(source, destination, false, options)?;
    let shell_attrs = win32::file_attributes(source).unwrap_or(0)
        & (FILE_ATTRIBUTE_READONLY | FILE_ATTRIBUTE_SYSTEM);
    if shell_attrs != 0 {
        let dest_attrs = win32::file_attributes(destination).unwrap_or(0);
        let _ = win32::set_file_attributes(destination, dest_attrs | shell_attrs);
    }
    Ok(())
}

fn remove_folder(folder: &Path) -> io::Result<()> {
    if !folder.is_dir() {
        return Ok(());
    }
    let removing = with_suffix(folder, ".removing");
    delete_folder(&removing)?;
    fs::rename(folder, &removing)?;
    let _ = delete_folder(&removing);
    Ok(())
}

/// Recursively deletes a folder after clearing read-only/system/hidden attributes on Windows.
pub fn delete_folder(folder: &Path) -> io::Result<()> {
    if !folder.is_dir() {
        return Ok(());
    }
    make_deletable(folder)?;
    fs::remove_dir_all(folder)
}

fn make_deletable(folder: &Path) -> io::Result<()> {
    let _ = win32::set_file_attributes(folder, FILE_ATTRIBUTE_DIRECTORY);
    for entry in fs::read_dir(folder)? {
        let path = entry?.path();
        if path.is_dir() {
            make_deletable(&path)?;
        } else {
            let _ = win32::clear_file_attributes(&path);
        }
    }
    Ok(())
}

/// Executes the startup half of a restart-to-move handoff before any DB/WebView opens.
pub fn move_data_for_restart(
    app_root: &Path,
    app_data_dir: &Path,
    request: DataMoveRequest,
    options: &DataMoveOptions,
) -> Result<AppMeta, DataMoveError> {
    let own_name = std::env::current_exe()
        .ok()
        .and_then(|exe| exe.file_name().map(OsStr::to_owned));
    if !wait_for_process_exit(request.previous_pid, own_name.as_deref(), options.timeout) {
        return Err(DataMoveError::PreviousCopyStillOpen);
    }
    if request.to_local
        && let Err(detail) = probe_writable(app_root)
    {
        return Err(DataMoveError::TargetNotWritable(detail));
    }

    let local_dir = app_root.join(DATA_FOLDER_NAME);
    let (source, destination) = if request.to_local {
        (app_data_dir, local_dir.as_path())
    } else {
        (local_dir.as_path(), app_data_dir)
    };
    delete_webview_folders(source, &options.webview_folders, options.timeout)?;
    move_folder_contents(source, destination, options)?;

    let mut meta = read_meta(app_root)?.unwrap_or_default();
    meta.data_location = Some(if request.to_local {
        DataLocationKind::Local
    } else {
        DataLocationKind::AppData
    });
    write_meta_atomic(app_root, &meta)?;
    Ok(meta)
}

/// Spawns a fresh copy of the current executable with `--move-data local|appdata <pid>`.
/// The caller should exit immediately after this returns `Ok(())`.
pub fn restart_to_move(to_local: bool, extra_args: &[String]) -> io::Result<()> {
    let exe = std::env::current_exe()?;
    let request = DataMoveRequest {
        to_local,
        previous_pid: std::process::id(),
    };
    let mut command = Command::new(exe);
    command.args(extra_args);
    command.args(request.to_args());
    command.spawn()?;
    Ok(())
}

/// Migrates legacy adjacent data folders (such as `portable-data` or `Data`) into `data\`.
/// Handles case-only renames safely on Windows via a temporary sibling name.
pub fn migrate_legacy_data_folder(
    app_root: &Path,
    legacy_names: &[&str],
    options: &DataMoveOptions,
) -> io::Result<bool> {
    let target = app_root.join(DATA_FOLDER_NAME);
    let mut migrated = false;
    for name in legacy_names {
        if *name == DATA_FOLDER_NAME {
            continue;
        }
        let entries = match fs::read_dir(app_root) {
            Ok(e) => e,
            Err(_) => continue,
        };
        let exact_match = entries.flatten().find_map(|entry| {
            let entry_name = entry.file_name();
            (entry_name.to_string_lossy() == *name && entry.path().is_dir()).then(|| entry.path())
        });
        let Some(legacy_path) = exact_match else {
            continue;
        };
        let is_case_only = name.eq_ignore_ascii_case(DATA_FOLDER_NAME);
        if is_case_only {
            let temp = app_root.join(format!(
                "{DATA_FOLDER_NAME}.renaming.{}",
                std::process::id()
            ));
            fs::rename(&legacy_path, &temp)?;
            fs::rename(&temp, &target)?;
        } else {
            move_folder_contents(&legacy_path, &target, options)?;
        }
        migrated = true;
    }
    Ok(migrated)
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use crate::meta::{AppMeta, InstallKind, read_meta, write_meta_atomic};

    use super::*;

    #[test]
    fn parses_and_formats_move_data_args() {
        let req = DataMoveRequest {
            to_local: true,
            previous_pid: 4242,
        };
        let args = req.to_args();
        assert_eq!(args, vec!["--move-data", "local", "4242"]);
        assert_eq!(DataMoveRequest::parse_args(&args), Some(req));

        let args_appdata = vec![
            "App.exe".to_owned(),
            "--move-data".to_owned(),
            "appdata".to_owned(),
            "99".to_owned(),
        ];
        assert_eq!(
            DataMoveRequest::parse_args(&args_appdata),
            Some(DataMoveRequest {
                to_local: false,
                previous_pid: 99
            })
        );
        assert_eq!(
            DataMoveRequest::parse_args(&["--move-data".to_owned()]),
            None
        );
    }

    #[test]
    fn moves_fresh_folder_and_merges_existing_safely() {
        let dir = tempfile::tempdir().unwrap();
        let src = dir.path().join("src");
        let dst = dir.path().join("dst");
        fs::create_dir_all(src.join("EBWebView")).unwrap();
        fs::create_dir_all(src.join("jobs")).unwrap();
        fs::create_dir_all(src.join("sub")).unwrap();
        fs::write(src.join("settings.json"), b"new-settings").unwrap();
        fs::write(src.join("partial.tmp"), b"skip").unwrap();
        fs::write(src.join("EBWebView").join("cache"), b"skip").unwrap();
        fs::write(src.join("jobs").join("job1"), b"skip").unwrap();
        fs::write(src.join("error.log"), b"line2\n").unwrap();
        fs::write(src.join("sub").join("db.sqlite"), b"data").unwrap();

        let opts = DataMoveOptions::default();
        move_folder_contents(&src, &dst, &opts).unwrap();

        assert!(!src.exists());
        assert_eq!(
            fs::read(dst.join("settings.json")).unwrap(),
            b"new-settings"
        );
        assert_eq!(
            fs::read(dst.join("sub").join("db.sqlite")).unwrap(),
            b"data"
        );
        assert!(!dst.join("partial.tmp").exists());
        assert!(!dst.join("EBWebView").exists());
        assert!(!dst.join("jobs").exists());

        // Merge into existing destination appends error.log and overwrites settings.
        let src2 = dir.path().join("src2");
        fs::create_dir_all(&src2).unwrap();
        fs::write(src2.join("settings.json"), b"merged").unwrap();
        fs::write(src2.join("error.log"), b"line3\n").unwrap();
        move_folder_contents(&src2, &dst, &opts).unwrap();
        assert!(!src2.exists());
        assert_eq!(fs::read(dst.join("settings.json")).unwrap(), b"merged");
        assert_eq!(fs::read(dst.join("error.log")).unwrap(), b"line2\nline3\n");
    }

    #[test]
    fn move_data_for_restart_updates_meta_and_preserves_extra_fields() {
        let app_root = tempfile::tempdir().unwrap();
        let app_data = tempfile::tempdir().unwrap();
        fs::write(app_data.path().join("state.json"), b"ok").unwrap();

        let mut meta = AppMeta {
            install_kind: Some(InstallKind::Portable),
            data_location: Some(DataLocationKind::AppData),
            ..AppMeta::default()
        };
        meta.extra.insert("channel".to_owned(), json!("stable"));
        write_meta_atomic(app_root.path(), &meta).unwrap();

        let mut exited = Command::new(if cfg!(windows) { "cmd" } else { "sh" })
            .args(if cfg!(windows) {
                ["/c", "exit"]
            } else {
                ["-c", "exit 0"]
            })
            .spawn()
            .unwrap();
        exited.wait().unwrap();

        let updated = move_data_for_restart(
            app_root.path(),
            app_data.path(),
            DataMoveRequest {
                to_local: true,
                previous_pid: exited.id(),
            },
            &DataMoveOptions::default(),
        )
        .unwrap();

        assert_eq!(updated.data_location, Some(DataLocationKind::Local));
        assert_eq!(updated.install_kind, Some(InstallKind::Portable));
        assert_eq!(updated.extra.get("channel"), Some(&json!("stable")));
        assert_eq!(
            fs::read(app_root.path().join(DATA_FOLDER_NAME).join("state.json")).unwrap(),
            b"ok"
        );
        assert_eq!(
            read_meta(app_root.path()).unwrap().unwrap().data_location,
            Some(DataLocationKind::Local)
        );
    }

    #[test]
    fn migrates_legacy_data_folders() {
        let app_root = tempfile::tempdir().unwrap();
        fs::create_dir_all(app_root.path().join("portable-data")).unwrap();
        fs::write(
            app_root.path().join("portable-data").join("note.txt"),
            b"hello",
        )
        .unwrap();

        assert!(
            migrate_legacy_data_folder(
                app_root.path(),
                &["portable-data", "Data"],
                &DataMoveOptions::default()
            )
            .unwrap()
        );
        assert!(!app_root.path().join("portable-data").exists());
        assert_eq!(
            fs::read(app_root.path().join("data").join("note.txt")).unwrap(),
            b"hello"
        );
    }
}
