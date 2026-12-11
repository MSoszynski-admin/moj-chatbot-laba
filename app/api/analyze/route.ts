import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { z } from "zod";
import { analyzeMessage } from "@/lib/analyze-message";
import { checkOutput, logSecurityEvent } from "@/lib/security";
import { getAuth } from "@/lib/supabase-server";
import { checkUsage, recordTokens } from "@/lib/usage";

// Przeglądarka może przysłać tylko treść wiadomości. Każde inne pole
// (np. send_now, role, system) kończy się odrzuceniem żądania.
const RequestSchema = z.strictObject({
  message: z.string().trim().min(1).max(4000),
});

function json(body: unknown, status: number) {
  return Response.json(body, { status });
}

export async function POST(req: Request) {
  const auth = await getAuth();
  if (!auth) {
    return json({ ok: false, reason: "session", message: "Sesja wygasła. Odśwież stronę i zaloguj się." }, 401);
  }

  // Limity użycia (lekcja 10): przed walidacją i przed modelem.
  const grant = await checkUsage(auth, "analiza");
  if (!grant.ok) return json({ ok: false, reason: "limit", message: grant.message }, grant.status);

  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  const model = process.env.OPENROUTER_MODEL?.trim();
  if (!apiKey || !model) {
    return json(
      {
        ok: false,
        reason: "config",
        message: "Analiza nie jest skonfigurowana. Uzupełnij OPENROUTER_API_KEY i OPENROUTER_MODEL.",
      },
      503,
    );
  }

  const body = await req.json().catch(() => null);
  const request = RequestSchema.safeParse(body);
  if (!request.success) {
    return json(
      {
        ok: false,
        reason: "bad_request",
        message: "Nieprawidłowe dane. Wyślij tylko treść wiadomości (1 do 4000 znaków).",
      },
      400,
    );
  }

  const openrouter = createOpenRouter({ apiKey });
  let tokens: { inputTokens?: number; outputTokens?: number } | undefined;
  const result = await analyzeMessage(openrouter.chat(model), request.data.message, (usage) => (tokens = usage));
  await recordTokens(grant.usageId, model, tokens);

  if (result.ok) {
    // Filtr wyjścia (lekcja 10): analiza też dostaje instrukcję agenta, więc sprawdzamy jej wynik przed wysłaniem.
    const check = checkOutput(JSON.stringify(result.analysis));
    if (!check.ok) {
      await logSecurityEvent(auth, "zatrzymana odpowiedź", `${check.reason} (analiza)`);
      return json({ ok: false, reason: "filtered", message: check.message }, 422);
    }
    return json(result, 200);
  }
  return json(result, result.reason === "provider" ? 502 : 422);
}
