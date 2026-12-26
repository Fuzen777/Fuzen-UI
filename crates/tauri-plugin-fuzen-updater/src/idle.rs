//! Tracks window focus idle duration and checks Windows fullscreen/DND/presentation state.

use std::time::{Duration, Instant};

/// Tracks how long the application window has been unfocused.
#[derive(Debug, Default)]
pub struct IdleTracker {
    unfocused_since: Option<Instant>,
}

impl IdleTracker {
    pub fn new(initially_focused: bool) -> Self {
        Self {
            unfocused_since: if initially_focused {
                None
            } else {
                Some(Instant::now())
            },
        }
    }

    pub fn on_focus_changed(&mut self, focused: bool) {
        self.on_focus_changed_at(focused, Instant::now());
    }

    pub fn on_focus_changed_at(&mut self, focused: bool, now: Instant) {
        if focused {
            self.unfocused_since = None;
        } else if self.unfocused_since.is_none() {
            self.unfocused_since = Some(now);
        }
    }

    pub fn unfocused_duration_at(&self, now: Instant) -> Duration {
        self.unfocused_since
            .map(|since| now.saturating_duration_since(since))
            .unwrap_or(Duration::ZERO)
    }

    pub fn is_idle_ready_at(
        &self,
        now: Instant,
        timeout: Duration,
        is_busy: bool,
        allows_windows_apply: bool,
    ) -> bool {
        if is_busy || !allows_windows_apply {
            return false;
        }
        self.unfocused_duration_at(now) >= timeout
    }
}

/// Returns `false` when Windows reports a fullscreen game, presentation, or DND busy state.
pub fn allows_unobtrusive_windows_apply() -> bool {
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gates_idle_apply_on_focus_timeout_busy_and_fullscreen() {
        let start = Instant::now();
        let mut tracker = IdleTracker::new(true);
        let timeout = Duration::from_secs(300);

        assert!(!tracker.is_idle_ready_at(start + timeout, timeout, false, true));

        tracker.on_focus_changed_at(false, start);
        assert!(!tracker.is_idle_ready_at(start + Duration::from_secs(299), timeout, false, true));
        assert!(tracker.is_idle_ready_at(start + timeout, timeout, false, true));
        assert!(!tracker.is_idle_ready_at(start + timeout, timeout, true, true));
        assert!(!tracker.is_idle_ready_at(start + timeout, timeout, false, false));

        // Regaining focus resets the timer.
        tracker.on_focus_changed_at(true, start + timeout);
        assert_eq!(
            tracker.unfocused_duration_at(start + timeout),
            Duration::ZERO
        );
    }
}
