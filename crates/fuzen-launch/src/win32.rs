//! Internal Windows helpers shared across `fuzen-launch` modules, with non-Windows stubs.

#[cfg(windows)]
mod imp {
    use std::ffi::OsString;
    use std::io;
    use std::os::windows::ffi::{OsStrExt, OsStringExt};
    use std::path::{Path, PathBuf};

    use windows::Win32::Foundation::{CloseHandle, HANDLE, INVALID_HANDLE_VALUE};
    use windows::Win32::Storage::FileSystem::{
        FILE_ATTRIBUTE_NORMAL, FILE_FLAGS_AND_ATTRIBUTES, GetFileAttributesW, GetLongPathNameW,
        INVALID_FILE_ATTRIBUTES, SetFileAttributesW,
    };
    use windows::Win32::System::Com::CoTaskMemFree;
    use windows::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW,
        TH32CS_SNAPPROCESS,
    };
    use windows::Win32::UI::Shell::{KF_FLAG_DEFAULT, SHGetKnownFolderPath};
    use windows::core::{GUID, PCWSTR};

    /// Paths from this length on need the `\\?\` prefix; directories hit the limit slightly before files do.
    const LONG_PATH_LENGTH: usize = 240;

    /// RAII wrapper around a Win32 `HANDLE`.
    pub struct OwnedHandle(pub HANDLE);

    impl OwnedHandle {
        pub fn new(handle: HANDLE) -> Option<Self> {
            if handle.is_invalid() || handle.0.is_null() {
                None
            } else {
                Some(Self(handle))
            }
        }
    }

    impl Drop for OwnedHandle {
        fn drop(&mut self) {
            if !self.0.is_invalid() && !self.0.0.is_null() {
                // SAFETY: `OwnedHandle` owns `self.0` exclusively and closes it exactly once.
                unsafe {
                    let _ = CloseHandle(self.0);
                }
            }
        }
    }

    /// NUL-terminated UTF-16 path with `\\?\` (or `\\?\UNC\`) prefix when long.
    pub fn wide_path(path: &Path) -> Vec<u16> {
        let absolute = std::path::absolute(path).unwrap_or_else(|_| path.to_path_buf());
        let units: Vec<u16> = absolute.as_os_str().encode_wide().collect();
        let verbatim_prefix = wide_units(r"\\?\");
        let unc_prefix = wide_units(r"\\");
        let is_verbatim = units.starts_with(&verbatim_prefix);
        let prefixed = if units.len() < LONG_PATH_LENGTH || is_verbatim {
            units
        } else if units.starts_with(&unc_prefix) {
            [wide_units(r"\\?\UNC\"), units[2..].to_vec()].concat()
        } else {
            [verbatim_prefix, units].concat()
        };
        prefixed.into_iter().chain([0]).collect()
    }

    /// NUL-terminated UTF-16 text.
    pub fn wide_text(text: &str) -> Vec<u16> {
        text.encode_utf16().chain([0]).collect()
    }

    fn wide_units(text: &str) -> Vec<u16> {
        text.encode_utf16().collect()
    }

    /// Returns the long-name form of an existing path (`RUNNER~1` -> `runneradmin`).
    pub fn long_path(path: &Path) -> Option<PathBuf> {
        if path.as_os_str().len() >= LONG_PATH_LENGTH {
            return None;
        }
        let wide = wide_path(path);
        let mut buffer = [0u16; 1024];
        // SAFETY: `wide` is NUL-terminated and `buffer` outlives the call with matching length.
        let length = unsafe { GetLongPathNameW(PCWSTR(wide.as_ptr()), Some(&mut buffer)) };
        let slice = buffer.get(..length as usize).filter(|s| !s.is_empty())?;
        Some(OsString::from_wide(slice).into())
    }

    pub fn file_attributes(path: &Path) -> io::Result<u32> {
        let wide = wide_path(path);
        // SAFETY: `wide` is NUL-terminated and outlives the call.
        let attrs = unsafe { GetFileAttributesW(PCWSTR(wide.as_ptr())) };
        if attrs == INVALID_FILE_ATTRIBUTES {
            return Err(io::Error::last_os_error());
        }
        Ok(attrs)
    }

    pub fn set_file_attributes(path: &Path, attributes: u32) -> io::Result<()> {
        let wide = wide_path(path);
        // SAFETY: `wide` is NUL-terminated and outlives the call.
        unsafe { SetFileAttributesW(PCWSTR(wide.as_ptr()), FILE_FLAGS_AND_ATTRIBUTES(attributes)) }
            .map_err(io::Error::other)
    }

    pub fn clear_file_attributes(path: &Path) -> io::Result<()> {
        set_file_attributes(path, FILE_ATTRIBUTE_NORMAL.0)
    }

    pub fn list_processes() -> Vec<(u32, OsString)> {
        let mut processes = Vec::new();
        // SAFETY: ToolHelp snapshot handle is checked for invalidity and closed on exit.
        unsafe {
            let Ok(snapshot) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else {
                return processes;
            };
            if snapshot == INVALID_HANDLE_VALUE {
                return processes;
            }
            let _guard = OwnedHandle(snapshot);
            let mut entry = PROCESSENTRY32W {
                dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
                ..Default::default()
            };
            if Process32FirstW(snapshot, &mut entry).is_ok() {
                loop {
                    let len = entry
                        .szExeFile
                        .iter()
                        .position(|unit| *unit == 0)
                        .unwrap_or(entry.szExeFile.len());
                    processes.push((
                        entry.th32ProcessID,
                        OsString::from_wide(&entry.szExeFile[..len]),
                    ));
                    if Process32NextW(snapshot, &mut entry).is_err() {
                        break;
                    }
                }
            }
        }
        processes
    }

    pub fn known_folder_path(folder_id: &GUID) -> io::Result<PathBuf> {
        // SAFETY: Windows returns a CoTaskMem-allocated NUL-terminated UTF-16 string freed below.
        unsafe {
            let raw =
                SHGetKnownFolderPath(folder_id, KF_FLAG_DEFAULT, None).map_err(io::Error::other)?;
            let parsed = raw.to_string().map_err(io::Error::other);
            CoTaskMemFree(Some(raw.0.cast()));
            parsed.map(PathBuf::from)
        }
    }
}

#[cfg(not(windows))]
mod imp {
    use std::ffi::OsString;
    use std::io;
    use std::path::{Path, PathBuf};

    pub fn long_path(path: &Path) -> Option<PathBuf> {
        Some(path.to_path_buf())
    }

    pub fn file_attributes(_path: &Path) -> io::Result<u32> {
        Ok(0)
    }

    pub fn set_file_attributes(_path: &Path, _attributes: u32) -> io::Result<()> {
        Ok(())
    }

    pub fn clear_file_attributes(_path: &Path) -> io::Result<()> {
        Ok(())
    }

    pub fn list_processes() -> Vec<(u32, OsString)> {
        Vec::new()
    }
}

pub use imp::*;
