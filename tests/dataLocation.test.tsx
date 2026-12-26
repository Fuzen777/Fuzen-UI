import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { DataLocationState } from "../src/core/dataLocation.js";
import { DataLocationRow } from "../src/react/index.js";
import { createDataLocationRow } from "../src/vanilla/index.js";

function makeState(overrides: Partial<DataLocationState> = {}): DataLocationState {
  return {
    dataLocation: "appdata",
    canUseLocalData: true,
    dataFolder: "C:\\Users\\Fuzen\\AppData\\Local\\io.github.fuzen777.koma",
    otherDataFolder: "D:\\Apps\\Fuzen\\Koma\\data",
    readOnlyReason: null,
    ...overrides,
  };
}

describe("DataLocationRow (React)", () => {
  it("uses Option B zero-jump inline confirm and optional Open Folder button", () => {
    const onMoveData = vi.fn();
    const onOpenFolder = vi.fn();
    render(
      <DataLocationRow state={makeState()} onMoveData={onMoveData} onOpenFolder={onOpenFolder} />,
    );

    const openBtn = screen.getByRole("button", { name: "Open Folder" });
    fireEvent.click(openBtn);
    expect(onOpenFolder).toHaveBeenCalledOnce();

    const sw = screen.getByRole("switch", { name: "Keep Data Beside App" });
    expect(sw).toHaveAttribute("aria-checked", "false");
    expect(screen.getByText("C:\\Users\\Fuzen\\AppData\\Local\\io.github.fuzen777.koma")).toBeInTheDocument();

    fireEvent.click(sw);
    expect(screen.getByText("Restart to Move Data?")).toBeInTheDocument();
    expect(screen.getByText("D:\\Apps\\Fuzen\\Koma\\data")).toBeInTheDocument();
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByText("Restart to Move Data?")).not.toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "Keep Data Beside App" })).toBeInTheDocument();
    expect(onMoveData).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("switch", { name: "Keep Data Beside App" }));
    fireEvent.click(screen.getByRole("button", { name: "Restart & Move" }));
    expect(onMoveData).toHaveBeenCalledWith(true);
  });

  it("supports custom onRequestConfirm callback", async () => {
    const onMoveData = vi.fn();
    const onRequestConfirm = vi.fn().mockResolvedValue(true);

    render(
      <DataLocationRow
        state={makeState({
          dataLocation: "local",
          dataFolder: "D:\\Apps\\Fuzen\\Koma\\data",
          otherDataFolder: "C:\\Users\\Fuzen\\AppData\\Local\\io.github.fuzen777.koma",
        })}
        onRequestConfirm={onRequestConfirm}
        onMoveData={onMoveData}
      />,
    );

    const sw = screen.getByRole("switch", { name: "Keep Data Beside App" });
    expect(sw).toHaveAttribute("aria-checked", "true");
    fireEvent.click(sw);

    await waitFor(() => {
      expect(onRequestConfirm).toHaveBeenCalledWith(
        false,
        "C:\\Users\\Fuzen\\AppData\\Local\\io.github.fuzen777.koma",
      );
      expect(onMoveData).toHaveBeenCalledWith(false);
    });
  });

  it("disables toggle with tooltip on read-only folders and renders move errors", () => {
    const { container } = render(
      <DataLocationRow
        state={makeState({
          canUseLocalData: false,
          readOnlyReason: "App folder is not writable.",
        })}
        error="Another process is still using files in the folder."
        onMoveData={() => {}}
      />,
    );

    expect(screen.getByRole("switch", { name: "Keep Data Beside App" })).toBeDisabled();
    expect(container.querySelector("[data-tooltip='App folder is not writable.']")).not.toBeNull();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Another process is still using files in the folder.",
    );
    expect(container.querySelector("[title]")).toBeNull();
  });
});

describe("createDataLocationRow (Vanilla)", () => {
  it("renders Option B zero-jump inline confirm and Open Folder button", () => {
    const onMoveData = vi.fn();
    const onOpenFolder = vi.fn();
    const handle = createDataLocationRow({
      state: makeState(),
      onMoveData,
      onOpenFolder,
    });
    document.body.appendChild(handle.element);

    const openBtn = Array.from(handle.element.querySelectorAll("button")).find(
      (b) => b.textContent === "Open Folder",
    )!;
    openBtn.click();
    expect(onOpenFolder).toHaveBeenCalledOnce();

    const sw = handle.element.querySelector<HTMLButtonElement>('[role="switch"]')!;
    expect(sw.getAttribute("aria-checked")).toBe("false");
    expect(handle.element.querySelector("[title]")).toBeNull();

    sw.click();
    expect(handle.element.textContent).toContain("Restart to Move Data?");
    expect(handle.element.querySelector('[role="switch"]')).toBeNull();

    const moveBtn = Array.from(handle.element.querySelectorAll("button")).find(
      (b) => b.textContent === "Restart & Move",
    )!;
    moveBtn.click();
    expect(onMoveData).toHaveBeenCalledWith(true);

    handle.update({
      state: makeState({ canUseLocalData: false, readOnlyReason: "Read-only folder." }),
      error: "Move failed.",
    });
    expect(handle.element.querySelector<HTMLButtonElement>('[role="switch"]')!.disabled).toBe(true);
    expect(handle.element.querySelector('[role="alert"]')?.textContent).toBe("Move failed.");

    handle.destroy();
  });
});
