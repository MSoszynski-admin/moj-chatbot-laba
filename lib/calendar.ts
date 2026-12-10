import { pobierzSwieta, teraz } from "@/lib/sources";
import type { CalendarDay, CheckedDate } from "@/lib/missions";

// Sprawdzanie dat z zapytania o wydarzenie (misja „Karta zapytania o wydarzenie”).
// Dzień tygodnia liczymy sami, a święta państwowe w Polsce bierzemy z Nager.Date.

const DNI = ["niedziela", "poniedziałek", "wtorek", "środa", "czwartek", "piątek", "sobota"];
const MAX_DAYS = 14; // dłuższych zakresów nie rozpisujemy dzień po dniu
const NEAR = 3; // święto w odległości do 3 dni od terminu to sygnał długiego weekendu

function parseDate(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T12:00:00Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : date;
}

function iso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86_400_000);
}

export function weekday(value: string): string | null {
  const date = parseDate(value);
  return date ? DNI[date.getUTCDay()] : null;
}

export async function checkDates(
  terminy: { od: string; do: string; opis: string }[],
): Promise<{ terminy: CheckedDate[]; zrodlo: string | null }> {
  const years = new Set<number>();
  for (const termin of terminy) {
    for (const value of [termin.od, termin.do]) {
      const date = parseDate((value ?? "").trim());
      if (date) years.add(date.getUTCFullYear());
    }
  }

  // Święta pobieramy raz na rok; błąd źródła nie psuje karty, tylko dopisuje uwagę.
  const holidays = new Map<string, string>();
  const sourceErrors: string[] = [];
  for (const year of years) {
    const result = await pobierzSwieta("PL", year);
    if ("blad" in result) sourceErrors.push(result.blad);
    else for (const swieto of result.swieta) holidays.set(swieto.data, swieto.nazwaLokalna);
  }
  const zrodlo = years.size && sourceErrors.length < years.size ? `Nager.Date, pobrano ${teraz()}` : null;

  const checked = terminy.map((termin): CheckedDate => {
    const start = parseDate((termin.od ?? "").trim());
    const end = parseDate((termin.do ?? "").trim()) ?? start;
    if (!start || !end) {
      return { opis: termin.opis, od: null, do: null, dni: [], uwagi: ["Brak dokładnej daty w mailu: termin do ustalenia z klientem."] };
    }
    if (end < start) {
      return { opis: termin.opis, od: iso(start), do: iso(end), dni: [], uwagi: ["Data końca jest wcześniej niż data początku: do wyjaśnienia z klientem."] };
    }

    const dni: CalendarDay[] = [];
    for (let day = start; day <= end && dni.length < MAX_DAYS; day = addDays(day, 1)) {
      const value = iso(day);
      dni.push({ data: value, dzien: DNI[day.getUTCDay()], swieto: holidays.get(value) ?? null });
    }

    const uwagi: string[] = [];
    for (const day of dni) if (day.swieto) uwagi.push(`${day.data} (${day.dzien}) to święto: ${day.swieto}.`);
    for (let offset = 1; offset <= NEAR; offset += 1) {
      for (const day of [addDays(start, -offset), addDays(end, offset)]) {
        const name = holidays.get(iso(day));
        if (name) uwagi.push(`Blisko terminu: ${iso(day)} (${DNI[day.getUTCDay()]}) ${name}; możliwy długi weekend, wyższe ceny i mniej wolnych obiektów.`);
      }
    }
    if (dni.some((day) => day.dzien === "sobota" || day.dzien === "niedziela")) {
      uwagi.push("Termin obejmuje weekend.");
    }
    return { opis: termin.opis, od: iso(start), do: iso(end), dni, uwagi: [...new Set(uwagi)] };
  });

  if (sourceErrors.length) {
    for (const termin of checked) if (termin.dni.length) termin.uwagi.push(`Kalendarz świąt niedostępny: ${sourceErrors[0]}`);
  }
  return { terminy: checked, zrodlo };
}
