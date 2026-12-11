import { Suspense } from "react";
import { redirect } from "next/navigation";
import { loadConversation, type LoadedConversation } from "@/lib/conversations";
import { ensureProfileName } from "@/lib/profile";
import { DATABASE_ERROR } from "@/lib/supabase";
import { getAuth } from "@/lib/supabase-server";
import { isAdmin } from "@/lib/security";
import { Workspace } from "./workspace";
import styles from "./page.module.css";

type SearchParams = PageProps<"/">["searchParams"];

async function SessionGate({ searchParams }: { searchParams: SearchParams }) {
  // Najpierw zalogowana osoba. Bez niej nie czytamy niczego z bazy.
  const auth = await getAuth();
  if (!auth) redirect("/login");

  // Rozmowa z bazy: ta z adresu (?c=numer, np. otwarta z historii) albo ostatnia.
  // Dzięki temu rozmowa jest na ekranie także po odświeżeniu strony (F5).
  const params = await searchParams;
  const requested = Number(typeof params.c === "string" ? params.c : NaN);
  let loaded: LoadedConversation = { conversationId: null, messages: [] };
  let databaseNotice = "";
  const hasRequested = Number.isInteger(requested) && requested > 0;
  const fresh = params.nowa !== undefined && !hasRequested; // ?nowa=1: pusta, nowa rozmowa
  let profileName: string | null = null;
  try {
    profileName = (await ensureProfileName(auth))?.name ?? null;
  } catch (error) {
    console.error("Nie udało się wczytać profilu:", error);
  }
  if (!fresh) {
    try {
      loaded = await loadConversation(auth.db, hasRequested ? requested : undefined);
    } catch (error) {
      console.error("Nie udało się wczytać rozmowy:", error);
      databaseNotice = DATABASE_ERROR;
    }
  }

  return (
    <Workspace
      key={`${auth.user.id}-${loaded.conversationId ?? "nowa"}`}
      user={{
        email: auth.user.email,
        name: profileName ?? auth.user.name,
        avatarUrl: auth.user.avatarUrl,
        isAdmin: isAdmin(auth),
      }}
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
