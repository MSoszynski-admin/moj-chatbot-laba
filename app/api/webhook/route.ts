import { handleWebhook } from "@/lib/automation-handlers";

export const maxDuration = 60;

// Webhook (lekcja 9): inny system zgłasza zdarzenie, agent zapisuje reakcję w tabeli briefings.
// Endpoint dla automatu: zamiast logowania sprawdza sekret WEBHOOK_SECRET.
export async function POST(request: Request) {
  return handleWebhook(request);
}
