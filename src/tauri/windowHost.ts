import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";

/** Where the pointer is on Maximize. The Fuzen title bar plugin says so, since the web view doesn't see it there. */
export type MaximizeButtonState = "rest" | "hovered" | "pressed";

/** The plugin's command and event (`crates/tauri-plugin-fuzen-title-bar`). */
const PLACE_COMMAND = "plugin:fuzen-title-bar|place_maximize_button";
const MAXIMIZE_BUTTON_EVENT = "fuzen-title-bar://maximize-button";

/** A button that takes no room, which the plugin hides its window for. */
const NOWHERE = { right: 0, top: 0, width: 0, height: 0 };

function reportFailure(action: string) {
  return (error: unknown) => console.error(`@fuzen/ui: couldn't ${action}.`, error);
}

/** The window buttons' actions. In a browser, they do nothing. */
export const windowActions = {
  minimize() {
    if (isTauri()) void getCurrentWindow().minimize().catch(reportFailure("minimize the window"));
  },
  toggleMaximize() {
    if (isTauri()) void getCurrentWindow().toggleMaximize().catch(reportFailure("maximize the window"));
  },
  /** Asks the window to close, so the app's own handling (hiding to the tray, unsaved changes) still decides. */
  close() {
    if (isTauri()) void getCurrentWindow().close().catch(reportFailure("close the window"));
  },
};

export interface WindowWatcher {
  onMaximized: (maximized: boolean) => void;
  onFocused: (focused: boolean) => void;
  onMaximizeButton: (state: MaximizeButtonState) => void;
}

/** Tells `watcher` the window's state, now and whenever it changes. Returns what stops it. */
export function watchWindow(watcher: WindowWatcher): () => void {
  if (!isTauri()) return () => {};
  let active = true;
  const appWindow = getCurrentWindow();
  const tell = <Value>(handler: (value: Value) => void) => (value: Value) => {
    if (active) handler(value);
  };
  const tellMaximized = () =>
    void appWindow.isMaximized().then(tell(watcher.onMaximized), reportFailure("read the window's state"));
  tellMaximized();
  void appWindow.isFocused().then(tell(watcher.onFocused), reportFailure("read the window's state"));

  const listening = [
    appWindow.onResized(tellMaximized),
    appWindow.onFocusChanged(({ payload }) => tell(watcher.onFocused)(payload)),
    getCurrentWebview().listen<MaximizeButtonState>(MAXIMIZE_BUTTON_EVENT, ({ payload }) =>
      tell(watcher.onMaximizeButton)(payload),
    ),
  ];
  for (const listener of listening) listener.catch(reportFailure("follow the window's state"));
  return () => {
    active = false;
    for (const listener of listening) void listener.then((unlisten) => unlisten(), () => {});
  };
}

/** One placement at a time, in order, so a title bar that goes away can't undo the placement of the next one. */
let placing: Promise<void> = Promise.resolve();
let pluginMissing = false;

function place(rect: typeof NOWHERE) {
  placing = placing.then(async () => {
    if (pluginMissing) return;
    try {
      await invoke(PLACE_COMMAND, { place: rect });
    } catch (error) {
      pluginMissing = true;
      console.warn("@fuzen/ui: no Snap Layouts, because the Fuzen title bar plugin didn't answer.", error);
    }
  });
}

/**
 * Keeps the plugin's window over the Maximize button, which makes Windows show its Snap Layouts there. Without the
 * plugin, the button still maximizes. Returns what stops it.
 */
export function trackMaximizeButton(button: HTMLElement): () => void {
  if (!isTauri()) return () => {};
  const update = () => {
    const box = button.getBoundingClientRect();
    place({ right: window.innerWidth - box.right, top: box.top, width: box.width, height: box.height });
  };
  update();
  const observer = new ResizeObserver(update);
  observer.observe(button);
  // The plugin follows the window's size by itself, except for a web view that covers only a part of the window.
  window.addEventListener("resize", update);
  return () => {
    observer.disconnect();
    window.removeEventListener("resize", update);
    place(NOWHERE);
  };
}
