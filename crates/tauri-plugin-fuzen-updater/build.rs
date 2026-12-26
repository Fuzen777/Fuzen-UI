fn main() {
    tauri_plugin::Builder::new(&[
        "get_state",
        "set_mode",
        "check_now",
        "download_update",
        "cancel_download",
        "apply_update",
        "consume_last_result",
    ])
    .build();
}
