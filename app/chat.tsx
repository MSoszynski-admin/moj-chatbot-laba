"use client";

import { useChat } from "@ai-sdk/react";
import {
  DefaultChatTransport,
  getToolName,
  isToolUIPart,
  type FileUIPart,
  type UIMessage,
} from "ai";
import { useEffect, useMemo, useRef, useState } from "react";
import type { AgentMetadata, ImageResult, KnowledgeHit } from "@/lib/agent-tools";
import styles from "./page.module.css";

type AgentMessage = UIMessage<AgentMetadata>;

// Etykiety narzędzi pokazywane nad odpowiedzią.
const TOOL_LABELS: Record<string, string> = {
  wyszukiwanie: "🔎 wyszukiwanie",
  generujObraz: "🎨 generujObraz",
  cenaWWalucie: "💱 cenaWWalucie",
  pogoda: "🌦️ pogoda",
  waluty: "💶 waluty",
  swieta: "📅 swieta",
  wikipedia: "📖 wikipedia",
  kalkulator: "🧮 kalkulator",
  czas: "🕒 czas",
  notatki: "📝 notatki",
  diagnostyka: "🩺 diagnostyka",
  zapiszProfil: "👤 zapiszProfil",
  searchKnowledge: "📚 baza wiedzy",
};

const ALLOWED_IMAGES = ["image/jpeg", "image/png", "image/webp"];
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_SIDE = 1600; // zdjęcie zmniejszamy w przeglądarce, żeby zmieściło się w limicie serwera

// Wygenerowanych obrazów nie odsyłamy z powrotem na serwer: są duże,
// a modelowi wystarczy informacja, że obraz powstał.
function slimMessages(messages: AgentMessage[]) {
  return messages.map((message) => ({
    ...message,
    parts: message.parts.map((part) =>
      part.type === "tool-generujObraz" && part.state === "output-available"
        ? { ...part, output: { model: (part.output as ImageResult).model } }
        : part,
    ),
  }));
}

type ToolOutput = { opis?: string; blad?: string };

/** Kroki agenta po kolei: numer kroku i narzędzia użyte w tym kroku. */
function stepList(message: AgentMessage): { step: number; tools: string[] }[] {
  const steps: { step: number; tools: string[] }[] = [];
  let step = 0;
  for (const part of message.parts) {
    if (part.type === "step-start") {
      step += 1;
      continue;
    }
    if (!isToolUIPart(part)) continue;
    const name = getToolName(part);
    const current = steps.at(-1);
    if (current && current.step === Math.max(step, 1)) current.tools.push(name);
    else steps.push({ step: Math.max(step, 1), tools: [name] });
  }
  return steps;
}

/** Wyniki narzędzi: krótki opis albo błąd (do komunikatu o limicie i do listy błędów). */
function toolResults(message: AgentMessage) {
  const results: { name: string; text: string; error: boolean }[] = [];
  for (const part of message.parts) {
    if (!isToolUIPart(part)) continue;
    const name = getToolName(part);
    if (part.state === "output-error") {
      results.push({ name, text: "narzędzie nie odpowiedziało w czasie albo zgłosiło błąd", error: true });
    } else if (part.state === "output-available") {
      const output = part.output as ToolOutput;
      if (output?.blad) results.push({ name, text: output.blad, error: true });
      else if (output?.opis) results.push({ name, text: output.opis, error: false });
    }
  }
  return results;
}

/** Fragmenty bazy wiedzy powyżej progu, które posłużyły za źródło. */
function knowledgeSources(message: AgentMessage): KnowledgeHit[] {
  const hits: KnowledgeHit[] = [];
  for (const part of message.parts) {
    if (part.type === "tool-searchKnowledge" && part.state === "output-available") {
      const fragments = (part.output as { fragmenty?: KnowledgeHit[] }).fragmenty ?? [];
      for (const hit of fragments) {
        if (!hit.ponizejProgu && !hits.some((h) => h.tresc === hit.tresc)) hits.push(hit);
      }
    }
  }
  return hits;
}

function usedTools(message: AgentMessage): string[] {
  const names: string[] = [];
  for (const part of message.parts) {
    // Wyszukiwanie wykonuje OpenRouter, więc rozpoznajemy je po źródłach.
    const name = isToolUIPart(part)
      ? getToolName(part)
      : part.type === "source-url"
        ? "wyszukiwanie"
        : "";
    if (name && !names.includes(name)) names.push(name);
  }
  return names;
}

function Picture({ result }: { result: ImageResult }) {
  if (result.error) return <p className={styles.error}>{result.error}</p>;
  if (!result.image) return null;
  return (
    <figure className={styles.picture}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={result.image} alt="Wygenerowany obraz" />
      <figcaption className={styles.small}>
        model: {result.model ?? "nieznany"} ·{" "}
        <a href={result.image} download="obraz.png">
          Pobierz
        </a>
      </figcaption>
    </figure>
  );
}

function Message({ message }: { message: AgentMessage }) {
  const isAssistant = message.role === "assistant";
  const tools = isAssistant ? usedTools(message) : [];
  // Źródła: z narzędzia wyszukiwania oraz (gdyby model sam szukał) z części source-url.
  const sources = [
    ...message.parts.flatMap((part) =>
      part.type === "tool-wyszukiwanie" && part.state === "output-available"
        ? ((part.output as { zrodla?: { tytul: string; url: string }[] }).zrodla ?? []).map((z) => ({
            sourceId: z.url,
            url: z.url,
            title: z.tytul,
          }))
        : [],
    ),
    ...message.parts
      .filter((part) => part.type === "source-url")
      .map((part) => ({ sourceId: part.sourceId, url: part.url, title: part.title })),
  ];
  const seen = new Set<string>();
  const uniqueSources = sources.filter((s) => !seen.has(s.url) && seen.add(s.url));
  const steps = isAssistant ? stepList(message) : [];
  const results = isAssistant ? toolResults(message) : [];
  const found = isAssistant ? knowledgeSources(message) : [];
  // Źródłem są tylko dokumenty wymienione przez agenta w linii „📎 Źródło: …”.
  // Bez tej linii (np. „Nie mam tej informacji w bazie wiedzy”) pokazujemy fragmenty jako sprawdzone, nie jako źródło.
  const answerText = message.parts.map((part) => (part.type === "text" ? part.text : "")).join("\n");
  const citedLine = answerText.match(/Źródło:\s*(.+)/)?.[1] ?? "";
  const knowledge = citedLine ? found.filter((hit) => citedLine.includes(hit.tytul)) : [];
  const checkedOnly = !citedLine ? found : [];
  const meta = message.metadata;

  return (
    <div className={isAssistant ? styles.assistant : styles.user}>
      {tools.length > 0 && (
        <div className={styles.labels}>
          {tools.map((name) => (
            <span key={name} className={styles.label}>
              {TOOL_LABELS[name] ?? `🛠️ ${name}`}
            </span>
          ))}
        </div>
      )}

      {steps.length > 1 && (
        <div className={styles.steps}>
          Kroki:{" "}
          {steps.map((s, i) => (
            <span key={s.step}>
              {i > 0 && " → "}
              {s.step}. {s.tools.join(", ")}
            </span>
          ))}
        </div>
      )}

      {message.parts.map((part, index) => {
        if (part.type === "text") return <span key={index}>{part.text}</span>;
        if (part.type === "file" && part.mediaType.startsWith("image/")) {
          return (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={index} className={styles.thumb} src={part.url} alt={part.filename ?? "Wysłane zdjęcie"} />
          );
        }
        if (part.type === "tool-generujObraz") {
          if (part.state === "output-available") {
            return <Picture key={index} result={part.output as ImageResult} />;
          }
          if (part.state === "output-error") {
            return (
              <p key={index} className={styles.error}>
                Nie udało się wygenerować obrazu.
              </p>
            );
          }
          return (
            <p key={index} className={styles.small}>
              Generuję obraz…
            </p>
          );
        }
        return null;
      })}

      {results.some((r) => r.error) && !meta?.stoppedAtLimit && (
        <ul className={styles.toolErrors}>
          {results
            .filter((r) => r.error)
            .map((r, i) => (
              <li key={i}>
                ⚠️ {r.name}: {r.text}
              </li>
            ))}
        </ul>
      )}

      {meta?.stoppedAtLimit && (
        <div className={styles.limit}>
          <strong>
            Zatrzymałem się po {meta.steps ?? meta.stepLimit} krokach (limit: {meta.stepLimit} kroków albo 16 wywołań
            narzędzi).
          </strong>
          {results.length > 0 ? (
            <>
              <span>Co udało się ustalić:</span>
              <ul>
                {results.map((r, i) => (
                  <li key={i}>
                    {r.name}: {r.text}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <span>Nie zdążyłem niczego ustalić. Zadaj prostsze pytanie albo podziel zadanie na części.</span>
          )}
        </div>
      )}

      {checkedOnly.length > 0 && (
        <details className={styles.sources}>
          <summary className={styles.small}>
            Sprawdzone fragmenty bazy wiedzy: {checkedOnly.length} (żaden nie zawierał odpowiedzi, więc nie są źródłem)
          </summary>
          <ul>
            {checkedOnly.map((hit, i) => (
              <li key={i} className={styles.small}>
                {hit.tytul} · podobieństwo {Math.round(hit.podobienstwo * 100)}%: {hit.tresc}
              </li>
            ))}
          </ul>
        </details>
      )}

      {knowledge.length > 0 && (
        <div className={styles.sources}>
          <strong>Źródła z bazy wiedzy</strong>
          <ul>
            {knowledge.map((hit, i) => (
              <li key={i}>
                📎 {hit.tytul} · podobieństwo {Math.round(hit.podobienstwo * 100)}%
                <details>
                  <summary>Pokaż fragment</summary>
                  <blockquote className={styles.fragment}>{hit.tresc}</blockquote>
                </details>
              </li>
            ))}
          </ul>
        </div>
      )}

      {uniqueSources.length > 0 && (
        <div className={styles.sources}>
          <strong>Źródła</strong>
          <ul>
            {uniqueSources.map((source) => (
              <li key={source.sourceId}>
                <a href={source.url} target="_blank" rel="noreferrer">
                  {source.title || source.url}
                </a>
              </li>
            ))}
          </ul>
          {message.metadata?.fetchedAt && (
            <span className={styles.small}>pobrano: {message.metadata.fetchedAt}</span>
          )}
        </div>
      )}

      {isAssistant && meta?.model && (
        <div className={styles.small}>
          model: {meta.model}
          {meta.steps !== undefined && (
            <>
              {" "}
              · kroki: {meta.steps} · wywołania narzędzi: {meta.toolCalls ?? 0}
              {meta.durationMs !== undefined && <> · czas: {(meta.durationMs / 1000).toFixed(1)} s</>}
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** Zmniejsza zdjęcie do MAX_SIDE i zapisuje jako JPEG (data URL). */
function shrinkImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext("2d");
      if (!ctx) return reject(new Error("canvas"));
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("image"));
    };
    img.src = url;
  });
}

export function Chat({
  initialMessages = [],
  initialConversationId = null,
  databaseNotice = "",
}: {
  initialMessages?: AgentMessage[];
  initialConversationId?: number | null;
  databaseNotice?: string;
}) {
  const conversationRef = useRef<number | null>(initialConversationId);
  const [conversationId, setConversationId] = useState<number | null>(initialConversationId);

  const transport = useMemo(
    () =>
      new DefaultChatTransport<AgentMessage>({
        api: "/api/chat",
        prepareSendMessagesRequest: ({ messages }) => {
          // ?limit=2 w adresie zmniejsza limit kroków (tylko do pokazania hamulca).
          const limit = Number(new URLSearchParams(window.location.search).get("limit"));
          return {
            body: {
              messages: slimMessages(messages),
              conversationId: conversationRef.current,
              stepLimit: Number.isInteger(limit) && limit > 0 ? limit : undefined,
            },
          };
        },
      }),
    [],
  );

  const { messages, sendMessage, setMessages, status, error, stop } = useChat<AgentMessage>({
    transport,
    messages: initialMessages,
    onFinish: ({ message }) => {
      const id = message.metadata?.conversationId;
      if (typeof id === "number" && id !== conversationRef.current) {
        conversationRef.current = id;
        setConversationId(id);
        // Numer rozmowy w adresie: po F5 wraca ta sama rozmowa.
        const url = new URL(window.location.href);
        url.searchParams.set("c", String(id));
        url.searchParams.delete("nowa");
        window.history.replaceState(null, "", url);
      }
    },
  });

  function newConversation() {
    if (isBusy) return;
    conversationRef.current = null;
    setConversationId(null);
    setMessages([]);
    const url = new URL(window.location.href);
    url.searchParams.delete("c");
    window.history.replaceState(null, "", url);
  }
  const [input, setInput] = useState("");
  const [photo, setPhoto] = useState<FileUIPart | null>(null);
  const [photoError, setPhotoError] = useState("");
  const messagesRef = useRef<HTMLElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const isBusy = status === "submitted" || status === "streaming";
  const text = input.trim();
  const canSend = (text !== "" || photo !== null) && !isBusy;

  useEffect(() => {
    messagesRef.current?.scrollTo({ top: messagesRef.current.scrollHeight });
  }, [messages, status, error]);

  async function choosePhoto(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setPhotoError("");
    // Zły format albo za duży plik: komunikat od razu, bez wysyłania na serwer.
    if (!ALLOWED_IMAGES.includes(file.type)) {
      setPhotoError("Ten plik nie jest zdjęciem. Dodaj plik jpg, png albo webp.");
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setPhotoError("Zdjęcie jest za duże. Limit to 10 MB.");
      return;
    }
    try {
      const url = await shrinkImage(file);
      setPhoto({ type: "file", mediaType: "image/jpeg", filename: file.name, url });
    } catch {
      setPhotoError("Nie udało się wczytać zdjęcia.");
    }
  }

  return (
    <>
      <div className={styles.chatBar}>
        <span className={styles.small}>
          {conversationId ? `Rozmowa nr ${conversationId} (zapisana w bazie)` : "Nowa rozmowa"}
        </span>
        <button type="button" className={styles.ghost} onClick={newConversation} disabled={isBusy}>
          Nowa rozmowa
        </button>
      </div>
      {databaseNotice && (
        <p className={styles.error} role="status">
          {databaseNotice}
        </p>
      )}
      <section
        ref={messagesRef}
        className={styles.messages}
        aria-label="Rozmowa"
        aria-live="polite"
      >
        {messages.map((message) => (
          <Message key={message.id} message={message} />
        ))}

        {status === "submitted" && <p className={styles.waiting}>Czekam na odpowiedź…</p>}

        {error && (
          <p className={styles.error} role="alert">
            {error instanceof TypeError
              ? "Brak połączenia z serwerem. Sprawdź, czy aplikacja działa, i spróbuj ponownie."
              : error.message}
          </p>
        )}
      </section>

      {photo && (
        <div className={styles.attachment}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className={styles.thumb} src={photo.url} alt="Wybrane zdjęcie" />
          <span className={styles.small}>{photo.filename}</span>
          <button type="button" className={styles.ghost} onClick={() => setPhoto(null)}>
            Usuń
          </button>
        </div>
      )}
      {photoError && (
        <p className={styles.error} role="alert">
          {photoError}
        </p>
      )}

      <form
        className={styles.composer}
        onSubmit={(event) => {
          event.preventDefault();
          if (!canSend) return;
          sendMessage({
            text: text || "Co widzisz na tym zdjęciu? Opisz w trzech punktach.",
            files: photo ? [photo] : undefined,
          });
          setInput("");
          setPhoto(null);
        }}
      >
        <input
          className={styles.input}
          type="text"
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder="Napisz wiadomość, poproś o grafikę albo dodaj zdjęcie"
          aria-label="Wiadomość"
        />
        <input
          ref={fileInput}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={choosePhoto}
          hidden
          aria-label="Zdjęcie"
        />
        <button
          type="button"
          className={styles.ghost}
          onClick={() => fileInput.current?.click()}
          disabled={isBusy}
        >
          Dodaj zdjęcie
        </button>
        {isBusy ? (
          <button className={styles.send} type="button" onClick={() => stop()}>
            Stop
          </button>
        ) : (
          <button className={styles.send} type="submit" disabled={!canSend}>
            Wyślij
          </button>
        )}
      </form>
    </>
  );
}
