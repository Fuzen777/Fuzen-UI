import { emit } from "@tauri-apps/api/event";
import { clearMocks, mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nextTheme, themeButtonLabel } from "../src/core/index.js";
import { ThemeButton, TitleBar } from "../src/tauri/react/index.js";
import { mountThemeButton, mountTitleBar } from "../src/tauri/vanilla/index.js";

const PLACE = "plugin:fuzen-title-bar|place_maximize_button";

interface Call {
  command: string;
  payload: unknown;
}

/** Stands in for the Tauri window, and lists what the title bar asks of it. */
function fakeWindow({ maximized = false, plugin = true } = {}) {
  const state = { maximized };
  const calls: Call[] = [];
  Object.assign(globalThis, { isTauri: true });
  mockWindows("main");
  mockIPC(
    (command, payload) => {
      calls.push({ command, payload });
      if (command === "plugin:window|is_maximized") return state.maximized;
      if (command === "plugin:window|is_focused") return true;
      if (command === PLACE && !plugin) throw new Error("plugin fuzen-title-bar not found");
      return undefined;
    },
    { shouldMockEvents: true },
  );
  return { state, calls, asked: (command: string) => calls.filter((call) => call.command === command) };
}

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
});

afterEach(async () => {
  cleanup();
  // Lets the last placement go out before its stand-in goes away.
  await new Promise((resolve) => setTimeout(resolve, 0));
  document.body.innerHTML = "";
  if ("isTauri" in globalThis) {
    clearMocks();
    delete (globalThis as { isTauri?: boolean }).isTauri;
  }
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** The same bar from both renderers, so both keep the same behavior. */
const renderers = {
  react: () => {
    const { unmount } = render(<TitleBar left="Name" center="Search" right="Extra" height={56} />);
    return unmount;
  },
  vanilla: () => {
    const bar = document.createElement("header");
    document.body.append(bar);
    const text = (content: string) => document.createTextNode(content);
    return mountTitleBar(bar, { left: text("Name"), center: text("Search"), right: text("Extra"), height: 56 }).destroy;
  },
};

describe.each(Object.entries(renderers))("title bar (%s)", (_name, mount) => {
  it("holds the slots and the window buttons, and moves the window", () => {
    mount();
    const bar = document.querySelector<HTMLElement>(".fui-title-bar")!;
    expect(bar.getAttribute("data-tauri-drag-region")).toBe("deep");
    expect(bar.style.getPropertyValue("--fui-title-bar-height")).toBe("56px");
    expect([...bar.children].map((slot) => slot.className)).toEqual([
      "fui-title-bar-left",
      "fui-title-bar-center",
      "fui-title-bar-right",
    ]);
    expect(bar.querySelector(".fui-title-bar-right")).toHaveTextContent("Extra");
    const buttons = [...bar.querySelectorAll("button")];
    expect(buttons.map((button) => button.getAttribute("aria-label"))).toEqual(["Minimize", "Maximize", "Close"]);
    for (const button of buttons) {
      expect(button.tabIndex).toBe(-1);
      expect(button.dataset.tooltip).toBe(button.getAttribute("aria-label"));
    }
    expect(document.querySelector("[title]")).toBeNull();
  });

  it("does nothing in a browser", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    mount();
    for (const name of ["Minimize", "Maximize", "Close"]) fireEvent.click(screen.getByLabelText(name));
    expect(error).not.toHaveBeenCalled();
  });

  it("asks the window to minimize, maximize and close", async () => {
    const appWindow = fakeWindow();
    mount();
    for (const name of ["Minimize", "Maximize", "Close"]) fireEvent.click(screen.getByLabelText(name));
    await waitFor(() => expect(appWindow.asked("plugin:window|close")).toHaveLength(1));
    expect(appWindow.asked("plugin:window|minimize")).toHaveLength(1);
    expect(appWindow.asked("plugin:window|toggle_maximize")).toHaveLength(1);
  });

  it("follows the window: maximized, out of focus, pointer on Maximize", async () => {
    const appWindow = fakeWindow({ maximized: true });
    mount();
    const maximize = await screen.findByLabelText("Restore Down");
    expect(maximize).toHaveTextContent("\uE923");

    appWindow.state.maximized = false;
    await act(() => emit("tauri://resize", { width: 1100, height: 680 }));
    expect(await screen.findByLabelText("Maximize")).toHaveTextContent("\uE922");

    await act(() => emit("tauri://blur"));
    expect(document.querySelector(".fui-window-controls")).toHaveAttribute("data-inactive", "true");

    await act(() => emit("fuzen-title-bar://maximize-button", "hovered"));
    expect(maximize).toHaveAttribute("data-pointer", "hovered");
  });

  it("places the plugin's window over Maximize, and hides it with the bar", async () => {
    const appWindow = fakeWindow();
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
      new DOMRect(window.innerWidth - 92, 0, 46, 56),
    );
    const unmount = mount();
    await waitFor(() => expect(appWindow.asked(PLACE)).toHaveLength(1));
    expect(appWindow.asked(PLACE)[0].payload).toEqual({ place: { right: 46, top: 0, width: 46, height: 56 } });
    unmount();
    await waitFor(() => expect(appWindow.asked(PLACE)).toHaveLength(2));
    expect(appWindow.asked(PLACE)[1].payload).toEqual({ place: { right: 0, top: 0, width: 0, height: 0 } });
  });
});

describe("a piece of a title bar", () => {
  it("has no window buttons", () => {
    const { container } = render(<TitleBar left="Name" windowControls={false} />);
    expect(container.querySelector("div.fui-title-bar")).not.toBeNull();
    expect(container.querySelector("button")).toBeNull();
  });

  it("keeps what a bar already holds (vanilla)", () => {
    const bar = document.createElement("header");
    bar.innerHTML = "<nav>Files</nav>";
    document.body.append(bar);
    const mounted = mountTitleBar(bar, { height: "auto", themeButton: { theme: "dark", onChange: () => {} } });
    expect([...bar.children].map((child) => child.className || child.tagName)).toEqual(["NAV", "fui-title-bar-right"]);
    expect(bar.querySelectorAll("button")).toHaveLength(4);
    mounted.destroy();
    expect(bar.outerHTML).toContain("<nav>Files</nav></header>");
    expect(bar.classList.contains("fui-title-bar")).toBe(false);
  });
});

describe("theme choice", () => {
  it("switches from the theme on screen", () => {
    expect(nextTheme("auto", true)).toBe("light");
    expect(nextTheme("auto", false)).toBe("dark");
    expect(nextTheme("dark", false)).toBe("light");
    expect(nextTheme("light", true)).toBe("dark");
  });

  it("says what a click does and how Auto works", () => {
    expect(themeButtonLabel("auto", true)).toBe("Switch to Light Theme\nFollowing Windows");
    expect(themeButtonLabel("light", true)).toBe("Switch to Dark Theme\nRight-Click to Follow Windows");
  });
});

const themeButtons = {
  react: (theme: "auto" | "dark", onChange: (theme: string) => void, icon?: string) => {
    render(<ThemeButton theme={theme} onChange={onChange} icons={icon ? { [theme]: <i>{icon}</i> } : undefined} />);
  },
  vanilla: (theme: "auto" | "dark", onChange: (theme: string) => void, icon?: string) => {
    mountThemeButton(document.body, { theme, onChange, icons: icon ? { [theme]: `<i>${icon}</i>` } : undefined });
  },
};

describe.each(Object.entries(themeButtons))("theme button (%s)", (_name, mount) => {
  it("switches on a click and goes back to Auto on a right-click", () => {
    const onChange = vi.fn();
    mount("dark", onChange);
    const button = screen.getByRole("button");
    expect(button.querySelector("svg")).not.toBeNull();
    fireEvent.contextMenu(button);
    expect(onChange).toHaveBeenLastCalledWith("auto");
    cleanup();
    document.body.innerHTML = "";
    mount("dark", onChange);
    fireEvent.click(screen.getByRole("button"));
    expect(onChange).toHaveBeenLastCalledWith("light");
  });

  it("stays on Auto on a right-click", () => {
    const onChange = vi.fn();
    mount("auto", onChange);
    fireEvent.contextMenu(screen.getByRole("button"));
    expect(onChange).not.toHaveBeenCalled();
  });

  it("shows the app's own icon", () => {
    mount("dark", () => {}, "own");
    expect(screen.getByRole("button")).toHaveTextContent("own");
    expect(screen.getByRole("button").querySelector("svg")).toBeNull();
  });
});

// Last: once the plugin didn't answer, the page doesn't ask it again.
describe("without the plugin", () => {
  it("says so once, and Maximize still works", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const appWindow = fakeWindow({ plugin: false });
    render(<TitleBar />);
    await waitFor(() => expect(warn).toHaveBeenCalledTimes(1));
    fireEvent(window, new Event("resize"));
    fireEvent.click(screen.getByLabelText("Maximize"));
    await waitFor(() => expect(appWindow.asked("plugin:window|toggle_maximize")).toHaveLength(1));
    expect(appWindow.asked(PLACE)).toHaveLength(1);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});
