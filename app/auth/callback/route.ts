import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { safeNextPath } from "@/lib/safe-path";
import { SUPABASE_PUBLIC_URL, SUPABASE_PUBLISHABLE_KEY } from "@/lib/supabase-public";

// Powrót z logowania przez Google. Supabase odsyła tu przeglądarkę z jednorazowym kodem
// (/auth/callback?code=…). Wymieniamy kod na sesję (zapisuje się w ciasteczkach) i przenosimy do aplikacji.
// Gdy coś pójdzie nie tak albo ktoś anuluje logowanie u Google, wracamy na /login z komunikatem.
export async function GET(request: NextRequest) {
  const next = safeNextPath(request.nextUrl.searchParams.get("next"));
  const failed = new URL("/login?blad=google", request.url);

  const code = request.nextUrl.searchParams.get("code");
  if (!code) return NextResponse.redirect(failed);

  const cookieStore = await cookies();
  const supabase = createServerClient(SUPABASE_PUBLIC_URL, SUPABASE_PUBLISHABLE_KEY, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (cookiesToSet) => {
        for (const { name, value, options } of cookiesToSet) cookieStore.set(name, value, options);
      },
    },
  });

  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) {
    console.error("Logowanie przez Google się nie udało:", error.message);
    return NextResponse.redirect(failed);
  }
  return NextResponse.redirect(new URL(next, request.url));
}
