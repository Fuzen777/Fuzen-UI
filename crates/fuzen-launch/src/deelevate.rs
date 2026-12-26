//! Automatic de-elevation on launch for Windows desktop apps (`APPS-021`).
//!
//! When an app is accidentally launched elevated (for example from an elevated launcher or file
//! manager), it relaunches itself using the non-elevated Explorer shell token so drag-and-drop,
//! single-instance handoffs, and child processes run at Medium IL.

use std::path::Path;

/// Default CLI flag injected on relaunch to prevent infinite de-elevation loops.
pub const NO_DEELEVATE_FLAG: &str = "--no-deelevate";

/// Default environment variable that disables automatic de-elevation when truthy.
pub const NO_DEELEVATE_ENV: &str = "FUZEN_NO_DEELEVATE";

/// Default CLI opt-out flags (entries ending with `=` match as prefixes).
pub const DEFAULT_OPT_OUT_FLAGS: &[&str] = &[
    NO_DEELEVATE_FLAG,
    "--fuzen-wait-pid=",
    "--fuzen-updated=",
    "--move-data",
];

/// Configuration controlling when de-elevation is skipped and which flag prevents relaunch loops.
#[derive(Debug, Clone)]
pub struct DeelevateOptions {
    pub opt_out_flags: Vec<String>,
    pub opt_out_env_vars: Vec<String>,
    pub skip_on_webview_debug: bool,
    pub relaunch_flag: String,
}

impl Default for DeelevateOptions {
    fn default() -> Self {
        Self {
            opt_out_flags: DEFAULT_OPT_OUT_FLAGS
                .iter()
                .map(|flag| (*flag).to_owned())
                .collect(),
            opt_out_env_vars: vec![NO_DEELEVATE_ENV.to_owned()],
            skip_on_webview_debug: true,
            relaunch_flag: NO_DEELEVATE_FLAG.to_owned(),
        }
    }
}

impl DeelevateOptions {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn with_opt_out_flag(mut self, flag: impl Into<String>) -> Self {
        self.opt_out_flags.push(flag.into());
        self
    }

    pub fn with_opt_out_flags<I, S>(mut self, flags: I) -> Self
    where
        I: IntoIterator<Item = S>,
        S: Into<String>,
    {
        self.opt_out_flags.extend(flags.into_iter().map(Into::into));
        self
    }

    pub fn with_opt_out_env(mut self, env_var: impl Into<String>) -> Self {
        self.opt_out_env_vars.push(env_var.into());
        self
    }

    pub fn skip_on_webview_debug(mut self, skip: bool) -> Self {
        self.skip_on_webview_debug = skip;
        self
    }
}

/// Result of attempting launch-time de-elevation.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DeelevateOutcome {
    /// Process was already non-elevated (or skipped by opt-out configuration / non-Windows OS).
    NotElevated,
    /// Successfully spawned a non-elevated child process; the caller should exit immediately.
    Relaunched,
    /// Process is elevated, but de-elevation could not proceed; caller should continue running.
    Fallback(String),
}

/// Quotes a single Windows command-line argument following `CommandLineToArgvW` rules.
pub fn quote_windows_arg(argument: &str) -> String {
    if !argument.is_empty()
        && !argument
            .chars()
            .any(|ch| matches!(ch, ' ' | '\t' | '\n' | '\x0B' | '"'))
    {
        return argument.to_owned();
    }
    let mut quoted = String::from('"');
    let mut backslashes = 0usize;
    for ch in argument.chars() {
        if ch == '\\' {
            backslashes += 1;
        } else if ch == '"' {
            for _ in 0..(backslashes * 2 + 1) {
                quoted.push('\\');
            }
            quoted.push('"');
            backslashes = 0;
        } else {
            for _ in 0..backslashes {
                quoted.push('\\');
            }
            backslashes = 0;
            quoted.push(ch);
        }
    }
    for _ in 0..(backslashes * 2) {
        quoted.push('\\');
    }
    quoted.push('"');
    quoted
}

/// Builds the full Windows command line for the de-elevated relaunch, injecting `relaunch_flag` once.
pub fn build_deelevate_command_line(
    executable_path: &Path,
    raw_args: &[String],
    relaunch_flag: &str,
) -> String {
    let mut parts = Vec::with_capacity(raw_args.len() + 2);
    parts.push(quote_windows_arg(&executable_path.to_string_lossy()));
    if !relaunch_flag.is_empty() {
        parts.push(relaunch_flag.to_owned());
    }
    for arg in raw_args {
        if arg != relaunch_flag {
            parts.push(quote_windows_arg(arg));
        }
    }
    parts.join(" ")
}

/// Checks whether `arg` matches any opt-out pattern (exact match, or prefix match when ending in `=`).
pub fn matches_opt_out_flag(arg: &str, opt_out_flags: &[String]) -> bool {
    opt_out_flags.iter().any(|pattern| {
        if pattern.ends_with('=') {
            arg.starts_with(pattern.as_str())
        } else {
            arg == pattern.as_str()
        }
    })
}

fn is_truthy_env(value: &str) -> bool {
    let trimmed = value.trim();
    !trimmed.is_empty() && trimmed != "0" && !trimmed.eq_ignore_ascii_case("false")
}

/// Pure predicate deciding whether launch-time de-elevation should run.
pub fn should_attempt_deelevate(
    args: &[String],
    options: &DeelevateOptions,
    env_lookup: impl Fn(&str) -> Option<String>,
) -> bool {
    if options
        .opt_out_env_vars
        .iter()
        .any(|key| env_lookup(key).is_some_and(|val| is_truthy_env(&val)))
    {
        return false;
    }
    if options.skip_on_webview_debug
        && env_lookup("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS")
            .is_some_and(|val| val.contains("--remote-debugging-port"))
    {
        return false;
    }
    !args
        .iter()
        .any(|arg| matches_opt_out_flag(arg, &options.opt_out_flags))
}

/// Attempts to relaunch `executable_path` using the non-elevated Explorer shell token.
pub fn try_deelevate_on_launch(
    executable_path: &Path,
    raw_args: &[String],
    working_directory: &Path,
    options: &DeelevateOptions,
) -> DeelevateOutcome {
    if !should_attempt_deelevate(raw_args, options, |key| std::env::var(key).ok()) {
        return DeelevateOutcome::NotElevated;
    }

    #[cfg(windows)]
    {
        windows_deelevate(executable_path, raw_args, working_directory, options)
    }
    #[cfg(not(windows))]
    {
        let _ = (executable_path, working_directory);
        DeelevateOutcome::NotElevated
    }
}

/// Convenience helper checking the current process executable, args, and working directory.
pub fn try_deelevate_current_process(options: &DeelevateOptions) -> DeelevateOutcome {
    let Ok(executable_path) = std::env::current_exe() else {
        return DeelevateOutcome::NotElevated;
    };
    let raw_args: Vec<String> = std::env::args().skip(1).collect();
    let working_directory = std::env::current_dir()
        .ok()
        .or_else(|| executable_path.parent().map(Path::to_path_buf))
        .unwrap_or_else(|| std::path::PathBuf::from("."));
    try_deelevate_on_launch(&executable_path, &raw_args, &working_directory, options)
}

#[cfg(windows)]
fn windows_deelevate(
    executable_path: &Path,
    raw_args: &[String],
    working_directory: &Path,
    options: &DeelevateOptions,
) -> DeelevateOutcome {
    use windows::Win32::Foundation::{HANDLE, LUID};
    use windows::Win32::Security::{
        AdjustTokenPrivileges, DuplicateTokenEx, GetTokenInformation, LookupPrivilegeValueW,
        SE_PRIVILEGE_ENABLED, SecurityImpersonation, TOKEN_ADJUST_DEFAULT, TOKEN_ADJUST_PRIVILEGES,
        TOKEN_ADJUST_SESSIONID, TOKEN_ASSIGN_PRIMARY, TOKEN_DUPLICATE, TOKEN_ELEVATION,
        TOKEN_PRIVILEGES, TOKEN_QUERY, TokenElevation, TokenPrimary,
    };
    use windows::Win32::System::Threading::{
        CreateProcessWithTokenW, GetCurrentProcess, OpenProcess, OpenProcessToken,
        PROCESS_CREATION_FLAGS, PROCESS_INFORMATION, PROCESS_QUERY_LIMITED_INFORMATION,
        STARTUPINFOW,
    };
    use windows::Win32::UI::WindowsAndMessaging::{GetShellWindow, GetWindowThreadProcessId};
    use windows::core::{PCWSTR, PWSTR};

    use crate::win32::{OwnedHandle, wide_text};

    fn is_token_elevated(token: HANDLE) -> Option<bool> {
        let mut elevation = TOKEN_ELEVATION::default();
        let mut return_length = 0u32;
        // SAFETY: `elevation` is a valid mutable `TOKEN_ELEVATION` buffer with matching size.
        let ok = unsafe {
            GetTokenInformation(
                token,
                TokenElevation,
                Some((&mut elevation as *mut TOKEN_ELEVATION).cast()),
                std::mem::size_of::<TOKEN_ELEVATION>() as u32,
                &mut return_length,
            )
            .is_ok()
        };
        ok.then_some(elevation.TokenIsElevated != 0)
    }

    fn enable_privilege(token: HANDLE, name: &str) {
        let wide_name = wide_text(name);
        let mut luid = LUID::default();
        // SAFETY: `wide_name` is NUL-terminated and `luid` is valid writable memory.
        let found =
            unsafe { LookupPrivilegeValueW(PCWSTR::null(), PCWSTR(wide_name.as_ptr()), &mut luid) };
        if found.is_err() {
            return;
        }
        let mut privileges = TOKEN_PRIVILEGES {
            PrivilegeCount: 1,
            ..Default::default()
        };
        privileges.Privileges[0].Luid = luid;
        privileges.Privileges[0].Attributes = SE_PRIVILEGE_ENABLED;
        // SAFETY: `token` is open with `TOKEN_ADJUST_PRIVILEGES` and `privileges` has 1 entry.
        unsafe {
            let _ = AdjustTokenPrivileges(token, false, Some(&privileges), 0, None, None);
        }
    }

    let mut raw_self_token = HANDLE::default();
    // SAFETY: Current process pseudo-handle does not need closing; returned token is wrapped in `OwnedHandle`.
    let opened_self = unsafe {
        OpenProcessToken(
            GetCurrentProcess(),
            TOKEN_QUERY | TOKEN_ADJUST_PRIVILEGES,
            &mut raw_self_token,
        )
    };
    if opened_self.is_err() {
        return DeelevateOutcome::NotElevated;
    }
    let Some(self_token) = OwnedHandle::new(raw_self_token) else {
        return DeelevateOutcome::NotElevated;
    };
    if !is_token_elevated(self_token.0).unwrap_or(false) {
        return DeelevateOutcome::NotElevated;
    }

    enable_privilege(self_token.0, "SeIncreaseQuotaPrivilege");
    enable_privilege(self_token.0, "SeImpersonatePrivilege");

    // SAFETY: `GetShellWindow` returns the desktop shell window or a null HWND.
    let shell_hwnd = unsafe { GetShellWindow() };
    if shell_hwnd.0.is_null() {
        return DeelevateOutcome::Fallback(
            "de-elevation skipped: Explorer shell window unavailable".to_owned(),
        );
    }

    let mut shell_pid = 0u32;
    // SAFETY: `shell_hwnd` is non-null and `shell_pid` is writable.
    unsafe {
        GetWindowThreadProcessId(shell_hwnd, Some(&mut shell_pid));
    }
    if shell_pid == 0 {
        return DeelevateOutcome::Fallback(
            "de-elevation skipped: Explorer shell PID unavailable".to_owned(),
        );
    }

    // SAFETY: Process handle is wrapped in `OwnedHandle`.
    let shell_process = match unsafe {
        OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, shell_pid)
    } {
        Ok(handle) => match OwnedHandle::new(handle) {
            Some(owned) => owned,
            None => {
                return DeelevateOutcome::Fallback(
                    "de-elevation skipped: Explorer process handle unavailable".to_owned(),
                );
            }
        },
        Err(error) => {
            return DeelevateOutcome::Fallback(format!("de-elevation OpenProcess failed: {error}"));
        }
    };

    let mut raw_shell_token = HANDLE::default();
    // SAFETY: Shell token handle is wrapped in `OwnedHandle`.
    if let Err(error) = unsafe {
        OpenProcessToken(
            shell_process.0,
            TOKEN_DUPLICATE | TOKEN_QUERY,
            &mut raw_shell_token,
        )
    } {
        return DeelevateOutcome::Fallback(format!(
            "de-elevation OpenProcessToken(shell) failed: {error}"
        ));
    }
    let Some(shell_token) = OwnedHandle::new(raw_shell_token) else {
        return DeelevateOutcome::Fallback(
            "de-elevation skipped: Explorer token handle unavailable".to_owned(),
        );
    };
    if is_token_elevated(shell_token.0).unwrap_or(true) {
        return DeelevateOutcome::Fallback(
            "de-elevation skipped: Explorer shell process is elevated".to_owned(),
        );
    }

    let mut raw_primary_token = HANDLE::default();
    let desired_access = TOKEN_ASSIGN_PRIMARY
        | TOKEN_DUPLICATE
        | TOKEN_QUERY
        | TOKEN_ADJUST_DEFAULT
        | TOKEN_ADJUST_SESSIONID;
    // SAFETY: Duplicates the verified non-elevated Explorer token into a primary token wrapped in `OwnedHandle`.
    if let Err(error) = unsafe {
        DuplicateTokenEx(
            shell_token.0,
            desired_access,
            None,
            SecurityImpersonation,
            TokenPrimary,
            &mut raw_primary_token,
        )
    } {
        return DeelevateOutcome::Fallback(format!(
            "de-elevation DuplicateTokenEx failed: {error}"
        ));
    }
    let Some(primary_token) = OwnedHandle::new(raw_primary_token) else {
        return DeelevateOutcome::Fallback(
            "de-elevation skipped: duplicated primary token unavailable".to_owned(),
        );
    };

    let wide_exe = wide_text(&executable_path.to_string_lossy());
    let mut wide_cmd = wide_text(&build_deelevate_command_line(
        executable_path,
        raw_args,
        &options.relaunch_flag,
    ));
    let wide_cwd = wide_text(&working_directory.to_string_lossy());
    let startup_info = STARTUPINFOW {
        cb: std::mem::size_of::<STARTUPINFOW>() as u32,
        ..Default::default()
    };
    let mut process_info = PROCESS_INFORMATION::default();

    // SAFETY: All UTF-16 buffers are NUL-terminated and live across the call; `wide_cmd` is mutable
    // as required by `CreateProcessWithTokenW`. Returned handles are immediately wrapped and closed.
    let created = unsafe {
        CreateProcessWithTokenW(
            primary_token.0,
            Default::default(),
            PCWSTR(wide_exe.as_ptr()),
            Some(PWSTR(wide_cmd.as_mut_ptr())),
            PROCESS_CREATION_FLAGS(0),
            None,
            PCWSTR(wide_cwd.as_ptr()),
            &startup_info,
            &mut process_info,
        )
    };
    match created {
        Ok(()) => {
            let _ = OwnedHandle::new(process_info.hProcess);
            let _ = OwnedHandle::new(process_info.hThread);
            DeelevateOutcome::Relaunched
        }
        Err(error) => DeelevateOutcome::Fallback(format!(
            "de-elevation CreateProcessWithTokenW failed: {error}"
        )),
    }
}

#[cfg(test)]
mod tests {
    use std::path::Path;

    use super::*;

    #[test]
    fn quotes_windows_arguments_per_argv_rules() {
        assert_eq!(quote_windows_arg("simple"), "simple");
        assert_eq!(quote_windows_arg(""), "\"\"");
        assert_eq!(quote_windows_arg("two words"), "\"two words\"");
        assert_eq!(quote_windows_arg(r#"a"b"#), r#""a\"b""#);
        assert_eq!(quote_windows_arg(r"C:\My Folder\"), r#""C:\My Folder\\""#);
        assert_eq!(quote_windows_arg(r#"C:\a\"b"#), r#""C:\a\\\"b""#);
    }

    #[test]
    fn builds_command_line_with_single_relaunch_flag() {
        let exe = Path::new(r"D:\Apps\My App\MyApp.exe");
        let args = vec![
            "--no-deelevate".to_owned(),
            r"C:\Docs\My Note.md".to_owned(),
            "--flag".to_owned(),
        ];
        let cmd = build_deelevate_command_line(exe, &args, NO_DEELEVATE_FLAG);
        assert_eq!(
            cmd,
            r#""D:\Apps\My App\MyApp.exe" --no-deelevate "C:\Docs\My Note.md" --flag"#
        );
    }

    #[test]
    fn evaluates_opt_out_flags_prefixes_and_env_vars() {
        let options = DeelevateOptions::new()
            .with_opt_out_flag("--patch-elevated")
            .with_opt_out_flag("--quit-for-publish=")
            .with_opt_out_env("MYAPP_NO_DEELEVATE");

        let no_env = |_: &str| None;
        assert!(should_attempt_deelevate(
            &["--open".to_owned()],
            &options,
            no_env
        ));
        assert!(!should_attempt_deelevate(
            &["--no-deelevate".to_owned()],
            &options,
            no_env
        ));
        assert!(!should_attempt_deelevate(
            &["--fuzen-wait-pid=1234".to_owned()],
            &options,
            no_env
        ));
        assert!(!should_attempt_deelevate(
            &["--fuzen-updated=background".to_owned()],
            &options,
            no_env
        ));
        assert!(!should_attempt_deelevate(
            &["--move-data".to_owned(), "local".to_owned()],
            &options,
            no_env
        ));
        assert!(!should_attempt_deelevate(
            &["--patch-elevated".to_owned()],
            &options,
            no_env
        ));
        assert!(!should_attempt_deelevate(
            &["--quit-for-publish=123".to_owned()],
            &options,
            no_env
        ));

        assert!(!should_attempt_deelevate(&[], &options, |key| {
            (key == "MYAPP_NO_DEELEVATE").then(|| "1".to_owned())
        }));
        assert!(should_attempt_deelevate(&[], &options, |key| {
            (key == "MYAPP_NO_DEELEVATE").then(|| "0".to_owned())
        }));
        assert!(should_attempt_deelevate(&[], &options, |key| {
            (key == "MYAPP_NO_DEELEVATE").then(|| "false".to_owned())
        }));
        assert!(!should_attempt_deelevate(&[], &options, |key| {
            (key == "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS")
                .then(|| "--remote-debugging-port=9222".to_owned())
        }));
    }
}
