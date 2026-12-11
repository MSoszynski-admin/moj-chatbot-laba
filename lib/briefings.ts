import "server-only";
import { generateText } from "ai";
import { briefingModel, briefingModelId, isModelConfigured } from "@/lib/model";
import {
  dzisiaj,
  pobierzKurs,
  pobierzPogode,
  pobierzWiadomosci,
  teraz,
  type Blad,
  type Kurs,
  type Pogoda,
  type Wiadomosci,
} from "@/lib/sources";
import { isDatabaseConfigured, supabase } from "@/lib/supabase";

// ============================================================
// BRIEFINGI (lekcja 9): poranne podsumowanie (cron albo ręcznie) i reakcje na zdarzenia (webhook).
// Tabela briefings jest wspólna i nie ma user_id: harmonogram nie jest niczyim kontem.
// Zapis i odczyt tylko tutaj, po stronie serwera, połączeniem z kluczem secret (supabase()).
// Kolumna event_id ma unikalny indeks: jedno zdarzenie = jeden wpis, jeden cron dziennie = jeden briefing.
// ============================================================

export type Trigger = "ręcznie" | "cron" | "webhook";
export type BriefingStatus = "ok" | "częściowy" | "błąd" | "w toku";

export type Briefing = {
  id: number;
  created_at: string; // UTC z bazy; na ekranie pokazujemy czas polski
  content: string;
  status: string;
  trigger_type: string;
  sources: unknown;
  event_id: string | null;
};

// Wynik zapisu: nowy wpis albo informacja, że taki wpis już był (powtórka).
export type SaveResult = { briefing: Briefing; duplicate: false } | { briefing: Briefing | null; duplicate: true };

// Błąd z komunikatem, który można pokazać w odpowiedzi endpointu.
export class BriefingError extends Error {}

// Co ma być w briefingu. Jedno miejsce do zmiany miast, walut i tematów prasówki.
export const BRIEFING_CONFIG = {
  miasta: ["Warszawa", "Bielsko-Biała"],
  waluty: ["EUR", "USD"],
  tematy: ["branża eventowa", "sztuczna inteligencja w firmach"], // 2 do 4 zwykłych słów
  wiadomosciNaTemat: 3,
};

const COLUMNS = "id, created_at, content, status, trigger_type, sources, event_id";
const UNIQUE_VIOLATION = "23505";

export function warsawTime(iso: string): string {
  return new Date(iso).toLocaleString("pl-PL", { timeZone: "Europe/Warsaw", dateStyle: "medium", timeStyle: "short" });
}

// Sprawdza konfigurację, zanim cokolwiek pobierzemy albo wywołamy model.
export function assertBriefingsConfigured(): void {
  if (!isModelConfigured()) throw new BriefingError("Brak zmiennej OPENROUTER_API_KEY w konfiguracji.");
  if (!isDatabaseConfigured()) {
    throw new BriefingError("Brak zmiennej SUPABASE_URL albo SUPABASE_SECRET_KEY w konfiguracji.");
  }
}

const TABLE_HINT = "Nie udało się zapisać w tabeli briefings. Sprawdź, czy tabela istnieje (supabase/schema.sql, część „Lekcja 9”).";

// Nowy wpis. Gdy event_id już jest w bazie, nie tworzymy drugiego i zwracamy istniejący.
export async function insertBriefing(row: {
  content: string;
  status: BriefingStatus;
  trigger: Trigger;
  sources: unknown;
  eventId?: string | null;
}): Promise<SaveResult> {
  const { data, error } = await supabase()
    .from("briefings")
    .insert({
      content: row.content,
      status: row.status,
      trigger_type: row.trigger,
      sources: row.sources,
      event_id: row.eventId ?? null,
    })
    .select(COLUMNS)
    .single();
  if (error?.code === UNIQUE_VIOLATION && row.eventId) {
    return { briefing: await findByEventId(row.eventId), duplicate: true };
  }
  if (error || !data) {
    console.error("Zapis briefingu się nie udał:", error?.message);
    throw new BriefingError(TABLE_HINT);
  }
  return { briefing: data as Briefing, duplicate: false };
}

export async function updateBriefing(id: number, fields: { content: string; status: BriefingStatus; sources: unknown }) {
  const { data, error } = await supabase().from("briefings").update(fields).eq("id", id).select(COLUMNS).single();
  if (error || !data) {
    console.error("Aktualizacja briefingu się nie udała:", error?.message);
    throw new BriefingError(TABLE_HINT);
  }
  return data as Briefing;
}

export async function deleteBriefing(id: number): Promise<void> {
  await supabase().from("briefings").delete().eq("id", id);
}

export async function findByEventId(eventId: string): Promise<Briefing | null> {
  const { data } = await supabase().from("briefings").select(COLUMNS).eq("event_id", eventId).maybeSingle();
  return (data as Briefing | null) ?? null;
}

// Ostatnie raporty, od najnowszych. Wywołuj dopiero po sprawdzeniu, że ktoś jest zalogowany.
export async function listBriefings(limit = 20): Promise<Briefing[]> {
  const { data, error } = await supabase()
    .from("briefings")
    .select(COLUMNS)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new BriefingError("Nie udało się wczytać tabeli briefings.");
  return (data ?? []) as Briefing[];
}

// Ile wpisów powstało od początku dzisiejszego dnia (czas polski). Limit kosztów dla testów ręcznych.
export async function countToday(): Promise<number> {
  // Północ w Warszawie = północ UTC minus przesunięcie strefy (zimą 1 godzina, latem 2).
  const offset = new Date().toLocaleString("en-US", { timeZone: "Europe/Warsaw", timeZoneName: "shortOffset" });
  const hours = Number(offset.match(/GMT([+-]\d+)/)?.[1] ?? 1);
  const startUtc = new Date(Date.parse(`${dzisiaj()}T00:00:00Z`) - hours * 3_600_000);
  const { count, error } = await supabase()
    .from("briefings")
    .select("id", { count: "exact", head: true })
    .gte("created_at", startUtc.toISOString());
  if (error) throw new BriefingError("Nie udało się policzyć dzisiejszych wpisów.");
  return count ?? 0;
}

// ---------- Poranny briefing ----------

type Zrodla = {
  pogoda: (Pogoda | Blad)[];
  kursy: (Kurs | Blad)[];
  wiadomosci: (Wiadomosci | Blad)[];
};

function isError<T extends object>(value: T | Blad): value is Blad {
  return "blad" in value;
}

// Dane spisane przez kod (nie przez model): skąd, z jakiego dnia i o której pobrane.
function dataLines(zrodla: Zrodla): { lines: string[]; missing: string[] } {
  const lines: string[] = [];
  const missing: string[] = [];
  zrodla.pogoda.forEach((pogoda, index) => {
    const miasto = BRIEFING_CONFIG.miasta[index];
    if (isError(pogoda)) missing.push(`pogoda ${miasto}: ${pogoda.blad}`);
    else lines.push(`Pogoda: ${pogoda.opis} (Open-Meteo, prognoza na ${pogoda.data}, pobrano ${pogoda.pobrano})`);
  });
  zrodla.kursy.forEach((kurs, index) => {
    const kod = BRIEFING_CONFIG.waluty[index];
    if (isError(kurs)) missing.push(`kurs ${kod}: ${kurs.blad}`);
    else lines.push(`Kurs: 1 ${kurs.waluta} = ${kurs.kurs} zł (NBP, kurs średni z ${kurs.dataKursu}, pobrano ${kurs.pobrano})`);
  });
  zrodla.wiadomosci.forEach((wiadomosci, index) => {
    const temat = BRIEFING_CONFIG.tematy[index];
    if (isError(wiadomosci)) missing.push(`wiadomości „${temat}”: ${wiadomosci.blad}`);
  });
  return { lines, missing };
}

// Wiadomości z linkami. Dopisuje je kod, a nie model: linki są dokładnie te z kanału RSS.
function newsSection(zrodla: Zrodla): string {
  return zrodla.wiadomosci
    .filter((item): item is Wiadomosci => !isError(item))
    .map((item) => {
      const lines = item.wiadomosci.map((w, i) => `${i + 1}. ${w.tytul} (${w.serwis}, ${w.data})\n   ${w.link}`);
      return `Wiadomości: ${item.temat} (Google News, ostatnie 7 dni)\n${lines.join("\n")}`;
    })
    .join("\n\n");
}

const SUMMARY_INSTRUCTIONS = `
Piszesz poranny briefing po polsku: 4 do 5 zdań, prostym językiem, bez nagłówków i bez list.
Opierasz się wyłącznie na podanych danych: pogoda, kursy walut i tytuły wiadomości.
Nie dodawaj liczb, których nie ma w danych, i nie oceniaj, czy kurs „wzrósł”, jeśli nie masz danych z poprzedniego dnia.
Jeśli jakiegoś źródła brakuje (lista „brakuje”), powiedz to wprost i niczego nie zmyślaj.
Nie podawaj linków ani adresów stron: listę wiadomości z linkami dopisze aplikacja.
Nie używaj długich myślników.
`.trim();

export async function createMorningBriefing(trigger: Exclude<Trigger, "webhook">): Promise<SaveResult> {
  assertBriefingsConfigured();
  const day = dzisiaj();

  // Cron: najpierw rezerwujemy jeden wpis na dzień (event_id „cron-RRRR-MM-DD”).
  // Gdy harmonogram wywoła endpoint drugi raz, baza odrzuci duplikat i nie płacimy za model drugi raz.
  let reserved: Briefing | null = null;
  if (trigger === "cron") {
    const reservation = await insertBriefing({
      content: "Briefing w przygotowaniu…",
      status: "w toku",
      trigger,
      sources: null,
      eventId: `cron-${day}`,
    });
    if (reservation.duplicate) return reservation;
    reserved = reservation.briefing;
  }

  const [pogoda, kursy, wiadomosci] = await Promise.all([
    Promise.all(BRIEFING_CONFIG.miasta.map((miasto) => pobierzPogode(miasto))),
    Promise.all(BRIEFING_CONFIG.waluty.map((kod) => pobierzKurs(kod))),
    Promise.all(BRIEFING_CONFIG.tematy.map((temat) => pobierzWiadomosci(temat, BRIEFING_CONFIG.wiadomosciNaTemat))),
  ]);
  const zrodla: Zrodla = { pogoda, kursy, wiadomosci };
  const { lines, missing } = dataLines(zrodla);
  const all = [...pogoda, ...kursy, ...wiadomosci];
  const okCount = all.filter((item) => !isError(item)).length;
  const sources = { dzien: day, pobrano: teraz(), model: briefingModelId(), brakuje: missing, ...zrodla };

  const save = async (content: string, status: BriefingStatus): Promise<SaveResult> => {
    if (reserved) return { briefing: await updateBriefing(reserved.id, { content, status, sources }), duplicate: false };
    return insertBriefing({ content, status, trigger, sources });
  };

  // Żadne źródło nie odpowiedziało: zapisujemy błąd z przyczyną i nie wywołujemy modelu.
  if (okCount === 0) {
    return save(`Briefing nie powstał: żadne źródło danych nie odpowiedziało.\n\nBrakuje:\n- ${missing.join("\n- ")}`, "błąd");
  }

  let summary: string;
  try {
    const { text } = await generateText({
      model: briefingModel(),
      instructions: SUMMARY_INSTRUCTIONS,
      prompt: `Dane na dziś (${day}):\n${JSON.stringify({ dane: lines, wiadomosci: newsSection(zrodla), brakuje: missing }, null, 2)}`,
      maxRetries: 1,
    });
    summary = text.trim();
    if (!summary) throw new Error("pusta odpowiedź");
  } catch (error) {
    console.error("Model briefingu nie odpowiedział:", error);
    return save(
      `Briefing nie powstał: model nie odpowiedział. Dane zostały pobrane i są zapisane w źródłach.\n\nDane\n- ${lines.join("\n- ")}`,
      "błąd",
    );
  }

  const parts = [`Podsumowanie\n${summary}`, `Dane (spisane przez aplikację)\n- ${lines.join("\n- ")}`];
  if (missing.length) parts.push(`Brakuje\n- ${missing.join("\n- ")}`);
  const news = newsSection(zrodla);
  if (news) parts.push(news);
  return save(parts.join("\n\n"), missing.length ? "częściowy" : "ok");
}

// Ostatnie zdarzenie testowe z panelu na stronie /briefings (do testu powtórki).
export async function latestTestEvent(): Promise<unknown | null> {
  const { data } = await supabase()
    .from("briefings")
    .select("sources")
    .like("event_id", "test-%")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const sources = (data as { sources?: { zdarzenie?: unknown } } | null)?.sources;
  return sources?.zdarzenie ?? null;
}
