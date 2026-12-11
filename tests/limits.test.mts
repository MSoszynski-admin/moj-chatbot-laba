// Testy limitów (lekcja 10) bez wywoływania modelu i bez bazy: czysta logika z lib/usage-limits.ts.
// Uruchom: npm run test:limits

import assert from "node:assert/strict";
import { evaluateLimits, nextWarsawMidnight, startOfWarsawDay } from "../lib/usage-limits";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`OK    ${name}`);
}

const now = new Date("2026-12-11T14:00:00Z"); // 15:00 czasu polskiego
const minutesAgo = (n: number) => new Date(now.getTime() - n * 60_000);
const calls = (count: number) => Array.from({ length: count }, (_, i) => minutesAgo(59 - i)); // od 59 do (59-count+1) minut temu
const base = { now, tokensToday: 0, hourLimit: 50, dailyLimit: 10_000 };

test("limit godzinowy: 49 wywołań w godzinie, 50. przechodzi", () => {
  assert.equal(evaluateLimits({ ...base, callsLastHour: calls(49) }).ok, true);
});
test("limit godzinowy: 50 wywołań w godzinie, 51. jest odrzucane", () => {
  const d = evaluateLimits({ ...base, callsLastHour: calls(50) });
  assert.equal(d.ok, false);
  if (!d.ok) {
    assert.equal(d.kind, "limit godzinowy");
    assert.equal(d.retryMinutes, 1); // najstarsze wywołanie (59 min temu) wychodzi z okna za minutę
  }
});
test("limit godzinowy: po godzinie licznik znów pozwala pisać", () => {
  const old = Array.from({ length: 50 }, (_, i) => minutesAgo(61 + i));
  assert.equal(evaluateLimits({ ...base, callsLastHour: old }).ok, true);
});
test("limit dzienny: 9 999 tokenów przechodzi, 10 000 blokuje", () => {
  assert.equal(evaluateLimits({ ...base, callsLastHour: [], tokensToday: 9_999 }).ok, true);
  const d = evaluateLimits({ ...base, callsLastHour: [], tokensToday: 10_000 });
  assert.equal(d.ok, false);
  if (!d.ok) assert.equal(d.kind, "limit dzienny");
});
test("limit dzienny działa osobno od godzinowego (pierwsze wywołanie dnia, ale budżet zużyty)", () => {
  const d = evaluateLimits({ ...base, callsLastHour: [], tokensToday: 12_000 });
  assert.equal(d.ok, false);
});
test("dzień liczony od północy czasu polskiego (zima: 23:00 UTC poprzedniego dnia)", () => {
  assert.equal(startOfWarsawDay(now).toISOString(), "2026-12-10T23:00:00.000Z");
  assert.equal(nextWarsawMidnight(now).toISOString(), "2026-12-11T23:00:00.000Z");
});
test("dzień liczony od północy czasu polskiego (lato: 22:00 UTC poprzedniego dnia)", () => {
  assert.equal(startOfWarsawDay(new Date("2026-07-15T10:00:00Z")).toISOString(), "2026-07-14T22:00:00.000Z");
});
test("zużycie z wczoraj nie liczy się do dzisiaj: 0:30 czasu polskiego to już nowy dzień", () => {
  const justAfterMidnight = new Date("2026-12-11T23:30:00Z"); // 12.12, 0:30 w Polsce
  assert.equal(startOfWarsawDay(justAfterMidnight).toISOString(), "2026-12-11T23:00:00.000Z");
  // wpis z 11.12 o 23:50 czasu polskiego (22:50 UTC) jest przed początkiem dnia, więc nie wchodzi do sumy
  assert.ok(new Date("2026-12-11T22:50:00Z") < startOfWarsawDay(justAfterMidnight));
});

console.log(`\n${passed} testów OK`);
