import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { SUPABASE_PUBLIC_URL, SUPABASE_PUBLISHABLE_KEY } from "@/lib/supabase-public";

// Proxy działa przed każdą stroną i każdym endpointem (lekcja 7):
// 1. odświeża sesję Supabase (ciasteczka), żeby logowanie nie wygasało w trakcie pracy,
// 2. niezalogowaną osobę przenosi ze stron aplikacji na /login i zapamiętuje, dokąd chciała wejść.
// To pierwsza bramka. Każda strona i każdy endpoint i tak sprawdza użytkownika sam (getAuth()).

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(SUPABASE_PUBLIC_URL, SUPABASE_PUBLISHABLE_KEY, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (cookiesToSet, headers) => {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) response.cookies.set(name, value, options);
        for (const [name, value] of Object.entries(headers ?? {})) response.headers.set(name, value);
      },
    },
  });
  const { data } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims?.sub);

  const { pathname, search } = request.nextUrl;
  // Endpointy same odpowiadają 401, a powrót z Google (/auth/…) musi zawsze dojść do skutku.
  if (pathname.startsWith("/api/") || pathname.startsWith("/auth/")) return response;

  const onLogin = pathname === "/login";
  if (signedIn !== onLogin) return response;

  const target = request.nextUrl.clone();
  target.search = "";
  if (signedIn) {
    target.pathname = "/";
  } else {
    // Zapamiętujemy, dokąd ktoś chciał wejść (tylko ścieżka wewnątrz aplikacji).
    target.pathname = "/login";
    if (pathname !== "/") target.searchParams.set("next", `${pathname}${search}`);
  }
  const redirect = NextResponse.redirect(target);
  for (const cookie of response.cookies.getAll()) redirect.cookies.set(cookie);
  return redirect;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
