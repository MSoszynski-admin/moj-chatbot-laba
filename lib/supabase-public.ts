// Adres projektu Supabase i klucz publishable (lekcja 7).
// Oba trafiają do przeglądarki i są publiczne z założenia: klucz publishable sam niczego
// nie otwiera, danych pilnują reguły RLS w bazie. Wartości ze zmiennych środowiskowych
// mają pierwszeństwo; domyślne wskazują projekt agent-kurs.
// Klucza secret NIE wolno tu wpisywać (jest tylko w zmiennych serwera, plik lib/supabase.ts).

export const SUPABASE_PUBLIC_URL =
  process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || "https://fohlykaqqjjttzmdslvd.supabase.co";

export const SUPABASE_PUBLISHABLE_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() || "sb_publishable_IcvRdjzhb_rlh1uQQn9Dbg_uC1zoP4y";
