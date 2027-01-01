import { z } from "zod";

/** Array that drops malformed entries instead of failing the whole response. */
function lenientArray<S extends z.ZodType>(item: S) {
  return z.array(z.unknown()).transform((arr) =>
    arr.flatMap((x) => {
      const parsed = item.safeParse(x);
      return parsed.success ? [parsed.data as z.output<S>] : [];
    }),
  );
}

const mediaBase = {
  id: z.number().int(),
  overview: z.string().nullish(),
  poster_path: z.string().nullish(),
  backdrop_path: z.string().nullish(),
  vote_average: z.number().nullish(),
  vote_count: z.number().nullish(),
  genre_ids: z.array(z.number()).nullish(),
};

export const movieItemSchema = z.looseObject({
  ...mediaBase,
  title: z.string(),
  release_date: z.string().nullish(),
});

export const tvItemSchema = z.looseObject({
  ...mediaBase,
  name: z.string(),
  first_air_date: z.string().nullish(),
});

export function pagedSchema<S extends z.ZodType>(item: S) {
  return z.looseObject({
    page: z.number().int(),
    total_pages: z.number().int(),
    total_results: z.number().int(),
    results: lenientArray(item),
  });
}

export const genreListSchema = z.looseObject({
  genres: z.array(z.looseObject({ id: z.number(), name: z.string() })),
});

const genreSchema = z.looseObject({ id: z.number(), name: z.string() });

const castSchema = z.looseObject({
  id: z.number(),
  name: z.string(),
  character: z.string().nullish(),
  profile_path: z.string().nullish(),
  order: z.number().nullish(),
});

const crewSchema = z.looseObject({
  id: z.number(),
  name: z.string(),
  job: z.string().nullish(),
});

const creditsSchema = z
  .looseObject({
    cast: lenientArray(castSchema),
    crew: lenientArray(crewSchema),
  })
  .nullish();

export const movieDetailsSchema = movieItemSchema.extend({
  tagline: z.string().nullish(),
  runtime: z.number().nullish(),
  status: z.string().nullish(),
  genres: lenientArray(genreSchema),
  credits: creditsSchema,
  similar: pagedSchema(movieItemSchema).nullish(),
  recommendations: pagedSchema(movieItemSchema).nullish(),
});

export const tvDetailsSchema = tvItemSchema.extend({
  tagline: z.string().nullish(),
  status: z.string().nullish(),
  episode_run_time: z.array(z.number()).nullish(),
  number_of_seasons: z.number().nullish(),
  number_of_episodes: z.number().nullish(),
  genres: lenientArray(genreSchema),
  created_by: lenientArray(z.looseObject({ id: z.number(), name: z.string() })).nullish(),
  seasons: lenientArray(
    z.looseObject({
      id: z.number(),
      season_number: z.number().int(),
      name: z.string(),
      episode_count: z.number().nullish(),
      air_date: z.string().nullish(),
      poster_path: z.string().nullish(),
    }),
  ).nullish(),
  credits: creditsSchema,
  similar: pagedSchema(tvItemSchema).nullish(),
  recommendations: pagedSchema(tvItemSchema).nullish(),
});

export const seasonSchema = z.looseObject({
  season_number: z.number().int(),
  episodes: lenientArray(
    z.looseObject({
      id: z.number(),
      season_number: z.number().int(),
      episode_number: z.number().int(),
      name: z.string(),
      overview: z.string().nullish(),
      air_date: z.string().nullish(),
      runtime: z.number().nullish(),
      still_path: z.string().nullish(),
      vote_average: z.number().nullish(),
    }),
  ),
});

export type MovieItem = z.infer<typeof movieItemSchema>;
export type TvItem = z.infer<typeof tvItemSchema>;
