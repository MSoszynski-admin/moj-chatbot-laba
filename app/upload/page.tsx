import { Suspense } from "react";
import Link from "next/link";
import { listDocuments, type DocumentRow } from "@/lib/knowledge";
import { hasSession } from "@/lib/session";
import { DATABASE_ERROR, DATABASE_MISSING, isDatabaseConfigured } from "@/lib/supabase";
import { LoginForm } from "../login-form";
import styles from "../page.module.css";
import { DeleteDocument, UploadForm } from "./upload-form";

// Baza wiedzy (lekcja 6): wklejony dokument dzielimy na fragmenty, każdy dostaje embedding
// i trafia do tabeli chunks. Agent szuka w nich narzędziem searchKnowledge.

function formatDate(value: string) {
  return new Date(value).toLocaleString("pl-PL", {
    timeZone: "Europe/Warsaw",
    dateStyle: "short",
    timeStyle: "short",
  });
}

async function Knowledge() {
  if (!(await hasSession())) return <LoginForm />;
  if (!isDatabaseConfigured()) return <p className={styles.error}>{DATABASE_MISSING}</p>;

  let documents: DocumentRow[];
  try {
    documents = await listDocuments();
  } catch (error) {
    console.error("Nie udało się wczytać dokumentów:", error);
    return <p className={styles.error}>{DATABASE_ERROR}</p>;
  }

  return (
    <>
      <UploadForm existingTitles={documents.map((doc) => doc.title)} />

      <h2 className={styles.loginTitle}>Dokumenty w bazie ({documents.length})</h2>
      {documents.length === 0 ? (
        <p className={styles.waiting}>Baza wiedzy jest pusta. Dodaj pierwszy dokument, np. cennik.</p>
      ) : (
        <ul className={styles.list}>
          {documents.map((doc) => (
            <li key={doc.id}>
              <strong>{doc.title}</strong>
              <span className={styles.small}>
                wersja z {formatDate(doc.createdAt)} · fragmentów: {doc.chunks}
              </span>
              <DeleteDocument id={doc.id} title={doc.title} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export default function UploadPage() {
  return (
    <main className={styles.page}>
      <header>
        <h1 className={styles.title}>Baza wiedzy Studio Nova</h1>
        <nav className={styles.nav}>
          <Link href="/">← Wróć do czatu</Link>
          <Link href="/history">Historia</Link>
        </nav>
      </header>
      <p className={styles.small}>
        Dane fikcyjnej firmy Studio Nova. Nie wklejaj danych osobowych ani poufnych dokumentów.
      </p>
      <Suspense fallback={<p className={styles.waiting}>Ładowanie…</p>}>
        <Knowledge />
      </Suspense>
    </main>
  );
}
