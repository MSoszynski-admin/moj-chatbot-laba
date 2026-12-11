import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";

// Endpointy dla automatu (cron, webhook) nie mają zalogowanej osoby (lekcja 9).
// Zamiast logowania sprawdzają sekret z nagłówka Authorization: "Bearer <sekret>".
// Podajemy nazwę zmiennej; wartość jest tylko w ustawieniach Vercel albo w .env.local.

export type SecretName = "CRON_SECRET" | "WEBHOOK_SECRET";

export function isSecretConfigured(envName: SecretName): boolean {
  return Boolean(process.env[envName]?.trim());
}

export function hasValidSecret(request: Request, envName: SecretName): boolean {
  const secret = process.env[envName]?.trim();
  if (!secret) return false; // brak zmiennej = nikt nie wchodzi
  const header = request.headers.get("authorization") ?? "";
  // Porównujemy skróty o stałej długości, żeby czas odpowiedzi nie zdradzał sekretu.
  const a = createHash("sha256").update(header).digest();
  const b = createHash("sha256").update(`Bearer ${secret}`).digest();
  return timingSafeEqual(a, b);
}

// Odpowiedź, gdy sekretu brak albo się nie zgadza. Nie mówimy, która z tych sytuacji zaszła.
export function forbiddenForAutomation(): Response {
  return Response.json({ error: "Brak dostępu. Ten adres wymaga sekretu w nagłówku Authorization." }, { status: 401 });
}
