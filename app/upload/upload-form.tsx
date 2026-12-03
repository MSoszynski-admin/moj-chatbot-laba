"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import styles from "../page.module.css";

const MAX_CONTENT = 20000;

// Formularz bazy wiedzy: tytuł i treść, a po wysłaniu komunikat o liczbie fragmentów.
export function UploadForm({ existingTitles }: { existingTitles: string[] }) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [stage, setStage] = useState("");
  const [result, setResult] = useState("");
  const [error, setError] = useState("");

  const busy = stage !== "";
  const replaces = existingTitles.includes(title.trim());

  async function submit() {
    setResult("");
    setError("");
    if (!title.trim()) return setError("Wpisz tytuł dokumentu.");
    if (!content.trim()) return setError("Wklej treść dokumentu.");

    // Etapy pokazujemy w przybliżeniu: dzielenie trwa chwilę, embeddingi najdłużej.
    setStage("Dzielę tekst na fragmenty…");
    const timer = setTimeout(() => setStage("Tworzę embeddingi i zapisuję w bazie…"), 600);
    try {
      const response = await fetch("/api/upload", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, content }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(data.error ?? "Nie udało się dodać dokumentu.");
      } else {
        setResult(data.message);
        setTitle("");
        setContent("");
        router.refresh();
      }
    } catch {
      setError("Brak połączenia z serwerem. Spróbuj ponownie.");
    } finally {
      clearTimeout(timer);
      setStage("");
    }
  }

  return (
    <form
      className={styles.formColumn}
      onSubmit={(event) => {
        event.preventDefault();
        if (!busy) submit();
      }}
    >
      <label className={styles.formColumn}>
        Tytuł
        <input
          className={styles.input}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          maxLength={200}
          placeholder="np. Cennik Studio Nova 2026"
        />
      </label>
      <label className={styles.formColumn}>
        Treść (jeden akapit = jeden fragment; akapity oddziel pustą linią)
        <textarea
          className={styles.textarea}
          value={content}
          onChange={(event) => setContent(event.target.value)}
          maxLength={MAX_CONTENT}
          rows={12}
        />
        <span className={styles.small}>
          {content.length} / {MAX_CONTENT} znaków
        </span>
      </label>
      {replaces && (
        <p className={styles.small}>Dokument o tym tytule już jest w bazie. Nowa wersja zastąpi poprzednią.</p>
      )}
      <button className={styles.send} type="submit" disabled={busy}>
        {busy ? stage : "Dodaj do bazy wiedzy"}
      </button>
      {result && (
        <p className={styles.notice} role="status">
          {result}
        </p>
      )}
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

// Przycisk usuwania z potwierdzeniem drugim kliknięciem (bez okienka przeglądarki).
export function DeleteDocument({ id, title }: { id: number; title: string }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");

  async function remove() {
    if (!confirming) return setConfirming(true);
    setError("");
    const response = await fetch(`/api/upload?id=${id}`, { method: "DELETE" }).catch(() => null);
    if (!response?.ok) {
      setError("Nie udało się usunąć.");
      setConfirming(false);
      return;
    }
    router.refresh();
  }

  return (
    <span>
      <button type="button" className={styles.ghost} onClick={remove} aria-label={`Usuń dokument ${title}`}>
        {confirming ? "Na pewno usunąć?" : "Usuń"}
      </button>
      {error && <span className={styles.error}> {error}</span>}
    </span>
  );
}
