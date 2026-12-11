"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import styles from "../page.module.css";

// Panel testów: każdy przycisk wywołuje na serwerze tę samą bramkę co cron albo webhook.
// Wynik (kod odpowiedzi i krótka odpowiedź) zostaje w dzienniku prób poniżej.

type Attempt = { czas: string; opis: string; status: number | null; odpowiedz: string };

const BUTTONS: { akcja: string; etykieta: string }[] = [
  { akcja: "briefing", etykieta: "Utwórz briefing teraz" },
  { akcja: "zdarzenie", etykieta: "Webhook: opinia klienta" },
  { akcja: "zapytanie", etykieta: "Webhook: zapytanie o event" },
  { akcja: "powtorka", etykieta: "Webhook: powtórka" },
  { akcja: "zly_sekret", etykieta: "Test: zły sekret" },
  { akcja: "zle_dane", etykieta: "Test: złe dane" },
  { akcja: "cron_bez_sekretu", etykieta: "Test: cron bez sekretu" },
];

function short(value: unknown): string {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return text.length > 220 ? `${text.slice(0, 220)}…` : text;
}

export function TestPanel() {
  const router = useRouter();
  const [busy, setBusy] = useState("");
  const [log, setLog] = useState<Attempt[]>([]);

  async function run(akcja: string, etykieta: string) {
    setBusy(akcja);
    try {
      const response = await fetch("/api/briefings/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ akcja }),
      });
      const data = await response.json().catch(() => ({}));
      const attempt: Attempt = data.akcja
        ? { czas: data.czas, opis: data.opis, status: data.status, odpowiedz: short(data.odpowiedz) }
        : { czas: new Date().toLocaleTimeString("pl-PL"), opis: etykieta, status: response.status, odpowiedz: short(data.error ?? data) };
      setLog((previous) => [attempt, ...previous].slice(0, 12));
      router.refresh();
    } catch {
      setLog((previous) => [
        { czas: new Date().toLocaleTimeString("pl-PL"), opis: etykieta, status: null, odpowiedz: "Brak połączenia z serwerem." },
        ...previous,
      ]);
    } finally {
      setBusy("");
    }
  }

  return (
    <section className={styles.result}>
      <h2 className={styles.sectionTitle}>Panel testów</h2>
      <p className={styles.small}>
        Przyciski wywołują te same funkcje co adresy /api/cron/morning i /api/webhook, z sekretem z ustawień serwera
        (sekret nie trafia do przeglądarki). Najwyżej 20 nowych wpisów dziennie.
      </p>
      <div className={styles.testButtons}>
        {BUTTONS.map((button) => (
          <button
            key={button.akcja}
            className={styles.ghost}
            type="button"
            disabled={Boolean(busy)}
            onClick={() => run(button.akcja, button.etykieta)}
          >
            {busy === button.akcja ? "Agent pracuje…" : button.etykieta}
          </button>
        ))}
      </div>
      {log.length > 0 && (
        <table className={styles.table}>
          <thead>
            <tr>
              <th>Godzina</th>
              <th>Próba</th>
              <th>Kod</th>
              <th>Odpowiedź</th>
            </tr>
          </thead>
          <tbody>
            {log.map((attempt, index) => (
              <tr key={index}>
                <td>{attempt.czas}</td>
                <td>{attempt.opis}</td>
                <td>
                  <strong>{attempt.status ?? "brak"}</strong>
                </td>
                <td className={styles.small}>{attempt.odpowiedz}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
