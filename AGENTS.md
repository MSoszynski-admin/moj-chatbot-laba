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
