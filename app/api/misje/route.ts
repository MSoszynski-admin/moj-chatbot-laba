import { Output, generateText, isStepCount } from "ai";
import { checkDates } from "@/lib/calendar";
import {
  COMPARISON_RESEARCH_INSTRUCTIONS,
  COMPARISON_TABLE_INSTRUCTIONS,
  INQUIRY_INSTRUCTIONS,
  MAX_CRITERIA,
  MIN_CRITERIA,
  NO_DATA,
  REPORT_RESEARCH_INSTRUCTIONS,
  REPORT_WRITE_INSTRUCTIONS,
  comparisonSchema,
  findMission,
  inquirySchema,
  reportSchema,
  type MissionResult,
  type SourceLink,
} from "@/lib/missions";
import { agentModelId, chatModel, isModelConfigured, webSearchTool } from "@/lib/model";
import { getAuth, unauthorized } from "@/lib/supabase-server";
import { checkUsage, createMeter, meter, recordTokens } from "@/lib/usage";

export const maxDuration = 120; // misja to kilka wywołań modelu i wyszukiwanie w sieci

const RESEARCH_STEPS = 4; // limit kroków agenta przy zbieraniu informacji (wyszukiwanie + notatka)

// Błąd z komunikatem, który można pokazać użytkownikowi.
class MissionError extends Error {}

type Stamp = { wykonano: string; model: string };

// Strona /misje: wybrana misja i pola formularza, a w odpowiedzi wynik na ekranie.
// Endpoint niczego nie zapisuje i niczego nie wysyła.
export async function POST(req: Request) {
  // Najpierw zalogowana osoba. Bez niej nie dotykamy modelu.
  const auth = await getAuth();
  if (!auth) return unauthorized();

  // Limity użycia (lekcja 10): przed walidacją i przed modelem.
  const grant = await checkUsage(auth, "misje");
  if (!grant.ok) return Response.json({ error: grant.message }, { status: grant.status });

  if (!isModelConfigured()) {
    return Response.json({ error: "Brak OPENROUTER_API_KEY w konfiguracji." }, { status: 503 });
  }

  const body = await req.json().catch(() => null);
  const mission = findMission(body?.mission);
  if (!mission) return Response.json({ error: "Nie ma takiej misji. Wybierz misję z listy." }, { status: 400 });

  // Pola sprawdza serwer: wymagane muszą być wypełnione, każde mieści się w limicie znaków.
  const values: Record<string, string> = {};
  for (const field of mission.fields) {
    const raw = body?.values?.[field.name];
    const value = typeof raw === "string" ? raw.trim() : "";
    if (!value && !("optional" in field && field.optional)) {
      return Response.json({ error: `Wypełnij pole „${field.label}”.` }, { status: 400 });
    }
    if (value.length > field.maxLength) {
      return Response.json({ error: `Pole „${field.label}” jest za długie (limit ${field.maxLength} znaków).` }, { status: 400 });
    }
    values[field.name] = value;
  }

  const stamp: Stamp = { wykonano: new Date().toISOString(), model: agentModelId() };
  const usage = createMeter();
  try {
    const result: MissionResult = await usage.run(() => {
      if (mission.id === "raport") return runReport(stamp, values.temat);
      if (mission.id === "porownanie") return runComparison(stamp, values);
      return runInquiry(stamp, values.mail);
    });
    await recordTokens(grant.usageId, stamp.model, usage.usage);
    return Response.json(result);
  } catch (error) {
    await recordTokens(grant.usageId, stamp.model, usage.usage);
    if (error instanceof MissionError) return Response.json({ error: error.message }, { status: 400 });
    console.error(`Misja „${mission.name}” się nie udała:`, error);
    return Response.json({ error: "Misja się nie udała. Spróbuj ponownie za chwilę." }, { status: 502 });
  }
}

// Źródła bierzemy z wyników wyszukiwania (result.sources), a nie z tekstu modelu.
// Zostają tylko adresy stron (http/https), każdy raz, ponumerowane od 1.
function sourceLinks(sources: Awaited<ReturnType<typeof generateText>>["sources"]): SourceLink[] {
  const links = new Map<string, SourceLink>();
  for (const source of sources) {
    if (source.sourceType !== "url") continue;
    if (!/^https?:\/\//i.test(source.url) || links.has(source.url)) continue;
    links.set(source.url, { numer: links.size + 1, url: source.url, title: source.title?.trim() || source.url });
  }
  return [...links.values()];
}

function sourceList(sources: SourceLink[]): string {
  return sources.map((source) => `[${source.numer}] ${source.title} (${source.url})`).join("\n");
}

// Krok 1 raportu i porównania: agent szuka w internecie i pisze notatkę roboczą.
async function research(instructions: string, prompt: string) {
  const result = await generateText({
    model: chatModel(),
    instructions,
    prompt,
    tools: { wyszukiwanie: webSearchTool(5) },
    stopWhen: isStepCount(RESEARCH_STEPS),
  });
  meter(result.totalUsage);
  return { text: result.text.trim(), sources: sourceLinks(result.sources) };
}

// Misja „Raport”: wyszukiwanie, potem raport w ustalonych polach z numerami źródeł.
async function runReport(stamp: Stamp, topic: string): Promise<MissionResult> {
  const notes = await research(REPORT_RESEARCH_INSTRUCTIONS, `Temat raportu: ${topic}`);
  if (!notes.text || notes.sources.length === 0) {
    return {
      ...stamp,
      kind: "raport",
      podsumowanie: "Wyszukiwanie nie zwróciło źródeł, więc raport nie powstał. Spróbuj innego sformułowania tematu.",
      fakty: [],
      nieustalone: ["Cały temat: brak źródeł z wyszukiwania."],
      wnioski: [],
      sources: [],
      pominieteFakty: 0,
    };
  }

  const { output, totalUsage } = await generateText({
    model: chatModel(),
    instructions: REPORT_WRITE_INSTRUCTIONS,
    prompt: `Temat: ${topic}\n\nŹródła:\n${sourceList(notes.sources)}\n\nNotatka robocza:\n${notes.text}`,
    output: Output.object({ schema: reportSchema, name: "raport" }),
  });
  meter(totalUsage);
  const checked = reportSchema.safeParse(output);
  if (!checked.success) throw new Error("Model zwrócił raport w złym formacie.");

  // Fakt musi wskazywać źródło z listy. Fakty z numerem spoza listy odrzucamy i liczymy.
  const valid = checked.data.fakty.filter((fakt) => notes.sources.some((source) => source.numer === fakt.zrodlo));
  return {
    ...stamp,
    kind: "raport",
    podsumowanie: checked.data.podsumowanie,
    fakty: valid,
    nieustalone: checked.data.nieustalone,
    wnioski: checked.data.wnioski,
    sources: notes.sources,
    pominieteFakty: checked.data.fakty.length - valid.length,
  };
}

// Misja „Porównanie trzech firm”: wyszukiwanie, potem tabela w ustalonych polach.
async function runComparison(stamp: Stamp, values: Record<string, string>): Promise<MissionResult> {
  const firmy = [values.firma1, values.firma2, values.firma3];
  const kryteria = values.kryteria
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  if (kryteria.length < MIN_CRITERIA || kryteria.length > MAX_CRITERIA) {
    throw new MissionError(`Podaj od ${MIN_CRITERIA} do ${MAX_CRITERIA} kryteriów, oddzielonych przecinkami.`);
  }
  const dlaKogo = values.dla_kogo || null;

  const task = [
    "Firmy (w tej kolejności):",
    ...firmy.map((firma, index) => `${index + 1}. ${firma}`),
    "Kryteria (w tej kolejności):",
    ...kryteria.map((kryterium, index) => `${index + 1}. ${kryterium}`),
    dlaKogo ? `Dla kogo wybieramy: ${dlaKogo}` : "Dla kogo wybieramy: nie podano",
  ].join("\n");

  const notes = await research(COMPARISON_RESEARCH_INSTRUCTIONS, task);
  if (!notes.text) throw new Error("Model nie zwrócił informacji o firmach.");

  const { output, totalUsage } = await generateText({
    model: chatModel(),
    instructions: COMPARISON_TABLE_INSTRUCTIONS,
    prompt: `${task}\n\nNotatka robocza:\n${notes.text}`,
    output: Output.object({ schema: comparisonSchema, name: "porownanie" }),
  });
  meter(totalUsage);
  const checked = comparisonSchema.safeParse(output);
  if (!checked.success) throw new Error("Model zwrócił tabelę w złym formacie.");
  const table = checked.data;
  if (table.wiersze.length !== kryteria.length || table.wiersze.some((row) => row.wartosci.length !== firmy.length)) {
    throw new Error("Model zwrócił tabelę o złej liczbie wierszy albo kolumn.");
  }

  // Nazwy kryteriów i firm bierzemy z formularza, od modelu tylko treść komórek.
  const wiersze = table.wiersze.map((row, index) => ({
    kryterium: kryteria[index],
    wartosci: row.wartosci.map((value) => value.trim() || NO_DATA),
  }));

  // Reguła serwera: gdy ponad połowa komórek to „brak danych”, nie ma podstaw do rekomendacji.
  const cells = wiersze.flatMap((row) => row.wartosci);
  const missing = cells.filter((value) => value.toLowerCase().includes(NO_DATA)).length;
  const known = firmy.find((firma) => firma.toLowerCase() === table.rekomendacja.trim().toLowerCase());
  const tooThin = missing * 2 > cells.length;

  return {
    ...stamp,
    kind: "porownanie",
    firmy,
    dlaKogo,
    wiersze,
    rekomendacja: tooThin || !known ? null : known,
    uzasadnienie: tooThin
      ? `Brak podstaw do rekomendacji: ${missing} z ${cells.length} komórek to „${NO_DATA}”.`
      : table.uzasadnienie,
    sources: notes.sources,
  };
}

// Moja misja „Karta zapytania o wydarzenie”: wynik w ustalonych polach + kalendarz świąt dla dat.
async function runInquiry(stamp: Stamp, mail: string): Promise<MissionResult> {
  const { output, totalUsage } = await generateText({
    model: chatModel(),
    instructions: INQUIRY_INSTRUCTIONS,
    prompt: `<mail>\n${mail}\n</mail>`,
    output: Output.object({ schema: inquirySchema, name: "karta_zapytania" }),
  });
  meter(totalUsage);
  const checked = inquirySchema.safeParse(output);
  if (!checked.success) throw new Error("Model zwrócił kartę w złym formacie.");
  const data = checked.data;

  if (!data.czy_zapytanie) {
    return {
      ...stamp,
      kind: "brak_danych",
      prosba: data.prosba.trim() || "To nie wygląda na zapytanie o wydarzenie. Wklej cały mail z zapytaniem.",
    };
  }

  const value = (text: string) => text.trim() || NO_DATA;
  const calendar = await checkDates(data.terminy);
  return {
    ...stamp,
    kind: "zapytanie",
    karta: [
      { pole: "Klient", wartosc: value(data.klient) },
      { pole: "Kontakt", wartosc: value(data.kontakt) },
      { pole: "Rodzaj wydarzenia", wartosc: value(data.rodzaj) },
      { pole: "Miejsce", wartosc: value(data.miejsce) },
      { pole: "Liczba osób", wartosc: value(data.liczba_osob) },
      { pole: "Budżet", wartosc: value(data.budzet) },
      { pole: "Termin odpowiedzi", wartosc: value(data.termin_odpowiedzi) },
    ],
    terminy: calendar.terminy,
    kalendarzZrodlo: calendar.zrodlo,
    brakuje: data.brakuje,
    ryzyka: data.ryzyka,
    szkic: data.szkic,
  };
}
