import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getAuth } from "@/lib/supabase-server";
import styles from "../page.module.css";
import { TriageForm } from "./triage-form";

// Triage maili (lekcja 8): wklejone maile, a w wyniku karty z kategorią, priorytetem i szkicem.
// Zasady dla modelu są w lib/triage.ts, endpoint w app/api/triage/route.ts.

async function Gate() {
  const auth = await getAuth();
  if (!auth) redirect("/login?next=%2Femail-triage");
  return <TriageForm />;
}

export default function TriagePage() {
  return (
    <main className={styles.page}>
      <header>
        <h1 className={styles.title}>Triage maili</h1>
        <nav className={styles.nav}>
          <Link href="/">← Wróć do czatu</Link>
          <Link href="/misje">Misje</Link>
        </nav>
      </header>
      <p className={styles.small}>
        Agent sortuje i pisze szkice. Niczego nie wysyła: każdy szkic czytasz i zatwierdzasz sam. Wklejaj maile wymyślone
        albo bez danych osobowych.
      </p>
      <Suspense fallback={<p className={styles.waiting}>Ładowanie…</p>}>
        <Gate />
      </Suspense>
    </main>
  );
}
