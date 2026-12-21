import { useId, useState } from "react";
import { ICONS } from "../core/icons.js";
import { shouldRenderFeatureCards } from "../core/parser.js";
import type { ChangelogGroup, ChangelogRelease } from "../core/types.js";
import { InlineText } from "./InlineText.js";

export function SvgIcon({ svg, className }: { svg: string; className?: string }) {
  return <span className={className} style={{ display: "inline-flex" }} dangerouslySetInnerHTML={{ __html: svg }} />;
}

export function KindPill({
  kind,
  label,
  count,
}: {
  kind: ChangelogGroup["kind"];
  label: string;
  count: number;
}) {
  return (
    <span className={`fui-kind-pill fui-kind-${kind}`}>
      <span className="fui-kind-dot" aria-hidden="true" />
      <span>{label}</span>
      <span className="fui-kind-count">{count}</span>
    </span>
  );
}

function RecapDrawer({
  group,
  animate,
  riseOrder,
  onOpenExternal,
}: {
  group: ChangelogGroup;
  animate: boolean;
  riseOrder: number;
  onOpenExternal?: (url: string) => void;
}) {
  const [open, setOpen] = useState(true);
  const panelId = useId();

  return (
    <section
      className={animate ? "fui-recap-drawer fui-kind-recap fui-rise" : "fui-recap-drawer fui-kind-recap"}
      style={animate ? { ["--fui-rise-order" as string]: riseOrder } : undefined}
    >
      <div className="fui-recap-drawer-top" aria-hidden="true" />
      <button
        type="button"
        className="fui-recap-drawer-head"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((prev) => !prev)}
      >
        <span className="fui-recap-drawer-head-left">
          <KindPill kind="recap" label={group.title} count={group.items.length} />
          <span className="fui-recap-drawer-caption">Major release highlights</span>
        </span>
        <span className="fui-recap-drawer-toggle">{open ? "Hide ▴" : "Expand ▾"}</span>
      </button>
      <div id={panelId} className="fui-recap-drawer-panel" data-open={open ? "true" : "false"}>
        <div className="fui-recap-drawer-inner">
          <div className="fui-recap-drawer-body">
            <ul className="fui-recap-grid">
              {group.items.map((item, idx) =>
                item.label ? (
                  <li key={idx} className="fui-recap-card">
                    <div className="fui-recap-card-head">
                      <span className="fui-recap-dot" aria-hidden="true" />
                      <div className="fui-recap-card-title">{item.label}</div>
                    </div>
                    <div className="fui-recap-card-body">
                      <InlineText text={item.body} onOpenExternal={onOpenExternal} />
                    </div>
                  </li>
                ) : (
                  <li key={idx} className="fui-recap-card fui-recap-card--unlabeled">
                    <span className="fui-recap-dot" aria-hidden="true" />
                    <span className="fui-recap-card-text">
                      <InlineText text={item.body} onOpenExternal={onOpenExternal} />
                    </span>
                  </li>
                ),
              )}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}

export interface ReleaseBodyProps {
  release: ChangelogRelease;
  startRiseOrder?: number;
  animate?: boolean;
  onOpenExternal?: (url: string) => void;
}

export function ReleaseBody({
  release,
  startRiseOrder = 0,
  animate = true,
  onOpenExternal,
}: ReleaseBodyProps) {
  let order = startRiseOrder;

  return (
    <div className="fui-release-body">
      {release.notice && (() => {
        const currentOrder = order++;
        return (
          <div
            role="note"
            className={animate ? "fui-notice fui-rise" : "fui-notice"}
            style={animate ? { ["--fui-rise-order" as string]: currentOrder } : undefined}
          >
            <SvgIcon svg={ICONS.warning} className="fui-notice-icon" />
            <span>
              <InlineText text={release.notice} onOpenExternal={onOpenExternal} />
            </span>
          </div>
        );
      })()}

      {release.intro.map((paragraph, index) => {
        const currentOrder = order++;
        return (
          <p
            key={index}
            className={animate ? "fui-intro fui-rise" : "fui-intro"}
            style={animate ? { ["--fui-rise-order" as string]: currentOrder } : undefined}
          >
            <InlineText text={paragraph} onOpenExternal={onOpenExternal} />
          </p>
        );
      })}

      {release.groups.map((group) => {
        const currentOrder = order++;
        if (group.kind === "recap") {
          return (
            <RecapDrawer
              key={`${group.kind}-${group.title}`}
              group={group}
              animate={animate}
              riseOrder={currentOrder}
              onOpenExternal={onOpenExternal}
            />
          );
        }
        const asCards = shouldRenderFeatureCards(group);
        return (
          <section
            key={`${group.kind}-${group.title}`}
            className={animate ? `fui-group fui-kind-${group.kind} fui-rise` : `fui-group fui-kind-${group.kind}`}
            style={animate ? { ["--fui-rise-order" as string]: currentOrder } : undefined}
          >
            <div className="fui-group-head">
              <KindPill kind={group.kind} label={group.title} count={group.items.length} />
            </div>

            {asCards ? (
              <div className="fui-feature-grid">
                {group.items.map((item, idx) => (
                  <div key={idx} className="fui-feature-card">
                    <div className="fui-feature-card-title">{item.label}</div>
                    <div className="fui-feature-card-body">
                      <InlineText text={item.body} onOpenExternal={onOpenExternal} />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <ul className="fui-note-list">
                {group.items.map((item, idx) => (
                  <li key={idx} className="fui-note-row">
                    <span className="fui-note-dot" aria-hidden="true" />
                    <span className="fui-note-content">
                      {item.label ? (
                        <>
                          <strong className="fui-note-label">{item.label}</strong>
                          {" - "}
                        </>
                      ) : null}
                      <InlineText text={item.body} onOpenExternal={onOpenExternal} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
