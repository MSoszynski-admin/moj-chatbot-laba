import { Suspense } from "react";
import Link from "next/link";
import { listConversations, type ConversationRow } from "@/lib/conversations";
import { hasSession } from "@/lib/session";
import { DATABASE_ERROR, DATABASE_MISSING, isDatabaseConfigured } from "@/lib/supabase";
import { LoginForm } from "../login-form";
import styles from "../page.module.css";

// Historia rozmów (lekcja 5): lista zapisanych rozmów, najnowsze na górze.
// Kliknięcie otwiera rozmowę w czacie (/?c=numer); kolejne wiadomości dopisują się do niej.

function formatDate(value: string) {
  return new Date(value).toLocaleString("pl-PL", {
    timeZone: "Europe/Warsaw",
    dateStyle: "short",
    timeStyle: "short",
  });
}

function messagesWord(count: number) {
  return count === 1 ? "wiadomość" : "wiadomości";
}

async function History() {
  if (!(await hasSession())) return <LoginForm />;

  if (!isDatabaseConfigured()) return <p className={styles.error}>{DATABASE_MISSING}</p>;

  let rows: ConversationRow[];
  try {
    rows = await listConversations();
  } catch (error) {
    console.error("Nie udało się wczytać historii:", error);
    return <p className={styles.error}>{DATABASE_ERROR}</p>;
  }

  return (
    <>
      <div className={styles.chatBar}>
        <span className={styles.small}>Zapisanych rozmów: {rows.length}</span>
        <Link className={styles.ghost} href="/?nowa=1">
          Nowa rozmowa
        </Link>
      </div>
      {rows.length === 0 ? (
        <p className={styles.waiting}>Nie ma jeszcze zapisanych rozmów. Napisz pierwszą wiadomość w czacie.</p>
      ) : (
        <ul className={styles.list}>
          {rows.map((row) => (
            <li key={row.id}>
              <Link href={`/?c=${row.id}`}>{row.title}</Link>
              <span className={styles.small}>
                nr {row.id} · {formatDate(row.createdAt)} · {row.messages} {messagesWord(row.messages)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export default function HistoryPage() {
  return (
    <main className={styles.page}>
      <header>
        <h1 className={styles.title}>Historia rozmów</h1>
        <nav className={styles.nav}>
          <Link href="/">← Wróć do czatu</Link>
        </nav>
      </header>
      <Suspense fallback={<p className={styles.waiting}>Ładowanie…</p>}>
        <History />
      </Suspense>
    </main>
  );
}
