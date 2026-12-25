//! Syncs Windows' 1 px native top caption border on frameless windows (`decorations: false`).
//!
//! Windows 11 keeps a thin caption strip at the top of undecorated windows to preserve rounded corners and drop shadow,
//! painting it with `DWMWA_CAPTION_COLOR`. Windows 10 ignores the color attribute and follows
//! `DWMWA_USE_IMMERSIVE_DARK_MODE` instead.

use serde::Deserialize;

/// Color and theme hint for the native Windows caption border.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptionColor {
    /// Opaque RGB color for `DWMWA_CAPTION_COLOR`, or `None` to leave Windows' default (for translucent backdrops).
    pub rgb: Option<[u8; 3]>,
    /// Whether `DWMWA_USE_IMMERSIVE_DARK_MODE` should be enabled (used by Windows 10 and window borders).
    pub dark: bool,
}

/// Converts `[r, g, b]` into a Win32 `COLORREF` (`0x00BBGGRR`).
#[cfg_attr(not(windows), allow(dead_code))]
pub fn colorref_from_rgb(rgb: [u8; 3]) -> u32 {
    u32::from_le_bytes([rgb[0], rgb[1], rgb[2], 0])
}

/// Sentinel recognized by `DWMWA_CAPTION_COLOR` to restore Windows' default caption color.
#[cfg_attr(not(windows), allow(dead_code))]
pub const DWMWA_COLOR_DEFAULT: u32 = 0xFFFF_FFFF;

#[cfg(windows)]
pub fn apply_caption_color(hwnd: windows::Win32::Foundation::HWND, caption: CaptionColor) {
    use windows::Win32::Foundation::COLORREF;
    use windows::Win32::Graphics::Dwm::{
        DWMWA_CAPTION_COLOR, DWMWA_USE_IMMERSIVE_DARK_MODE, DwmSetWindowAttribute,
    };
    use windows::core::BOOL;

    let dark = BOOL::from(caption.dark);
    // SAFETY: `dark` is a valid stack-allocated `BOOL` matching the attribute size.
    let _ = unsafe {
        DwmSetWindowAttribute(
            hwnd,
            DWMWA_USE_IMMERSIVE_DARK_MODE,
            (&raw const dark).cast(),
            size_of::<BOOL>() as u32,
        )
    };

    let color = COLORREF(caption.rgb.map_or(DWMWA_COLOR_DEFAULT, colorref_from_rgb));
    // SAFETY: `color` is a valid stack-allocated `COLORREF` matching the attribute size.
    let _ = unsafe {
        DwmSetWindowAttribute(
            hwnd,
            DWMWA_CAPTION_COLOR,
            (&raw const color).cast(),
            size_of::<COLORREF>() as u32,
        )
    };
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn converts_rgb_to_colorref_bgr_order() {
        assert_eq!(colorref_from_rgb([0x17, 0x17, 0x17]), 0x0017_1717);
        assert_eq!(colorref_from_rgb([0x11, 0x22, 0x33]), 0x0033_2211);
    }

    #[test]
    fn deserializes_caption_color_payloads() {
        let opaque: CaptionColor =
            serde_json::from_str(r#"{"rgb":[23,23,23],"dark":true}"#).expect("valid opaque json");
        assert_eq!(
            opaque,
            CaptionColor {
                rgb: Some([23, 23, 23]),
                dark: true
            }
        );

        let default_col: CaptionColor =
            serde_json::from_str(r#"{"rgb":null,"dark":false}"#).expect("valid null rgb json");
        assert_eq!(
            default_col,
            CaptionColor {
                rgb: None,
                dark: false
            }
        );
    }
}
