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
