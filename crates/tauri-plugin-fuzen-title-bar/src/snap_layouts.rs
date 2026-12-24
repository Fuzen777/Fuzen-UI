//! The window over the Maximize button.

use std::cell::{Cell, RefCell};

use tauri::{Emitter, EventTarget, Runtime, Webview};
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, RECT, WPARAM};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::UI::HiDpi::{GetDpiForWindow, GetSystemMetricsForDpi};
use windows::Win32::UI::Input::KeyboardAndMouse::{
    TME_LEAVE, TME_NONCLIENT, TRACKMOUSEEVENT, TrackMouseEvent,
};
use windows::Win32::UI::Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass};
use windows::Win32::UI::WindowsAndMessaging::{
    CREATESTRUCTW, CreateWindowExW, DefWindowProcW, FindWindowExW, GWLP_USERDATA, GetClientRect,
    GetParent, GetWindowLongPtrW, HTMAXBUTTON, HWND_TOP, IsIconic, IsZoomed, PostMessageW,
    RegisterClassExW, SC_MAXIMIZE, SC_RESTORE, SM_CYFRAME, SW_HIDE, SWP_NOACTIVATE, SWP_SHOWWINDOW,
    SetWindowLongPtrW, SetWindowPos, ShowWindow, USER_DEFAULT_SCREEN_DPI, WM_DPICHANGED,
    WM_NCCREATE, WM_NCDESTROY, WM_NCHITTEST, WM_NCLBUTTONDBLCLK, WM_NCLBUTTONDOWN, WM_NCLBUTTONUP,
    WM_NCMOUSELEAVE, WM_NCMOUSEMOVE, WM_NCRBUTTONDOWN, WM_NCRBUTTONUP, WM_SIZE, WM_SYSCOMMAND,
    WNDCLASSEXW, WS_CHILD, WS_EX_NOREDIRECTIONBITMAP,
};
use windows::core::{PCWSTR, w};

use crate::MAXIMIZE_BUTTON_EVENT;
use crate::geometry::{ButtonPlace, Corner, MaximizeButtonState};

const CLASS_NAME: PCWSTR = w!("FUZEN_MAXIMIZE_BUTTON");
/// The id of the app window's subclass that keeps the button's window in place (`follow_app_window`).
const SUBCLASS_ID: usize = 0x6675_6974;

type Notify = Box<dyn Fn(MaximizeButtonState)>;

/// What the button's window keeps, behind its `GWLP_USERDATA`. Only the main thread touches it, through the window's
/// messages, so cells do.
struct MaximizeButton {
    /// Tells the title bar's web view what the pointer does.
    notify: RefCell<Notify>,
    place: Cell<ButtonPlace>,
    corner: Cell<Corner>,
    state: Cell<MaximizeButtonState>,
    /// Whether Windows will say when the pointer leaves (`TrackMouseEvent`), which it says once per request.
    tracking: Cell<bool>,
}

impl MaximizeButton {
    /// Tells the UI what the pointer does now, when that changed.
    fn set_state(&self, state: MaximizeButtonState) {
        if self.state.replace(state) != state {
            (self.notify.borrow())(state);
        }
    }
}

/// Puts the button's window at `place` in `webview`, over the app's window, making it the first time.
pub fn place<R: Runtime>(webview: Webview<R>, place: ButtonPlace) {
    let Ok(parent) = webview.window().hwnd() else {
        return;
    };
    // Through a raw pointer, in case the app's Tauri uses another version of the `windows` crate.
    let parent = HWND(parent.0 as _);
    let corner = corner_of(&webview, parent);
    let notify: Notify = Box::new(move |state| {
        let target = EventTarget::webview(webview.label());
        let _ = webview.emit_to(target, MAXIMIZE_BUTTON_EVENT, state);
    });
    let button = match find(parent) {
        Some(button) => {
            if let Some(data) = data_of(button) {
                *data.notify.borrow_mut() = notify;
                data.place.set(place);
                data.corner.set(corner);
            }
            button
        }
        None => {
            let data = MaximizeButton {
                notify: RefCell::new(notify),
                place: Cell::new(place),
                corner: Cell::new(corner),
                state: Cell::new(MaximizeButtonState::Rest),
                tracking: Cell::new(false),
            };
            match create(parent, data) {
                Some(button) => button,
                // Without it, the UI's own button still maximizes, only without Snap Layouts.
                None => return,
            }
        }
    };
    position(parent, button);
}

/// The top right corner of `webview` in the window `parent`, or the window's own if it can't be read.
fn corner_of<R: Runtime>(webview: &Webview<R>, parent: HWND) -> Corner {
    let (Ok(position), Ok(size), Some(client_width)) =
        (webview.position(), webview.size(), client_width(parent))
    else {
        return Corner::WINDOW;
    };
    Corner::of_web_view(position.x, position.y, size.width as i32, client_width)
}

fn client_width(window: HWND) -> Option<i32> {
    let mut client = RECT::default();
    // SAFETY: a plain Win32 call that fills `client`.
    unsafe { GetClientRect(window, &mut client) }.ok()?;
    Some(client.right - client.left)
}

fn find(parent: HWND) -> Option<HWND> {
    // SAFETY: looks among `parent`'s children for the class registered here.
    unsafe { FindWindowExW(Some(parent), None, CLASS_NAME, PCWSTR::null()) }.ok()
}

/// The button's data, from its `GWLP_USERDATA`, for as long as the window lives.
fn data_of<'window>(button: HWND) -> Option<&'window MaximizeButton> {
    // SAFETY: the pointer was set from a `Box` at WM_NCCREATE and is freed only at WM_NCDESTROY, the window's last
    // message; the main thread alone uses it.
    unsafe { (GetWindowLongPtrW(button, GWLP_USERDATA) as *const MaximizeButton).as_ref() }
}

/// Makes the button's window: without a surface of its own, so it draws nothing and the UI's button shows through, yet
/// takes the pointer. (Windows Terminal's is also layered, which a child window can only be in an app whose manifest
/// names Windows 8 or later; Tauri's names none, and it isn't needed.) A subclass of the app's window then keeps it in
/// place.
fn create(parent: HWND, data: MaximizeButton) -> Option<HWND> {
    // SAFETY: plain Win32 calls with valid arguments; the data's `Box` goes to the window, which frees it at
    // WM_NCDESTROY, or is freed here if no window was made.
    unsafe {
        let instance = GetModuleHandleW(None).ok()?;
        let class = WNDCLASSEXW {
            cbSize: size_of::<WNDCLASSEXW>() as u32,
            lpfnWndProc: Some(button_proc),
            hInstance: instance.into(),
            lpszClassName: CLASS_NAME,
            ..Default::default()
        };
        // Fails harmlessly once the class is registered.
        let _ = RegisterClassExW(&class);
        let data = Box::into_raw(Box::new(data));
        let Ok(button) = CreateWindowExW(
            WS_EX_NOREDIRECTIONBITMAP,
            CLASS_NAME,
            PCWSTR::null(),
            WS_CHILD,
            0,
            0,
            0,
            0,
            Some(parent),
            None,
            Some(instance.into()),
            Some(data.cast_const().cast()),
        ) else {
            drop(Box::from_raw(data));
            return None;
        };
        let _ = SetWindowSubclass(parent, Some(follow_app_window), SUBCLASS_ID, 0);
        Some(button)
    }
}

/// Lays the button's window over the UI's button, above the web views, leaving out the top resize border while the app's
/// window isn't maximized, as Tauri's resize border does. Hides it when the UI shows no button.
fn position(parent: HWND, button: HWND) {
    let Some(data) = data_of(button) else {
        return;
    };
    // SAFETY: plain Win32 calls on the app's window and its child.
    unsafe {
        if IsIconic(parent).as_bool() {
            return;
        }
        let Some(client_width) = client_width(parent) else {
            return;
        };
        let dpi = match GetDpiForWindow(parent) {
            0 => USER_DEFAULT_SCREEN_DPI,
            dpi => dpi,
        };
        let top_border = if IsZoomed(parent).as_bool() {
            0
        } else {
            GetSystemMetricsForDpi(SM_CYFRAME, dpi)
        };
        let scale = f64::from(dpi) / f64::from(USER_DEFAULT_SCREEN_DPI);
        let rect = data
            .place
            .get()
            .in_pixels(data.corner.get(), client_width, scale, top_border);
        if rect.width == 0 || rect.height == 0 {
            let _ = ShowWindow(button, SW_HIDE);
            return;
        }
        let _ = SetWindowPos(
            button,
            Some(HWND_TOP),
            rect.x,
            rect.y,
            rect.width,
            rect.height,
            SWP_NOACTIVATE | SWP_SHOWWINDOW,
        );
    }
}

/// The app window's subclass: once it has handled a change of size or DPI, the button's window follows.
unsafe extern "system" fn follow_app_window(
    parent: HWND,
    message: u32,
    wparam: WPARAM,
    lparam: LPARAM,
    _id: usize,
    _data: usize,
) -> LRESULT {
    // SAFETY: called by Windows with the app window's message, passed on unchanged.
    let result = unsafe { DefSubclassProc(parent, message, wparam, lparam) };
    match message {
        WM_SIZE | WM_DPICHANGED => {
            if let Some(button) = find(parent) {
                position(parent, button);
            }
        }
        WM_NCDESTROY => {
            // SAFETY: removes this subclass from the window being destroyed.
            let _ = unsafe { RemoveWindowSubclass(parent, Some(follow_app_window), SUBCLASS_ID) };
        }
        _ => {}
    }
    result
}

/// The button's window: it's the maximize button wherever the pointer is on it, and handles its own clicks, since
/// Windows' own handling would draw an old-style button there.
unsafe extern "system" fn button_proc(
    button: HWND,
    message: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    match message {
        WM_NCCREATE => {
            // SAFETY: at WM_NCCREATE, `lparam` is the CREATESTRUCTW whose parameter is the data's pointer.
            unsafe {
                let created = &*(lparam.0 as *const CREATESTRUCTW);
                SetWindowLongPtrW(button, GWLP_USERDATA, created.lpCreateParams as isize);
            }
        }
        WM_NCHITTEST => return LRESULT(HTMAXBUTTON as isize),
        WM_NCMOUSEMOVE => {
            if let Some(data) = data_of(button) {
                if !data.tracking.get() {
                    let mut leave = TRACKMOUSEEVENT {
                        cbSize: size_of::<TRACKMOUSEEVENT>() as u32,
                        dwFlags: TME_LEAVE | TME_NONCLIENT,
                        hwndTrack: button,
                        dwHoverTime: 0,
                    };
                    // SAFETY: asks for WM_NCMOUSELEAVE on this window.
                    data.tracking
                        .set(unsafe { TrackMouseEvent(&mut leave) }.is_ok());
                }
                if data.state.get() == MaximizeButtonState::Rest {
                    data.set_state(MaximizeButtonState::Hovered);
                }
            }
            return LRESULT(0);
        }
        WM_NCMOUSELEAVE => {
            if let Some(data) = data_of(button) {
                data.tracking.set(false);
                data.set_state(MaximizeButtonState::Rest);
            }
            return LRESULT(0);
        }
        WM_NCLBUTTONDOWN | WM_NCLBUTTONDBLCLK => {
            if let Some(data) = data_of(button) {
                data.set_state(MaximizeButtonState::Pressed);
            }
            return LRESULT(0);
        }
        WM_NCLBUTTONUP => {
            if let Some(data) = data_of(button)
                && data.state.get() == MaximizeButtonState::Pressed
            {
                data.set_state(MaximizeButtonState::Hovered);
                // SAFETY: asks the app's window to maximize or restore, as Windows' own button does.
                unsafe {
                    if let Ok(parent) = GetParent(button) {
                        let command = if IsZoomed(parent).as_bool() {
                            SC_RESTORE
                        } else {
                            SC_MAXIMIZE
                        };
                        let _ = PostMessageW(
                            Some(parent),
                            WM_SYSCOMMAND,
                            WPARAM(command as usize),
                            LPARAM(0),
                        );
                    }
                }
            }
            return LRESULT(0);
        }
        // Windows' own handling would open the window's menu; the UI's button has none.
        WM_NCRBUTTONDOWN | WM_NCRBUTTONUP => return LRESULT(0),
        WM_NCDESTROY => {
            // SAFETY: the window's last message: takes back the `Box` given at WM_NCCREATE, once.
            unsafe {
                let data = SetWindowLongPtrW(button, GWLP_USERDATA, 0) as *mut MaximizeButton;
                if !data.is_null() {
                    drop(Box::from_raw(data));
                }
            }
        }
        _ => {}
    }
    // SAFETY: Windows' default handling for everything else.
    unsafe { DefWindowProcW(button, message, wparam, lparam) }
}
