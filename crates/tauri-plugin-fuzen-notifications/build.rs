fn main() {
    tauri_plugin::Builder::new(&[
        "push_notification",
        "dismiss_notification",
        "open_notification",
        "get_notifications",
        "resize_overlay",
        "hide_overlay",
        "get_overlay_config",
        "set_overlay_config",
        "clear_notifications",
        "allows_notifications",
    ])
    .build();
}
