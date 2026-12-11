import "server-only";
import { forbiddenForAutomation, hasValidSecret } from "@/lib/automation";
import { BriefingError, createMorningBriefing, warsawTime, type SaveResult } from "@/lib/briefings";
import { MAX_EVENT_CHARS, reactToEvent, webhookEventSchema } from "@/lib/webhook";

// Obsługa endpointów dla automatu (lekcja 9). Te same funkcje wywołuje endpoint
// i panel testów na stronie /briefings, więc test sprawdza dokładnie tę samą bramkę.

// Krótkie podsumowanie do odpowiedzi: łatwo je odczytać w logach Vercel.
function summary(result: SaveResult, trigger: string) {
  const b = result.briefing;
  return {
    ok: true,
    powtorka: result.duplicate,
    wyzwalacz: trigger,
    status: b?.status ?? null,
    godzina: b ? `${warsawTime(b.created_at)} (czas polski)` : null,
    id: b?.id ?? null,
    briefing: b,
  };
}

function failure(error: unknown, label: string): Response {
  if (error instanceof BriefingError) return Response.json({ ok: false, error: error.message }, { status: 500 });
  console.error(`${label} się nie udał:`, error);
  return Response.json({ ok: false, error: `${label} się nie udał. Spróbuj ponownie za chwilę.` }, { status: 502 });
}

// GET /api/cron/morning: sekret CRON_SECRET, potem briefing.
export async function handleCron(request: Request): Promise<Response> {
  if (!hasValidSecret(request, "CRON_SECRET")) return forbiddenForAutomation();
  // Vercel Cron dodaje nagłówek x-vercel-cron-schedule. Sprawdzamy go dopiero po sekrecie.
  const trigger = request.headers.has("x-vercel-cron-schedule") ? "cron" : "ręcznie";
  try {
    const result = await createMorningBriefing(trigger);
    const body = summary(result, trigger);
    console.log("Briefing:", JSON.stringify({ wyzwalacz: trigger, status: body.status, godzina: body.godzina, powtorka: body.powtorka }));
    return Response.json(body);
  } catch (error) {
    return failure(error, "Briefing");
  }
}

// POST /api/webhook: sekret WEBHOOK_SECRET, potem kształt danych, potem reakcja (jedna na event_id).
export async function handleWebhook(request: Request): Promise<Response> {
  if (!hasValidSecret(request, "WEBHOOK_SECRET")) return forbiddenForAutomation();

  const text = await request.text().catch(() => "");
  if (text.length > MAX_EVENT_CHARS) {
    return Response.json({ ok: false, error: `Zdarzenie jest za duże (limit ${MAX_EVENT_CHARS} znaków).` }, { status: 413 });
  }
  let body: unknown = null;
  try {
    body = JSON.parse(text);
  } catch {}
  const parsed = webhookEventSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { ok: false, error: "Zły kształt danych. Wymagane pola: event_id (tekst), type (tekst), data (obiekt)." },
      { status: 400 },
    );
  }

  try {
    const result = await reactToEvent(parsed.data);
    const body = summary(result, "webhook");
    console.log("Webhook:", JSON.stringify({ event_id: parsed.data.event_id, powtorka: body.powtorka, status: body.status }));
    return Response.json(result.duplicate ? { ...body, komunikat: "To zdarzenie już było. Nie tworzę drugiej reakcji." } : body);
  } catch (error) {
    return failure(error, "Webhook");
  }
}
