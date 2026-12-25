//! Snap Layouts and native caption border syncing for the title bar of `@fuzen/ui`
//! (`@fuzen/ui/tauri/react`, `@fuzen/ui/tauri/vanilla`), in a window without a frame of its own (`decorations: false`).
//! Tauri keeps such a window's resize borders, shadow and rounded corners, and moves it from the bar's empty space
//! (`data-tauri-drag-region`).
//!
//! Windows 11 shows Snap Layouts over a maximize button only when the window under the pointer answers `WM_NCHITTEST`
//! with `HTMAXBUTTON`, which a web view never does. So a window of the plugin's lies over the UI's Maximize button, above
//! the web view, drawing nothing and answering that, as Windows Terminal's title bar does: it maximizes or restores the
//! window when clicked, and tells the UI when the pointer comes onto it, presses it or leaves, since the web view doesn't
//! see the pointer there.

mod caption;
mod geometry;
#[cfg(windows)]
mod snap_layouts;

pub use caption::CaptionColor;

use tauri::{
    Runtime, Window,
    plugin::{Builder, TauriPlugin},
};

/// Sent to the title bar's web view with a `MaximizeButtonState`.
#[cfg(windows)]
const MAXIMIZE_BUTTON_EVENT: &str = "fuzen-title-bar://maximize-button";

/// Paints Windows' native 1 px caption strip on a frameless window directly from Rust (for zero first-frame flash).
pub fn set_caption_color<R: Runtime>(window: &Window<R>, caption: CaptionColor) {
    #[cfg(windows)]
    {
        let Ok(handle) = window.hwnd() else {
            return;
        };
        // Through a raw pointer, in case the app's Tauri uses another version of the `windows` crate.
        caption::apply_caption_color(windows::Win32::Foundation::HWND(handle.0 as _), caption);
    }
    #[cfg(not(windows))]
    {
        let _ = (window, caption);
    }
}

mod commands {
    use tauri::{Runtime, Webview};

    use crate::caption::CaptionColor;
    use crate::geometry::ButtonPlace;

    /// Lays the plugin's window over the UI's Maximize button, making it the first time, or hides it when the button
    /// isn't shown. The UI calls it once its button is drawn, and again if the button or its web view changes; the
    /// plugin then follows the window's size itself.
    ///
    /// It takes a `Webview`, not a `WebviewWindow`, which Tauri refuses to a window with several web views.
    #[tauri::command]
    pub async fn place_maximize_button<R: Runtime>(
        webview: Webview<R>,
        place: ButtonPlace,
    ) -> tauri::Result<()> {
        #[cfg(windows)]
        {
            // Windows have to be made on the thread that runs the app window's messages.
            let window = webview.window();
            window.run_on_main_thread(move || crate::snap_layouts::place(webview, place))
        }
        #[cfg(not(windows))]
        {
            let _ = (webview, place);
            Ok(())
        }
    }

    /// Syncs Windows' native caption border color and dark-mode flag with the title bar's computed appearance.
    #[tauri::command]
    pub async fn set_caption_color<R: Runtime>(
        webview: Webview<R>,
        caption: CaptionColor,
    ) -> tauri::Result<()> {
        #[cfg(windows)]
        {
            let window = webview.window();
            let target = window.clone();
            window.run_on_main_thread(move || crate::set_caption_color(&target, caption))
        }
        #[cfg(not(windows))]
        {
            let _ = (webview, caption);
            Ok(())
        }
    }
}

/// The plugin. The app also needs the `fuzen-title-bar:default` permission.
pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("fuzen-title-bar")
        .invoke_handler(tauri::generate_handler![
            commands::place_maximize_button,
            commands::set_caption_color
        ])
        .build()
}
