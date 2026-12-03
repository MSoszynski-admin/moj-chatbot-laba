import "server-only";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";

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
