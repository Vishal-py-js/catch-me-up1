import { Fragment } from "react";

/** Renders the small Markdown subset recaps use ("- " bullets and **bold**) as plain React nodes. Never uses innerHTML. */
function inline(text: string) {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith("**") && part.endsWith("**") && part.length > 4 ? (
      <strong key={i} className="font-semibold text-foreground">
        {part.slice(2, -2)}
      </strong>
    ) : (
      <Fragment key={i}>{part}</Fragment>
    ),
  );
}

export function CatchUpSummary({ text }: { text: string }) {
  const bullets: string[] = [];
  const paragraphs: string[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    const m = /^[-*•]\s+(.*)$/.exec(line);
    if (m) bullets.push(m[1]);
    else paragraphs.push(line);
  }
  return (
    <div className="space-y-3 text-[15px] leading-relaxed text-foreground/90">
      {paragraphs.map((p, i) => (
        <p key={`p${i}`}>{inline(p)}</p>
      ))}
      {bullets.length > 0 && (
        <ul className="space-y-2.5">
          {bullets.map((b, i) => (
            <li key={i} className="flex gap-3">
              <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-accent" />
              <span>{inline(b)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
