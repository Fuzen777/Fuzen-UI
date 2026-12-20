const SHOW_DELAY_MS = 500;
const WARM_WINDOW_MS = 300;
const GAP_PX = 8;
const EDGE_PX = 8;

/**
 * Attaches a custom `DESIGN.md` tooltip host to `root` (defaults to `document`) for any element
 * with a non-empty `data-tooltip` attribute. Returns a cleanup function that detaches listeners
 * and removes the floating tooltip node.
 */
export function attachTooltipHost(root: Document | HTMLElement = document): () => void {
  const ownerDoc = root instanceof Document ? root : root.ownerDocument;
  const tip = ownerDoc.createElement("div");
  tip.className = "fui-tooltip";
  tip.setAttribute("role", "tooltip");
  tip.dataset.visible = "false";
  ownerDoc.body.appendChild(tip);

  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastClosedAt = 0;
  let currentTarget: HTMLElement | null = null;

  const clearTimer = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const hide = () => {
    clearTimer();
    if (tip.dataset.visible === "true") {
      lastClosedAt = Date.now();
    }
    tip.dataset.visible = "false";
    currentTarget = null;
  };

  const show = (target: HTMLElement) => {
    const text = target.getAttribute("data-tooltip");
    if (!text) return;
    currentTarget = target;
    tip.textContent = text;
    tip.dataset.visible = "true";

    const rect = target.getBoundingClientRect();
    const tipRect = tip.getBoundingClientRect();
    const viewW = ownerDoc.documentElement.clientWidth || window.innerWidth;
    const viewH = ownerDoc.documentElement.clientHeight || window.innerHeight;

    let left = rect.left + rect.width / 2 - tipRect.width / 2;
    left = Math.max(EDGE_PX, Math.min(viewW - tipRect.width - EDGE_PX, left));

    let top = rect.bottom + GAP_PX;
    let side: "below" | "above" = "below";
    if (top + tipRect.height + EDGE_PX > viewH) {
      top = Math.max(EDGE_PX, rect.top - tipRect.height - GAP_PX);
      side = "above";
    }

    tip.dataset.side = side;
    tip.style.left = `${left}px`;
    tip.style.top = `${top}px`;
  };

  const scheduleShow = (target: HTMLElement, immediate: boolean) => {
    clearTimer();
    const warm = Date.now() - lastClosedAt < WARM_WINDOW_MS;
    if (immediate || warm) {
      show(target);
      return;
    }
    timer = setTimeout(() => {
      timer = null;
      show(target);
    }, SHOW_DELAY_MS);
  };

  const onMouseOver = (event: Event) => {
    const el = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-tooltip]") : null;
    if (!el || !el.getAttribute("data-tooltip")) {
      hide();
      return;
    }
    if (el === currentTarget && tip.dataset.visible === "true") return;
    scheduleShow(el, false);
  };

  const onMouseOut = (event: Event) => {
    if (event.target instanceof Element && event.target.closest("[data-tooltip]")) {
      hide();
    }
  };

  const onFocusIn = (event: Event) => {
    const el = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-tooltip]") : null;
    if (!el || !el.getAttribute("data-tooltip")) return;
    let keyboardFocused = true;
    try {
      keyboardFocused = el.matches(":focus-visible");
    } catch {
      keyboardFocused = true;
    }
    if (keyboardFocused) scheduleShow(el, true);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") hide();
  };

  root.addEventListener("mouseover", onMouseOver);
  root.addEventListener("mouseout", onMouseOut);
  root.addEventListener("focusin", onFocusIn);
  root.addEventListener("focusout", hide);
  root.addEventListener("pointerdown", hide);
  ownerDoc.addEventListener("keydown", onKeyDown);
  window.addEventListener("scroll", hide, { passive: true, capture: true });

  return () => {
    hide();
    root.removeEventListener("mouseover", onMouseOver);
    root.removeEventListener("mouseout", onMouseOut);
    root.removeEventListener("focusin", onFocusIn);
    root.removeEventListener("focusout", hide);
    root.removeEventListener("pointerdown", hide);
    ownerDoc.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("scroll", hide, true);
    tip.remove();
  };
}
