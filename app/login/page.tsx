import { Suspense } from "react";
import { LoginForm } from "../login-form";
import styles from "../page.module.css";

const ERRORS: Record<string, string> = {
  google: "Logowanie przez Google się nie udało albo zostało anulowane. Spróbuj ponownie.",
};

async function Form({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const params = await searchParams;
  const next = typeof params.next === "string" ? params.next : undefined;
  const blad = typeof params.blad === "string" ? (ERRORS[params.blad] ?? "") : "";
  return <LoginForm next={next} initialError={blad} />;
}

// Strona logowania (lekcja 7). Zalogowaną osobę proxy.ts przenosi od razu do czatu.
export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <main className={styles.chat}>
      <h1 className={styles.title}>Mój chatbot</h1>
      <p className={styles.small}>Asystent Studio Nova. Zaloguj się albo załóż konto.</p>
      <Suspense fallback={<p className={styles.waiting}>Ładowanie…</p>}>
        <Form searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
