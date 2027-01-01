import { z } from "zod";

const imagePath = z
  .string()
  .max(200)
  .regex(/^\/[\w.-]+$/)
  .nullable();

const MAX_SECONDS = 60 * 60 * 24; // 24h guards against nonsense values

export const progressInputSchema = z
  .object({
    mediaType: z.enum(["movie", "tv"]),
    tmdbId: z.number().int().positive().max(2_147_483_647),
    season: z.number().int().min(0).max(9999).nullable(),
    episode: z.number().int().min(0).max(99999).nullable(),
    title: z.string().trim().min(1).max(300),
    posterPath: imagePath,
    backdropPath: imagePath,
    position: z.number().finite().min(0).max(MAX_SECONDS),
    duration: z.number().finite().min(0).max(MAX_SECONDS),
    completed: z.boolean().optional(),
    /** ms epoch. Only honoured for imports of local history. */
    watchedAt: z.number().int().positive().optional(),
  })
  .refine((v) => (v.mediaType === "movie" ? v.season === null && v.episode === null : v.season !== null && v.episode !== null), {
    message: "season and episode are required for tv and must be null for movies",
  });

export type ProgressInput = z.infer<typeof progressInputSchema>;

export const historyRequestSchema = z.union([
  z.object({ entry: progressInputSchema }),
  z.object({ entries: z.array(progressInputSchema).min(1).max(200), import: z.literal(true) }),
]);

export const mediaRefSchema = z.object({
  mediaType: z.enum(["movie", "tv"]),
  tmdbId: z.number().int().positive().max(2_147_483_647),
});
