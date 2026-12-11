"use client";

import { useState } from "react";
import type { Priority, TriageCard } from "@/lib/triage";
import styles from "../page.module.css";

type Response = { mails: TriageCard[]; podsumowanie: Record<Priority, number>; wykonano: string };

const MAX_TEXT = 40200;

export function TriageForm() {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [data, setData] = useState<Response | null>(null);
  const [copied, setCopied] = useState<number | null>(null);

  async function run() {
    setError("");
    setData(null);
    setCopied(null);
    if (!text.trim()) return setError("Wklej przynajmniej jeden mail.");
    setBusy(true);
    try {
      const response = await fetch("/api/triage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) setError(body.error ?? "Sortowanie się nie udało. Spróbuj ponownie.");
      else setData(body as Response);
    } catch {
      setError("Brak połączenia z serwerem. Spróbuj ponownie.");
    } finally {
      setBusy(false);
    }
  }

  async function copy(card: TriageCard) {
    if (!card.ok) return;
    try {
      await navigator.clipboard.writeText(card.szkic);
      setCopied(card.numer);
    } catch {
      setError("Nie udało się skopiować. Zaznacz szkic myszą i skopiuj ręcznie.");
    }
  }

  return (
    <>
      <form
        className={styles.formColumn}
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy) run();
        }}
      >
        <label className={styles.fieldLabel}>
          Maile (najwyżej 10, oddzielone linią z samymi trzema myślnikami ---)
          <textarea
            className={styles.textarea}
            rows={14}
            maxLength={MAX_TEXT}
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder={"Od: …\nTemat: …\nTreść maila\n---\nOd: …"}
            disabled={busy}
          />
        </label>
        <button className={styles.send} type="submit" disabled={busy}>
          {busy ? "Agent sortuje…" : "Posortuj"}
        </button>
      </form>

      {busy && <p className={styles.waiting}>Agent sortuje… zwykle do pół minuty.</p>}
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}

      {data && (
        <>
          <p className={styles.small}>
            Priorytet wysoki: {data.podsumowanie.wysoki} · średni: {data.podsumowanie.średni} · niski: {data.podsumowanie.niski}
            {" · "}posortowano {new Date(data.wykonano).toLocaleString("pl-PL", { timeZone: "Europe/Warsaw" })}
          </p>
          <div className={styles.cards}>
            {data.mails.map((card) =>
              card.ok ? (
                <article key={card.numer} className={styles.card}>
                  <h2>
                    {card.numer}. {card.nadawca}: {card.temat}
                  </h2>
                  <p>
                    <span className={styles.status}>{card.kategoria}</span>{" "}
                    <span className={card.priorytet === "wysoki" ? styles.statusBad : styles.status}>priorytet {card.priorytet}</span>
                  </p>
                  <p className={styles.small}>{card.uzasadnienie}</p>
                  <p className={styles.draft}>{card.szkic}</p>
                  {card.zrodlo && <p className={styles.small}>📎 Źródło: {card.zrodlo}</p>}
                  <button className={styles.ghost} type="button" onClick={() => copy(card)}>
                    {copied === card.numer ? "Skopiowano" : "Kopiuj szkic"}
                  </button>
                </article>
              ) : (
                <article key={card.numer} className={styles.card}>
                  <h2>{card.numer}. Mail nieprzetworzony</h2>
                  <p className={styles.error}>{card.error}</p>
                </article>
              ),
            )}
          </div>
        </>
      )}
    </>
  );
}
