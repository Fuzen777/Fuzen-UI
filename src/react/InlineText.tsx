import { Fragment } from "react";
import { parseInlineSpans } from "../core/parser.js";

export interface InlineTextProps {
  text: string;
  onOpenExternal?: (url: string) => void;
}

export function InlineText({ text, onOpenExternal }: InlineTextProps) {
  const spans = parseInlineSpans(text);
  return (
    <>
      {spans.map((span, index) => {
        switch (span.kind) {
          case "text":
            return <Fragment key={index}>{span.text}</Fragment>;
          case "bold":
            return (
              <strong key={index} className="fui-inline-bold">
                {span.text}
              </strong>
            );
          case "code":
            return (
              <code key={index} className="fui-inline-code">
                {span.text}
              </code>
            );
          case "link":
            if (onOpenExternal) {
              return (
                <button
                  key={index}
                  type="button"
                  className="fui-inline-link"
                  onClick={() => onOpenExternal(span.url)}
                >
                  {span.text}
                </button>
              );
            }
            return (
              <a
                key={index}
                href={span.url}
                target="_blank"
                rel="noopener noreferrer"
                className="fui-inline-link"
              >
                {span.text}
              </a>
            );
        }
      })}
    </>
  );
}
