import "server-only";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { DEFAULT_AGENT_MODEL } from "@/lib/agent-tools";

// Połączenie z OpenRouter dla funkcji serwera poza endpointem czatu
// (baza wiedzy, podsumowanie na /dashboard). Klucz tylko z ustawień serwera.

export function isModelConfigured(): boolean {
  return Boolean(process.env.OPENROUTER_API_KEY?.trim());
}

export function openrouterProvider() {
  return createOpenRouter({ apiKey: process.env.OPENROUTER_API_KEY?.trim() });
}

// Model embeddingów (lekcja 6): zamienia tekst na listę liczb opisującą jego znaczenie.
// Ten sam model służy do zapisu dokumentów i do pytań, inaczej liczby nie byłyby porównywalne.
// openai/text-embedding-3-small zwraca 1536 liczb; tyle samo ma kolumna chunks.embedding.
export const EMBEDDING_MODEL_ID =
  process.env.OPENROUTER_EMBEDDING_MODEL?.trim() || "openai/text-embedding-3-small";

export function embeddingModel() {
  return openrouterProvider().textEmbeddingModel(EMBEDDING_MODEL_ID);
}

// Model agenta dla misji i triage (lekcja 8). Ten sam co w czacie: zmienna OPENROUTER_AGENT_MODEL
// albo domyślny model z lib/agent-tools.ts.
export function agentModelId(): string {
  return process.env.OPENROUTER_AGENT_MODEL?.trim() || DEFAULT_AGENT_MODEL;
}

export function chatModel() {
  return openrouterProvider().chat(agentModelId());
}

// Wyszukiwanie w internecie (OpenRouter webSearch). Źródła wracają w wyniku jako adresy stron.
export function webSearchTool(maxResults = 5) {
  return openrouterProvider().tools.webSearch({ maxResults, engine: "native" });
}

// Model porannego briefingu (lekcja 9). Briefing powstaje codziennie, więc wystarczy tańszy model:
// zmienna OPENROUTER_BRIEFING_MODEL, a bez niej model agenta.
export function briefingModelId(): string {
  return process.env.OPENROUTER_BRIEFING_MODEL?.trim() || agentModelId();
}

export function briefingModel() {
  return openrouterProvider().chat(briefingModelId());
}
