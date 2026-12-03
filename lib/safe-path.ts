// Adres powrotu po logowaniu: przyjmujemy tylko ścieżkę wewnątrz aplikacji.
// "//zly.pl" albo "https://zly.pl" dałyby przekierowanie na obcą stronę, więc wtedy wracamy na "/".
export function safeNextPath(value: string | null | undefined): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return "/";
  return value;
}
