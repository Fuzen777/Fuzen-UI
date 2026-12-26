import { createRoot } from "react-dom/client";
import "../../src/styles/styles.css";
import type { ChangelogRelease } from "../../src/core/types.js";
import { WhatsNewModal } from "../../src/react/WhatsNewModal.js";
import { mountWhatsNewModal } from "../../src/vanilla/whatsNew.js";

function buildReleases(count: number): ChangelogRelease[] {
  return Array.from({ length: count }, (_, index) => {
    const versionNumber = count - index;
    const version = `0.${versionNumber}.0`;
    return {
      version,
      date: "2026-12-26",
      notice: null,
      intro: [],
      groups: [
        {
          kind: "feature",
          title: "Features",
          items: [
            {
              label: `Feature ${version}`,
              body: `Release notes entry for version ${version}.`,
            },
          ],
        },
        {
          kind: "fix",
          title: "Fixed",
          items: [
            {
              label: `Fix ${version}`,
              body: `Resolved an issue reported in version ${version}.`,
            },
          ],
        },
      ],
    };
  });
}

const params = new URLSearchParams(window.location.search);
const renderer = params.get("renderer") === "vanilla" ? "vanilla" : "react";
const releases = buildReleases(30);
const container = document.getElementById("root")!;

if (renderer === "vanilla") {
  mountWhatsNewModal(container, {
    mode: "history",
    appName: "Fuzen Test App",
    currentVersion: releases[0].version,
    releases,
    reducedMotion: true,
    onClose: () => undefined,
  });
} else {
  createRoot(container).render(
    <WhatsNewModal
      open
      mode="history"
      appName="Fuzen Test App"
      currentVersion={releases[0].version}
      releases={releases}
      reducedMotion
      onClose={() => undefined}
    />,
  );
}
