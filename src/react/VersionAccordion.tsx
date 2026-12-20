import { ICONS } from "../core/icons.js";
import { countReleaseChanges } from "../core/parser.js";
import type { ChangelogRelease } from "../core/types.js";
import { ReleaseBody, SvgIcon } from "./ReleaseBody.js";

export interface VersionAccordionProps {
  releases: readonly ChangelogRelease[];
  openVersions: ReadonlySet<string>;
  currentVersion?: string;
  onToggleVersion: (version: string) => void;
  onOpenExternal?: (url: string) => void;
}

export function VersionAccordion({
  releases,
  openVersions,
  currentVersion,
  onToggleVersion,
  onOpenExternal,
}: VersionAccordionProps) {
  return (
    <div className="fui-accordion">
      {releases.map((release) => {
        const isOpen = openVersions.has(release.version);
        const isCurrent = currentVersion !== undefined && release.version === currentVersion;
        const count = countReleaseChanges(release);
        const panelId = `fui-acc-panel-${release.version.replace(/[^a-zA-Z0-9_-]/g, "_")}`;

        return (
          <div key={release.version} className="fui-acc-row">
            <button
              type="button"
              className="fui-acc-trigger"
              aria-expanded={isOpen}
              aria-controls={panelId}
              onClick={() => onToggleVersion(release.version)}
            >
              <SvgIcon svg={ICONS.chevronRight} className="fui-acc-chevron" />
              <span className="fui-acc-version">v{release.version}</span>
              {isCurrent && <span className="fui-current-badge">Current</span>}
              {release.date && <span className="fui-acc-date">{release.date}</span>}
              <span className="fui-acc-count">
                {count} {count === 1 ? "change" : "changes"}
              </span>
            </button>
            <div id={panelId} className="fui-acc-panel" data-open={String(isOpen)}>
              <div className="fui-acc-inner">
                <div className="fui-acc-content">
                  <ReleaseBody release={release} animate={false} onOpenExternal={onOpenExternal} />
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
