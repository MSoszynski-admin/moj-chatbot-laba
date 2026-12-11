import { NoObjectGeneratedError, Output, generateText } from "ai";
import { searchChunks, type KnowledgeChunk } from "@/lib/knowledge";
import { agentModelId, chatModel, isModelConfigured } from "@/lib/model";
import { getAuth, unauthorized, type Auth } from "@/lib/supabase-server";
import { checkUsage, createMeter, meter, recordTokens } from "@/lib/usage";
import {
  MAX_MAILS,
  MAX_MAIL_LENGTH,
  MAX_TRIAGE_TEXT,
  TRIAGE_INSTRUCTIONS,
  countPriorities,
  sortCards,
  splitMails,
  triageSchema,
  type TriageCard,
} from "@/lib/triage";

export const maxDuration = 60;

// Strona /email-triage: wklejone maile, a w odpowiedzi karty z kategorią, priorytetem i szkicem.
// Endpoint niczego nie zapisuje i niczego nie wysyła.
export async function POST(req: Request) {
  // Najpierw zalogowana osoba. Bez niej nie dotykamy ani bazy, ani modelu.
  const auth = await getAuth();
  if (!auth) return unauthorized();

  // Limity użycia (lekcja 10): przed walidacją i przed modelem. Jedno sortowanie = jedno wywołanie w limicie.
  const grant = await checkUsage(auth, "triage");
  if (!grant.ok) return Response.json({ error: grant.message }, { status: grant.status });

  if (!isModelConfigured()) {
    return Response.json({ error: "Brak OPENROUTER_API_KEY w konfiguracji." }, { status: 503 });
  }

  const body = await req.json().catch(() => null);
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  if (!text) return Response.json({ error: "Wklej przynajmniej jeden mail." }, { status: 400 });
  if (text.length > MAX_TRIAGE_TEXT) {
    return Response.json({ error: `Tekst jest za długi (limit ${MAX_TRIAGE_TEXT} znaków).` }, { status: 400 });
  }

  // Podział na maile robi serwer. Granica: linia z samymi trzema myślnikami (---).
  const mails = splitMails(text);
  if (mails.length === 0) return Response.json({ error: "Wklej przynajmniej jeden mail." }, { status: 400 });
  if (mails.length > MAX_MAILS) {
    return Response.json({ error: `Za dużo maili naraz: ${mails.length}. Wklej najwyżej ${MAX_MAILS}.` }, { status: 400 });
  }

  // Każdy mail to osobne wywołanie modelu. Ruszają naraz; błąd jednego nie psuje pozostałych.
  const usage = createMeter();
  const cards = await usage.run(() => Promise.all(mails.map((mail, index) => sortMail(auth, mail, index + 1))));
  await recordTokens(grant.usageId, agentModelId(), usage.usage);
  return Response.json({
    mails: sortCards(cards),
    podsumowanie: countPriorities(cards),
    wykonano: new Date().toISOString(),
  });
}

// Fragmenty bazy wiedzy podobne do treści maila (tylko powyżej progu podobieństwa).
async function knowledgeFor(auth: Auth, mail: string): Promise<KnowledgeChunk[]> {
  try {
    return (await searchChunks(auth.db, mail.slice(0, 1500))).filter((chunk) => !chunk.ponizejProgu);
  } catch (error) {
    console.error("Triage: wyszukiwanie w bazie wiedzy się nie udało:", error);
    return [];
  }
}

async function sortMail(auth: Auth, mail: string, numer: number): Promise<TriageCard> {
  if (mail.length > MAX_MAIL_LENGTH) {
    return { numer, ok: false, error: `Ten mail jest za długi (limit ${MAX_MAIL_LENGTH} znaków). Skróć go i spróbuj ponownie.` };
  }

  const fragments = await knowledgeFor(auth, mail);
  const knowledge = fragments.length
    ? fragments.map((chunk) => `[Dokument: ${chunk.tytul}]\n${chunk.tresc}`).join("\n\n")
    : "(brak pasujących fragmentów)";

  try {
    const { output, totalUsage } = await generateText({
      model: chatModel(),
      instructions: TRIAGE_INSTRUCTIONS,
      prompt: `<mail>\n${mail}\n</mail>\n\n<baza_wiedzy>\n${knowledge}\n</baza_wiedzy>`,
      output: Output.object({ schema: triageSchema, name: "triage_maila" }),
      maxRetries: 1,
    });
    meter(totalUsage);

    // Wynik sprawdzamy jeszcze raz na serwerze: modelowi nie ufamy na słowo.
    const checked = triageSchema.safeParse(output);
    if (!checked.success) {
      return { numer, ok: false, error: "Model zwrócił dane w złym formacie. Kliknij „Posortuj” jeszcze raz." };
    }
    // Źródło pokazujemy tylko wtedy, gdy to naprawdę jeden z dokumentów, które agent dostał.
    const titles = new Set(fragments.map((chunk) => chunk.tytul));
    const zrodlo = titles.has(checked.data.zrodlo.trim()) ? checked.data.zrodlo.trim() : null;
    return { numer, ok: true, ...checked.data, zrodlo };
  } catch (error) {
    if (!NoObjectGeneratedError.isInstance(error)) console.error("Triage maila się nie udał:", error);
    return { numer, ok: false, error: "Nie udało się przetworzyć tego maila. Kliknij „Posortuj” jeszcze raz." };
  }
}
