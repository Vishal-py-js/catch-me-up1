export function describeError(error: unknown): { message: string; setup: boolean } {
  const name = error instanceof Error ? error.name : "";
  if (name === "TmdbConfigError") {
    return {
      setup: true,
      message: "TMDB credentials are missing. Add TMDB_READ_ACCESS_TOKEN to .env.local and restart the dev server.",
    };
  }
  if (name === "TmdbError" && error instanceof Error && error.message === "Not found") {
    return { setup: false, message: "We couldn't find that title." };
  }
  return { setup: false, message: "We couldn't load this section. Refresh to try again." };
}

export function SectionError({ title, error }: { title: string; error: unknown }) {
  const { message } = describeError(error);
  return (
    <section className="mx-auto w-full max-w-[1500px] px-5 md:px-10">
      <h2 className="font-display text-3xl leading-none md:text-4xl">{title}</h2>
      <p role="status" className="mt-3 max-w-xl rounded-md border border-line bg-surface p-4 text-sm text-muted">
        {message}
      </p>
    </section>
  );
}
