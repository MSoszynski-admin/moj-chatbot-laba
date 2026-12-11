"use client";

import { useState } from "react";
import type { Mission, MissionResult } from "@/lib/missions";
import styles from "../page.module.css";

function formatTime(value: string) {
  return new Date(value).toLocaleString("pl-PL", { timeZone: "Europe/Warsaw", dateStyle: "short", timeStyle: "medium" });
}

// Wynik jako zwykły tekst do skopiowania (przycisk „Kopiuj jako tekst”).
function asText(result: MissionResult): string {
  const lines: string[] = [];
  if (result.kind === "raport") {
    lines.push("Podsumowanie", result.podsumowanie, "", "Fakty");
    result.fakty.forEach((fakt) => lines.push(`- ${fakt.tekst} [${fakt.zrodlo}]`));
    lines.push("", "Czego nie udało się ustalić");
    (result.nieustalone.length ? result.nieustalone : ["nic"]).forEach((item) => lines.push(`- ${item}`));
    lines.push("", "Wnioski");
    result.wnioski.forEach((item) => lines.push(`- ${item}`));
    lines.push("", "Źródła");
    result.sources.forEach((source) => lines.push(`[${source.numer}] ${source.title} ${source.url}`));
  } else if (result.kind === "porownanie") {
    lines.push(["Kryterium", ...result.firmy].join(" | "));
    result.wiersze.forEach((row) => lines.push([row.kryterium, ...row.wartosci].join(" | ")));
    lines.push("", `Rekomendacja: ${result.rekomendacja ?? "brak"}`, result.uzasadnienie, "", "Źródła");
    result.sources.forEach((source) => lines.push(`[${source.numer}] ${source.title} ${source.url}`));
  } else if (result.kind === "zapytanie") {
    result.karta.forEach((row) => lines.push(`${row.pole}: ${row.wartosc}`));
    lines.push("", "Terminy");
    result.terminy.forEach((termin) => lines.push(`- ${termin.opis}${termin.uwagi.length ? `: ${termin.uwagi.join(" ")}` : ""}`));
    lines.push("", "Pytania do klienta");
    result.brakuje.forEach((item) => lines.push(`- ${item}`));
    lines.push("", "Ryzyka");
    result.ryzyka.forEach((item) => lines.push(`- ${item}`));
    lines.push("", "Szkic odpowiedzi", result.szkic);
  } else {
    lines.push(result.prosba);
  }
  lines.push("", `Wykonano: ${formatTime(result.wykonano)}, model: ${result.model}`);
  return lines.join("\n");
}

function Sources({ sources }: { sources: { numer: number; url: string; title: string }[] }) {
  if (sources.length === 0) return <p className={styles.small}>Wyszukiwanie nie zwróciło źródeł.</p>;
  return (
    <ol className={styles.sourceList}>
      {sources.map((source) => (
        <li key={source.url} value={source.numer}>
          <a href={source.url} target="_blank" rel="noopener noreferrer">
            {source.title}
          </a>
        </li>
      ))}
    </ol>
  );
}

function Result({ result }: { result: MissionResult }) {
  if (result.kind === "brak_danych") {
    return (
      <div className={styles.result}>
        <h3>Za mało danych</h3>
        <p>{result.prosba}</p>
      </div>
    );
  }

  if (result.kind === "raport") {
    return (
      <div className={styles.result}>
        <h3>Podsumowanie</h3>
        <p>{result.podsumowanie}</p>
        <h3>Fakty</h3>
        {result.fakty.length ? (
          <ul>
            {result.fakty.map((fakt, index) => (
              <li key={index}>
                {fakt.tekst} <strong>[{fakt.zrodlo}]</strong>
              </li>
            ))}
          </ul>
        ) : (
          <p className={styles.small}>Brak faktów potwierdzonych źródłem.</p>
        )}
        {result.pominieteFakty > 0 && (
          <p className={styles.small}>Pominięte fakty bez źródła z listy: {result.pominieteFakty}.</p>
        )}
        <h3>Czego nie udało się ustalić</h3>
        <ul>{(result.nieustalone.length ? result.nieustalone : ["Wszystko z listy faktów ma źródło."]).map((item, index) => <li key={index}>{item}</li>)}</ul>
        {result.wnioski.length > 0 && (
          <>
            <h3>Wnioski</h3>
            <ul>{result.wnioski.map((item, index) => <li key={index}>{item}</li>)}</ul>
          </>
        )}
        <h3>Źródła</h3>
        <Sources sources={result.sources} />
      </div>
    );
  }

  if (result.kind === "porownanie") {
    return (
      <div className={styles.result}>
        {result.dlaKogo && <p className={styles.small}>Dla kogo: {result.dlaKogo}</p>}
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Kryterium</th>
                {result.firmy.map((firma) => (
                  <th key={firma}>{firma}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {result.wiersze.map((row) => (
                <tr key={row.kryterium}>
                  <th>{row.kryterium}</th>
                  {row.wartosci.map((value, index) => (
                    <td key={index} className={value.toLowerCase().includes("brak danych") ? styles.missing : undefined}>
                      {value}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <h3>Rekomendacja: {result.rekomendacja ?? "brak"}</h3>
        <p>{result.uzasadnienie}</p>
        <h3>Źródła</h3>
        <Sources sources={result.sources} />
      </div>
    );
  }

  return (
    <div className={styles.result}>
      <h3>Karta zapytania</h3>
      <dl className={styles.fields}>
        {result.karta.map((row) => (
          <div key={row.pole}>
            <dt>{row.pole}</dt>
            <dd className={row.wartosc === "brak danych" ? styles.missing : undefined}>{row.wartosc}</dd>
          </div>
        ))}
      </dl>
      <h3>Terminy i kalendarz</h3>
      {result.terminy.length === 0 ? (
        <p className={styles.missing}>brak danych: w mailu nie ma terminu.</p>
      ) : (
        result.terminy.map((termin, index) => (
          <div key={index} className={styles.fragment}>
            <strong>{termin.opis}</strong>
            {termin.dni.length > 0 && (
              <p className={styles.small}>
                {termin.dni.map((day) => `${day.data} ${day.dzien}${day.swieto ? ` (${day.swieto})` : ""}`).join(" · ")}
              </p>
            )}
            {termin.uwagi.length > 0 && (
              <ul>
                {termin.uwagi.map((uwaga, i) => (
                  <li key={i}>{uwaga}</li>
                ))}
              </ul>
            )}
          </div>
        ))
      )}
      {result.kalendarzZrodlo && <p className={styles.small}>Święta: {result.kalendarzZrodlo}</p>}
      <h3>Pytania do klienta</h3>
      <ul>{(result.brakuje.length ? result.brakuje : ["Brak: mail ma komplet informacji."]).map((item, index) => <li key={index}>{item}</li>)}</ul>
      <h3>Ryzyka</h3>
      <ul>{(result.ryzyka.length ? result.ryzyka : ["Nie wskazano."]).map((item, index) => <li key={index}>{item}</li>)}</ul>
      <h3>Szkic odpowiedzi (nie jest wysyłany)</h3>
      <p className={styles.draft}>{result.szkic}</p>
    </div>
  );
}

export function MissionForm({ missions }: { missions: Mission[] }) {
  const [missionId, setMissionId] = useState(missions[0]?.id ?? "");
  const [values, setValues] = useState<Record<string, Record<string, string>>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<MissionResult | null>(null);
  const [copied, setCopied] = useState(false);

  const mission = missions.find((item) => item.id === missionId) ?? missions[0];
  const current = values[mission.id] ?? {};

  function choose(id: string) {
    if (busy) return;
    setMissionId(id);
    setResult(null);
    setError("");
  }

  async function run() {
    setError("");
    setResult(null);
    setCopied(false);
    setBusy(true);
    try {
      const response = await fetch("/api/misje", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mission: mission.id, values: current }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) setError(data.error ?? "Misja się nie udała. Spróbuj ponownie.");
      else setResult(data as MissionResult);
    } catch {
      setError("Brak połączenia z serwerem. Spróbuj ponownie.");
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(asText(result));
      setCopied(true);
    } catch {
      setError("Nie udało się skopiować. Zaznacz wynik myszą i skopiuj ręcznie.");
    }
  }

  return (
    <>
      <div className={styles.tabs} role="tablist" aria-label="Misje">
        {missions.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={item.id === mission.id}
            className={item.id === mission.id ? styles.tabActive : styles.tab}
            onClick={() => choose(item.id)}
            disabled={busy}
          >
            {item.name}
          </button>
        ))}
      </div>

      <p>{mission.description}</p>
      <details className={styles.contract}>
        <summary>Kontrakt misji</summary>
        <dl className={styles.fields}>
          <div><dt>Cel</dt><dd>{mission.contract.cel}</dd></div>
          <div><dt>Wejście</dt><dd>{mission.contract.wejscie}</dd></div>
          <div><dt>Narzędzia</dt><dd>{mission.contract.narzedzia}</dd></div>
          <div><dt>Wynik</dt><dd>{mission.contract.wynik}</dd></div>
          <div><dt>Kontrola</dt><dd>{mission.contract.kontrola}</dd></div>
          <div><dt>Ograniczenie</dt><dd>{mission.contract.ograniczenie}</dd></div>
        </dl>
      </details>

      <form
        className={styles.formColumn}
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy) run();
        }}
      >
        {mission.fields.map((field) => (
          <label key={field.name} className={styles.fieldLabel}>
            {field.label}
            {field.kind === "textarea" ? (
              <textarea
                className={styles.textarea}
                rows={10}
                maxLength={field.maxLength}
                placeholder={field.placeholder}
                value={current[field.name] ?? ""}
                onChange={(event) => setValues({ ...values, [mission.id]: { ...current, [field.name]: event.target.value } })}
                disabled={busy}
              />
            ) : (
              <input
                className={styles.input}
                maxLength={field.maxLength}
                placeholder={field.placeholder}
                value={current[field.name] ?? ""}
                onChange={(event) => setValues({ ...values, [mission.id]: { ...current, [field.name]: event.target.value } })}
                disabled={busy}
              />
            )}
          </label>
        ))}
        <button className={styles.send} type="submit" disabled={busy}>
          {busy ? "Agent pracuje…" : "Uruchom misję"}
        </button>
      </form>

      {busy && <p className={styles.waiting}>Agent pracuje… Misja może potrwać do minuty.</p>}
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      {result && (
        <section>
          <Result result={result} />
          <div className={styles.chatBar}>
            <span className={styles.small}>
              Wykonano {formatTime(result.wykonano)} · model {result.model}
            </span>
            <button className={styles.ghost} type="button" onClick={copy}>
              {copied ? "Skopiowano" : "Kopiuj jako tekst"}
            </button>
          </div>
        </section>
      )}
    </>
  );
}
