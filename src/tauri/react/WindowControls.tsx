import { useEffect, useRef, useState, type Ref } from "react";
import { CAPTION_GLYPHS, DEFAULT_WINDOW_CONTROL_LABELS, type WindowControlLabels } from "../../core/titleBar.js";
import { trackMaximizeButton, watchWindow, windowActions, type MaximizeButtonState } from "../windowHost.js";

export interface WindowControlsProps {
  labels?: Partial<WindowControlLabels>;
}

/**
 * Minimize, Maximize (Restore Down while maximized) and Close, as Windows draws them, filling the height of the bar
 * they're in. `TitleBar` has them already.
 */
export function WindowControls({ labels }: WindowControlsProps) {
  const [maximized, setMaximized] = useState(false);
  const [focused, setFocused] = useState(true);
  const [pointer, setPointer] = useState<MaximizeButtonState>("rest");
  const maximizeButton = useRef<HTMLButtonElement>(null);
  const text = { ...DEFAULT_WINDOW_CONTROL_LABELS, ...labels };

  useEffect(
    () => watchWindow({ onMaximized: setMaximized, onFocused: setFocused, onMaximizeButton: setPointer }),
    [],
  );
  useEffect(() => (maximizeButton.current ? trackMaximizeButton(maximizeButton.current) : undefined), []);

  return (
    <div className="fui-window-controls" data-inactive={!focused}>
      <CaptionButton label={text.minimize} glyph={CAPTION_GLYPHS.minimize} onClick={windowActions.minimize} />
      <CaptionButton
        ref={maximizeButton}
        label={maximized ? text.restore : text.maximize}
        glyph={maximized ? CAPTION_GLYPHS.restore : CAPTION_GLYPHS.maximize}
        pointer={pointer}
        onClick={windowActions.toggleMaximize}
      />
      <CaptionButton label={text.close} glyph={CAPTION_GLYPHS.close} close onClick={windowActions.close} />
    </div>
  );
}

interface CaptionButtonProps {
  label: string;
  glyph: string;
  onClick: () => void;
  close?: boolean;
  pointer?: MaximizeButtonState;
  ref?: Ref<HTMLButtonElement>;
}

/** Out of the Tab order, as Windows' own are: the window's menu (Alt+Space) holds the same actions. */
function CaptionButton({ label, glyph, onClick, close = false, pointer, ref }: CaptionButtonProps) {
  return (
    <button
      ref={ref}
      type="button"
      tabIndex={-1}
      className={close ? "fui-caption-button fui-caption-close" : "fui-caption-button"}
      aria-label={label}
      data-tooltip={label}
      data-pointer={pointer}
      onClick={onClick}
    >
      <span aria-hidden="true">{glyph}</span>
    </button>
  );
}
