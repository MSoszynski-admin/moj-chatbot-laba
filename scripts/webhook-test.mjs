import { call } from "./call.mjs";

// npm run webhook:test (lokalnie) albo z --prod (adres z APP_URL w .env.local).
// Warianty: --bad-secret (401) i --bad-data (400, bez pola type).
const prod = process.argv.includes("--prod");
const badData = process.argv.includes("--bad-data");
const badSecret = process.argv.includes("--bad-secret");

const event = {
  event_id: "evt-101",
  type: "nowa_opinia",
  data: {
    klient: "Irena Sowa",
    ocena: 2,
    tresc: "Kurs był ciekawy, ale kubek pękł po tygodniu i nikt nie odpisał na moją reklamację.",
  },
};
if (badData) delete event.type;

await call({
  baseUrl: "http://localhost:3000",
  baseUrlEnv: prod ? "APP_URL" : undefined,
  path: "/api/webhook",
  secretName: "WEBHOOK_SECRET",
  method: "POST",
  body: event,
  badSecret,
});
