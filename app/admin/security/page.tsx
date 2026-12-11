import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { isAdmin, logSecurityEvent } from "@/lib/security";
import { MESSAGES } from "@/lib/security-rules";
import { DATABASE_MISSING, isDatabaseConfigured, supabase } from "@/lib/supabase";
import { getAuth } from "@/lib/supabase-server";
import { dailyTokenLimit, hourLimit } from "@/lib/usage";
import { nextWarsawMidnight, startOfWarsawDay } from "@/lib/usage-limits";
import styles from "../../page.module.css";

// Panel bezpieczeństwa (lekcja 10): logi blokad, alerty i top użytkowników według tokenów z dzisiaj.
// Dostęp ma tylko zalogowana osoba z e-mailem z ADMIN_EMAILS; sprawdzamy to na serwerze, zanim odczytamy dane.
// Obie tabele (security_events, api_usage) czytamy kluczem secret dopiero po tym sprawdzeniu.

type EventRow = { id: number; created_at: string; user_email: string | null; kind: string; reason: string };
type UsageRow = { user_email: string | null; user_id: string; input_tokens: number; output_tokens: number; created_at: string };

const LIMIT_KINDS = ["limit godzinowy", "limit dzienny"];

function warsaw(iso: string | Date, withDate = true): string {
  return new Date(iso).toLocaleString("pl-PL", {
    timeZone: "Europe/Warsaw",
    ...(withDate ? { dateStyle: "short" as const } : {}),
    timeStyle: "short",
  });
}

// Na zrzut: ?ukryj=1 zasłania adresy e-mail (zostaje pierwsza litera i domena).
function mask(email: string | null, hide: boolean): string {
  if (!email) return "brak";
  if (!hide) return email;
  const [name, domain] = email.split("@");
  return `${name.charAt(0)}***@${domain ?? ""}`;
}

async function Panel({ hide }: { hide: boolean }) {
  const auth = await getAuth();
  if (!auth) redirect("/login?next=%2Fadmin%2Fsecurity");
  if (!isAdmin(auth)) {
    await logSecurityEvent(auth, "brak dostępu", "strona /admin/security", 10);
    return <p className={styles.error}>{MESSAGES.noAdmin}</p>;
  }
  if (!isDatabaseConfigured()) return <p className={styles.error}>{DATABASE_MISSING}</p>;

  const now = new Date();
  const dayStart = startOfWarsawDay(now);
  const renew = nextWarsawMidnight(now);
  const daily = dailyTokenLimit();
  const db = supabase();
  const [events, usage, eventsToday] = await Promise.all([
    db.from("security_events").select("id, created_at, user_email, kind, reason").order("created_at", { ascending: false }).limit(50),
    db.from("api_usage").select("user_email, user_id, input_tokens, output_tokens, created_at").gte("created_at", dayStart.toISOString()),
    db.from("security_events").select("user_email, kind").gte("created_at", dayStart.toISOString()),
  ]);
  if (events.error || usage.error || eventsToday.error) {
    return <p className={styles.error}>Nie udało się wczytać danych panelu. Sprawdź tabele security_events i api_usage w Supabase.</p>;
  }

  // Top użytkowników według tokenów zużytych dziś.
  const perUser = new Map<string, { email: string | null; tokens: number; calls: number }>();
  for (const row of usage.data as UsageRow[]) {
    const entry = perUser.get(row.user_id) ?? { email: row.user_email, tokens: 0, calls: 0 };
    entry.tokens += (row.input_tokens ?? 0) + (row.output_tokens ?? 0);
    entry.calls += 1;
    perUser.set(row.user_id, entry);
  }
  const top = [...perUser.values()].sort((a, b) => b.tokens - a.tokens).slice(0, 10);

  // Alerty: kto dziś przekroczył limit i kto zużył co najmniej 80% dziennego limitu.
  const alerts: { email: string | null; text: string }[] = [];
  const limitHits = new Map<string, Set<string>>();
  for (const row of eventsToday.data as { user_email: string | null; kind: string }[]) {
    if (!LIMIT_KINDS.includes(row.kind)) continue;
    const key = row.user_email ?? "brak";
    limitHits.set(key, (limitHits.get(key) ?? new Set()).add(row.kind));
  }
  for (const [email, kinds] of limitHits) alerts.push({ email, text: `przekroczony: ${[...kinds].join(", ")}` });
  for (const user of top) {
    if (user.tokens >= daily * 0.8) {
      alerts.push({ email: user.email, text: `zużył ${Math.round((user.tokens / daily) * 100)}% dziennego limitu tokenów` });
    }
  }

  const blockedToday = (eventsToday.data as { kind: string }[]).length;
  const hoursLeft = Math.floor((renew.getTime() - now.getTime()) / 3_600_000);
  const minutesLeft = Math.ceil(((renew.getTime() - now.getTime()) % 3_600_000) / 60_000);

  return (
    <>
      <p className={styles.small}>
        Limity: {hourLimit()} wywołań na godzinę i {daily.toLocaleString("pl-PL")} tokenów dziennie na osobę. Bieżący dzień
        liczony od {warsaw(dayStart)} (czas polski), odnowienie o {warsaw(renew)}, za {hoursLeft} h {minutesLeft} min.
        Zablokowane próby dziś: {blockedToday}.{" "}
        {hide ? <Link href="/admin/security">Pokaż adresy</Link> : <Link href="/admin/security?ukryj=1">Ukryj adresy do zrzutu</Link>}
      </p>

      <h2 className={styles.sectionTitle}>Alerty (dziś)</h2>
      {alerts.length === 0 ? (
        <p className={styles.small}>Brak alertów: nikt dziś nie przekroczył limitu ani nie zbliżył się do 80% limitu dziennego.</p>
      ) : (
        <ul className={styles.briefingList}>
          {alerts.map((alert, index) => (
            <li key={index} className={styles.card}>
              <span className={styles.statusBad}>alert</span> {mask(alert.email, hide)}: {alert.text}
            </li>
          ))}
        </ul>
      )}

      <h2 className={styles.sectionTitle}>Top użytkowników według tokenów (dziś)</h2>
      {top.length === 0 ? (
        <p className={styles.small}>Dziś nikt jeszcze nie wywołał modelu.</p>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Użytkownik</th>
                <th>Tokeny</th>
                <th>Wywołania</th>
                <th>Limit dzienny</th>
              </tr>
            </thead>
            <tbody>
              {top.map((user, index) => (
                <tr key={index}>
                  <td>{mask(user.email, hide)}</td>
                  <td>{user.tokens.toLocaleString("pl-PL")}</td>
                  <td>{user.calls}</td>
                  <td>{Math.round((user.tokens / daily) * 100)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h2 className={styles.sectionTitle}>Logi: 50 ostatnich zdarzeń</h2>
      {(events.data as EventRow[]).length === 0 ? (
        <p className={styles.small}>Nie ma jeszcze żadnych zablokowanych prób.</p>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Czas (polski)</th>
                <th>Rodzaj</th>
                <th>Powód</th>
                <th>Użytkownik</th>
              </tr>
            </thead>
            <tbody>
              {(events.data as EventRow[]).map((event) => (
                <tr key={event.id}>
                  <td>{warsaw(event.created_at)}</td>
                  <td>
                    <span className={LIMIT_KINDS.includes(event.kind) ? styles.statusBad : styles.status}>{event.kind}</span>
                  </td>
                  <td>{event.reason}</td>
                  <td>{mask(event.user_email, hide)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function SecurityPage({ searchParams }: { searchParams: Search }) {
  return (
    <main className={styles.page}>
      <header>
        <h1 className={styles.title}>Bezpieczeństwo</h1>
        <nav className={styles.nav}>
          <Link href="/">← Wróć do czatu</Link>
          <Link href="/briefings">Briefingi</Link>
        </nav>
      </header>
      <Suspense fallback={<p className={styles.waiting}>Ładowanie…</p>}>
        <Hidden searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Hidden({ searchParams }: { searchParams: Search }) {
  const params = await searchParams;
  return <Panel hide={params.ukryj === "1"} />;
}
