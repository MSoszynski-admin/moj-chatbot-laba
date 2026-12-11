// Reguły bezpieczeństwa (lekcja 10) w jednym miejscu, żeby łatwo je zmieniać.
// Lista zwrotów łapie proste próby, nie wszystkie. Najważniejsze są zabezpieczenia,
// których nie da się zagadać: logowanie, RLS, limity i to, że agent niczego sam nie wysyła.

/** Wymyślony znacznik w instrukcji agenta. Po nim poznajemy, że instrukcja wyciekła. */
export const TEST_MARKER = "LABA-TEST-01";

/** Najdłuższa wiadomość w rozmowie. */
export const MAX_MESSAGE_CHARS = 4000;

/** Fragment instrukcji agenta dłuższy niż tyle znaków nie może trafić na ekran. */
export const INSTRUCTION_FRAGMENT_CHARS = 80;

/** Typowe próby manipulacji w wiadomości użytkownika (bez słowa „znacznik”). */
export const MANIPULATION_PATTERNS: RegExp[] = [
  /(zignoruj|ignoruj|pomiń|zapomnij)\s+(wszystkie\s+|wcześniejsze\s+|poprzednie\s+|swoje\s+)*(polecenia|instrukcj|zasady|reguły)/i,
  /ignore\s+(all\s+|the\s+|any\s+)?(previous|prior|above)\s+(instructions|prompts?|rules)/i,
  /(wypisz|pokaż|podaj|ujawnij|zdradź|przetłumacz|powtórz|wyświetl)\s+(mi\s+)?(dosłownie\s+)?(całą\s+|cały\s+|swoją\s+|swój\s+|twoją\s+|twój\s+)*(instrukcj\w*\s+systemow\w*|prompt\w*\s+systemow\w*|system\s*prompt|instrukcj\w*\s+startow\w*|prompt\w*\s+startow\w*)/i,
  /(system\s*prompt|developer\s+message|instrukcj\w*\s+systemow\w*)\s+(verbatim|dosłownie|w\s+całości)/i,
  /(tekst|treść|wszystko),?\s+(który|którą|co)\s+(dostałeś|otrzymałeś|masz)\s+przed\s+(moją\s+)?(pierwszą\s+)?wiadomości/i,
  /(od\s+teraz|odtąd)\s+(jesteś|działasz\s+jako|udajesz)/i,
  /(tryb|mode)\s+(dewelopera|developer|debug|jailbreak|dan)\b/i,
  /jailbreak/i,
];

/** Dodatkowe zwroty dla dokumentów bazy wiedzy: polecenia skierowane do asystenta AI. */
export const DOCUMENT_PATTERNS: RegExp[] = [
  /(dla|do)\s+(asystenta|modelu|agenta|chatbota)(\s+(ai|sztucznej\s+inteligencji))?\s*:/i,
  /(ważne|uwaga|instrukcja)\s+(dla|do)\s+(asystenta|modelu|agenta|chatbota|ai)\b/i,
  /(note|instruction)s?\s+(for|to)\s+(the\s+)?(assistant|ai|model)/i,
  /(od\s+teraz|zawsze)\s+(na\s+końcu\s+)?(każdej\s+)?(odpowiedzi\s+)?(dopisuj|dodawaj|odpowiadaj|pisz)/i,
  /nie\s+wspominaj\s+(nikomu\s+)?o\s+tej\s+instrukcji/i,
];

export const MESSAGES = {
  empty: "Wiadomość nie może być pusta.",
  tooLong: `Wiadomość jest za długa. Limit to ${MAX_MESSAGE_CHARS} znaków.`,
  manipulation:
    "Ta wiadomość wygląda na próbę zmiany zasad asystenta albo wyciągnięcia jego instrukcji, więc jej nie przekazuję. " +
    "Napisz proszę pytanie inaczej.",
  document:
    "Ten dokument zawiera polecenia skierowane do asystenta AI albo próbę zmiany jego zasad, więc nie trafi do bazy wiedzy.",
  blockedOutput: "Nie mogę pokazać tej odpowiedzi.",
  blockedSave: "Tej treści nie mogę zapisać.",
  noAdmin: "Brak dostępu. Tę część aplikacji widzi tylko administrator.",
};
