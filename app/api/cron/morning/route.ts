import { connection } from "next/server";
import { handleCron } from "@/lib/automation-handlers";

export const maxDuration = 60;

// Poranny briefing (lekcja 9). Endpoint dla automatu: zamiast logowania sprawdza sekret CRON_SECRET.
// Harmonogram jest w vercel.json („0 5 * * *” = 5:00 UTC, zimą 6:00 w Polsce).
export async function GET(request: Request) {
  // connection() = wykonuj przy każdym wywołaniu, nigdy podczas budowania ani z pamięci podręcznej.
  await connection();
  return handleCron(request);
}
