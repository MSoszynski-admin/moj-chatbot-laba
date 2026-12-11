import "server-only";
import { embed, embedMany } from "ai";
import { embeddingModel } from "@/lib/model";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";

// Baza wiedzy (RAG, lekcja 6). Dokumenty, z których agent odpowiada na pytania o Studio Nova.
// Tabela documents: jeden dokument = jeden wiersz (id, title, created_at).
// Tabela chunks: fragmenty dokumentu (document_id, chunk_index, content, embedding).

export const MAX_TITLE = 200;
export const MAX_CONTENT = 20000;
const MAX_CHUNK = 800; // dłuższy akapit dzielimy na granicy zdania
const MATCH_COUNT = 3; // tyle fragmentów dostaje agent do jednego pytania
const BACKFILL_LIMIT = 100; // tyle starych fragmentów bez embeddingu uzupełniamy przy jednym imporcie

// Próg podobieństwa: fragment poniżej progu nie liczy się jako źródło.
// Dobrany na próbach z text-embedding-3-small: pasujące fragmenty mają zwykle 0,45 do 0,75,
// fragmenty "na podobny temat" 0,25 do 0,40.
export const MIN_SIMILARITY = 0.4;

export class KnowledgeError extends Error {}

// Jeden akapit (tekst oddzielony pustą linią) = jeden fragment. Krótkich akapitów nie łączymy.
// Akapit dłuższy niż 800 znaków dzielimy na granicy zdania.
export function splitIntoChunks(content: string): string[] {
  const paragraphs = content
    .replace(/\r\n?/g, "\n")
    .split(/\n[ \t]*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  for (const paragraph of paragraphs) {
    if (paragraph.length <= MAX_CHUNK) {
      chunks.push(paragraph);
      continue;
    }
    let current = "";
    for (const sentence of paragraph.split(/(?<=[.!?…])\s+/)) {
      if (current && current.length + 1 + sentence.length > MAX_CHUNK) {
        chunks.push(current);
        current = "";
      }
      current = current ? `${current} ${sentence}` : sentence;
      while (current.length > MAX_CHUNK) {
        chunks.push(current.slice(0, MAX_CHUNK).trim());
        current = current.slice(MAX_CHUNK).trim();
      }
    }
    if (current) chunks.push(current);
  }
  return chunks;
}

export type ImportResult = { chunks: number; replaced: number; tokens: number };

// Import dokumentu: zapis tytułu, podział na fragmenty, embeddingi, zapis fragmentów.
// Dokument o tym samym tytule zastępuje poprzednią wersję (stara znika dopiero po udanym zapisie nowej).
// Gdy coś się nie uda, usuwa niedokończony dokument i zgłasza KnowledgeError z komunikatem po polsku.
export async function importDocument(title: string, content: string): Promise<ImportResult> {
  const pieces = splitIntoChunks(content);
  if (pieces.length === 0) throw new KnowledgeError("Treść dokumentu jest pusta.");

  const previous = await supabase().from("documents").select("id").eq("title", title);
  if (previous.error) {
    console.error("Nie udało się sprawdzić dokumentów:", previous.error.message);
    throw new KnowledgeError("Nie udało się połączyć z bazą wiedzy. Sprawdź tabele documents i chunks w Supabase.");
  }

  const created = await supabase().from("documents").insert({ title }).select("id").single();
  if (created.error) {
    console.error("Nie udało się zapisać dokumentu:", created.error.message);
    throw new KnowledgeError("Etap 1 (zapis dokumentu) się nie udał. Sprawdź tabelę documents w Supabase.");
  }
  const documentId: number = created.data.id;

  try {
    const old = await supabase().from("chunks").select("id, content").is("embedding", null).limit(BACKFILL_LIMIT);
    if (old.error) throw new Error(old.error.message);

    // Embeddingi wszystkich fragmentów jednym wywołaniem; wynik ma tę samą kolejność co lista tekstów.
    const values = [...pieces, ...old.data.map((row) => row.content as string)];
    let embeddings: number[][];
    let tokens = 0;
    try {
      const result = await embedMany({ model: embeddingModel(), values });
      embeddings = result.embeddings;
      tokens = result.usage?.tokens ?? 0; // do rejestru użycia (lekcja 10)
    } catch (error) {
      console.error("Nie udało się utworzyć embeddingów:", error);
      throw new KnowledgeError(
        "Etap 2 (embeddingi) się nie udał, więc dokument nie został zapisany. Spróbuj ponownie za chwilę; " +
          "jeśli błąd wraca, sprawdź OPENROUTER_API_KEY i OPENROUTER_EMBEDDING_MODEL.",
      );
    }
    if (embeddings.length !== values.length) {
      throw new KnowledgeError("Model embeddingów zwrócił niepełny wynik, więc dokument nie został zapisany. Spróbuj ponownie.");
    }

    const saved = await supabase()
      .from("chunks")
      .insert(
        pieces.map((piece, index) => ({
          document_id: documentId,
          chunk_index: index,
          content: piece,
          embedding: embeddings[index],
        })),
      );
    if (saved.error) throw new Error(saved.error.message);

    for (const [index, row] of old.data.entries()) {
      const updated = await supabase()
        .from("chunks")
        .update({ embedding: embeddings[pieces.length + index] })
        .eq("id", row.id);
      if (updated.error) throw new Error(updated.error.message);
    }

    // Nowa wersja zapisana w całości, więc usuwamy poprzednie wersje o tym samym tytule.
    const oldIds = previous.data.map((row) => row.id as number);
    if (oldIds.length > 0) {
      const removed = await supabase().from("documents").delete().in("id", oldIds);
      if (removed.error) console.error("Nie udało się usunąć starej wersji:", removed.error.message);
    }

    return { chunks: pieces.length, replaced: oldIds.length, tokens };
  } catch (error) {
    // Sprzątamy: usunięcie dokumentu usuwa też jego fragmenty (on delete cascade).
    const removed = await supabase().from("documents").delete().eq("id", documentId);
    if (removed.error) console.error("Nie udało się usunąć niedokończonego dokumentu:", removed.error.message);

    if (error instanceof KnowledgeError) throw error;
    console.error("Nie udało się zapisać fragmentów:", error);
    throw new KnowledgeError(
      "Etap 3 (zapis fragmentów) się nie udał, więc dokument nie został zapisany. " +
        "Sprawdź tabelę chunks w Supabase: kolumna embedding musi mieć 1536 liczb.",
    );
  }
}

export type DocumentRow = { id: number; title: string; createdAt: string; chunks: number };

// Lista dokumentów. Czyta ją klient zalogowanej osoby (polityka tylko do odczytu).
export async function listDocuments(db: SupabaseClient): Promise<DocumentRow[]> {
  const { data, error } = await db
    .from("documents")
    .select("id, title, created_at, chunks(count)")
    .order("id", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => ({
    id: row.id as number,
    title: row.title as string,
    createdAt: row.created_at as string,
    chunks: ((row.chunks as { count: number }[] | null)?.[0]?.count ?? 0) as number,
  }));
}

export async function deleteDocument(id: number) {
  const { error } = await supabase().from("documents").delete().eq("id", id);
  if (error) throw new Error(error.message);
}

export type KnowledgeChunk = {
  tytul: string; // tytuł dokumentu, z którego pochodzi fragment (nazwa źródła)
  tresc: string; // treść fragmentu
  podobienstwo: number; // od 0 do 1, im bliżej 1, tym bliższe znaczenie
  ponizejProgu: boolean; // true = fragment nie liczy się jako źródło
};

// Wyszukiwanie po znaczeniu: embedding pytania, potem funkcja match_chunks w bazie.
// "db" to klient zalogowanej osoby: wspólną bazę wiedzy firmy czytają wszyscy zalogowani
// (polityka tylko do odczytu), a zapisuje ją wyłącznie serwer kluczem secret (strona /upload).
export async function searchChunks(db: SupabaseClient, question: string): Promise<KnowledgeChunk[]> {
  const { embedding } = await embed({ model: embeddingModel(), value: question });

  const { data, error } = await db.rpc("match_chunks", {
    query_embedding: embedding,
    match_count: MATCH_COUNT,
  });
  if (error) throw new Error(error.message);

  const rows = (data ?? []) as { title: string; content: string; similarity: number }[];
  return rows.map((row) => ({
    tytul: row.title,
    tresc: row.content,
    podobienstwo: Math.round(row.similarity * 100) / 100,
    ponizejProgu: row.similarity < MIN_SIMILARITY,
  }));
}
