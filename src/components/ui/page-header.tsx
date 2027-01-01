import { cn } from "@/lib/utils";

/** The title block used at the top of every standard page: a small label, the title, and an optional description. */
export function PageHeader({
  eyebrow,
  title,
  description,
  className,
  children,
}: {
  eyebrow?: string;
  title: React.ReactNode;
  description?: React.ReactNode;
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <header className={cn("animate-fade-up mb-8 md:mb-10", className)}>
      {eyebrow && (
        <p className="mb-3 flex items-center gap-3 text-xs font-semibold uppercase tracking-[0.2em] text-accent">
          <span aria-hidden className="h-px w-8 bg-accent" />
          {eyebrow}
        </p>
      )}
      <h1 className="text-balance font-display text-5xl leading-[1.05] tracking-tight md:text-6xl">{title}</h1>
      {description && <p className="mt-3 max-w-2xl text-pretty text-base text-muted md:text-lg">{description}</p>}
      {children}
    </header>
  );
}
