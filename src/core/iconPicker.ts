export interface IconPickerOption {
  id: string;
  label: string;
  keywords?: readonly string[];
  group?: string;
  /** Optional inline SVG markup used when no custom `renderIcon` callback is supplied. */
  svg?: string;
}

export interface IconPickerGroup {
  group: string | null;
  items: IconPickerOption[];
}

export interface IconPickerLabels {
  dialog: string;
  searchPlaceholder: string;
  searchAriaLabel: string;
  clearSearch: string;
  noMatches: string;
  gridLabel: string;
  clearIcon: string;
  reset: string;
}

export const DEFAULT_ICON_PICKER_LABELS: IconPickerLabels = {
  dialog: "Choose Icon",
  searchPlaceholder: "Search Icons…",
  searchAriaLabel: "Search Icons",
  clearSearch: "Clear Search",
  noMatches: "No Matching Icons",
  gridLabel: "Icons",
  clearIcon: "No Icon",
  reset: "Reset",
};

/**
 * Filters icon options using whitespace-separated tokens matched case-insensitively
 * across `id`, `label`, `group`, and `keywords`.
 */
export function filterIconOptions(
  options: readonly IconPickerOption[],
  query: string,
): IconPickerOption[] {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) return [...options];
  const tokens = trimmed.split(/\s+/).filter(Boolean);
  return options.filter((opt) => {
    const haystack = [
      opt.id,
      opt.label,
      opt.group ?? "",
      ...(opt.keywords ?? []),
    ]
      .join(" ")
      .toLowerCase();
    return tokens.every((token) => haystack.includes(token));
  });
}

/**
 * Groups icon options in declaration order when any option defines a non-empty `group`.
 * Ungrouped items mixed with grouped items are collected in a trailing `null` group.
 */
export function groupIconOptions(options: readonly IconPickerOption[]): IconPickerGroup[] {
  const hasGroup = options.some((opt) => Boolean(opt.group && opt.group.trim()));
  if (!hasGroup) {
    return options.length > 0 ? [{ group: null, items: [...options] }] : [];
  }

  const order: string[] = [];
  const buckets = new Map<string, IconPickerOption[]>();
  const ungrouped: IconPickerOption[] = [];

  for (const opt of options) {
    const name = opt.group?.trim() ?? "";
    if (!name) {
      ungrouped.push(opt);
      continue;
    }
    let list = buckets.get(name);
    if (!list) {
      list = [];
      buckets.set(name, list);
      order.push(name);
    }
    list.push(opt);
  }

  const result: IconPickerGroup[] = order.map((group) => ({
    group,
    items: buckets.get(group) ?? [],
  }));
  if (ungrouped.length > 0) {
    result.push({ group: null, items: ungrouped });
  }
  return result;
}
