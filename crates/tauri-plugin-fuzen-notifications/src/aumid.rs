//! Shared Windows notification identity (`AppUserModelId`), atomic icon registration,
//! ownership-safe unregistration, and broken Start Menu shortcut repair.

use std::fs;
use std::io;
use std::path::{Component, Path, PathBuf, Prefix};

const AUMID_KEY: &str = r"Software\Classes\AppUserModelId";
const ICON_BACKGROUND_COLOR: &str = "0";

/// Minimal registry abstraction so AUMID logic is unit-testable without touching `HKCU`.
pub trait RegistryStore {
    fn get(&self, key: &str, name: &str) -> Option<String>;
    fn set(&self, key: &str, name: &str, value: &str) -> io::Result<()>;
    fn remove_key(&self, key: &str) -> io::Result<()>;
}

/// Registry subkey under `HKEY_CURRENT_USER` for `identifier`.
pub fn aumid_key(identifier: &str) -> String {
    format!(r"{AUMID_KEY}\{identifier}")
}

/// Returns `false` for Cargo `target\debug` and `target\release` builds so dev runs
/// never overwrite an installed or portable app's Windows notification identity.
pub fn should_register_aumid(exe: &Path) -> bool {
    let Some(dir) = exe.parent() else {
        return true;
    };
    let mut parts = dir.components().filter_map(|component| match component {
        Component::Normal(part) => Some(part),
        _ => None,
    });
    let Some(last) = parts.next_back().and_then(|part| part.to_str()) else {
        return true;
    };
    let Some(prev) = parts.next_back().and_then(|part| part.to_str()) else {
        return true;
    };
    !(prev.eq_ignore_ascii_case("target")
        && (last.eq_ignore_ascii_case("debug") || last.eq_ignore_ascii_case("release")))
}

/// Returns a plain Windows path string without `\\?\` or `\\?\UNC\` verbatim prefixes.
pub fn clean_windows_path(path: &Path) -> String {
    let mut components = path.components();
    if let Some(Component::Prefix(prefix)) = components.next() {
        let root = match prefix.kind() {
            Prefix::VerbatimDisk(drive) => Some(format!(r"{}:\", char::from(drive))),
            Prefix::VerbatimUNC(server, share) => Some(format!(
                r"\\{}\{}\",
                server.to_string_lossy(),
                share.to_string_lossy()
            )),
            _ => None,
        };
        if let Some(root) = root {
            return Path::new(&root)
                .join(components.as_path())
                .to_string_lossy()
                .into_owned();
        }
    }
    path.to_string_lossy().into_owned()
}

fn write_atomically(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let parent = path.parent().ok_or_else(|| {
        io::Error::new(
            io::ErrorKind::InvalidInput,
            "icon path has no parent directory",
        )
    })?;
    fs::create_dir_all(parent)?;
    let tmp = parent.join(format!(
        ".{}.tmp-{}",
        path.file_name().and_then(|n| n.to_str()).unwrap_or("icon"),
        std::process::id()
    ));
    fs::write(&tmp, bytes)?;
    fs::rename(&tmp, path).inspect_err(|_| {
        let _ = fs::remove_file(&tmp);
    })
}

/// Writes `icon_png` atomically to `icon_file` and ensures `AppUserModelId\<identifier>`
/// points to it with `display_name` and transparent icon background.
pub fn register_aumid(
    registry: &dyn RegistryStore,
    identifier: &str,
    display_name: &str,
    icon_file: &Path,
    icon_png: &[u8],
) -> io::Result<PathBuf> {
    if let Some(parent) = icon_file.parent() {
        fs::create_dir_all(parent)?;
    }
    if fs::read(icon_file).ok().as_deref() != Some(icon_png) {
        write_atomically(icon_file, icon_png)?;
    }
    let key = aumid_key(identifier);
    let icon_uri = clean_windows_path(icon_file);
    for (name, value) in [
        ("DisplayName", display_name),
        ("IconUri", icon_uri.as_str()),
        ("IconBackgroundColor", ICON_BACKGROUND_COLOR),
    ] {
        if registry.get(&key, name).as_deref() != Some(value) {
            registry.set(&key, name, value)?;
        }
    }
    Ok(icon_file.to_path_buf())
}

/// Removes the AUMID registry entry only when `IconUri` still matches `own_icon_file`.
pub fn unregister_aumid(
    registry: &dyn RegistryStore,
    identifier: &str,
    own_icon_file: &Path,
) -> io::Result<()> {
    let key = aumid_key(identifier);
    let Some(recorded) = registry.get(&key, "IconUri") else {
        return Ok(());
    };
    let expected = clean_windows_path(own_icon_file);
    if recorded.trim().eq_ignore_ascii_case(expected.trim()) {
        registry.remove_key(&key)?;
    }
    Ok(())
}

/// Sets the running process's explicit Windows `AppUserModelId`, skipping Cargo dev/release builds.
pub fn set_process_aumid(identifier: &str) {
    #[cfg(windows)]
    {
        use windows::Win32::UI::Shell::SetCurrentProcessExplicitAppUserModelID;
        use windows::core::HSTRING;

        let Ok(exe) = std::env::current_exe() else {
            return;
        };
        if !should_register_aumid(&exe) {
            return;
        }
        let app_id = HSTRING::from(identifier);
        // SAFETY: `app_id` stays alive as a valid UTF-16 HSTRING for the duration of the call.
        let _ = unsafe { SetCurrentProcessExplicitAppUserModelID(&app_id) };
    }
    #[cfg(not(windows))]
    let _ = identifier;
}

/// Writes `icon_file`, registers `HKCU\Software\Classes\AppUserModelId\<identifier>`, and
/// repairs a broken per-user Start Menu shortcut sharing the same AUMID (without creating one).
pub fn register_windows_aumid(
    identifier: &str,
    display_name: &str,
    icon_file: &Path,
    icon_png: &[u8],
    shortcut_name: &str,
) -> io::Result<bool> {
    #[cfg(windows)]
    {
        let Ok(exe) = std::env::current_exe() else {
            return Ok(false);
        };
        if !should_register_aumid(&exe) {
            return Ok(false);
        }
        register_aumid(
            &win::HkcuRegistry,
            identifier,
            display_name,
            icon_file,
            icon_png,
        )?;
        if let Some(app_data) = std::env::var_os("APPDATA") {
            let shortcut = Path::new(&app_data)
                .join(r"Microsoft\Windows\Start Menu\Programs")
                .join(format!("{shortcut_name}.lnk"));
            return win::repair_broken_shortcut_at(&shortcut, identifier, &exe);
        }
        Ok(false)
    }
    #[cfg(not(windows))]
    {
        let _ = (identifier, display_name, icon_file, icon_png, shortcut_name);
        Ok(false)
    }
}

/// Removes the HKCU AUMID entry if it still points to `own_icon_file`.
pub fn unregister_windows_aumid(identifier: &str, own_icon_file: &Path) -> io::Result<()> {
    #[cfg(windows)]
    {
        unregister_aumid(&win::HkcuRegistry, identifier, own_icon_file)
    }
    #[cfg(not(windows))]
    {
        let _ = (identifier, own_icon_file);
        Ok(())
    }
}

#[cfg(windows)]
mod win {
    use super::*;
    use windows::Win32::Foundation::{ERROR_FILE_NOT_FOUND, PROPERTYKEY, RPC_E_CHANGED_MODE};
    use windows::Win32::Foundation::{S_FALSE, S_OK};
    use windows::Win32::System::Com::{
        CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE, CoCreateInstance,
        CoInitializeEx, CoUninitialize, IPersistFile, STGM_READ, STGM_READWRITE,
    };
    use windows::Win32::System::Registry::{
        HKEY, HKEY_CURRENT_USER, KEY_READ, KEY_WRITE, REG_SZ, RegCloseKey, RegCreateKeyExW,
        RegDeleteTreeW, RegOpenKeyExW, RegQueryValueExW, RegSetValueExW,
    };
    use windows::Win32::UI::Shell::PropertiesSystem::IPropertyStore;
    use windows::Win32::UI::Shell::{IShellLinkW, ShellLink};
    use windows::core::{BSTR, GUID, HSTRING, Interface};

    /// `System.AppUserModel.ID` (`{9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3}`, pid 5).
    pub(super) const PKEY_APP_USER_MODEL_ID: PROPERTYKEY = PROPERTYKEY {
        fmtid: GUID::from_u128(0x9f4c2855_9f79_4b39_a8d0_e1d42de1d5f3),
        pid: 5,
    };

    pub(super) struct HkcuRegistry;

    impl RegistryStore for HkcuRegistry {
        fn get(&self, key: &str, name: &str) -> Option<String> {
            let subkey = HSTRING::from(key);
            let value_name = HSTRING::from(name);
            let mut hkey = HKEY::default();
            // SAFETY: opens HKCU subkey read-only and closes it before returning.
            unsafe {
                if RegOpenKeyExW(HKEY_CURRENT_USER, &subkey, Some(0), KEY_READ, &mut hkey).is_err()
                {
                    return None;
                }
                let mut byte_len: u32 = 0;
                let probe =
                    RegQueryValueExW(hkey, &value_name, None, None, None, Some(&mut byte_len));
                if probe.is_err() || byte_len == 0 {
                    let _ = RegCloseKey(hkey);
                    return None;
                }
                let mut buf = vec![0u16; (byte_len as usize).div_ceil(2)];
                let status = RegQueryValueExW(
                    hkey,
                    &value_name,
                    None,
                    None,
                    Some(buf.as_mut_ptr().cast()),
                    Some(&mut byte_len),
                );
                let _ = RegCloseKey(hkey);
                if status.is_err() {
                    return None;
                }
                let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
                Some(String::from_utf16_lossy(&buf[..len]))
            }
        }

        fn set(&self, key: &str, name: &str, value: &str) -> io::Result<()> {
            let subkey = HSTRING::from(key);
            let value_name = HSTRING::from(name);
            let mut utf16: Vec<u16> = value.encode_utf16().chain(std::iter::once(0)).collect();
            let mut hkey = HKEY::default();
            // SAFETY: creates/opens HKCU subkey and writes a NUL-terminated REG_SZ value.
            unsafe {
                let status = RegCreateKeyExW(
                    HKEY_CURRENT_USER,
                    &subkey,
                    Some(0),
                    None,
                    Default::default(),
                    KEY_WRITE,
                    None,
                    &mut hkey,
                    None,
                );
                if status.is_err() {
                    return Err(io::Error::other(format!(
                        "RegCreateKeyExW failed: {status:?}"
                    )));
                }
                // SAFETY: slice length matches utf16 byte representation.
                let bytes =
                    std::slice::from_raw_parts(utf16.as_mut_ptr().cast::<u8>(), utf16.len() * 2);
                let write = RegSetValueExW(hkey, &value_name, Some(0), REG_SZ, Some(bytes));
                let _ = RegCloseKey(hkey);
                if write.is_err() {
                    return Err(io::Error::other(format!(
                        "RegSetValueExW failed: {write:?}"
                    )));
                }
            }
            Ok(())
        }

        fn remove_key(&self, key: &str) -> io::Result<()> {
            let subkey = HSTRING::from(key);
            // SAFETY: deletes the specified HKCU subkey tree.
            let status = unsafe { RegDeleteTreeW(HKEY_CURRENT_USER, &subkey) };
            if status.is_ok() || status == ERROR_FILE_NOT_FOUND {
                Ok(())
            } else {
                Err(io::Error::other(format!(
                    "RegDeleteTreeW failed: {status:?}"
                )))
            }
        }
    }

    struct ComGuard {
        initialized: bool,
    }

    impl ComGuard {
        fn start() -> io::Result<Self> {
            // SAFETY: initializes COM on the current thread; Drop uninitializes only if we started it.
            let hr =
                unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE) };
            if hr == S_OK || hr == S_FALSE {
                Ok(Self { initialized: true })
            } else if hr == RPC_E_CHANGED_MODE {
                Ok(Self { initialized: false })
            } else {
                Err(io::Error::other(format!("COM init failed: {hr:?}")))
            }
        }
    }

    impl Drop for ComGuard {
        fn drop(&mut self) {
            if self.initialized {
                // SAFETY: balances a successful CoInitializeEx on this thread.
                unsafe { CoUninitialize() };
            }
        }
    }

    fn com_error(what: &str, error: windows::core::Error) -> io::Error {
        io::Error::other(format!("{what}: {error}"))
    }

    pub(super) fn read_target_and_aumid(shortcut: &Path) -> io::Result<(PathBuf, Option<String>)> {
        let _com = ComGuard::start()?;
        let path = HSTRING::from(shortcut.as_os_str());
        // SAFETY: COM is initialized and HSTRINGs outlive the shell interface calls.
        unsafe {
            let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)
                .map_err(|error| com_error("create ShellLink", error))?;
            let persist: IPersistFile = link
                .cast()
                .map_err(|error| com_error("cast IPersistFile", error))?;
            persist
                .Load(&path, STGM_READ)
                .map_err(|error| com_error("load shortcut", error))?;

            let mut target_buf = [0u16; 4096];
            link.GetPath(&mut target_buf, std::ptr::null_mut(), 0)
                .map_err(|error| com_error("read shortcut target", error))?;
            let len = target_buf
                .iter()
                .position(|&ch| ch == 0)
                .unwrap_or(target_buf.len());
            let target = PathBuf::from(String::from_utf16_lossy(&target_buf[..len]));

            let store: IPropertyStore = link
                .cast()
                .map_err(|error| com_error("cast IPropertyStore", error))?;
            let aumid = match store.GetValue(&PKEY_APP_USER_MODEL_ID) {
                Ok(value) => BSTR::try_from(&value).ok().map(|bstr| bstr.to_string()),
                Err(_) => None,
            };
            Ok((target, aumid))
        }
    }

    pub(super) fn repair_broken_shortcut_at(
        shortcut: &Path,
        identifier: &str,
        exe: &Path,
    ) -> io::Result<bool> {
        if !shortcut.is_file() {
            return Ok(false);
        }
        let (target, aumid) = read_target_and_aumid(shortcut)?;
        if !aumid
            .as_deref()
            .is_some_and(|id| id.eq_ignore_ascii_case(identifier))
        {
            return Ok(false);
        }
        if !target.as_os_str().is_empty() && target.exists() {
            return Ok(false);
        }

        let _com = ComGuard::start()?;
        let shortcut_hstring = HSTRING::from(shortcut.as_os_str());
        let clean_exe = clean_windows_path(exe);
        let exe_hstring = HSTRING::from(&clean_exe);
        let work_dir = exe.parent().map(clean_windows_path).map(HSTRING::from);
        // SAFETY: COM is initialized and HSTRINGs remain valid until Save completes.
        unsafe {
            let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)
                .map_err(|error| com_error("create ShellLink", error))?;
            let persist: IPersistFile = link
                .cast()
                .map_err(|error| com_error("cast IPersistFile", error))?;
            persist
                .Load(&shortcut_hstring, STGM_READWRITE)
                .map_err(|error| com_error("load shortcut for repair", error))?;
            link.SetPath(&exe_hstring)
                .map_err(|error| com_error("set shortcut target", error))?;
            if let Some(dir) = &work_dir {
                link.SetWorkingDirectory(dir)
                    .map_err(|error| com_error("set shortcut working dir", error))?;
            }
            link.SetIconLocation(&exe_hstring, 0)
                .map_err(|error| com_error("set shortcut icon", error))?;
            persist
                .Save(&shortcut_hstring, true)
                .map_err(|error| com_error("save repaired shortcut", error))?;
        }
        Ok(true)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;
    use std::collections::HashMap;

    #[derive(Default)]
    struct FakeRegistry {
        values: RefCell<HashMap<(String, String), String>>,
    }

    impl FakeRegistry {
        fn has_key(&self, key: &str) -> bool {
            self.values.borrow().keys().any(|(k, _)| k == key)
        }
    }

    impl RegistryStore for FakeRegistry {
        fn get(&self, key: &str, name: &str) -> Option<String> {
            self.values
                .borrow()
                .get(&(key.to_owned(), name.to_owned()))
                .cloned()
        }

        fn set(&self, key: &str, name: &str, value: &str) -> io::Result<()> {
            self.values
                .borrow_mut()
                .insert((key.to_owned(), name.to_owned()), value.to_owned());
            Ok(())
        }

        fn remove_key(&self, key: &str) -> io::Result<()> {
            self.values.borrow_mut().retain(|(k, _), _| k != key);
            Ok(())
        }
    }

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "fuzen-ui-aumid-test-{}-{}",
            std::process::id(),
            name
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        // Resolve Windows 8.3 short names (e.g. `RUNNER~1` on CI) so paths match shell link readback.
        fs::canonicalize(&dir)
            .map(|resolved| PathBuf::from(clean_windows_path(&resolved)))
            .unwrap_or(dir)
    }

    #[test]
    fn skips_cargo_target_builds_and_allows_installed_copies() {
        assert!(!should_register_aumid(Path::new(
            r"D:\Dev\app\target\debug\App.exe"
        )));
        assert!(!should_register_aumid(Path::new(
            r"D:\Dev\app\target\release\App.exe"
        )));
        assert!(should_register_aumid(Path::new(
            r"D:\Apps\Fuzen\App\App.exe"
        )));
    }

    #[cfg(windows)]
    #[test]
    fn strips_verbatim_windows_prefixes() {
        assert_eq!(
            clean_windows_path(Path::new(r"\\?\D:\Apps\App\icon.png")),
            r"D:\Apps\App\icon.png"
        );
        assert_eq!(
            clean_windows_path(Path::new(r"\\?\UNC\server\share\icon.png")),
            r"\\server\share\icon.png"
        );
    }

    #[test]
    fn registers_and_unregisters_safely_by_icon_owner() {
        let dir = temp_dir("reg");
        let installed_icon = dir.join("installed").join("notification-icon.png");
        let portable_icon = dir.join("portable").join("notification-icon.png");
        let registry = FakeRegistry::default();
        let id = "io.github.fuzen777.demo";
        let key = aumid_key(id);

        register_aumid(&registry, id, "Demo App", &portable_icon, b"png-v1").unwrap();
        assert_eq!(fs::read(&portable_icon).unwrap(), b"png-v1");
        assert_eq!(
            registry.get(&key, "DisplayName").as_deref(),
            Some("Demo App")
        );

        // Uninstalling a different copy leaves the portable registration intact.
        unregister_aumid(&registry, id, &installed_icon).unwrap();
        assert!(registry.has_key(&key));

        // Matching owner removes the key cleanly.
        unregister_aumid(&registry, id, &portable_icon).unwrap();
        assert!(!registry.has_key(&key));

        let _ = fs::remove_dir_all(&dir);
    }

    #[cfg(windows)]
    #[test]
    fn repairs_broken_shortcut_matching_aumid() {
        use super::win::{
            PKEY_APP_USER_MODEL_ID, read_target_and_aumid, repair_broken_shortcut_at,
        };
        use windows::Win32::Foundation::{S_FALSE, S_OK};
        use windows::Win32::System::Com::StructuredStorage::PROPVARIANT;
        use windows::Win32::System::Com::{
            CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE,
            CoCreateInstance, CoInitializeEx, CoUninitialize, IPersistFile,
        };
        use windows::Win32::UI::Shell::PropertiesSystem::IPropertyStore;
        use windows::Win32::UI::Shell::{IShellLinkW, ShellLink};
        use windows::core::{HSTRING, Interface};

        let dir = temp_dir("shortcut");
        let shortcut = dir.join("Demo.lnk");
        let missing = dir.join("old").join("Demo.exe");
        let current = dir.join("new").join("Demo.exe");
        fs::create_dir_all(current.parent().unwrap()).unwrap();
        fs::write(&current, b"exe").unwrap();
        let id = "io.github.fuzen777.demo";

        // SAFETY: isolated temp-directory COM shortcut creation for unit test verification.
        unsafe {
            let hr = CoInitializeEx(None, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE);
            let uninit = hr == S_OK || hr == S_FALSE;
            let link: IShellLinkW =
                CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER).unwrap();
            link.SetPath(&HSTRING::from(clean_windows_path(&missing)))
                .unwrap();
            let store: IPropertyStore = link.cast().unwrap();
            let prop = PROPVARIANT::from(id);
            store.SetValue(&PKEY_APP_USER_MODEL_ID, &prop).unwrap();
            store.Commit().unwrap();
            let persist: IPersistFile = link.cast().unwrap();
            persist
                .Save(&HSTRING::from(clean_windows_path(&shortcut)), true)
                .unwrap();
            if uninit {
                CoUninitialize();
            }
        }

        assert!(repair_broken_shortcut_at(&shortcut, id, &current).unwrap());
        let (target, aumid) = read_target_and_aumid(&shortcut).unwrap();
        assert_eq!(aumid.as_deref(), Some(id));
        assert_eq!(
            target.to_string_lossy().to_ascii_lowercase(),
            clean_windows_path(&current).to_ascii_lowercase()
        );

        let _ = fs::remove_dir_all(&dir);
    }
}
