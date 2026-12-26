import { describe, expect, it, vi } from "vitest";
import {
  buildUpdateReadyToast,
  buildUpdateResultToast,
  describeUpdateMode,
  effectiveUpdateMode,
  formatIdleDuration,
  formatRelativeCheckTime,
  getDownloadPercent,
  parseOfferReleases,
  toUpdateOfferState,
  type UpdaterSnapshot,
} from "../src/core/updater.js";

function baseSnapshot(overrides: Partial<UpdaterSnapshot> = {}): UpdaterSnapshot {
  return {
    phase: "available",
    mode: "notify",
    copyKind: "portable",
    canSelfUpdate: true,
    blockedReason: null,
    currentVersion: "0.3.0",
    targetVersion: "0.4.0",
    releaseDate: "2026-12-26",
    notes: "### Features\n\n- **Shared Updater** - Updates cleanly in place.",
    sizeBytes: 1000,
    downloadedBytes: 430,
    sourceLabel: "Signed Portable Zip",
    lastCheckedAt: "2026-12-26T00:00:00Z",
    errorMessage: null,
    errorDetail: null,
    lastResult: null,
    ...overrides,
  };
}

describe("core/updater helpers", () => {
  it("clamps download and auto modes to notify when copy cannot self-update", () => {
    expect(effectiveUpdateMode("manual", false)).toBe("manual");
    expect(effectiveUpdateMode("notify", false)).toBe("notify");
    expect(effectiveUpdateMode("download", false)).toBe("notify");
    expect(effectiveUpdateMode("auto", false)).toBe("notify");
    expect(effectiveUpdateMode("auto", true)).toBe("auto");
  });

  it("describes each update mode with optional app idle detail and duration", () => {
    expect(formatIdleDuration(30)).toBe("30s");
    expect(formatIdleDuration(60)).toBe("1 min");
    expect(formatIdleDuration(90)).toBe("1m 30s");
    expect(formatIdleDuration(300)).toBe("5 min");
    expect(formatIdleDuration(null)).toBe("30s");

    expect(describeUpdateMode("manual")).toContain("Check Now");
    expect(describeUpdateMode("notify")).toContain("daily");
    expect(describeUpdateMode("download")).toContain("next launch");
    expect(describeUpdateMode("auto", "no active downloads")).toContain(
      "after 30s unfocused, with no active downloads",
    );
    expect(describeUpdateMode("auto", "Google Drive sync", 60)).toContain(
      "after 1 min unfocused once Google Drive sync is idle",
    );
    expect(describeUpdateMode("auto")).toContain("never steals focus");
  });

  it("maps snapshots into WhatsNewModal offer states", () => {
    expect(toUpdateOfferState(baseSnapshot({ targetVersion: null }))).toBeNull();
    expect(toUpdateOfferState(baseSnapshot({ canSelfUpdate: false }))?.phase).toBe("portable");
    expect(toUpdateOfferState(baseSnapshot({ phase: "available" }))?.phase).toBe("available");
    expect(toUpdateOfferState(baseSnapshot({ phase: "downloading" }))?.phase).toBe("downloading");
    expect(toUpdateOfferState(baseSnapshot({ phase: "ready" }))?.phase).toBe("ready");
    expect(toUpdateOfferState(baseSnapshot({ phase: "applying" }))?.phase).toBe("ready");
    expect(toUpdateOfferState(baseSnapshot({ phase: "failed" }))?.phase).toBe("failed");
  });

  it("parses release notes, percentages, and relative timestamps", () => {
    const releases = parseOfferReleases(baseSnapshot());
    expect(releases).toHaveLength(1);
    expect(releases[0]?.version).toBe("0.4.0");
    expect(releases[0]?.groups[0]?.items[0]?.label).toBe("Shared Updater");

    expect(getDownloadPercent(430, 1000)).toBe(43);
    expect(getDownloadPercent(150, null)).toBeNull();

    const now = Date.parse("2026-12-26T01:00:00Z");
    expect(formatRelativeCheckTime("2026-12-26T00:59:30Z", now)).toBe("Just now");
    expect(formatRelativeCheckTime("2026-12-26T00:46:00Z", now)).toBe("14m ago");
    expect(formatRelativeCheckTime("2026-12-25T23:00:00Z", now)).toBe("2h ago");
    expect(formatRelativeCheckTime("2026-12-24T01:00:00Z", now)).toBe("2d ago");
  });

  it("builds Style A2 toast inputs for ready and post-apply outcomes", () => {
    const restart = vi.fn();
    const readyToast = buildUpdateReadyToast(baseSnapshot({ phase: "ready", mode: "auto" }), {
      onRestartNow: restart,
    });
    expect(readyToast?.title).toBe("Update Ready · v0.4.0");
    expect(readyToast?.action?.label).toBe("Restart Now");
    readyToast?.action?.onClick();
    expect(restart).toHaveBeenCalledOnce();

    const updatedToast = buildUpdateResultToast({
      fromVersion: "0.3.0",
      targetVersion: "0.4.0",
      outcome: "updated",
      silent: true,
      timestamp: "2026-12-26T00:00:00Z",
    });
    expect(updatedToast.tone).toBe("success");
    expect(updatedToast.title).toBe("Updated to v0.4.0");
    expect(updatedToast.message).toContain("quietly while unfocused");

    const failedToast = buildUpdateResultToast({
      fromVersion: "0.3.0",
      targetVersion: "0.4.0",
      outcome: "failed",
      reason: "locked exe",
      silent: true,
      timestamp: "2026-12-26T00:00:00Z",
    });
    expect(failedToast.tone).toBe("warning");
    expect(failedToast.ttlMs).toBeNull();
    expect(failedToast.detail).toBe("locked exe");
  });
});
