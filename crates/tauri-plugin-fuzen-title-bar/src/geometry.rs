//! Where the window over the Maximize button goes, from where the UI drew that button.

use serde::{Deserialize, Serialize};

/// Where the UI drew its Maximize button, in CSS pixels from its web view's top right corner. Without a size, the button
/// isn't shown.
#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ButtonPlace {
    /// From the web view's right edge to the button's.
    pub right: f64,
    /// From the web view's top edge to the button's.
    pub top: f64,
    pub width: f64,
    pub height: f64,
}

/// What the pointer does on the Maximize button, for the UI to show as it shows the other window buttons' hover and
/// press.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum MaximizeButtonState {
    /// The pointer is elsewhere.
    Rest,
    /// The pointer is over it.
    Hovered,
    /// It's pressed, and maximizes or restores the window once released over it.
    Pressed,
}

/// A rectangle in a window's client area, in physical pixels.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PixelRect {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

/// The top right corner of the web view holding the title bar, in the window's client area, in physical pixels.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Corner {
    pub right: RightEdge,
    pub top: i32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RightEdge {
    /// The window's own right edge, which the button then follows while the window is resized.
    Window,
    /// Somewhere inside the window, for a web view that covers only a part of it. The UI places the button again when
    /// that web view is resized.
    At(i32),
}

impl Corner {
    /// The corner of a web view that covers the whole window.
    pub const WINDOW: Self = Self {
        right: RightEdge::Window,
        top: 0,
    };

    /// The corner of a web view at `x`, `y` and `width` wide, in a client area `client_width` wide.
    pub fn of_web_view(x: i32, y: i32, width: i32, client_width: i32) -> Self {
        let right = x + width;
        Self {
            right: if right >= client_width {
                RightEdge::Window
            } else {
                RightEdge::At(right)
            },
            top: y,
        }
    }
}

impl ButtonPlace {
    /// The button in a client area `client_width` physical pixels wide, at `scale` physical pixels per CSS pixel
    /// (1.0 at 96 DPI), less the window's top `top_border` pixels, which stay its resize border. Each edge is rounded
    /// on its own, so the buttons beside it meet it without a gap.
    pub fn in_pixels(
        &self,
        corner: Corner,
        client_width: i32,
        scale: f64,
        top_border: i32,
    ) -> PixelRect {
        let pixels = |css: f64| (css * scale).round() as i32;
        let web_view_right = match corner.right {
            RightEdge::Window => client_width,
            RightEdge::At(x) => x,
        };
        let left = web_view_right - pixels(self.right + self.width);
        let right = web_view_right - pixels(self.right);
        let top = (corner.top + pixels(self.top)).max(top_border);
        let bottom = corner.top + pixels(self.top + self.height);
        PixelRect {
            x: left,
            y: top,
            width: (right - left).max(0),
            height: (bottom - top).max(0),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The Maximize button as the UI draws it in a 56 px high bar: 46 px wide, beside Close.
    const BESIDE_CLOSE: ButtonPlace = ButtonPlace {
        right: 46.0,
        top: 0.0,
        width: 46.0,
        height: 56.0,
    };

    fn rect(x: i32, y: i32, width: i32, height: i32) -> PixelRect {
        PixelRect {
            x,
            y,
            width,
            height,
        }
    }

    #[test]
    fn places_the_button_from_the_top_right_corner() {
        assert_eq!(
            BESIDE_CLOSE.in_pixels(Corner::WINDOW, 1100, 1.0, 0),
            rect(1008, 0, 46, 56)
        );
    }

    #[test]
    fn scales_to_physical_pixels() {
        assert_eq!(
            BESIDE_CLOSE.in_pixels(Corner::WINDOW, 1650, 1.5, 0),
            rect(1512, 0, 69, 84)
        );
        // 46 × 1.25 = 57.5: each edge rounds on its own, so the button and Close share the edge between them.
        let at_125 = BESIDE_CLOSE.in_pixels(Corner::WINDOW, 1375, 1.25, 0);
        assert_eq!(at_125.x + at_125.width, 1375 - 58);
        assert_eq!(at_125.x, 1375 - 115);
    }

    #[test]
    fn leaves_the_top_resize_border_out() {
        assert_eq!(
            BESIDE_CLOSE.in_pixels(Corner::WINDOW, 1100, 1.0, 4),
            rect(1008, 4, 46, 52)
        );
    }

    #[test]
    fn has_no_size_when_the_button_is_not_shown() {
        let hidden = ButtonPlace {
            right: 0.0,
            top: 0.0,
            width: 0.0,
            height: 0.0,
        };
        let placed = hidden.in_pixels(Corner::WINDOW, 1100, 1.0, 4);
        assert_eq!((placed.width, placed.height), (0, 0));
    }

    #[test]
    fn follows_the_window_when_the_web_view_reaches_its_right_edge() {
        // Beside a 220 px sidebar, at 100%.
        let corner = Corner::of_web_view(220, 0, 880, 1100);
        assert_eq!(corner, Corner::WINDOW);
        assert_eq!(
            BESIDE_CLOSE.in_pixels(corner, 1500, 1.0, 0),
            rect(1408, 0, 46, 56)
        );
    }

    #[test]
    fn stays_in_a_web_view_that_covers_a_part_of_the_window() {
        let corner = Corner::of_web_view(0, 30, 600, 1100);
        assert_eq!(corner.right, RightEdge::At(600));
        assert_eq!(
            BESIDE_CLOSE.in_pixels(corner, 1100, 1.0, 4),
            rect(508, 30, 46, 56)
        );
    }
}
