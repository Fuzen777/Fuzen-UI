import type { CSSProperties, HTMLAttributes, ReactNode } from "react";
import type { WindowControlLabels } from "../../core/titleBar.js";
import { WindowControls } from "./WindowControls.js";

export interface TitleBarProps extends Omit<HTMLAttributes<HTMLElement>, "children"> {
  /** Takes the room the other slots leave. */
  left?: ReactNode;
  /** Centered on the bar while there's room. */
  center?: ReactNode;
  /** Just before the window buttons. */
  right?: ReactNode;
  /** 44 px by default. A number is in pixels; `auto` fits the content. */
  height?: number | string;
  /** Off for the piece of a title bar that isn't at the window's right, such as the one above a sidebar. */
  windowControls?: boolean;
  controlLabels?: Partial<WindowControlLabels>;
}

/**
 * The title bar of a window without a frame of its own (`decorations: false`). Its empty space moves the window, and a
 * double-click there maximizes or restores it: Tauri does both, from `data-tauri-drag-region`.
 */
export function TitleBar({
  left,
  center,
  right,
  height,
  windowControls = true,
  controlLabels,
  className,
  style,
  ...rest
}: TitleBarProps) {
  const Element = windowControls ? "header" : "div";
  const heightStyle =
    height === undefined
      ? undefined
      : ({ "--fui-title-bar-height": typeof height === "number" ? `${height}px` : height } as CSSProperties);
  return (
    <Element
      {...rest}
      data-tauri-drag-region="deep"
      className={className ? `fui-title-bar ${className}` : "fui-title-bar"}
      style={{ ...heightStyle, ...style }}
    >
      <div className="fui-title-bar-left">{left}</div>
      {center != null && <div className="fui-title-bar-center">{center}</div>}
      {(right != null || windowControls) && (
        <div className="fui-title-bar-right">
          {right}
          {windowControls && <WindowControls labels={controlLabels} />}
        </div>
      )}
    </Element>
  );
}
