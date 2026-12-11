import "server-only";
import { isDatabaseConfigured, supabase } from "@/lib/supabase";
import type { Auth } from "@/lib/supabase-server";

export { checkOutput, findManipulation, validateDocument, validateUserMessage, type Verdict } from "@/lib/security-checks";

// ============================================================
// BEZPIECZEŃSTWO (lekcja 10): walidacja wejścia i filtr wyjścia (lib/security-checks.ts),
// administrator i zdarzenia bezpieczeństwa (tutaj).
// Warstwy działają na serwerze i są dodatkiem do logowania i RLS, nie ich zamiennikiem.
// ============================================================

// ---------- Administrator ----------

export function adminEmails(): string[] {
  return (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
}

/** Administrator to zalogowana osoba z e-mailem z listy ADMIN_EMAILS. Pusta lista = nikt. */
export function isAdmin(auth: Auth | null): boolean {
  if (!auth) return false;
  return adminEmails().includes(auth.user.email.toLowerCase());
}

// ---------- Zdarzenia bezpieczeństwa ----------

export type SecurityKind =
  | "odrzucone wejście"
  | "odrzucony dokument"
  | "zatrzymana odpowiedź"
  | "zatrzymany zapis"
  | "limit godzinowy"
  | "limit dzienny"
  | "brak dostępu";

// Zapis blokady w tabeli security_events (klucz secret, RLS bez polityk). Bez treści rozmów.
// dedupeMinutes: tej samej osoby i tego samego rodzaju nie zapisujemy częściej niż raz na tyle minut.
export async function logSecurityEvent(
  auth: Auth | null,
  kind: SecurityKind,
  reason: string,
  dedupeMinutes = 0,
): Promise<void> {
  if (!isDatabaseConfigured()) return;
  try {
    const db = supabase();
    if (dedupeMinutes > 0 && auth) {
      const since = new Date(Date.now() - dedupeMinutes * 60_000).toISOString();
      const { count } = await db
        .from("security_events")
        .select("id", { count: "exact", head: true })
        .eq("user_id", auth.user.id)
        .eq("kind", kind)
        .gte("created_at", since);
      if ((count ?? 0) > 0) return;
    }
    await db.from("security_events").insert({
      user_id: auth?.user.id ?? null,
      user_email: auth?.user.email ?? null,
      kind,
      reason: reason.slice(0, 200),
    });
  } catch (error) {
    console.error("Nie udało się zapisać zdarzenia bezpieczeństwa:", error);
  }
}
