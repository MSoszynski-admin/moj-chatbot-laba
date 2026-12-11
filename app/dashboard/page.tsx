import { Suspense } from "react";
import Link from "next/link";
import { generateText } from "ai";
import { DEFAULT_AGENT_MODEL } from "@/lib/agent-tools";
import { isModelConfigured, openrouterProvider } from "@/lib/model";
import { redirect } from "next/navigation";
import { getAuth } from "@/lib/supabase-server";
import { checkUsage, recordTokens } from "@/lib/usage";
import { dzisiaj } from "@/lib/sources";
import { zbierzKarty, type Karta } from "@/lib/trip";
import styles from "../page.module.css";

// Asystent podróży (lekcja 4): pięć kart z pięciu źródeł (pogoda, waluty, święta, Wikipedia, czas)
// i krótkie podsumowanie od agenta. Karty korzystają z tych samych funkcji co narzędzia agenta (lib/sources.ts).
// Formularz wysyła miasto i datę w adresie, a serwer pobiera świeże dane przy każdym wejściu.

type Params = PageProps<"/dashboard">["searchParams"];

export default function DashboardPage({ searchParams }: PageProps<"/dashboard">) {
  return (
    <main className={styles.page}>
      <Suspense fallback={<p className={styles.waiting}>Ładuję…</p>}>
        <Gate searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Gate({ searchParams }: { searchParams: Params }) {
  // Najpierw sesja. Bez niej nie pobieramy żadnych danych.
  const auth = await getAuth();
  if (!auth) redirect("/login");

  const params = await searchParams;
  const miasto = typeof params.miasto === "string" ? params.miasto.trim() : "";
  const data = typeof params.data === "string" && params.data ? params.data : dzisiaj();

  return (
    <>
      <header>
        <h1 className={styles.title}>Asystent podróży</h1>
        <nav className={styles.nav}>
          <Link href="/">← Wróć do czatu</Link>
        </nav>
      </header>

      <form className={styles.form} action="/dashboard" method="get">
        <label>
          Dokąd jedziesz?
          <input className={styles.input} name="miasto" defaultValue={miasto} placeholder="np. Lizbona" maxLength={80} required />
        </label>
        <label>
          Kiedy?
          <input className={styles.input} name="data" type="date" defaultValue={data} required />
        </label>
        <button className={styles.send} type="submit">
          Sprawdź
        </button>
      </form>

      {miasto ? (
        <Suspense key={`${miasto}-${data}`} fallback={<p className={styles.waiting}>Ładuję dane z pięciu źródeł…</p>}>
          <Trip miasto={miasto} data={data} />
        </Suspense>
      ) : (
        <p className={styles.waiting}>Wpisz miasto i datę, a potem kliknij „Sprawdź”.</p>
      )}
    </>
  );
}

async function Trip({ miasto, data }: { miasto: string; data: string }) {
  const podroz = await zbierzKarty(miasto, data);
  if ("blad" in podroz) return <p className={styles.error}>{podroz.blad}</p>;

  return (
    <>
      <h2 className={styles.loginTitle}>
        {podroz.miejsce.nazwa}, {podroz.miejsce.kraj}: {podroz.data}
      </h2>

      <div className={styles.cards}>
        {podroz.karty.map((karta) => (
          <section key={karta.tytul} className={styles.card}>
            <span className={karta.ok ? styles.status : styles.statusBad}>{karta.ok ? "OK" : "Brak danych"}</span>
            <h2>{karta.tytul}</h2>
            <p className={karta.ok ? styles.value : styles.error}>
              {karta.ok ? karta.wartosc : `Brak danych: spróbuj odświeżyć. (${karta.wartosc})`}
            </p>
            {karta.szczegoly && <p>{karta.szczegoly}</p>}
            {karta.link && (
              <p>
                <a href={karta.link} target="_blank" rel="noreferrer">
                  Czytaj w Wikipedii
                </a>
              </p>
            )}
            <span className={styles.small}>
              źródło: {karta.zrodlo} · pobrano: {karta.pobrano}
            </span>
          </section>
        ))}
      </div>

      {/* Ten sam adres wysłany jeszcze raz: serwer pobiera dane ponownie i aktualizuje godziny. */}
      <form action="/dashboard" method="get">
        <input type="hidden" name="miasto" value={miasto} />
        <input type="hidden" name="data" value={podroz.data} />
        <button type="submit" className={styles.ghost}>
          Odśwież
        </button>
      </form>

      <section className={styles.card}>
        <h2>Podsumowanie od agenta</h2>
        <Suspense fallback={<p className={styles.waiting}>Agent pisze podsumowanie…</p>}>
          <Summary miasto={podroz.miejsce.nazwa} data={podroz.data} karty={podroz.karty} />
        </Suspense>
      </section>
    </>
  );
}

// Jedyna część dashboardu, która używa modelu AI. Dostaje wyłącznie dane z kart.
async function Summary({ miasto, data, karty }: { miasto: string; data: string; karty: Karta[] }) {
  if (!isModelConfigured()) {
    return <p className={styles.waiting}>Brak OPENROUTER_API_KEY w konfiguracji, podsumowanie jest niedostępne.</p>;
  }

  // Limity użycia (lekcja 10): podsumowanie to wywołanie modelu, więc liczy się do limitu tej osoby.
  const auth = await getAuth();
  if (!auth) return null;
  const grant = await checkUsage(auth, "dashboard");
  if (!grant.ok) return <p className={styles.error}>{grant.message}</p>;

  const dane = karty
    .map((karta) => `${karta.tytul}: ${karta.ok ? `${karta.wartosc}. ${karta.szczegoly ?? ""}` : "BRAK DANYCH (źródło nie odpowiedziało)"}`)
    .join("\n");

  try {
    const modelId = process.env.OPENROUTER_AGENT_MODEL?.trim() || DEFAULT_AGENT_MODEL;
    const { text, totalUsage } = await generateText({
      model: openrouterProvider().chat(modelId),
      instructions:
        "Jesteś asystentem podróży. Na podstawie podanych danych napisz po polsku 2 do 3 zdań: co spakować i na co uważać. " +
        "Korzystaj tylko z tych danych, niczego nie wymyślaj. Jeśli jakiegoś źródła brakuje, powiedz wprost, którego. " +
        "Nie używaj Markdown ani myślników.",
      prompt: `Podróż: ${miasto}, ${data}.\n\n${dane}`,
    });
    await recordTokens(grant.usageId, modelId, totalUsage);
    return <p>{text.trim() || "Agent nie przygotował podsumowania. Kliknij „Odśwież”."}</p>;
  } catch (error) {
    console.error("Podsumowanie dashboardu nie powstało:", error);
    return <p className={styles.waiting}>Agent nie odpowiedział, podsumowanie jest teraz niedostępne. Karty powyżej są aktualne.</p>;
  }
}
