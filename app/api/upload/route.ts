import { KnowledgeError, MAX_CONTENT, MAX_TITLE, deleteDocument, importDocument } from "@/lib/knowledge";
import { EMBEDDING_MODEL_ID, isModelConfigured } from "@/lib/model";
import { isAdmin, logSecurityEvent, validateDocument } from "@/lib/security";
import { MESSAGES } from "@/lib/security-rules";
import { getAuth, unauthorized, type Auth } from "@/lib/supabase-server";
import { checkUsage, recordTokens } from "@/lib/usage";

// Wspólną bazę wiedzy firmy zmienia tylko administrator: e-mail z listy ADMIN_EMAILS (lekcja 10).
// Sprawdzamy to na serwerze, w endpoincie i na stronie /upload.
async function forbidden(auth: Auth, action: string): Promise<Response> {
  await logSecurityEvent(auth, "brak dostępu", `baza wiedzy: ${action}`);
  return Response.json({ error: MESSAGES.noAdmin }, { status: 403 });
}

import { DATABASE_MISSING, isDatabaseConfigured } from "@/lib/supabase";

export const maxDuration = 60;

function chunkWord(count: number): string {
  if (count === 1) return "fragment";
  const few = count % 10 >= 2 && count % 10 <= 4 && (count % 100 < 12 || count % 100 > 14);
  return few ? "fragmenty" : "fragmentów";
}

// Formularz ze strony /upload: tytuł i treść, potem dokument w bazie wiedzy (fragmenty z embeddingami).
export async function POST(req: Request) {
  // Najpierw zalogowana osoba. Bez niej nie dotykamy ani bazy, ani modelu.
  const auth = await getAuth();
  if (!auth) return unauthorized();
  if (!isAdmin(auth)) return forbidden(auth, "dodanie dokumentu");

  // Limity użycia (lekcja 10): embeddingi to płatne wywołanie modelu.
  const grant = await checkUsage(auth, "dokumenty");
  if (!grant.ok) return Response.json({ error: grant.message }, { status: grant.status });

  const body = await req.json().catch(() => null);
  const title = typeof body?.title === "string" ? body.title.trim() : "";
  const content = typeof body?.content === "string" ? body.content.trim() : "";
  if (!title) return Response.json({ error: "Wpisz tytuł dokumentu." }, { status: 400 });
  if (!content) return Response.json({ error: "Wklej treść dokumentu." }, { status: 400 });
  if (title.length > MAX_TITLE) {
    return Response.json({ error: `Tytuł jest za długi (limit ${MAX_TITLE} znaków).` }, { status: 400 });
  }
  if (content.length > MAX_CONTENT) {
    return Response.json({ error: `Treść jest za długa (limit ${MAX_CONTENT} znaków).` }, { status: 400 });
  }
  // Walidacja dokumentu (lekcja 10): polecenie skierowane do asystenta AI nie trafia do bazy wiedzy.
  const verdict = validateDocument(title, content);
  if (!verdict.ok) {
    await logSecurityEvent(auth, "odrzucony dokument", verdict.reason);
    return Response.json({ error: verdict.message }, { status: 400 });
  }
  if (!isDatabaseConfigured()) return Response.json({ error: DATABASE_MISSING }, { status: 503 });
  if (!isModelConfigured()) return Response.json({ error: "Brak OPENROUTER_API_KEY w konfiguracji." }, { status: 503 });

  try {
    const { chunks, replaced, tokens } = await importDocument(title, content);
    await recordTokens(grant.usageId, EMBEDDING_MODEL_ID, { inputTokens: tokens, outputTokens: 0 });
    const message =
      `Zapisano dokument „${title}”: ${chunks} ${chunkWord(chunks)}` +
      (replaced > 0 ? ". Poprzednia wersja o tym tytule została zastąpiona." : "");
    return Response.json({ title, chunks, replaced, message });
  } catch (error) {
    if (error instanceof KnowledgeError) return Response.json({ error: error.message }, { status: 502 });
    console.error("Import dokumentu się nie udał:", error);
    return Response.json({ error: "Nie udało się dodać dokumentu. Spróbuj ponownie." }, { status: 500 });
  }
}

// Usunięcie dokumentu razem z jego fragmentami.
export async function DELETE(req: Request) {
  const auth = await getAuth();
  if (!auth) return unauthorized();
  if (!isAdmin(auth)) return forbidden(auth, "usunięcie dokumentu");
  const id = Number(new URL(req.url).searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) return Response.json({ error: "Nieprawidłowy numer dokumentu." }, { status: 400 });
  if (!isDatabaseConfigured()) return Response.json({ error: DATABASE_MISSING }, { status: 503 });
  try {
    await deleteDocument(id);
    return Response.json({ ok: true });
  } catch (error) {
    console.error("Nie udało się usunąć dokumentu:", error);
    return Response.json({ error: "Nie udało się usunąć dokumentu." }, { status: 500 });
  }
}
