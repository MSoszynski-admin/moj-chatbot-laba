import { createBrowserClient } from "@supabase/ssr";
import { SUPABASE_PUBLIC_URL, SUPABASE_PUBLISHABLE_KEY } from "@/lib/supabase-public";

// Klient Supabase dla przeglądarki: tylko logowanie, rejestracja i wylogowanie.
// Sesję zapisuje w ciasteczkach, dzięki czemu widzi ją także serwer.
// Danych (rozmów, profilu) przeglądarka nie czyta z bazy sama, robi to serwer.
export function supabaseBrowser() {
  return createBrowserClient(SUPABASE_PUBLIC_URL, SUPABASE_PUBLISHABLE_KEY);
}
