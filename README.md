# Mój chatbot (kurs LABA: agenci AI, edycja 2)

Asystent fikcyjnej firmy Studio Nova. Next.js 16, AI SDK 7, OpenRouter, Supabase (Postgres + pgvector).
Wersja online: https://moj-chatbot-laba-pi.vercel.app (dostęp na hasło).

## Co potrafi agent

| Lekcja | Funkcja | Gdzie w kodzie |
|---|---|---|
| 3 | wyszukiwanie w internecie ze źródłami, obraz (Nano Banana 2), zdjęcia (Vision), cena w walucie | `lib/agent-tools.ts` |
| 4 | osiem narzędzi: pogoda (Open-Meteo), waluty (NBP), swieta (Nager.Date), wikipedia, kalkulator, czas, notatki, diagnostyka | `lib/agent-tools.ts`, `lib/sources.ts` |
| 4 | pętla ReAct z hamulcami: 6 kroków, 16 wywołań narzędzi, 55 s na zadanie, 10 s na narzędzie; lista kroków i licznik pod odpowiedzią | `app/api/chat/route.ts`, `app/chat.tsx` |
| 4 | asystent podróży `/dashboard`: pięć kart z pięciu źródeł z godziną pobrania, stan OK albo Brak danych, podsumowanie agenta | `app/dashboard/page.tsx`, `lib/trip.ts` |
| 5 | rozmowy w Supabase (przetrwają F5), `/history` z listą i ponownym otwarciem rozmowy, przycisk Nowa rozmowa | `lib/conversations.ts`, `app/history/page.tsx` |
| 5 | profil użytkownika (`user_profiles`: imię i preferencje JSONB), narzędzie `zapiszProfil`, profil dołączany do instrukcji | `lib/profile.ts` |
| 6 | baza wiedzy RAG: `/upload` dzieli tekst na akapity, tworzy embeddingi i zapisuje w pgvector; `searchKnowledge` szuka po znaczeniu | `lib/knowledge.ts`, `app/upload/` |
| 6 | odpowiedź z linią „📎 Źródło”, lista źródeł z podobieństwem i przyciskiem Pokaż fragment, odmowa przy pytaniu spoza bazy | `lib/agent-tools.ts`, `app/chat.tsx` |

Schemat bazy: `supabase/schema.sql` (RLS włączony, bez polityk; dostęp ma tylko serwer kluczem secret).

## Uruchomienie lokalne

1. `npm install`
2. Skopiuj `.env.example` jako `.env.local` i uzupełnij wartości (plik nie trafia na GitHub).
3. W Supabase uruchom `supabase/schema.sql` w SQL Editor.
4. `npm run dev` i otwórz http://localhost:3000

Testy bez internetu i bez prawdziwych modeli: `npm run test:tools`, `npm run test:analysis`.

Pokazanie hamulca pętli: dopisz `?limit=2` do adresu czatu (limit można tylko zmniejszyć).
