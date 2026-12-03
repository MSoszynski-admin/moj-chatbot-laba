import "server-only";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { SUPABASE_PUBLIC_URL, SUPABASE_PUBLISHABLE_KEY } from "@/lib/supabase-public";

// Klient zalogowanej osoby (serwer) i sprawdzanie, kto jest zalogowany (lekcja 7).
// Klient powstaje przy każdym zapytaniu: klucz publishable + sesja z ciasteczek.
// Baza widzi wtedy konkretną osobę, a RLS oddaje tylko jej wiersze.

export type AppUser = {
  id: string; // identyfikator konta w Supabase (ten sam trafia do kolumny user_id)
  email: string;
  name: string | null; // imię i nazwisko z konta Google; przy logowaniu e-mailem brak
  avatarUrl: string | null; // zdjęcie z konta Google; przy logowaniu e-mailem brak
  provider: string; // email albo google
};

export type Auth = {
  user: AppUser;
  db: SupabaseClient; // klient tej osoby: rozmowy, wiadomości, profil, odczyt bazy wiedzy
};

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

// Kto jest zalogowany? Zwraca osobę i jej klienta bazy albo null, gdy nikt.
// getClaims() sprawdza podpis sesji, nie ufa samemu ciasteczku.
// Identyfikator użytkownika bierzemy wyłącznie stąd: nigdy z formularza, adresu ani od modelu.
export async function getAuth(): Promise<Auth | null> {
  await connection();
  const cookieStore = await cookies();

  const db = createServerClient(SUPABASE_PUBLIC_URL, SUPABASE_PUBLISHABLE_KEY, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (cookiesToSet) => {
        try {
          for (const { name, value, options } of cookiesToSet) cookieStore.set(name, value, options);
        } catch {
          // Strona (Server Component) nie może zapisywać ciasteczek. Sesję odświeża proxy.ts.
        }
      },
    },
  });

  const { data, error } = await db.auth.getClaims();
  const claims = data?.claims;
  if (error || !claims?.sub) return null;

  // Dane z konta Google są w user_metadata (full_name albo name, avatar_url albo picture).
  const metadata = (claims.user_metadata ?? {}) as Record<string, unknown>;
  const appMetadata = (claims.app_metadata ?? {}) as Record<string, unknown>;
  const avatar = text(metadata.avatar_url) ?? text(metadata.picture);

  return {
    db,
    user: {
      id: claims.sub,
      email: text(claims.email) ?? "",
      name: text(metadata.full_name) ?? text(metadata.name),
      avatarUrl: avatar?.startsWith("https://") ? avatar : null,
      provider: text(appMetadata.provider) ?? "email",
    },
  };
}

// Odpowiedź endpointu, gdy nikt nie jest zalogowany.
export function unauthorized(): Response {
  return Response.json({ error: "Brak dostępu. Zaloguj się." }, { status: 401 });
}
