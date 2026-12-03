import "server-only"; // ten plik wolno importować tylko po stronie serwera
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// Jedyne miejsce, w którym aplikacja łączy się z bazą Supabase (lekcja 5).
// Adres i klucz pochodzą z .env.local (lokalnie) albo z ustawień Vercel (online).
// Klucz secret otwiera całą bazę, dlatego nie ma przedrostka NEXT_PUBLIC_
// i tego pliku nie importujemy w komponentach z "use client".

export const DATABASE_MISSING =
  "Baza nie jest podłączona: brakuje SUPABASE_URL albo SUPABASE_SECRET_KEY w ustawieniach. " +
  "Do tego czasu rozmowy, profil i baza wiedzy nie działają.";

export const DATABASE_ERROR =
  "Nie udało się połączyć z bazą Supabase. Sprawdź adres i klucz w ustawieniach oraz tabele w Supabase.";

export function isDatabaseConfigured(): boolean {
  return Boolean(process.env.SUPABASE_URL?.trim() && process.env.SUPABASE_SECRET_KEY?.trim());
}

let client: SupabaseClient | null = null;

export function supabase(): SupabaseClient {
  const url = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SECRET_KEY?.trim();
  if (!url || !key) throw new Error(DATABASE_MISSING);

  if (!client) {
    client = createClient(url, key, {
      // Serwer nie loguje żadnego użytkownika Supabase, używa tylko klucza secret.
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return client;
}
