//! Pure-Rust bounded, burst-coalescing toast stack matching `@fuzen/ui/core`'s `NotificationStore`.

use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

/// Maximum number of stacked desktop toast cards visible simultaneously per app.
pub const MAX_VISIBLE: usize = 5;

/// Rapid matching events arriving within this window coalesce in-place onto the active card.
pub const COALESCE_WINDOW: Duration = Duration::from_secs(1);

/// Default auto-dismiss duration for desktop overlay toasts.
pub const DEFAULT_TTL_MS: u64 = 5_000;

/// Visual tone of a notification card.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub enum NotificationTone {
    #[default]
    Info,
    Success,
    Warning,
    Error,
}

/// How burst coalescing matches existing cards.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub enum CoalesceScope {
    #[default]
    Kind,
    KindAndTitle,
}

/// App identity metadata shown in the desktop `Avatar + Tone Dot` slot.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppIdentity {
    pub id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub short_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub icon_svg: Option<String>,
}

/// Navigation target emitted back to the host app when a desktop toast is clicked.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NotificationTarget {
    pub id: String,
    pub label: String,
}

/// Input submitted when an app fires a desktop notification.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NotificationInput {
    #[serde(default)]
    pub tone: NotificationTone,
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub coalesce_key: Option<String>,
    #[serde(default)]
    pub coalesce_scope: CoalesceScope,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub coalesced_title: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub coalesced_message: Option<String>,
    #[serde(default = "default_count")]
    pub count: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ttl_ms: Option<u64>,
    #[serde(default)]
    pub sticky: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub app: Option<AppIdentity>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target: Option<NotificationTarget>,
}

fn default_count() -> u32 {
    1
}

impl NotificationInput {
    /// Creates an informational notification (`count = 1`).
    pub fn info(title: impl Into<String>, message: impl Into<String>) -> Self {
        Self {
            tone: NotificationTone::Info,
            title: title.into(),
            message: Some(message.into()),
            detail: None,
            coalesce_key: None,
            coalesce_scope: CoalesceScope::Kind,
            coalesced_title: None,
            coalesced_message: None,
            count: 1,
            ttl_ms: Some(DEFAULT_TTL_MS),
            sticky: false,
            app: None,
            target: None,
        }
    }

    pub fn with_tone(mut self, tone: NotificationTone) -> Self {
        self.tone = tone;
        self
    }

    pub fn with_coalesce_key(mut self, key: impl Into<String>) -> Self {
        self.coalesce_key = Some(key.into());
        self
    }

    pub fn with_coalesce_scope(mut self, scope: CoalesceScope) -> Self {
        self.coalesce_scope = scope;
        self
    }

    pub fn with_coalesced_message(mut self, template: impl Into<String>) -> Self {
        self.coalesced_message = Some(template.into());
        self
    }

    pub fn with_count(mut self, count: u32) -> Self {
        self.count = count.max(1);
        self
    }

    pub fn with_sticky(mut self, sticky: bool) -> Self {
        self.sticky = sticky;
        if sticky {
            self.ttl_ms = None;
        }
        self
    }

    pub fn with_target(mut self, id: impl Into<String>, label: impl Into<String>) -> Self {
        self.target = Some(NotificationTarget {
            id: id.into(),
            label: label.into(),
        });
        self
    }
}

/// Active notification card sent to the overlay webview.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OverlayToast {
    pub id: u64,
    pub tone: NotificationTone,
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
    pub count: u32,
    pub revision: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ttl_ms: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub app: Option<AppIdentity>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target: Option<NotificationTarget>,
}

struct ActiveToast {
    toast: OverlayToast,
    coalesce_key: Option<String>,
    coalesce_scope: CoalesceScope,
    coalesced_title: Option<String>,
    coalesced_message: Option<String>,
    updated_at: Instant,
}

/// Pure-Rust bounded, burst-coalescing stack of desktop overlay notifications.
#[derive(Default)]
pub struct ToastStack {
    next_id: u64,
    items: Vec<ActiveToast>,
}

impl ToastStack {
    /// Pushes `input` at `now`, coalescing matching bursts within `COALESCE_WINDOW` or appending
    /// a new card (evicting the oldest non-sticky card when exceeding `MAX_VISIBLE`).
    pub fn push(&mut self, now: Instant, input: NotificationInput) -> Vec<OverlayToast> {
        let added = input.count.max(1);
        let ttl_ms = if input.sticky {
            None
        } else {
            input.ttl_ms.or(Some(DEFAULT_TTL_MS))
        };

        if let Some(key) = input.coalesce_key.as_deref()
            && let Some(existing) = self.items.iter_mut().rev().find(|item| {
                item.coalesce_key.as_deref() == Some(key)
                    && item.coalesce_scope == input.coalesce_scope
                    && (input.coalesce_scope != CoalesceScope::KindAndTitle
                        || item.toast.title == input.title)
                    && now.saturating_duration_since(item.updated_at) <= COALESCE_WINDOW
            })
        {
            existing.toast.count = existing.toast.count.saturating_add(added);
            existing.toast.revision = existing.toast.revision.saturating_add(1);
            existing.toast.tone = input.tone;
            existing.toast.ttl_ms = ttl_ms;
            if input.app.is_some() {
                existing.toast.app = input.app;
            }
            if input.target.is_some() {
                existing.toast.target = input.target;
            }
            if let Some(template) = input
                .coalesced_title
                .as_deref()
                .or(existing.coalesced_title.as_deref())
            {
                existing.toast.title =
                    template.replace("{count}", &existing.toast.count.to_string());
            } else {
                existing.toast.title = input.title;
            }
            if let Some(template) = input
                .coalesced_message
                .as_deref()
                .or(existing.coalesced_message.as_deref())
            {
                existing.toast.message =
                    Some(template.replace("{count}", &existing.toast.count.to_string()));
            } else {
                existing.toast.message = input.message;
            }
            existing.toast.detail = input.detail;
            existing.updated_at = now;
            return self.snapshot();
        }

        self.next_id += 1;
        let id = self.next_id;
        self.items.push(ActiveToast {
            toast: OverlayToast {
                id,
                tone: input.tone,
                title: input.title,
                message: input.message,
                detail: input.detail,
                count: added,
                revision: 0,
                ttl_ms,
                app: input.app,
                target: input.target,
            },
            coalesce_key: input.coalesce_key,
            coalesce_scope: input.coalesce_scope,
            coalesced_title: input.coalesced_title,
            coalesced_message: input.coalesced_message,
            updated_at: now,
        });

        while self.items.len() > MAX_VISIBLE {
            if let Some(index) = self
                .items
                .iter()
                .position(|item| item.toast.ttl_ms.is_some())
            {
                self.items.remove(index);
            } else {
                self.items.remove(0);
            }
        }

        self.snapshot()
    }

    /// Removes a single card by ID.
    pub fn dismiss(&mut self, id: u64) -> Vec<OverlayToast> {
        self.items.retain(|item| item.toast.id != id);
        self.snapshot()
    }

    /// Clears all active cards.
    pub fn clear(&mut self) {
        self.items.clear();
    }

    /// Returns whether no active card remains.
    pub fn is_empty(&self) -> bool {
        self.items.is_empty()
    }

    /// Returns the active cards ordered oldest first, newest last.
    pub fn snapshot(&self) -> Vec<OverlayToast> {
        self.items.iter().map(|item| item.toast.clone()).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn coalesces_matching_keys_and_formats_count_templates() {
        let mut stack = ToastStack::default();
        let t0 = Instant::now();

        let first = stack.push(
            t0,
            NotificationInput::info("Added to Pending", "1 link added.")
                .with_coalesce_key("pending")
                .with_coalesced_message("{count} links added to Pending."),
        );
        assert_eq!(first.len(), 1);
        assert_eq!(first[0].count, 1);
        assert_eq!(first[0].revision, 0);

        let second = stack.push(
            t0 + Duration::from_millis(350),
            NotificationInput::info("Added to Pending", "ignored")
                .with_coalesce_key("pending")
                .with_count(3),
        );
        assert_eq!(second.len(), 1);
        assert_eq!(second[0].id, first[0].id);
        assert_eq!(second[0].count, 4);
        assert_eq!(second[0].revision, 1);
        assert_eq!(
            second[0].message.as_deref(),
            Some("4 links added to Pending.")
        );
    }

    #[test]
    fn separates_kind_and_title_scope_and_expired_windows() {
        let mut stack = ToastStack::default();
        let t0 = Instant::now();

        stack.push(
            t0,
            NotificationInput::info("First", "a")
                .with_coalesce_key("ext")
                .with_coalesce_scope(CoalesceScope::KindAndTitle),
        );
        let distinct = stack.push(
            t0 + Duration::from_millis(200),
            NotificationInput::info("Second", "b")
                .with_coalesce_key("ext")
                .with_coalesce_scope(CoalesceScope::KindAndTitle),
        );
        assert_eq!(distinct.len(), 2);

        let after_window = stack.push(
            t0 + Duration::from_millis(1200),
            NotificationInput::info("First", "c")
                .with_coalesce_key("ext")
                .with_coalesce_scope(CoalesceScope::KindAndTitle),
        );
        assert_eq!(after_window.len(), 3);
    }

    #[test]
    fn evicts_oldest_non_sticky_card_beyond_max_visible() {
        let mut stack = ToastStack::default();
        let t0 = Instant::now();

        stack.push(
            t0,
            NotificationInput::info("Sticky Error", "stays")
                .with_tone(NotificationTone::Error)
                .with_sticky(true),
        );
        for index in 1..=5 {
            stack.push(
                t0 + Duration::from_secs(index * 2),
                NotificationInput::info(format!("Item {index}"), "body"),
            );
        }

        let visible = stack.snapshot();
        assert_eq!(visible.len(), MAX_VISIBLE);
        assert_eq!(visible[0].title, "Sticky Error");
        assert_eq!(visible[1].title, "Item 2");
        assert_eq!(visible[4].title, "Item 5");
    }
}
