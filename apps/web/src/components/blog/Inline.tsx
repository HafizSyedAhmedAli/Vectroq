import { Fragment } from "react";

/** Renders **bold** and *italic* segments; everything else is plain text. */
export function Inline({ text }: { text: string }) {
  return (
    <>
      {text
        .split(/(\*\*[^*]+\*\*|\*[^*\s](?:[^*]*[^*\s])?\*)/g)
        .map((part, i) =>
          part.startsWith("*") && !part.startsWith("**") && part.length > 2 ? (
            <em key={i}>{part.slice(1, -1)}</em>
          ) : part.startsWith("**") &&
            part.endsWith("**") &&
            part.length > 4 ? (
            <strong
              key={i}
              className="font-semibold text-brand-black dark:text-white"
            >
              {part.slice(2, -2)}
            </strong>
          ) : (
            <Fragment key={i}>{part}</Fragment>
          ),
        )}
    </>
  );
}
