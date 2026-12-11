"use client";

import { useState } from "react";
import Link from "next/link";
import type { UIMessage } from "ai";
import type { AgentMetadata } from "@/lib/agent-tools";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { Analysis } from "./analysis";
import { Chat } from "./chat";
import styles from "./page.module.css";

type Tab = "chat" | "analysis";

export type HeaderUser = { email: string; name: string | null; avatarUrl: string | null; isAdmin?: boolean };

// Avatar z konta Google, a bez zdjęcia kółko z pierwszą literą imienia albo adresu.
function Avatar({ user }: { user: HeaderUser }) {
  if (user.avatarUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img className={styles.avatar} src={user.avatarUrl} alt="" referrerPolicy="no-referrer" />;
  }
  const letter = (user.name || user.email || "?").trim().charAt(0).toUpperCase();
  return (
    <span className={styles.avatarLetter} aria-hidden="true">
      {letter}
    </span>
  );
}

export function Workspace({
  user,
  ...props
}: {
  user: HeaderUser;
  initialMessages?: UIMessage<AgentMetadata>[];
  initialConversationId?: number | null;
  databaseNotice?: string;
}) {
  const [tab, setTab] = useState<Tab>("chat");
  const [logoutFailed, setLogoutFailed] = useState(false);

  async function logout() {
    setLogoutFailed(false);

    try {
      // Wylogowanie kończy sesję w Supabase i kasuje ciasteczka.
      // Pełne przejście na /login czyści z ekranu rozmowę, historię i profil poprzedniej osoby.
      const { error } = await supabaseBrowser().auth.signOut();
      if (error) throw error;
      window.location.replace("/login");
    } catch {
      setLogoutFailed(true);
    }
  }

  return (
    <>
      <div className={styles.toolbar}>
        <div className={styles.tabs} role="tablist" aria-label="Tryb">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "chat"}
            className={tab === "chat" ? styles.tabActive : styles.tab}
            onClick={() => setTab("chat")}
          >
            Czat
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "analysis"}
            className={tab === "analysis" ? styles.tabActive : styles.tab}
            onClick={() => setTab("analysis")}
          >
            Analiza wiadomości
          </button>
        </div>

        <div className={styles.user}>
          <Avatar user={user} />
          <span className={styles.userText}>
            {user.name && <strong>{user.name}</strong>}
            <span className={styles.small}>{user.email}</span>
          </span>
        </div>

        <nav className={styles.nav}>
          <Link href="/history">Historia</Link>
          {user.isAdmin && <Link href="/upload">Baza wiedzy</Link>}
          <Link href="/dashboard">Asystent podróży</Link>
          <Link href="/misje">Misje</Link>
          <Link href="/email-triage">Triage</Link>
          <Link href="/briefings">Briefingi</Link>
          {user.isAdmin && <Link href="/admin/security">Bezpieczeństwo</Link>}
        </nav>

        {logoutFailed && (
          <p className={styles.toolbarError} role="alert">
            Nie udało się wyjść. Spróbuj ponownie.
          </p>
        )}
        <button className={styles.logout} type="button" onClick={logout}>
          Wyloguj
        </button>
      </div>

      {/* Oba widoki zostają zamontowane, żeby przełączenie nie kasowało rozmowy. */}
      <div className={styles.panel} hidden={tab !== "chat"}>
        <Chat {...props} />
      </div>
      <div className={styles.panel} hidden={tab !== "analysis"}>
        <Analysis />
      </div>
    </>
  );
}
