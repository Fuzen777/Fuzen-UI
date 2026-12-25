//! Shows the title bar of `@fuzen/ui` in a real window. `--several-web-views` puts a sidebar, the title bar and the page
//! in a web view each, as a browser-like app does. `--query=<text>` passes options to the page (see `ui/main.tsx`).

use tauri::webview::WebviewBuilder;
use tauri::window::{Color, WindowBuilder};
use tauri::{App, LogicalPosition, LogicalSize, Manager, WebviewUrl, WebviewWindowBuilder};

const WIDTH: f64 = 1100.0;
const HEIGHT: f64 = 680.0;
const SIDEBAR_WIDTH: f64 = 220.0;
const BAR_HEIGHT: f64 = 44.0;
const TITLE: &str = "Fuzen UI Playground";
const PAGE: Color = Color(17, 17, 17, 255);

fn main() {
    let several = std::env::args().any(|argument| argument == "--several-web-views");
    tauri::Builder::default()
        .plugin(tauri_plugin_fuzen_title_bar::init())
        .plugin(
            tauri_plugin_fuzen_notifications::Builder::new()
                .overlay_url("index.html?part=toasts")
                .app_identity(tauri_plugin_fuzen_notifications::AppIdentity {
                    id: "fuzen-playground".to_owned(),
                    name: "Fuzen UI Playground".to_owned(),
                    short_name: Some("Playground".to_owned()),
                    icon_svg: None,
                })
                .build(),
        )
        .setup(move |app| {
            if several {
                open_several_web_views(app)?;
            } else {
                open_one_web_view(app)?;
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("the playground couldn't start");
}

fn page(part: &str) -> WebviewUrl {
    let query = std::env::args()
        .find_map(|argument| argument.strip_prefix("--query=").map(str::to_owned))
        .unwrap_or_default();
    WebviewUrl::App(format!("index.html?part={part}&{query}").into())
}

fn open_one_web_view(app: &App) -> tauri::Result<()> {
    WebviewWindowBuilder::new(app, "main", page("window"))
        .title(TITLE)
        .inner_size(WIDTH, HEIGHT)
        .decorations(false)
        .background_color(PAGE)
        .build()?;
    Ok(())
}

fn open_several_web_views(app: &App) -> tauri::Result<()> {
    let window = WindowBuilder::new(app, "main")
        .title(TITLE)
        .inner_size(WIDTH, HEIGHT)
        .decorations(false)
        .background_color(PAGE)
        .build()?;
    let beside = WIDTH - SIDEBAR_WIDTH;
    for (label, x, y, width, height) in [
        ("sidebar", 0.0, 0.0, SIDEBAR_WIDTH, HEIGHT),
        ("bar", SIDEBAR_WIDTH, 0.0, beside, BAR_HEIGHT),
        (
            "content",
            SIDEBAR_WIDTH,
            BAR_HEIGHT,
            beside,
            HEIGHT - BAR_HEIGHT,
        ),
    ] {
        window.add_child(
            WebviewBuilder::new(label, page(label)).background_color(PAGE),
            LogicalPosition::new(x, y),
            LogicalSize::new(width, height),
        )?;
    }
    let resized = window.clone();
    window.on_window_event(move |event| {
        if matches!(event, tauri::WindowEvent::Resized(_)) {
            let _ = lay_out(&resized);
        }
    });
    Ok(())
}

/// Keeps the sidebar's width and the title bar's height, and gives the rest to the page.
fn lay_out(window: &tauri::Window) -> tauri::Result<()> {
    let size = window
        .inner_size()?
        .to_logical::<f64>(window.scale_factor()?);
    let beside = (size.width - SIDEBAR_WIDTH).max(1.0);
    for (label, width, height) in [
        ("sidebar", SIDEBAR_WIDTH, size.height),
        ("bar", beside, BAR_HEIGHT),
        ("content", beside, (size.height - BAR_HEIGHT).max(1.0)),
    ] {
        if let Some(webview) = window.get_webview(label) {
            webview.set_size(LogicalSize::new(width, height))?;
        }
    }
    Ok(())
}
