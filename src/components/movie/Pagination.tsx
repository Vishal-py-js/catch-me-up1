import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function Pagination({
  page,
  totalPages,
  hrefFor,
}: {
  page: number;
  totalPages: number;
  hrefFor: (page: number) => string;
}) {
  if (totalPages <= 1) return null;
  return (
    <nav aria-label="Pagination" className="mt-12 flex items-center justify-center gap-4">
      {page > 1 ? (
        <Link href={hrefFor(page - 1)} className={cn(buttonVariants({ variant: "outline", size: "md" }))} rel="prev">
          <ChevronLeft /> Previous
        </Link>
      ) : (
        <span className={cn(buttonVariants({ variant: "outline", size: "md" }), "pointer-events-none opacity-40")} aria-disabled>
          <ChevronLeft /> Previous
        </span>
      )}
      <p className="text-sm text-muted" aria-live="polite">
        Page {page} of {totalPages}
      </p>
      {page < totalPages ? (
        <Link href={hrefFor(page + 1)} className={cn(buttonVariants({ variant: "outline", size: "md" }))} rel="next">
          Next <ChevronRight />
        </Link>
      ) : (
        <span className={cn(buttonVariants({ variant: "outline", size: "md" }), "pointer-events-none opacity-40")} aria-disabled>
          Next <ChevronRight />
        </span>
      )}
    </nav>
  );
}
