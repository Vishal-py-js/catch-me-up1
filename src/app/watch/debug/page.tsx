import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PlayerDebug } from "@/components/player/PlayerDebug";

export const metadata: Metadata = { title: "Player diagnostics", robots: { index: false, follow: false } };

/** Developer tool: hidden in production unless ENABLE_PLAYER_DEBUG=true. */
export default function PlayerDebugPage() {
  if (process.env.NODE_ENV === "production" && process.env.ENABLE_PLAYER_DEBUG !== "true") notFound();
  return <PlayerDebug />;
}
