import Link from "next/link";

export function Brand() {
  return (
    <Link href="/" className="group flex shrink-0 items-center gap-2.5 font-display text-[1.7rem] leading-none tracking-tight">
      <span
        aria-hidden
        className="size-2.5 rounded-full bg-accent shadow-[0_0_14px_3px_rgba(227,164,58,0.55)] transition-transform duration-300 group-hover:scale-125 motion-reduce:transition-none"
      />
      Lumen
    </Link>
  );
}
