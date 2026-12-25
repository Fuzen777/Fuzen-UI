//! Transparent, non-activating desktop notification overlay window with zero-daemon
//! cross-app stacking (`FUZEN_TOAST_OVERLAY:<app-id>:<corner>` + `Local\FuzenToastOverlayLayout`).

use std::sync::{Mutex, PoisonError};
use std::time::Instant;

use serde::{Deserialize, Serialize};
use tauri::{
    AppHandle, Emitter, Manager, Runtime, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
};

use crate::layout::Corner;
use crate::stack::{AppIdentity, NotificationInput, NotificationTarget, OverlayToast, ToastStack};

/// Tauri window label for the plugin's overlay WebView.
pub const OVERLAY_LABEL: &str = "fuzen-toast-overlay";

/// Emitted to the overlay WebView whenever the active toast stack changes.
pub const CHANGED_EVENT: &str = "fuzen-notifications://changed";

/// Emitted to the main WebView when a user clicks a desktop toast card.
pub const OPENED_EVENT: &str = "fuzen-notifications://opened";

/// Emitted to the main WebView when fullscreen/DND suppresses an alert (for Missed History).
pub const MISSED_EVENT: &str = "fuzen-notifications://missed";

/// Emitted to the overlay WebView whenever configuration changes.
pub const CONFIG_CHANGED_EVENT: &str = "fuzen-notifications://config-changed";

/// Default logical geometry of the overlay window (card width + shadow gutter).
const OVERLAY_WIDTH_LOGICAL: f64 = 384.0;
const DEFAULT_HEIGHT_LOGICAL: f64 = 112.0;
const MIN_HEIGHT_LOGICAL: f64 = 64.0;
const MAX_HEIGHT_LOGICAL: f64 = 640.0;
const EDGE_MARGIN_LOGICAL: f64 = 12.0;
const STACK_GAP_LOGICAL: f64 = 8.0;

#[cfg(windows)]
const OVERLAY_TITLE_PREFIX: &str = "FUZEN_TOAST_OVERLAY:";

/// Runtime configuration synced between host app and overlay WebView.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OverlayConfig {
    #[serde(default)]
    pub corner: Corner,
    #[serde(default = "default_true")]
    pub show_countdown: bool,
    #[serde(default)]
    pub sound: bool,
    #[serde(default = "default_overlay_url")]
    pub overlay_url: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub app: Option<AppIdentity>,
}

fn default_true() -> bool {
    true
}

fn default_overlay_url() -> String {
    "index.html?window=fuzen-toasts".to_owned()
}

impl Default for OverlayConfig {
    fn default() -> Self {
        Self {
            corner: Corner::Br,
            show_countdown: true,
            sound: false,
            overlay_url: default_overlay_url(),
            app: None,
        }
    }
}

/// Authoritative overlay display decision derived from stack state and measured height.
#[derive(Debug, Clone, Copy, PartialEq)]
enum OverlayDisplay {
    Hide,
    Show { height_logical: f64 },
}

struct OverlayInner {
    stack: ToastStack,
    config: OverlayConfig,
    height_logical: f64,
}

impl OverlayInner {
    fn new(config: OverlayConfig) -> Self {
        Self {
            stack: ToastStack::default(),
            config,
            height_logical: DEFAULT_HEIGHT_LOGICAL,
        }
    }

    fn display(&self) -> OverlayDisplay {
        if self.stack.is_empty() {
            OverlayDisplay::Hide
        } else {
            OverlayDisplay::Show {
                height_logical: self.height_logical,
            }
        }
    }

    fn push(
        &mut self,
        now: Instant,
        mut input: NotificationInput,
    ) -> (Vec<OverlayToast>, OverlayDisplay) {
        if input.app.is_none() {
            input.app = self.config.app.clone();
        }
        let toasts = self.stack.push(now, input);
        (toasts, self.display())
    }

    fn dismiss(&mut self, id: u64) -> (Vec<OverlayToast>, OverlayDisplay) {
        let toasts = self.stack.dismiss(id);
        if self.stack.is_empty() {
            self.height_logical = DEFAULT_HEIGHT_LOGICAL;
        }
        (toasts, self.display())
    }

    fn resize(&mut self, height: f64) -> OverlayDisplay {
        let clamped = if height.is_finite() {
            height.clamp(0.0, MAX_HEIGHT_LOGICAL)
        } else {
            DEFAULT_HEIGHT_LOGICAL
        };
        if self.stack.is_empty() {
            self.height_logical = DEFAULT_HEIGHT_LOGICAL;
            return OverlayDisplay::Hide;
        }
        if clamped <= 1.0 {
            return OverlayDisplay::Hide;
        }
        self.height_logical = clamped.max(MIN_HEIGHT_LOGICAL);
        OverlayDisplay::Show {
            height_logical: self.height_logical,
        }
    }

    fn clear(&mut self) {
        self.stack.clear();
        self.height_logical = DEFAULT_HEIGHT_LOGICAL;
    }

    fn window_title(&self) -> String {
        let app_id = self
            .config
            .app
            .as_ref()
            .map(|app| app.id.as_str())
            .unwrap_or("app");
        format!(
            "FUZEN_TOAST_OVERLAY:{app_id}:{}",
            self.config.corner.as_str()
        )
    }
}

/// Managed plugin state for the toast stack, config, and overlay window sizing.
pub struct NotificationsState {
    inner: Mutex<OverlayInner>,
}

impl NotificationsState {
    pub fn new(config: OverlayConfig) -> Self {
        Self {
            inner: Mutex::new(OverlayInner::new(config)),
        }
    }

    pub fn snapshot(&self) -> Vec<OverlayToast> {
        self.inner
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .stack
            .snapshot()
    }

    pub fn config(&self) -> OverlayConfig {
        self.inner
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .config
            .clone()
    }
}

/// Returns whether Windows allows showing non-intrusive notifications right now
/// (suppressing over fullscreen D3D games/videos, presentation mode, busy mode, or quiet hours).
pub fn allows_custom_notifications() -> bool {
    #[cfg(windows)]
    {
        use windows::Win32::UI::Shell::{
            QUNS_ACCEPTS_NOTIFICATIONS, QUNS_APP, SHQueryUserNotificationState,
        };
        // SAFETY: standard read-only Win32 query returning a USER_NOTIFICATION_STATE value.
        match unsafe { SHQueryUserNotificationState() } {
            Ok(state) => state == QUNS_ACCEPTS_NOTIFICATIONS || state == QUNS_APP,
            Err(_) => true,
        }
    }
    #[cfg(not(windows))]
    {
        true
    }
}

/// Pushes a desktop notification into the coordinated overlay stack.
/// Returns `false` if suppressed by fullscreen/quiet mode (emitting `fuzen-notifications://missed`).
pub fn push<R: Runtime>(app: &AppHandle<R>, input: NotificationInput) -> bool {
    let Some(state) = app.try_state::<NotificationsState>() else {
        return false;
    };
    if !allows_custom_notifications() {
        let mut missed = input;
        if missed.app.is_none() {
            missed.app = state.config().app;
        }
        let _ = app.emit(MISSED_EVENT, &missed);
        return false;
    }
    state
        .inner
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .push(Instant::now(), input);
    sync_window(app, true, true);
    true
}

/// Dismisses one toast card without focusing the host app.
pub fn dismiss<R: Runtime>(app: &AppHandle<R>, id: u64) -> Vec<OverlayToast> {
    let Some(state) = app.try_state::<NotificationsState>() else {
        return Vec::new();
    };
    let (toasts, display) = state
        .inner
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .dismiss(id);
    let _ = app.emit_to(OVERLAY_LABEL, CHANGED_EVENT, &toasts);
    if matches!(display, OverlayDisplay::Hide) {
        sync_window(app, false, false);
    }
    toasts
}

/// Dismisses a toast card, emits `fuzen-notifications://opened`, and focuses the host main window if present.
pub fn open<R: Runtime>(app: &AppHandle<R>, id: u64, target: Option<NotificationTarget>) {
    let _ = dismiss(app, id);
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.unminimize();
        let _ = main.show();
        let _ = main.set_focus();
    }
    let _ = app.emit(OPENED_EVENT, &target);
}

/// Updates overlay height from the WebView `ResizeObserver` and repositions cleanly.
pub fn resize<R: Runtime>(app: &AppHandle<R>, height: f64) {
    let Some(state) = app.try_state::<NotificationsState>() else {
        return;
    };
    state
        .inner
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .resize(height);
    sync_window(app, false, false);
}

/// Hides the overlay if the stack is empty.
pub fn hide_if_empty<R: Runtime>(app: &AppHandle<R>) {
    sync_window(app, false, false);
}

/// Updates runtime configuration and broadcasts it to the overlay WebView.
pub fn set_config<R: Runtime>(app: &AppHandle<R>, next: OverlayConfig) {
    let Some(state) = app.try_state::<NotificationsState>() else {
        return;
    };
    {
        let mut guard = state.inner.lock().unwrap_or_else(PoisonError::into_inner);
        guard.config = next.clone();
    }
    let _ = app.emit_to(OVERLAY_LABEL, CONFIG_CHANGED_EVENT, &next);
    sync_window(app, false, false);
}

/// Clears all queued toasts and destroys the overlay window.
pub fn clear_and_destroy<R: Runtime>(app: &AppHandle<R>) {
    if let Some(state) = app.try_state::<NotificationsState>() {
        state
            .inner
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .clear();
    }
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Some(window) = handle.get_webview_window(OVERLAY_LABEL) {
            let _ = window.destroy();
        }
        #[cfg(windows)]
        win::broadcast_layout_changed(None);
    });
}

fn sync_window<R: Runtime>(app: &AppHandle<R>, create_if_needed: bool, emit_snapshot: bool) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        let Some(state) = handle.try_state::<NotificationsState>() else {
            return;
        };
        let (display, corner, title, snapshot, url) = {
            let guard = state.inner.lock().unwrap_or_else(PoisonError::into_inner);
            (
                guard.display(),
                guard.config.corner,
                guard.window_title(),
                emit_snapshot.then(|| guard.stack.snapshot()),
                guard.config.overlay_url.clone(),
            )
        };
        match display {
            OverlayDisplay::Hide => {
                if let Some(window) = handle.get_webview_window(OVERLAY_LABEL) {
                    hide_overlay_window(&window);
                }
            }
            OverlayDisplay::Show { height_logical } => {
                let window = if create_if_needed {
                    ensure_window(&handle, &url, &title, height_logical)
                } else {
                    handle.get_webview_window(OVERLAY_LABEL)
                };
                if let Some(window) = window {
                    let _ = window.set_title(&title);
                    position_and_show(&window, corner, height_logical);
                }
            }
        }
        if let Some(toasts) = snapshot {
            let _ = handle.emit_to(OVERLAY_LABEL, CHANGED_EVENT, &toasts);
        }
    });
}

fn ensure_window<R: Runtime>(
    app: &AppHandle<R>,
    overlay_url: &str,
    title: &str,
    height_logical: f64,
) -> Option<WebviewWindow<R>> {
    if let Some(existing) = app.get_webview_window(OVERLAY_LABEL) {
        return Some(existing);
    }
    let url = WebviewUrl::App(overlay_url.into());
    let window = WebviewWindowBuilder::new(app, OVERLAY_LABEL, url)
        .title(title)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .focused(false)
        .visible(false)
        .inner_size(
            OVERLAY_WIDTH_LOGICAL,
            height_logical.max(MIN_HEIGHT_LOGICAL),
        )
        .build()
        .ok()?;
    #[cfg(windows)]
    win::prepare_overlay_hwnd(&window);
    Some(window)
}

fn hide_overlay_window<R: Runtime>(window: &WebviewWindow<R>) {
    #[cfg(windows)]
    {
        if let Ok(hwnd) = window.hwnd() {
            let hwnd = windows::Win32::Foundation::HWND(hwnd.0 as _);
            win::hide_hwnd(hwnd);
            win::broadcast_layout_changed(Some(hwnd));
        }
    }
    #[cfg(not(windows))]
    {
        let _ = window.hide();
    }
}

fn position_and_show<R: Runtime>(window: &WebviewWindow<R>, corner: Corner, height_logical: f64) {
    #[cfg(windows)]
    {
        if let Ok(hwnd) = window.hwnd() {
            let hwnd = windows::Win32::Foundation::HWND(hwnd.0 as _);
            win::position_and_show_hwnd(hwnd, corner, height_logical);
        }
    }
    #[cfg(not(windows))]
    let _ = (window, corner, height_logical);
}

#[cfg(windows)]
mod win {
    use super::*;
    use std::cell::Cell;
    use std::sync::OnceLock;
    use windows::Win32::Foundation::{
        CloseHandle, HANDLE, HWND, LPARAM, LRESULT, RECT, WAIT_ABANDONED, WAIT_OBJECT_0, WPARAM,
    };
    use windows::Win32::System::Threading::{CreateMutexW, ReleaseMutex, WaitForSingleObject};
    use windows::Win32::UI::HiDpi::GetDpiForWindow;
    use windows::Win32::UI::Shell::{
        DefSubclassProc, GetWindowSubclass, RemoveWindowSubclass, SetWindowSubclass,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GWL_EXSTYLE, GetWindowLongPtrW, GetWindowRect, GetWindowTextW, HWND_TOPMOST,
        IsWindowVisible, PostMessageW, RegisterWindowMessageW, SPI_GETWORKAREA, SW_HIDE,
        SWP_FRAMECHANGED, SWP_HIDEWINDOW, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER,
        SWP_SHOWWINDOW, SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS, SetWindowLongPtrW, SetWindowPos,
        ShowWindow, SystemParametersInfoW, USER_DEFAULT_SCREEN_DPI, WM_NCDESTROY, WS_EX_NOACTIVATE,
        WS_EX_TOOLWINDOW, WS_EX_TOPMOST,
    };
    use windows::core::{BOOL, w};

    use crate::layout::{PixelRect, WorkArea, compute_stacked_rect};

    const SUBCLASS_ID: usize = 0x6675_6e6f;
    const MUTEX_TIMEOUT_MS: u32 = 250;

    fn layout_changed_msg() -> u32 {
        static MSG: OnceLock<u32> = OnceLock::new();
        *MSG.get_or_init(|| {
            // SAFETY: registers a constant global window message name for zero-daemon reflow.
            unsafe { RegisterWindowMessageW(w!("FUZEN_TOAST_LAYOUT_CHANGED")) }
        })
    }

    struct MutexGuard(HANDLE);

    impl MutexGuard {
        fn try_acquire() -> Option<Self> {
            // SAFETY: opens or creates the per-session named layout mutex and waits briefly.
            unsafe {
                let handle =
                    CreateMutexW(None, false, w!("Local\\FuzenToastOverlayLayout")).ok()?;
                let wait = WaitForSingleObject(handle, MUTEX_TIMEOUT_MS);
                if wait == WAIT_OBJECT_0 || wait == WAIT_ABANDONED {
                    Some(Self(handle))
                } else {
                    let _ = CloseHandle(handle);
                    None
                }
            }
        }
    }

    impl Drop for MutexGuard {
        fn drop(&mut self) {
            // SAFETY: balances successful WaitForSingleObject and CreateMutexW ownership.
            unsafe {
                let _ = ReleaseMutex(self.0);
                let _ = CloseHandle(self.0);
            }
        }
    }

    struct SubclassData {
        corner: Cell<Corner>,
        height_logical: Cell<f64>,
    }

    pub(super) fn prepare_overlay_hwnd<R: Runtime>(window: &WebviewWindow<R>) {
        let Ok(raw) = window.hwnd() else {
            return;
        };
        let hwnd = HWND(raw.0 as _);
        // SAFETY: sets extended window styles and installs reflow subclass on our owned overlay HWND.
        unsafe {
            let current = GetWindowLongPtrW(hwnd, GWL_EXSTYLE) as u32;
            let next = current | WS_EX_NOACTIVATE.0 | WS_EX_TOOLWINDOW.0 | WS_EX_TOPMOST.0;
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, next as isize);
            let _ = SetWindowPos(
                hwnd,
                Some(HWND_TOPMOST),
                0,
                0,
                0,
                0,
                SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_FRAMECHANGED,
            );
            let data = Box::into_raw(Box::new(SubclassData {
                corner: Cell::new(Corner::Br),
                height_logical: Cell::new(DEFAULT_HEIGHT_LOGICAL),
            }));
            let _ = SetWindowSubclass(hwnd, Some(overlay_wnd_proc), SUBCLASS_ID, data as usize);
        }
    }

    unsafe extern "system" fn overlay_wnd_proc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
        _subclass_id: usize,
        ref_data: usize,
    ) -> LRESULT {
        let data = ref_data as *mut SubclassData;
        if msg == layout_changed_msg() && !data.is_null() {
            // SAFETY: `data` stays valid until `WM_NCDESTROY` removes this subclass.
            let (corner, height_logical) =
                unsafe { ((*data).corner.get(), (*data).height_logical.get()) };
            // SAFETY: only visible overlays need reflowing.
            if unsafe { IsWindowVisible(hwnd).as_bool() } {
                position_and_show_hwnd(hwnd, corner, height_logical);
            }
            return LRESULT(0);
        }
        if msg == WM_NCDESTROY {
            // SAFETY: cleans up subclass and frees the heap-allocated `SubclassData` once.
            unsafe {
                let _ = RemoveWindowSubclass(hwnd, Some(overlay_wnd_proc), SUBCLASS_ID);
                if !data.is_null() {
                    drop(Box::from_raw(data));
                }
            }
        }
        // SAFETY: forwards unhandled messages to the next window procedure in the chain.
        unsafe { DefSubclassProc(hwnd, msg, wparam, lparam) }
    }

    fn window_title(hwnd: HWND) -> Option<String> {
        let mut buf = [0u16; 256];
        // SAFETY: reads title text into our stack buffer.
        let len = unsafe { GetWindowTextW(hwnd, &mut buf) };
        if len <= 0 {
            return None;
        }
        Some(String::from_utf16_lossy(&buf[..len as usize]))
    }

    fn peer_overlay_rects(self_hwnd: HWND, corner: Corner) -> Vec<PixelRect> {
        struct Search {
            self_hwnd: HWND,
            suffix: String,
            rects: Vec<PixelRect>,
        }

        unsafe extern "system" fn visit(hwnd: HWND, lparam: LPARAM) -> BOOL {
            // SAFETY: `lparam` points to the live `Search` struct on `peer_overlay_rects`'s stack.
            let search = unsafe { &mut *(lparam.0 as *mut Search) };
            if hwnd == search.self_hwnd {
                return BOOL(1);
            }
            // SAFETY: read-only window visibility, title, and bounds inspection.
            unsafe {
                if !IsWindowVisible(hwnd).as_bool() {
                    return BOOL(1);
                }
                let Some(title) = window_title(hwnd) else {
                    return BOOL(1);
                };
                if title.starts_with(OVERLAY_TITLE_PREFIX) && title.ends_with(&search.suffix) {
                    let mut rect = RECT::default();
                    if GetWindowRect(hwnd, &mut rect).is_ok() {
                        search.rects.push(PixelRect {
                            left: rect.left,
                            top: rect.top,
                            right: rect.right,
                            bottom: rect.bottom,
                        });
                    }
                }
            }
            BOOL(1)
        }

        let mut search = Search {
            self_hwnd,
            suffix: format!(":{}", corner.as_str()),
            rects: Vec::new(),
        };
        // SAFETY: synchronous window enumeration; `search` outlives the call.
        unsafe {
            let _ = EnumWindows(Some(visit), LPARAM((&mut search as *mut Search) as isize));
        }
        search.rects
    }

    pub(super) fn broadcast_layout_changed(exclude: Option<HWND>) {
        let msg = layout_changed_msg();
        struct Targets {
            exclude: Option<HWND>,
            hwnds: Vec<HWND>,
        }
        unsafe extern "system" fn collect(hwnd: HWND, lparam: LPARAM) -> BOOL {
            // SAFETY: `lparam` points to `Targets` on caller's stack.
            let targets = unsafe { &mut *(lparam.0 as *mut Targets) };
            if targets.exclude == Some(hwnd) {
                return BOOL(1);
            }
            // SAFETY: read-only visibility and title check.
            unsafe {
                if IsWindowVisible(hwnd).as_bool()
                    && window_title(hwnd)
                        .is_some_and(|title| title.starts_with(OVERLAY_TITLE_PREFIX))
                {
                    targets.hwnds.push(hwnd);
                }
            }
            BOOL(1)
        }

        let mut targets = Targets {
            exclude,
            hwnds: Vec::new(),
        };
        // SAFETY: synchronous enumeration followed by async `PostMessageW`.
        unsafe {
            let _ = EnumWindows(
                Some(collect),
                LPARAM((&mut targets as *mut Targets) as isize),
            );
            for hwnd in targets.hwnds {
                let _ = PostMessageW(Some(hwnd), msg, WPARAM(0), LPARAM(0));
            }
        }
    }

    pub(super) fn hide_hwnd(hwnd: HWND) {
        // SAFETY: clears WS_VISIBLE directly without letting tao overwrite WS_EX_NOACTIVATE.
        unsafe {
            let _ = SetWindowPos(
                hwnd,
                None,
                0,
                0,
                0,
                0,
                SWP_HIDEWINDOW | SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE,
            );
            let _ = ShowWindow(hwnd, SW_HIDE);
        }
    }

    pub(super) fn position_and_show_hwnd(hwnd: HWND, corner: Corner, height_logical: f64) {
        let _guard = MutexGuard::try_acquire();
        // SAFETY: updates our owned subclass state if present so future reflow messages use the latest size/corner.
        unsafe {
            let mut ref_data = 0usize;
            if GetWindowSubclass(
                hwnd,
                Some(overlay_wnd_proc),
                SUBCLASS_ID,
                Some(&mut ref_data),
            )
            .as_bool()
                && ref_data != 0
            {
                let data = &*(ref_data as *const SubclassData);
                data.corner.set(corner);
                data.height_logical.set(height_logical);
            }
        }
        // SAFETY: queries primary work area, coordinates peer overlay rects, and positions our HWND.
        unsafe {
            let mut work_area = RECT::default();
            if SystemParametersInfoW(
                SPI_GETWORKAREA,
                0,
                Some((&mut work_area as *mut RECT).cast()),
                SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0),
            )
            .is_err()
            {
                return;
            }
            let dpi = match GetDpiForWindow(hwnd) {
                0 => USER_DEFAULT_SCREEN_DPI,
                dpi => dpi,
            };
            let scale = f64::from(dpi) / f64::from(USER_DEFAULT_SCREEN_DPI);
            let peers = peer_overlay_rects(hwnd, corner);
            let (x, y, width, height) = compute_stacked_rect(
                WorkArea {
                    left: work_area.left,
                    top: work_area.top,
                    right: work_area.right,
                    bottom: work_area.bottom,
                },
                corner,
                (OVERLAY_WIDTH_LOGICAL * scale).round() as i32,
                (height_logical.max(MIN_HEIGHT_LOGICAL) * scale).round() as i32,
                (EDGE_MARGIN_LOGICAL * scale).round() as i32,
                (STACK_GAP_LOGICAL * scale).round() as i32,
                &peers,
            );
            let _ = SetWindowPos(
                hwnd,
                Some(HWND_TOPMOST),
                x,
                y,
                width,
                height,
                SWP_NOACTIVATE | SWP_SHOWWINDOW,
            );
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn empty_stack_rejects_stale_resizes_and_resets_height() {
        let mut inner = OverlayInner::new(OverlayConfig::default());
        assert_eq!(inner.display(), OverlayDisplay::Hide);
        assert_eq!(inner.resize(140.0), OverlayDisplay::Hide);
        assert_eq!(inner.height_logical, DEFAULT_HEIGHT_LOGICAL);

        let (toasts, display) = inner.push(Instant::now(), NotificationInput::info("Hi", "Body"));
        assert_eq!(toasts.len(), 1);
        assert_eq!(
            display,
            OverlayDisplay::Show {
                height_logical: DEFAULT_HEIGHT_LOGICAL
            }
        );

        assert_eq!(
            inner.resize(180.0),
            OverlayDisplay::Show {
                height_logical: 180.0
            }
        );
        let (remaining, after_dismiss) = inner.dismiss(toasts[0].id);
        assert!(remaining.is_empty());
        assert_eq!(after_dismiss, OverlayDisplay::Hide);
        assert_eq!(inner.height_logical, DEFAULT_HEIGHT_LOGICAL);
        assert_eq!(inner.resize(200.0), OverlayDisplay::Hide);
    }

    #[cfg(windows)]
    #[test]
    fn win32_show_and_hide_preserves_non_activating_exstyles() {
        use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
        use windows::Win32::System::LibraryLoader::GetModuleHandleW;
        use windows::Win32::UI::WindowsAndMessaging::{
            CreateWindowExW, DefWindowProcW, DestroyWindow, GWL_EXSTYLE, GWL_STYLE,
            GetWindowLongPtrW, HWND_TOPMOST, IsWindowVisible, RegisterClassExW, SWP_NOACTIVATE,
            SWP_SHOWWINDOW, SetWindowPos, WNDCLASSEXW, WS_EX_NOACTIVATE, WS_EX_NOREDIRECTIONBITMAP,
            WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_POPUP, WS_VISIBLE,
        };
        use windows::core::{PCWSTR, w};

        unsafe extern "system" fn test_wnd_proc(
            hwnd: HWND,
            msg: u32,
            wparam: WPARAM,
            lparam: LPARAM,
        ) -> LRESULT {
            // SAFETY: delegates directly to DefWindowProcW inside isolated test HWND.
            unsafe { DefWindowProcW(hwnd, msg, wparam, lparam) }
        }

        struct HwndGuard(HWND);
        impl Drop for HwndGuard {
            fn drop(&mut self) {
                // SAFETY: destroys owned test HWND before test exits.
                unsafe {
                    let _ = DestroyWindow(self.0);
                }
            }
        }

        const TEST_CLASS: PCWSTR = w!("FUZEN_TOAST_OVERLAY_UNIT_TEST");
        // SAFETY: creates a minimal non-activating popup HWND strictly for unit testing.
        let hwnd = unsafe {
            let instance = GetModuleHandleW(None).unwrap();
            let class = WNDCLASSEXW {
                cbSize: size_of::<WNDCLASSEXW>() as u32,
                lpfnWndProc: Some(test_wnd_proc),
                hInstance: instance.into(),
                lpszClassName: TEST_CLASS,
                ..Default::default()
            };
            let _ = RegisterClassExW(&class);
            CreateWindowExW(
                WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW | WS_EX_TOPMOST | WS_EX_NOREDIRECTIONBITMAP,
                TEST_CLASS,
                PCWSTR::null(),
                WS_POPUP,
                0,
                0,
                1,
                1,
                None,
                None,
                Some(instance.into()),
                None,
            )
            .unwrap()
        };
        let _guard = HwndGuard(hwnd);

        // SAFETY: validates visibility toggle and extended styles on owned test HWND.
        unsafe {
            SetWindowPos(
                hwnd,
                Some(HWND_TOPMOST),
                0,
                0,
                1,
                1,
                SWP_NOACTIVATE | SWP_SHOWWINDOW,
            )
            .unwrap();
            assert!(IsWindowVisible(hwnd).as_bool());

            win::hide_hwnd(hwnd);
            assert!(!IsWindowVisible(hwnd).as_bool());
            assert_eq!(GetWindowLongPtrW(hwnd, GWL_STYLE) as u32 & WS_VISIBLE.0, 0);
            let required = WS_EX_NOACTIVATE.0 | WS_EX_TOOLWINDOW.0 | WS_EX_TOPMOST.0;
            assert_eq!(
                GetWindowLongPtrW(hwnd, GWL_EXSTYLE) as u32 & required,
                required
            );
        }
    }
}
