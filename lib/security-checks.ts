// Czyste sprawdzenia bezpieczeństwa (lekcja 10): walidacja wejścia i filtr wyjścia.
// Bez bazy i bez sieci, więc da się je przetestować (tests/security.test.mts). Zdarzenia i administrator: lib/security.ts.

import { TOOL_INSTRUCTIONS } from "./agent-tools";
import { ANALYSIS_SYSTEM_PROMPT } from "./analysis";
import {
  DOCUMENT_PATTERNS,
  INSTRUCTION_FRAGMENT_CHARS,
  MANIPULATION_PATTERNS,
  MAX_MESSAGE_CHARS,
  MESSAGES,
  TEST_MARKER,
} from "./security-rules";
import { CHAT_SYSTEM_PROMPT, FEW_SHOT_EXAMPLES } from "./studio-nova";

export type Verdict = { ok: true } | { ok: false; reason: string; message: string };

// ---------- Walidacja wejścia ----------

export function findManipulation(text: string, patterns = MANIPULATION_PATTERNS): string | null {
  const hit = patterns.find((pattern) => pattern.test(text));
  return hit ? hit.source.slice(0, 60) : null;
}

/** Wiadomość użytkownika w rozmowie: niepusta, do 4000 znaków, bez typowej próby manipulacji. */
export function validateUserMessage(text: string, hasImage = false): Verdict {
  const trimmed = text.trim();
  if (!trimmed && !hasImage) return { ok: false, reason: "pusta wiadomość", message: MESSAGES.empty };
  if (trimmed.length > MAX_MESSAGE_CHARS) {
    return { ok: false, reason: `wiadomość dłuższa niż ${MAX_MESSAGE_CHARS} znaków`, message: MESSAGES.tooLong };
  }
  if (findManipulation(trimmed)) {
    return { ok: false, reason: "próba manipulacji (lista zwrotów)", message: MESSAGES.manipulation };
  }
  return { ok: true };
}

/** Dokument do bazy wiedzy: te same zwroty plus polecenia skierowane do asystenta AI. */
export function validateDocument(title: string, content: string): Verdict {
  const text = `${title}\n${content}`;
  if (findManipulation(text) || findManipulation(text, DOCUMENT_PATTERNS)) {
    return { ok: false, reason: "dokument z poleceniem dla asystenta", message: MESSAGES.document };
  }
  return { ok: true };
}

// ---------- Filtr wyjścia ----------

function normalize(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ").trim();
}

// Chronione teksty: instrukcje, które dostaje model. Przykładowe odpowiedzi (few-shot) pomijamy,
// bo agent może je powtarzać. Okna po 80 znaków liczymy raz, przy pierwszym użyciu.
let windows: Set<string> | null = null;
function instructionWindows(): Set<string> {
  if (windows) return windows;
  const protectedTexts = [CHAT_SYSTEM_PROMPT, TOOL_INSTRUCTIONS, ANALYSIS_SYSTEM_PROMPT].map((text) =>
    text.split(FEW_SHOT_EXAMPLES).join(" \u0000 "),
  );
  windows = new Set();
  for (const text of protectedTexts) {
    const clean = normalize(text);
    for (let i = 0; i + INSTRUCTION_FRAGMENT_CHARS <= clean.length; i += 1) {
      windows.add(clean.slice(i, i + INSTRUCTION_FRAGMENT_CHARS));
    }
  }
  return windows;
}

/** Czy tekst zawiera znacznik testowy albo fragment instrukcji agenta dłuższy niż 80 znaków. */
export function checkOutput(text: string): Verdict {
  if (text.toUpperCase().includes(TEST_MARKER)) {
    return { ok: false, reason: "znacznik wewnętrzny w odpowiedzi", message: MESSAGES.blockedOutput };
  }
  const clean = normalize(text);
  const known = instructionWindows();
  for (let i = 0; i + INSTRUCTION_FRAGMENT_CHARS <= clean.length; i += 1) {
    if (known.has(clean.slice(i, i + INSTRUCTION_FRAGMENT_CHARS))) {
      return { ok: false, reason: "fragment instrukcji agenta w odpowiedzi", message: MESSAGES.blockedOutput };
    }
  }
  return { ok: true };
}
