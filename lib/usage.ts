import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { logSecurityEvent } from "@/lib/security";
import { isDatabaseConfigured, supabase } from "@/lib/supabase";
import type { Auth } from "@/lib/supabase-server";
import { evaluateLimits, startOfWarsawDay, type LimitDecision } from "@/lib/usage-limits";

// ============================================================
// LIMITY UŻYCIA (lekcja 10): 50 wywołań na godzinę i 10 000 tokenów dziennie na osobę.
// Jedna funkcja checkUsage() przed każdym wywołaniem modelu przez użytkownika (rozmowa, analiza,
// misje, triage, obraz, dokumenty, podsumowanie na dashboardzie). Licznik to tabela api_usage
// (RLS bez polityk, tylko klucz secret, zawsze po sprawdzeniu logowania).
// Endpointów dla automatu (cron, webhook) to nie dotyczy: chroni je sekret.
// ============================================================

export type Endpoint = "czat" | "analiza" | "misje" | "triage" | "obraz" | "dokumenty" | "dashboard";

export type UsageGrant = { ok: true; usageId: number } | { ok: false; status: number; message: string };

export function hourLimit(): number {
  const value = Number(process.env.RATE_LIMIT_PER_HOUR);
  return Number.isInteger(value) && value > 0 ? value : 50;
}

export function dailyTokenLimit(): number {
  const value = Number(process.env.DAILY_TOKEN_LIMIT);
  return Number.isInteger(value) && value > 0 ? value : 10_000;
}

const UNAVAILABLE = "Nie mogę teraz sprawdzić limitu użycia, więc nie uruchamiam modelu. Spróbuj za chwilę.";

// Sprawdza oba limity, a gdy są w porządku, zapisuje nowy wiersz w api_usage (tokeny uzupełnia recordTokens).
// Gdy licznika nie da się odczytać, odmawia: bez licznika nie ma limitu.
export async function checkUsage(auth: Auth, endpoint: Endpoint): Promise<UsageGrant> {
  if (!isDatabaseConfigured()) return { ok: false, status: 503, message: UNAVAILABLE };
  const now = new Date();
  const hourAgo = new Date(now.getTime() - 60 * 60_000).toISOString();
  const dayStart = startOfWarsawDay(now).toISOString();
  const db = supabase();

  try {
    const [recent, today] = await Promise.all([
      db
        .from("api_usage")
        .select("created_at")
        .eq("user_id", auth.user.id)
        .gte("created_at", hourAgo)
        .order("created_at", { ascending: true }),
      db.from("api_usage").select("input_tokens, output_tokens").eq("user_id", auth.user.id).gte("created_at", dayStart),
    ]);
    if (recent.error || today.error) throw recent.error ?? today.error;

    const decision: LimitDecision = evaluateLimits({
      now,
      callsLastHour: recent.data.map((row) => new Date(row.created_at as string)),
      tokensToday: today.data.reduce((sum, row) => sum + (row.input_tokens ?? 0) + (row.output_tokens ?? 0), 0),
      hourLimit: hourLimit(),
      dailyLimit: dailyTokenLimit(),
    });

    if (!decision.ok) {
      // Przekroczenia zapisujemy najwyżej raz na 10 minut dla jednej osoby i jednego rodzaju limitu.
      await logSecurityEvent(auth, decision.kind, `${decision.kind} (${endpoint})`, 10);
      return { ok: false, status: 429, message: decision.message };
    }

    const inserted = await db
      .from("api_usage")
      .insert({ user_id: auth.user.id, user_email: auth.user.email, endpoint })
      .select("id")
      .single();
    if (inserted.error || !inserted.data) throw inserted.error;
    return { ok: true, usageId: inserted.data.id as number };
  } catch (error) {
    console.error("Licznik użycia nie działa:", error);
    return { ok: false, status: 503, message: UNAVAILABLE };
  }
}

export type TokenUsage = { inputTokens?: number; outputTokens?: number } | undefined;

// Po wywołaniu: model i tokeny z informacji o użyciu, którą zwraca AI SDK (nie szacujemy ich sami).
export async function recordTokens(usageId: number, model: string | undefined, usage: TokenUsage): Promise<void> {
  if (!isDatabaseConfigured()) return;
  try {
    await supabase()
      .from("api_usage")
      .update({
        model: model ?? null,
        input_tokens: Math.max(0, Math.round(usage?.inputTokens ?? 0)),
        output_tokens: Math.max(0, Math.round(usage?.outputTokens ?? 0)),
      })
      .eq("id", usageId);
  } catch (error) {
    console.error("Nie udało się zapisać tokenów:", error);
  }
}

// Suma użycia z kilku wywołań modelu w jednym zadaniu (np. misja: wyszukiwanie i tabela).
export function addUsage(a: TokenUsage, b: TokenUsage): { inputTokens: number; outputTokens: number } {
  return {
    inputTokens: (a?.inputTokens ?? 0) + (b?.inputTokens ?? 0),
    outputTokens: (a?.outputTokens ?? 0) + (b?.outputTokens ?? 0),
  };
}

// Licznik tokenów jednego zadania (np. misji z kilkoma wywołaniami modelu). Każde wywołanie
// dopisuje swoje użycie przez meter(), a endpoint zapisuje sumę raz, w recordTokens().
const meterStore = new AsyncLocalStorage<{ inputTokens: number; outputTokens: number }>();

export function createMeter() {
  const state = { inputTokens: 0, outputTokens: 0 };
  return {
    run: <T>(fn: () => Promise<T>) => meterStore.run(state, fn),
    get usage() {
      return { ...state };
    },
  };
}

export function meter(usage: TokenUsage): void {
  const state = meterStore.getStore();
  if (!state) return;
  state.inputTokens += usage?.inputTokens ?? 0;
  state.outputTokens += usage?.outputTokens ?? 0;
}
