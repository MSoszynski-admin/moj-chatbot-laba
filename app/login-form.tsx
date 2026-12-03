"use client";

import { useState } from "react";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { safeNextPath } from "@/lib/safe-path";
import styles from "./page.module.css";

type Mode = "login" | "signup";

// Komunikaty Supabase po angielsku zamieniamy na polskie.
function polishError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes("invalid login credentials")) return "Zły e-mail albo hasło.";
  if (m.includes("already registered") || m.includes("already been registered") || m.includes("user already exists"))
    return "Konto z tym adresem już istnieje. Przejdź do zakładki „Zaloguj się”.";
  if (m.includes("password should be at least") || m.includes("weak password"))
    return "Hasło jest za krótkie albo za proste. Użyj co najmniej 8 znaków.";
  if (m.includes("email not confirmed")) return "Adres e-mail nie jest jeszcze potwierdzony. Sprawdź skrzynkę.";
  if (m.includes("invalid email") || m.includes("unable to validate email")) return "Ten adres e-mail jest nieprawidłowy.";
  if (m.includes("rate limit") || m.includes("too many")) return "Za dużo prób. Odczekaj chwilę i spróbuj ponownie.";
  if (m.includes("provider is not enabled")) return "Logowanie przez Google nie jest jeszcze włączone w Supabase.";
  return "Nie udało się. Spróbuj ponownie za chwilę.";
}

export function LoginForm({ next, initialError = "" }: { next?: string; initialError?: string }) {
  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState(initialError);
  const [notice, setNotice] = useState("");
  const [isPending, setIsPending] = useState(false);
  const target = safeNextPath(next);

  async function submit() {
    setError("");
    setNotice("");
    if (!email.trim()) return setError("Wpisz adres e-mail.");
    if (password.length < 8) return setError("Hasło musi mieć co najmniej 8 znaków.");
    setIsPending(true);
    try {
      const supabase = supabaseBrowser();
      if (mode === "login") {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
      } else {
        const { data, error } = await supabase.auth.signUp({ email: email.trim(), password });
        if (error) throw error;
        // Gdy w Supabase włączone jest potwierdzanie adresu, sesji jeszcze nie ma.
        if (!data.session) {
          setNotice("Konto założone. Kliknij link w wiadomości, którą wysłaliśmy na Twój adres, i zaloguj się.");
          setIsPending(false);
          return;
        }
      }
      // Pełne przeładowanie: serwer od razu widzi nową sesję i nie zostają dane poprzedniej osoby.
      window.location.assign(target);
    } catch (e) {
      setError(polishError(e instanceof Error ? e.message : String(e)));
      setIsPending(false);
    }
  }

  async function google() {
    setError("");
    setIsPending(true);
    // Adres powrotu budujemy z adresu, pod którym aplikacja właśnie działa (nie localhost na sztywno).
    const redirectTo = `${window.location.origin}/auth/callback?next=${encodeURIComponent(target)}`;
    const { error } = await supabaseBrowser().auth.signInWithOAuth({ provider: "google", options: { redirectTo } });
    if (error) {
      setError(polishError(error.message));
      setIsPending(false);
    }
  }

  return (
    <div className={styles.login}>
      <div className={styles.tabs} role="tablist" aria-label="Logowanie">
        {(["login", "signup"] as const).map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={mode === value}
            className={mode === value ? styles.tabActive : styles.tab}
            onClick={() => {
              setMode(value);
              setError("");
              setNotice("");
            }}
          >
            {value === "login" ? "Zaloguj się" : "Załóż konto"}
          </button>
        ))}
      </div>

      <form
        className={styles.formColumn}
        onSubmit={(event) => {
          event.preventDefault();
          if (!isPending) submit();
        }}
      >
        <label className={styles.formColumn}>
          E-mail
          <input
            className={styles.input}
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            autoComplete="email"
            required
          />
        </label>
        <label className={styles.formColumn}>
          Hasło (co najmniej 8 znaków)
          <input
            className={styles.input}
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete={mode === "login" ? "current-password" : "new-password"}
            minLength={8}
            required
          />
        </label>
        <button className={styles.send} type="submit" disabled={isPending}>
          {isPending ? "Chwileczkę…" : mode === "login" ? "Zaloguj się" : "Załóż konto"}
        </button>
      </form>

      <button className={styles.ghost} type="button" onClick={google} disabled={isPending}>
        Zaloguj przez Google
      </button>

      {notice && (
        <p className={styles.notice} role="status">
          {notice}
        </p>
      )}
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
