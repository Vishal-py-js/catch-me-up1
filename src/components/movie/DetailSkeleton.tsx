import { Skeleton } from "@/components/ui/skeleton";

export function DetailSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-[1500px] flex-col gap-8 px-5 pt-32 md:flex-row md:gap-12 md:px-10 md:pt-40" aria-busy="true" aria-label="Loading details">
      <Skeleton className="mx-auto aspect-[2/3] w-48 md:mx-0 md:w-72" />
      <div className="w-full max-w-2xl space-y-4">
        <Skeleton className="h-16 w-3/4" />
        <Skeleton className="h-4 w-1/2" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-2/3" />
      </div>
    </div>
  );
}
