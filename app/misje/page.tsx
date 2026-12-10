import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { missionList } from "@/lib/missions";
import { getAuth } from "@/lib/supabase-server";
import styles from "../page.module.css";
import { MissionForm } from "./mission-form";

// Misje (lekcja 8): zadania od danych wejściowych do gotowego wyniku.
// Lista misji i ich kontrakty są w lib/missions.ts, endpoint w app/api/misje/route.ts.

async function Missions() {
  const auth = await getAuth();
  if (!auth) redirect("/login?next=%2Fmisje");
  return <MissionForm missions={missionList()} />;
}

export default function MissionsPage() {
  return (
    <main className={styles.page}>
      <header>
        <h1 className={styles.title}>Misje</h1>
        <nav className={styles.nav}>
          <Link href="/">← Wróć do czatu</Link>
          <Link href="/email-triage">Triage</Link>
        </nav>
      </header>
      <p className={styles.small}>
        Agent niczego nie wysyła. Wynik to tekst do przeczytania i sprawdzenia przez człowieka. Nie wklejaj prawdziwych
        danych osobowych.
      </p>
      <Suspense fallback={<p className={styles.waiting}>Ładowanie…</p>}>
        <Missions />
      </Suspense>
    </main>
  );
}
