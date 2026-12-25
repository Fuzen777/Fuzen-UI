//! Pure corner-anchoring and zero-daemon cross-app stacking geometry.

use serde::{Deserialize, Serialize};

/// Screen corner where desktop overlay notifications anchor.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum Corner {
    #[default]
    Br,
    Tr,
    Bl,
    Tl,
}

impl Corner {
    pub fn as_str(self) -> &'static str {
        match self {
            Corner::Br => "br",
            Corner::Tr => "tr",
            Corner::Bl => "bl",
            Corner::Tl => "tl",
        }
    }
}

/// Monitor work area in physical pixels (excluding taskbar).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct WorkArea {
    pub left: i32,
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
}

/// Bounding rectangle in physical pixels.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PixelRect {
    pub left: i32,
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
}

/// Computes `(x, y, width, height)` for an overlay window anchored in `corner`,
/// stacking away from any visible peer overlay rects occupying the same horizontal
/// column with an exact `gap_px` separation.
pub fn compute_stacked_rect(
    work_area: WorkArea,
    corner: Corner,
    width_px: i32,
    height_px: i32,
    margin_px: i32,
    gap_px: i32,
    peer_rects: &[PixelRect],
) -> (i32, i32, i32, i32) {
    let available_w = (work_area.right - work_area.left - margin_px * 2).max(120);
    let available_h = (work_area.bottom - work_area.top - margin_px * 2).max(64);
    let width = width_px.min(available_w);
    let height = height_px.min(available_h);

    let x = match corner {
        Corner::Br | Corner::Tr => work_area.right - margin_px - width,
        Corner::Bl | Corner::Tl => work_area.left + margin_px,
    };
    let right = x + width;

    let overlapping_peers = peer_rects
        .iter()
        .filter(|peer| peer.right > x && peer.left < right);

    let raw_y = match corner {
        Corner::Br | Corner::Bl => {
            let base_y = work_area.bottom - margin_px - height;
            let highest_top = overlapping_peers
                .filter(|peer| peer.top > work_area.top && peer.bottom <= work_area.bottom)
                .map(|peer| peer.top)
                .min();
            match highest_top {
                Some(top) => (top - gap_px - height).min(base_y),
                None => base_y,
            }
        }
        Corner::Tr | Corner::Tl => {
            let base_y = work_area.top + margin_px;
            let lowest_bottom = overlapping_peers
                .filter(|peer| peer.bottom < work_area.bottom && peer.top >= work_area.top)
                .map(|peer| peer.bottom)
                .max();
            match lowest_bottom {
                Some(bottom) => (bottom + gap_px).max(base_y),
                None => base_y,
            }
        }
    };

    let min_y = work_area.top + margin_px;
    let max_y = (work_area.bottom - margin_px - height).max(min_y);
    let y = raw_y.clamp(min_y, max_y);
    (x, y, width, height)
}

#[cfg(test)]
mod tests {
    use super::*;

    const AREA: WorkArea = WorkArea {
        left: 0,
        top: 0,
        right: 1920,
        bottom: 1032,
    };

    #[test]
    fn anchors_in_all_four_corners_without_peers() {
        assert_eq!(
            compute_stacked_rect(AREA, Corner::Br, 384, 120, 12, 8, &[]),
            (1524, 900, 384, 120)
        );
        assert_eq!(
            compute_stacked_rect(AREA, Corner::Tr, 384, 120, 12, 8, &[]),
            (1524, 12, 384, 120)
        );
        assert_eq!(
            compute_stacked_rect(AREA, Corner::Bl, 384, 120, 12, 8, &[]),
            (12, 900, 384, 120)
        );
        assert_eq!(
            compute_stacked_rect(AREA, Corner::Tl, 384, 120, 12, 8, &[]),
            (12, 12, 384, 120)
        );
    }

    #[test]
    fn stacks_simultaneous_apps_with_exact_gap() {
        let peer1 = PixelRect {
            left: 1524,
            top: 900,
            right: 1908,
            bottom: 1020,
        };
        let peer2 = PixelRect {
            left: 1524,
            top: 792,
            right: 1908,
            bottom: 892,
        };
        let (x, y, w, h) = compute_stacked_rect(AREA, Corner::Br, 384, 110, 12, 8, &[peer1, peer2]);
        assert_eq!((x, y, w, h), (1524, 674, 384, 110));

        // Top-right stacks downward below peer.
        let tr_peer = PixelRect {
            left: 1524,
            top: 12,
            right: 1908,
            bottom: 132,
        };
        assert_eq!(
            compute_stacked_rect(AREA, Corner::Tr, 384, 100, 12, 8, &[tr_peer]),
            (1524, 140, 384, 100)
        );
    }

    #[test]
    fn clamps_to_tiny_work_areas_and_ignores_other_corners() {
        let tiny = WorkArea {
            left: 0,
            top: 0,
            right: 320,
            bottom: 240,
        };
        assert_eq!(
            compute_stacked_rect(tiny, Corner::Br, 384, 600, 12, 8, &[]),
            (12, 12, 296, 216)
        );

        let left_peer = PixelRect {
            left: 12,
            top: 900,
            right: 396,
            bottom: 1020,
        };
        assert_eq!(
            compute_stacked_rect(AREA, Corner::Br, 384, 120, 12, 8, &[left_peer]),
            (1524, 900, 384, 120)
        );
    }
}
