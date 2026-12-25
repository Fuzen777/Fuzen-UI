import { type ReactNode, useId, useState } from "react";
import { KIND_ICONS, getChangelogIconSvg } from "../core/icons.js";
import { shouldRenderFeatureCards, shouldRenderRailCards } from "../core/parser.js";
import type { ChangeKind, ChangelogGroup, ChangelogRelease } from "../core/types.js";
import { InlineText } from "./InlineText.js";

export type IconResolver = (name: string) => ReactNode | string | null | undefined;

export function SvgIcon({ svg, className }: { svg: string; className?: string }) {
  return (
    <span
      className={className}
      aria-hidden="true"
      style={{ display: "inline-flex" }}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

/** Tinted semantic pill with leading category icon (used in multi-patch summary bars). */
export function KindPill({
  kind,
  label,
  count,
}: {
  kind: ChangeKind;
  label: string;
  count: number;
}) {
  return (
    <span className={`fui-kind-pill fui-kind-${kind}`}>
      <SvgIcon svg={KIND_ICONS[kind]} className="fui-kind-icon" />
      <span>{label}</span>
      <span className="fui-kind-count">{count}</span>
    </span>
  );
}

/** Locked-in Icon + Divider category header (optional trailing hairline divider). */
export function KindHeader({
  kind,
  label,
  count,
  divider = true,
}: {
  kind: ChangeKind;
  label: string;
  count: number;
  divider?: boolean;
}) {
  return (
    <div className={divider ? `fui-group-head fui-kind-${kind}` : `fui-kind-heading fui-kind-${kind}`}>
      <span className="fui-kind-heading-inner">
        <SvgIcon svg={KIND_ICONS[kind]} className="fui-kind-heading-icon" />
        <span className="fui-kind-heading-label">{label}</span>
        <span className="fui-kind-count-pill">{count}</span>
      </span>
      {divider && <span className="fui-group-rule" aria-hidden="true" />}
    </div>
  );
}

function renderItemIcon(
  iconName: string | undefined,
  icons?: Readonly<Record<string, string>>,
  resolveIcon?: IconResolver,
): ReactNode {
  if (!iconName) return null;
  if (resolveIcon) {
    const custom = resolveIcon(iconName);
    if (custom !== undefined && custom !== null) {
      if (typeof custom === "string") {
        return custom.trim().length > 0 ? <SvgIcon svg={custom} className="fui-item-icon" /> : null;
      }
      return (
        <span className="fui-item-icon" aria-hidden="true">
          {custom}
        </span>
      );
    }
  }
  const svg = getChangelogIconSvg(iconName, icons);
  return svg ? <SvgIcon svg={svg} className="fui-item-icon" /> : null;
}

function RecapDrawer({
  group,
  animate,
  riseOrder,
  icons,
  resolveIcon,
  onOpenExternal,
}: {
  group: ChangelogGroup;
  animate: boolean;
  riseOrder: number;
  icons?: Readonly<Record<string, string>>;
  resolveIcon?: IconResolver;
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
          <KindHeader kind="recap" label={group.title} count={group.items.length} divider={false} />
          <span className="fui-recap-drawer-caption">Major release highlights</span>
        </span>
        <span className="fui-recap-drawer-toggle">{open ? "Hide ▴" : "Expand ▾"}</span>
      </button>
      <div id={panelId} className="fui-recap-drawer-panel" data-open={open ? "true" : "false"}>
        <div className="fui-recap-drawer-inner">
          <div className="fui-recap-drawer-body">
            <ul className="fui-recap-grid">
              {group.items.map((item, idx) => {
                if (item.label) {
                  const iconNode = renderItemIcon(item.icon, icons, resolveIcon);
                  return (
                    <li key={idx} className="fui-recap-card">
                      {iconNode ? (
                        <div className="fui-item-title-row">
                          {iconNode}
                          <div className="fui-recap-card-title">{item.label}</div>
                        </div>
                      ) : (
                        <div className="fui-recap-card-head">
                          <span className="fui-recap-dot" aria-hidden="true" />
                          <div className="fui-recap-card-title">{item.label}</div>
                        </div>
                      )}
                      <div
                        className={
                          iconNode ? "fui-recap-card-body fui-recap-card-body--flush" : "fui-recap-card-body"
                        }
                      >
                        <InlineText text={item.body} onOpenExternal={onOpenExternal} />
                      </div>
                    </li>
                  );
                }
                return (
                  <li key={idx} className="fui-recap-card fui-recap-card--unlabeled">
                    <span className="fui-recap-dot" aria-hidden="true" />
                    <span className="fui-recap-card-text">
                      <InlineText text={item.body} onOpenExternal={onOpenExternal} />
                    </span>
                  </li>
                );
              })}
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
  /** Optional map of Lucide icon names to SVG strings (for example from `virtual:fuzen-changelog-icons`). */
  icons?: Readonly<Record<string, string>>;
  /** Optional custom resolver for per-item icons (checked before `icons`, registered icons, and built-ins). */
  resolveIcon?: IconResolver;
  onOpenExternal?: (url: string) => void;
}

export function ReleaseBody({
  release,
  startRiseOrder = 0,
  animate = true,
  icons,
  resolveIcon,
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
            <SvgIcon svg={KIND_ICONS.breaking} className="fui-notice-icon" />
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
              icons={icons}
              resolveIcon={resolveIcon}
              onOpenExternal={onOpenExternal}
            />
          );
        }

        const asFeatureCards = shouldRenderFeatureCards(group);
        const asRailCards = !asFeatureCards && shouldRenderRailCards(group);
        const isSingle = group.items.length === 1;

        return (
          <section
            key={`${group.kind}-${group.title}`}
            className={animate ? `fui-group fui-kind-${group.kind} fui-rise` : `fui-group fui-kind-${group.kind}`}
            style={animate ? { ["--fui-rise-order" as string]: currentOrder } : undefined}
          >
            <KindHeader kind={group.kind} label={group.title} count={group.items.length} />

            {asFeatureCards ? (
              <div className={isSingle ? "fui-feature-grid fui-feature-grid--single" : "fui-feature-grid"}>
                {group.items.map((item, idx) => {
                  const iconNode = renderItemIcon(item.icon, icons, resolveIcon);
                  return (
                    <div key={idx} className="fui-feature-card">
                      {iconNode ? (
                        <div className="fui-item-title-row">
                          {iconNode}
                          <div className="fui-feature-card-title">{item.label}</div>
                        </div>
                      ) : (
                        <div className="fui-feature-card-title">{item.label}</div>
                      )}
                      <div className="fui-feature-card-body">
                        <InlineText text={item.body} onOpenExternal={onOpenExternal} />
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : asRailCards ? (
              <div className={isSingle ? "fui-rail-grid fui-rail-grid--single" : "fui-rail-grid"}>
                {group.items.map((item, idx) => {
                  const iconNode = renderItemIcon(item.icon, icons, resolveIcon);
                  return (
                    <div key={idx} className="fui-rail-card">
                      {iconNode ? (
                        <div className="fui-item-title-row">
                          {iconNode}
                          <div className="fui-rail-card-title">{item.label}</div>
                        </div>
                      ) : (
                        <div className="fui-rail-card-title">{item.label}</div>
                      )}
                      <div className="fui-rail-card-body">
                        <InlineText text={item.body} onOpenExternal={onOpenExternal} />
                      </div>
                    </div>
                  );
                })}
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
