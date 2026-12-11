// Czysta logika limitów (lekcja 10), bez bazy i bez modelu, więc da się ją przetestować
// (tests/limits.test.mts). Licznik z bazy podaje lib/usage.ts.

export type LimitDecision =
  | { ok: true }
  | { ok: false; kind: "limit godzinowy" | "limit dzienny"; message: string; retryMinutes: number };

const DAY_MS = 24 * 60 * 60_000;

// Przesunięcie strefy Europe/Warsaw w danej chwili, w minutach (zimą 60, latem 120).
function warsawOffsetMinutes(at: Date): number {
  const label = at.toLocaleString("en-US", { timeZone: "Europe/Warsaw", timeZoneName: "shortOffset" });
  const match = label.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/);
  if (!match) return 60;
  const minutes = Number(match[2]) * 60 + Number(match[3] ?? 0);
  return match[1] === "-" ? -minutes : minutes;
}

/** Północ czasu polskiego dla dnia, w którym jest podana chwila (jako chwila w UTC). */
export function startOfWarsawDay(now: Date): Date {
  const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Warsaw" }).format(now); // RRRR-MM-DD
  const midnightUtc = Date.parse(`${day}T00:00:00Z`);
  // Przesunięcie bierzemy dla północy tego dnia (zmiana czasu jest w nocy, ale nie o północy).
  const offset = warsawOffsetMinutes(new Date(midnightUtc));
  return new Date(midnightUtc - offset * 60_000);
}

/** Najbliższa północ czasu polskiego, czyli chwila odnowienia limitu dziennego. */
export function nextWarsawMidnight(now: Date): Date {
  return startOfWarsawDay(new Date(startOfWarsawDay(now).getTime() + DAY_MS + 3 * 60 * 60_000));
}

function minutesWord(n: number): string {
  if (n === 1) return "minutę";
  const few = n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14);
  return few ? "minuty" : "minut";
}

export function evaluateLimits(input: {
  now: Date;
  callsLastHour: Date[]; // chwile przyjętych wywołań z ostatnich 60 minut
  tokensToday: number; // suma tokenów od północy czasu polskiego
  hourLimit: number;
  dailyLimit: number;
}): LimitDecision {
  const { now, callsLastHour, tokensToday, hourLimit, dailyLimit } = input;

  if (tokensToday >= dailyLimit) {
    const renew = nextWarsawMidnight(now);
    const minutes = Math.max(1, Math.ceil((renew.getTime() - now.getTime()) / 60_000));
    const time = renew.toLocaleTimeString("pl-PL", { timeZone: "Europe/Warsaw", hour: "2-digit", minute: "2-digit" });
    return {
      ok: false,
      kind: "limit dzienny",
      retryMinutes: minutes,
      message: `Dzienny limit ${dailyLimit} tokenów się skończył. Odnowi się o ${time} czasu polskiego (za ${minutes} ${minutesWord(minutes)}).`,
    };
  }

  const hourAgo = now.getTime() - 60 * 60_000;
  const recent = callsLastHour.filter((at) => at.getTime() > hourAgo).sort((a, b) => a.getTime() - b.getTime());
  if (recent.length >= hourLimit) {
    // Miejsce zwolni się, gdy najstarsze z ostatnich wywołań wyjdzie poza okno 60 minut.
    const freeAt = recent[recent.length - hourLimit].getTime() + 60 * 60_000;
    const minutes = Math.max(1, Math.ceil((freeAt - now.getTime()) / 60_000));
    return {
      ok: false,
      kind: "limit godzinowy",
      retryMinutes: minutes,
      message: `Limit ${hourLimit} wywołań na godzinę wyczerpany. Spróbuj ponownie za ${minutes} ${minutesWord(minutes)}.`,
    };
  }
  return { ok: true };
}
