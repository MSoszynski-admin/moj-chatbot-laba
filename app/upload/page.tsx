import { Suspense } from "react";
import Link from "next/link";
import { listDocuments, type DocumentRow } from "@/lib/knowledge";
import { redirect } from "next/navigation";
import { getAuth } from "@/lib/supabase-server";
import { isAdmin, logSecurityEvent } from "@/lib/security";
import { MESSAGES } from "@/lib/security-rules";
import { DATABASE_ERROR, DATABASE_MISSING, isDatabaseConfigured } from "@/lib/supabase";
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
  const auth = await getAuth();
  if (!auth) redirect("/login");
  // Bazę wiedzy zmienia tylko administrator (ADMIN_EMAILS), sprawdzane na serwerze (lekcja 10).
  if (!isAdmin(auth)) {
    await logSecurityEvent(auth, "brak dostępu", "strona /upload", 10);
    return <p className={styles.error}>{MESSAGES.noAdmin}</p>;
  }

  let documents: DocumentRow[];
  try {
    documents = await listDocuments(auth.db);
  } catch (error) {
    console.error("Nie udało się wczytać dokumentów:", error);
    return <p className={styles.error}>{DATABASE_ERROR}</p>;
  }

  return (
    <>
      {isDatabaseConfigured() ? (
        <UploadForm existingTitles={documents.map((doc) => doc.title)} />
      ) : (
        <p className={styles.error}>{DATABASE_MISSING} Dokumenty poniżej można przeszukiwać w czacie.</p>
      )}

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
