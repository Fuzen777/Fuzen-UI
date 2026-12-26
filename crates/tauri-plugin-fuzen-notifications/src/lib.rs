//! Zero-daemon coordinated desktop notification overlay and Windows `AppUserModelId` helper
//! for `@fuzen/ui` (`@fuzen/ui/tauri/react`, `@fuzen/ui/tauri/vanilla`).

pub mod aumid;
pub mod layout;
pub mod overlay;
pub mod stack;

pub use layout::Corner;
pub use overlay::{
    CHANGED_EVENT, CONFIG_CHANGED_EVENT, MISSED_EVENT, NotificationsState, OPENED_EVENT,
    OVERLAY_LABEL, OverlayConfig,
};
pub use stack::{
    AppIdentity, CoalesceScope, NotificationCardStyle, NotificationChip, NotificationChipTone,
    NotificationInput, NotificationSoundPreset, NotificationTarget, NotificationTone, OverlayToast,
    ToastStack,
};

use tauri::{
    AppHandle, Manager, Runtime,
    plugin::{Builder as PluginBuilder, TauriPlugin},
};

#[tauri::command]
async fn push_notification<R: Runtime>(app: AppHandle<R>, input: NotificationInput) -> bool {
    overlay::push(&app, input)
}

#[tauri::command]
async fn dismiss_notification<R: Runtime>(app: AppHandle<R>, id: u64) -> Vec<OverlayToast> {
    overlay::dismiss(&app, id)
}

#[tauri::command]
async fn open_notification<R: Runtime>(
    app: AppHandle<R>,
    id: u64,
    target: Option<NotificationTarget>,
) {
    overlay::open(&app, id, target);
}

#[tauri::command]
async fn get_notifications<R: Runtime>(app: AppHandle<R>) -> Vec<OverlayToast> {
    app.try_state::<NotificationsState>()
        .map(|state| state.snapshot())
        .unwrap_or_default()
}

#[tauri::command]
async fn resize_overlay<R: Runtime>(app: AppHandle<R>, height: f64) {
    overlay::resize(&app, height);
}

#[tauri::command]
async fn hide_overlay<R: Runtime>(app: AppHandle<R>) {
    overlay::hide_if_empty(&app);
}

#[tauri::command]
async fn get_overlay_config<R: Runtime>(app: AppHandle<R>) -> OverlayConfig {
    app.try_state::<NotificationsState>()
        .map(|state| state.config())
        .unwrap_or_default()
}

#[tauri::command]
async fn set_overlay_config<R: Runtime>(app: AppHandle<R>, config: OverlayConfig) {
    overlay::set_config(&app, config);
}

#[tauri::command]
async fn clear_notifications<R: Runtime>(app: AppHandle<R>) {
    overlay::clear_and_destroy(&app);
}

#[tauri::command]
async fn allows_notifications() -> bool {
    overlay::allows_custom_notifications()
}

/// Configures and builds `tauri-plugin-fuzen-notifications`.
#[derive(Default)]
pub struct Builder {
    config: OverlayConfig,
}

impl Builder {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn overlay_url(mut self, url: impl Into<String>) -> Self {
        self.config.overlay_url = url.into();
        self
    }

    pub fn app_identity(mut self, app: AppIdentity) -> Self {
        self.config.app = Some(app);
        self
    }

    pub fn corner(mut self, corner: Corner) -> Self {
        self.config.corner = corner;
        self
    }

    pub fn show_countdown(mut self, show: bool) -> Self {
        self.config.show_countdown = show;
        self
    }

    pub fn sound(mut self, sound: bool) -> Self {
        self.config.sound = sound;
        self
    }

    pub fn build<R: Runtime>(self) -> TauriPlugin<R> {
        let config = self.config;
        PluginBuilder::new("fuzen-notifications")
            .setup(move |app, _api| {
                app.manage(NotificationsState::new(config.clone()));
                Ok(())
            })
            .invoke_handler(tauri::generate_handler![
                push_notification,
                dismiss_notification,
                open_notification,
                get_notifications,
                resize_overlay,
                hide_overlay,
                get_overlay_config,
                set_overlay_config,
                clear_notifications,
                allows_notifications,
            ])
            .build()
    }
}

/// Convenience shorthand with default settings (`index.html?window=fuzen-toasts`, bottom-right, silent).
pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new().build()
}

/// Rust convenience methods on `AppHandle` / `Manager`.
pub trait FuzenNotificationsExt<R: Runtime> {
    fn fuzen_notify(&self, input: NotificationInput) -> bool;
    fn fuzen_dismiss_notification(&self, id: u64) -> Vec<OverlayToast>;
    fn fuzen_clear_notifications(&self);
    fn fuzen_set_notification_config(&self, config: OverlayConfig);
    fn fuzen_allows_notifications(&self) -> bool;
}

impl<R: Runtime> FuzenNotificationsExt<R> for AppHandle<R> {
    fn fuzen_notify(&self, input: NotificationInput) -> bool {
        overlay::push(self, input)
    }

    fn fuzen_dismiss_notification(&self, id: u64) -> Vec<OverlayToast> {
        overlay::dismiss(self, id)
    }

    fn fuzen_clear_notifications(&self) {
        overlay::clear_and_destroy(self);
    }

    fn fuzen_set_notification_config(&self, config: OverlayConfig) {
        overlay::set_config(self, config);
    }

    fn fuzen_allows_notifications(&self) -> bool {
        overlay::allows_custom_notifications()
    }
}
