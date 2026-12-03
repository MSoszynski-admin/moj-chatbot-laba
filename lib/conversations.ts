import "server-only";
import type { UIMessage } from "ai";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AgentMetadata } from "@/lib/agent-tools";

// Zapis i odczyt rozmów (lekcje 5 i 7).
// Tabela conversations: jedna rozmowa = jeden wiersz (id, created_at, title, user_id).
// Tabela messages: jedna wiadomość = jeden wiersz (conversation_id, role, content, user_id).
// Każda funkcja dostaje "db": klienta zalogowanej osoby (getAuth() z lib/supabase-server.ts).
// Bazy pilnuje RLS: każdy czyta i zapisuje tylko swoje wiersze, a cudza rozmowa wygląda jak nieistniejąca.
// Kolumnę user_id wypełnia sama baza (domyślnie auth.uid()), aplikacja jej nie wysyła.

const TITLE_LENGTH = 60;

// Tekst wiadomości do zapisania. Obrazów nie zapisujemy, zamiast nich jest dopisek „[obraz]”.
export function messageText(message: UIMessage): string {
  const pieces: string[] = [];
  for (const part of message.parts) {
    if (part.type === "text" && part.text.trim()) pieces.push(part.text.trim());
    if (part.type === "file") pieces.push("[obraz]");
    if (part.type === "tool-generujObraz" && part.state === "output-available") pieces.push("[obraz]");
  }
  return pieces.join("\n");
}

export async function createConversation(db: SupabaseClient, firstMessage: string): Promise<number> {
  const title = firstMessage.replace(/\s+/g, " ").slice(0, TITLE_LENGTH) || "Nowa rozmowa";
  const { data, error } = await db.from("conversations").insert({ title }).select("id").single();
  if (error) throw new Error(error.message);
  return data.id;
}

export async function conversationExists(db: SupabaseClient, id: number): Promise<boolean> {
  const { data, error } = await db.from("conversations").select("id").eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  return Boolean(data);
}

// Jedna wymiana: wiadomość użytkownika i gotowa odpowiedź agenta, jednym zapytaniem i w dobrej kolejności.
export async function saveExchange(db: SupabaseClient, conversationId: number, userText: string, assistantText: string) {
  const { error } = await db
    .from("messages")
    .insert([
      { conversation_id: conversationId, role: "user", content: userText },
      { conversation_id: conversationId, role: "assistant", content: assistantText },
    ]);
  if (error) throw new Error(error.message);
}

export type LoadedConversation = {
  conversationId: number | null; // null = nie ma jeszcze żadnej rozmowy
  messages: UIMessage<AgentMetadata>[];
};

// Rozmowa o podanym numerze albo ostatnia (najwyższe id), z wiadomościami od najstarszej.
export async function loadConversation(db: SupabaseClient, id?: number): Promise<LoadedConversation> {
  let conversationId: number | null = null;
  if (id !== undefined) {
    conversationId = (await conversationExists(db, id)) ? id : null;
  } else {
    const last = await db
      .from("conversations")
      .select("id")
      .order("id", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (last.error) throw new Error(last.error.message);
    conversationId = last.data?.id ?? null;
  }
  if (conversationId === null) return { conversationId: null, messages: [] };

  const rows = await db
    .from("messages")
    .select("id, role, content")
    .eq("conversation_id", conversationId)
    .order("id", { ascending: true });
  if (rows.error) throw new Error(rows.error.message);

  const messages: UIMessage<AgentMetadata>[] = [];
  for (const row of rows.data) {
    if (!row.content) continue;
    messages.push({
      id: `db-${row.id}`,
      role: row.role === "user" ? "user" : "assistant",
      parts: [{ type: "text", text: row.content }],
    });
  }
  return { conversationId, messages };
}

export type ConversationRow = { id: number; title: string; createdAt: string; messages: number };

export async function listConversations(db: SupabaseClient): Promise<ConversationRow[]> {
  const { data, error } = await db
    .from("conversations")
    .select("id, title, created_at, messages(count)")
    .order("id", { ascending: false })
    .limit(100);
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => ({
    id: row.id as number,
    title: (row.title as string | null) || "Rozmowa bez tytułu",
    createdAt: row.created_at as string,
    messages: ((row.messages as { count: number }[] | null)?.[0]?.count ?? 0) as number,
  }));
}

export async function deleteConversation(db: SupabaseClient, id: number) {
  const { error } = await db.from("conversations").delete().eq("id", id);
  if (error) throw new Error(error.message);
}
