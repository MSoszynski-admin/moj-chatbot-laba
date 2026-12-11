<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Zasady projektu: automatyzacja (lekcja 9)

- Endpointy dla automatu, `app/api/cron/morning/route.ts` (Vercel Cron) i `app/api/webhook/route.ts`, to świadomy wyjątek od zasady `getAuth()`: nie ma tam zalogowanej osoby, więc najpierw sprawdzają sekret z nagłówka `Authorization` (`hasValidSecret()` w `lib/automation.ts`, zmienne `CRON_SECRET` i `WEBHOOK_SECRET`) i bez niego zwracają 401, zanim dotkną bazy albo modelu. Sekretu nie ma w kodzie ani w adresie URL. Logika obu endpointów jest w `lib/automation-handlers.ts`.
- Tabela `briefings` (bez `user_id`, RLS bez polityk) to drugi świadomy wyjątek dla klienta z kluczem secret (`supabase()` z `lib/supabase.ts`): zapis i odczyt wyłącznie w `lib/briefings.ts`. Rozmów, wiadomości i profili nadal nie czytamy kluczem secret. Strona `/briefings` czyta tę tabelę dopiero po `getAuth()`.
- Kolumna `event_id` ma unikalny indeks: jedno zdarzenie z webhooka daje jeden wpis, a poranny briefing z crona ma numer `cron-RRRR-MM-DD`, więc powstaje raz dziennie. Wpis jest rezerwowany przed wywołaniem modelu.
- Briefing składa `createMorningBriefing()` z funkcji w `lib/sources.ts` (pogoda, kursy NBP, wiadomości z kanału RSS Google News), bez płatnego wyszukiwania przez model. Dane i linki spisuje kod, model pisze tylko podsumowanie. Miasta, waluty i tematy są w `BRIEFING_CONFIG`.
- Panel testów na `/briefings` (`app/api/briefings/test/route.ts`) wywołuje te same funkcje co endpointy, z sekretem z ustawień serwera; wymaga logowania i ma dzienny limit wpisów.

## Zasady projektu: bezpieczeństwo (lekcja 10)

- Notatki agenta są w tabeli `notes` (RLS „tylko własne wiersze”) i zapisujemy je połączeniem zalogowanej osoby (`auth.db`), nigdy kluczem secret. Nie trzymamy danych użytkowników w pamięci serwera.
- Walidacja wejścia i filtr wyjścia: reguły w `lib/security-rules.ts` (lista zwrotów, znacznik testowy, limity długości), sprawdzenia w `lib/security-checks.ts`. Ostatnia wiadomość w rozmowie: do 4000 znaków, bez typowej próby manipulacji; wcześniejsze wiadomości, które nie przechodzą walidacji, nie trafiają do modelu. Dokumenty bazy wiedzy z poleceniem dla asystenta AI nie są zapisywane. Odpowiedź czatu jest zbierana w całości i sprawdzana przed wysłaniem (znacznik albo fragment instrukcji dłuższy niż 80 znaków, bez przykładów few-shot); to samo dla analizy i zapisów narzędzi (notatki, profil).
- Bazę wiedzy zmienia i panel `/admin/security` widzi tylko administrator: e-mail z `ADMIN_EMAILS`, sprawdzany na serwerze (`isAdmin()` w `lib/security.ts`).
- Limity użycia: `checkUsage()` z `lib/usage.ts` zaraz po `getAuth()`, przed walidacją i modelem, we wszystkich miejscach, w których użytkownik wywołuje model (czat, analiza, misje, triage, obraz z narzędzia, dokumenty, podsumowanie na dashboardzie). Próg godzinowy `RATE_LIMIT_PER_HOUR` (domyślnie 50) i dzienny `DAILY_TOKEN_LIMIT` (domyślnie 10 000, od północy czasu polskiego). Gdy licznika nie da się odczytać, odmawiamy. Tokeny zapisuje `recordTokens()` z informacji o użyciu zwracanej przez AI SDK. Cron i webhook nie mają tego limitu (chroni je sekret).
- Tabele `api_usage` i `security_events` mają RLS bez polityk: zapis i odczyt tylko kluczem secret, zawsze po sprawdzeniu logowania (świadomy wyjątek, jak `briefings`). W `security_events` nie zapisujemy treści rozmów; przekroczenia limitów najwyżej raz na 10 minut na osobę i rodzaj.
- Czystą logikę limitów i sprawdzeń testują `npm run test:limits` i `npm run test:security` (bez modelu i bez bazy).
