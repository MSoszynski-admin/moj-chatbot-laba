import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { BriefingError, listBriefings, warsawTime, type Briefing } from "@/lib/briefings";
import { isDatabaseConfigured } from "@/lib/supabase";
import { getAuth } from "@/lib/supabase-server";
import styles from "../page.module.css";
import { TestPanel } from "./test-panel";

// Briefingi (lekcja 9): wszystko, co agent zrobił sam. Poranne podsumowania (cron albo ręcznie)
// i reakcje na zdarzenia (webhook). Wpisy są wspólne dla wszystkich zalogowanych osób.

const TRIGGER_LABEL: Record<string, string> = { cron: "cron", "ręcznie": "ręcznie", webhook: "webhook" };

function StatusBadge({ status }: { status: string }) {
  const bad = status === "błąd";
  return <span className={bad ? styles.statusBad : styles.status}>{status}</span>;
}

// Treść wpisu: zwykły tekst, a linia z samym adresem staje się klikalnym linkiem do artykułu.
function Content({ text }: { text: string }) {
  return (
    <div className={styles.briefingContent}>
      {text.split("\n").map((line, index) => {
        const url = line.trim();
        if (/^https?:\/\/\S+$/.test(url)) {
          return (
            <div key={index}>
              {"   "}
              <a href={url} target="_blank" rel="noopener noreferrer">
                otwórz artykuł
              </a>
            </div>
          );
        }
        return <div key={index}>{line || "\u00a0"}</div>;
      })}
    </div>
  );
}

function Item({ item }: { item: Briefing }) {
  const firstLine =
    item.content
      .split("\n")
      .find((line) => line.trim() && line.trim() !== "Podsumowanie" && !line.startsWith("Zdarzenie ")) ?? "";
  return (
    <li className={styles.card}>
      <details>
        <summary className={styles.briefingSummary}>
          <span className={styles.briefingTime}>{warsawTime(item.created_at)} (czas polski)</span>{" "}
          <span className={styles.label}>{TRIGGER_LABEL[item.trigger_type] ?? item.trigger_type}</span>{" "}
          <StatusBadge status={item.status} />
          {item.event_id ? <span className={styles.small}>{item.event_id}</span> : null}
          <span className={styles.briefingPreview}>{firstLine.slice(0, 180)}</span>
        </summary>
        <Content text={item.content} />
      </details>
    </li>
  );
}

async function Gate() {
  // Najpierw sprawdzamy, kto jest zalogowany. Dopiero potem serwer czyta tabelę kluczem secret.
  const auth = await getAuth();
  if (!auth) redirect("/login?next=%2Fbriefings");

  let briefings: Briefing[] = [];
  let problem = "";
  if (!isDatabaseConfigured()) problem = "Baza nie jest podłączona: brakuje SUPABASE_URL albo SUPABASE_SECRET_KEY.";
  else {
    try {
      briefings = await listBriefings(20);
    } catch (error) {
      problem = error instanceof BriefingError ? error.message : "Nie udało się wczytać raportów.";
    }
  }

  return (
    <>
      <TestPanel />
      <h2 className={styles.sectionTitle}>Ostatnie wpisy (najwyżej 20)</h2>
      {problem ? <p className={styles.error}>{problem}</p> : null}
      {!problem && briefings.length === 0 ? <p className={styles.small}>Nie ma jeszcze żadnych raportów.</p> : null}
      <ul className={styles.briefingList}>
        {briefings.map((item) => (
          <Item key={item.id} item={item} />
        ))}
      </ul>
    </>
  );
}

export default function BriefingsPage() {
  return (
    <main className={styles.page}>
      <header>
        <h1 className={styles.title}>Briefingi</h1>
        <nav className={styles.nav}>
          <Link href="/">← Wróć do czatu</Link>
          <Link href="/misje">Misje</Link>
        </nav>
      </header>
      <p className={styles.small}>
        Poranny briefing powstaje sam codziennie między 6:00 a 7:00 czasu polskiego (cron na Vercel, 5:00 UTC).
        Webhook zapisuje tu reakcje na zdarzenia z innych systemów. Agent niczego nie wysyła.
      </p>
      <Suspense fallback={<p className={styles.waiting}>Ładowanie…</p>}>
        <Gate />
      </Suspense>
    </main>
  );
}
