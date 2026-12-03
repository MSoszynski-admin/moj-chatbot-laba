import { Suspense } from "react";
import { hasSession } from "@/lib/session";
import { loadConversation, type LoadedConversation } from "@/lib/conversations";
import { DATABASE_ERROR, DATABASE_MISSING, isDatabaseConfigured } from "@/lib/supabase";
import { Workspace } from "./workspace";
import { LoginForm } from "./login-form";
import styles from "./page.module.css";

type SearchParams = PageProps<"/">["searchParams"];

async function SessionGate({ searchParams }: { searchParams: SearchParams }) {
  // Najpierw sesja. Bez niej nie czytamy niczego z bazy.
  if (!(await hasSession())) return <LoginForm />;

  // Rozmowa z bazy: ta z adresu (?c=numer, np. otwarta z historii) albo ostatnia.
  // Dzięki temu rozmowa jest na ekranie także po odświeżeniu strony (F5).
  const params = await searchParams;
  const requested = Number(typeof params.c === "string" ? params.c : NaN);
  let loaded: LoadedConversation = { conversationId: null, messages: [] };
  let databaseNotice = "";
  const hasRequested = Number.isInteger(requested) && requested > 0;
  const fresh = params.nowa !== undefined && !hasRequested; // ?nowa=1: pusta, nowa rozmowa
  if (!isDatabaseConfigured()) {
    databaseNotice = DATABASE_MISSING;
  } else if (!fresh) {
    try {
      loaded = await loadConversation(Number.isInteger(requested) && requested > 0 ? requested : undefined);
    } catch (error) {
      console.error("Nie udało się wczytać rozmowy:", error);
      databaseNotice = DATABASE_ERROR;
    }
  }

  return (
    <Workspace
      key={loaded.conversationId ?? "nowa"}
      initialMessages={loaded.messages}
      initialConversationId={loaded.conversationId}
      databaseNotice={databaseNotice}
    />
  );
}

export default function Home({ searchParams }: PageProps<"/">) {
  return (
    <main className={styles.chat}>
      <h1 className={styles.title}>Mój chatbot</h1>

      <Suspense fallback={<p className={styles.waiting}>Ładowanie…</p>}>
        <SessionGate searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
