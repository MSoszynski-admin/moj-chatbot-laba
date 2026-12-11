import { handleCron, handleWebhook } from "@/lib/automation-handlers";
import { isSecretConfigured } from "@/lib/automation";
import { countToday, latestTestEvent } from "@/lib/briefings";
import { isDatabaseConfigured } from "@/lib/supabase";
import { getAuth, unauthorized } from "@/lib/supabase-server";

export const maxDuration = 60;

// Panel testów na stronie /briefings (lekcja 9). Zalogowana osoba klika przycisk, a serwer wywołuje
// te same funkcje co endpointy /api/cron/morning i /api/webhook, z sekretem z ustawień serwera.
// Sekret nie trafia do przeglądarki. Złe wywołania (zły sekret, złe dane) przechodzą przez tę samą bramkę.

const DAILY_LIMIT = 20; // najwyżej tyle wpisów dziennie, zanim panel przestanie wywoływać model
const ORIGIN = "https://panel-testow.local"; // adres wewnętrzny, żądanie nie wychodzi do sieci

const OPINION = {
  type: "nowa_opinia",
  data: {
    klient: "Irena Sowa",
    ocena: 2,
    tresc: "Kurs był ciekawy, ale kubek pękł po tygodniu i nikt nie odpisał na moją reklamację.",
  },
};

const INQUIRY = {
  type: "nowe_zapytanie",
  data: {
    klient: "Anna Nowicka",
    firma: "Logistyka Północ sp. z o.o.",
    wydarzenie: "wyjazd integracyjny, 2 dni z noclegiem, okolice Szczyrku",
    termin: "29-30.04.2027 albo 6-7.05.2027",
    liczba_osob: 60,
    termin_odpowiedzi: "do końca stycznia 2027",
    wiadomosc: "Budżet jest jeszcze do ustalenia z zarządem. Prosimy o wstępną propozycję.",
  },
};

function cronRequest(secret?: string) {
  return new Request(`${ORIGIN}/api/cron/morning`, { headers: secret ? { Authorization: `Bearer ${secret}` } : {} });
}

function webhookRequest(secret: string, body: unknown) {
  return new Request(`${ORIGIN}/api/webhook`, {
    method: "POST",
    headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

const ACTIONS: Record<string, { opis: string; model: boolean; secret: "CRON_SECRET" | "WEBHOOK_SECRET" | null }> = {
  briefing: { opis: "Briefing ręcznie (z sekretem CRON_SECRET)", model: true, secret: "CRON_SECRET" },
  cron_bez_sekretu: { opis: "Wywołanie /api/cron/morning bez sekretu", model: false, secret: null },
  zdarzenie: { opis: "Webhook: nowa opinia klienta (nowe event_id)", model: true, secret: "WEBHOOK_SECRET" },
  zapytanie: { opis: "Webhook: nowe zapytanie o wydarzenie (nowe event_id)", model: true, secret: "WEBHOOK_SECRET" },
  powtorka: { opis: "Webhook: to samo zdarzenie jeszcze raz (powtórka)", model: false, secret: "WEBHOOK_SECRET" },
  zly_sekret: { opis: "Webhook ze złym sekretem", model: false, secret: null },
  zle_dane: { opis: "Webhook bez pola type (zły kształt danych)", model: false, secret: "WEBHOOK_SECRET" },
};

export async function POST(request: Request) {
  const auth = await getAuth();
  if (!auth) return unauthorized();

  const body = await request.json().catch(() => null);
  const action = typeof body?.akcja === "string" ? body.akcja : "";
  const spec = ACTIONS[action];
  if (!spec) return Response.json({ error: "Nie ma takiego testu." }, { status: 400 });
  if (!isDatabaseConfigured()) return Response.json({ error: "Baza nie jest podłączona." }, { status: 503 });
  if (spec.secret && !isSecretConfigured(spec.secret)) {
    return Response.json({ error: `Brak zmiennej ${spec.secret} w ustawieniach Vercel. Dodaj ją i opublikuj ponownie.` }, { status: 503 });
  }
  if (spec.model && (await countToday()) >= DAILY_LIMIT) {
    return Response.json({ error: `Dzienny limit testów (${DAILY_LIMIT} wpisów) wyczerpany. Wróć jutro.` }, { status: 429 });
  }

  const cronSecret = process.env.CRON_SECRET?.trim() ?? "";
  const webhookSecret = process.env.WEBHOOK_SECRET?.trim() ?? "";
  const stamp = Date.now();
  let response: Response;
  switch (action) {
    case "briefing":
      response = await handleCron(cronRequest(cronSecret));
      break;
    case "cron_bez_sekretu":
      response = await handleCron(cronRequest());
      break;
    case "zdarzenie":
      response = await handleWebhook(webhookRequest(webhookSecret, { event_id: `test-opinia-${stamp}`, ...OPINION }));
      break;
    case "zapytanie":
      response = await handleWebhook(webhookRequest(webhookSecret, { event_id: `test-zapytanie-${stamp}`, ...INQUIRY }));
      break;
    case "powtorka": {
      const last = await latestTestEvent();
      if (!last) return Response.json({ error: "Najpierw wyślij zdarzenie testowe." }, { status: 409 });
      response = await handleWebhook(webhookRequest(webhookSecret, last));
      break;
    }
    case "zly_sekret":
      response = await handleWebhook(webhookRequest("zly-sekret-testowy", { event_id: `test-zly-${stamp}`, ...OPINION }));
      break;
    default: {
      const { type: _pominiete, ...bezTypu } = OPINION;
      response = await handleWebhook(webhookRequest(webhookSecret, { event_id: `test-dane-${stamp}`, ...bezTypu }));
    }
  }

  const inner = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  const { briefing: _tresc, ...skrot } = inner; // pełną treść widać na liście poniżej
  return Response.json({
    akcja: action,
    opis: spec.opis,
    status: response.status,
    odpowiedz: skrot,
    czas: new Date().toLocaleString("pl-PL", { timeZone: "Europe/Warsaw", timeStyle: "medium" }),
  });
}
