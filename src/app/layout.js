import { Geist, Geist_Mono } from "next/font/google";
import { cookies } from "next/headers";
import "./globals.css";
import ClientShell from "@/components/ClientShell";
import { createPretaContextToken, pretaClaims } from "@/lib/preta-token";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// Read the logged-in user's Preta attributes from the saasify_session cookie (set at
// login — 24h, contains { pretaUser: { plan, role, has_paid, ... } }). We sign these
// SERVER-SIDE on every request and hand the loader a fresh JWT via window.__PRETA_CTX__.
// This replaces the old data-ctx-endpoint fetch of /users/preta-token, which relied on
// the short-lived saasify_access_token and was returning 401 — leaving every
// personalized element hidden until the user logged in again.
async function getPretaContext() {
  let pretaUser = null;

  try {
    const raw = (await cookies()).get("saasify_session")?.value;
    if (!raw) return { pretaUser: null, token: null };
    // Allow-listed and id → uid (lib/preta-token.js). This object is written into the page as
    // window.pretaUser AND signed into the token, so nothing it leaves out reaches Preta.
    pretaUser = pretaClaims(JSON.parse(decodeURIComponent(raw)).pretaUser);
  } catch (e) {
    console.error("[Preta] session parse error:", e?.message);
    return { pretaUser: null, token: null };
  }

  if (!pretaUser) return { pretaUser: null, token: null };

  // Signing is attempted separately so a failure here does not take pretaUser down with
  // it. Only the token needs PRETA_PRIVATE_KEY; window.pretaUser drives client-side
  // targeting on its own. Catching both together meant a missing key silently removed
  // ALL personalization and left nothing in the page to point at the cause.
  let token = null;
  try {
    token = await createPretaContextToken(pretaUser);
  } catch (e) {
    console.error(
      "[Preta] context sign failed — PRETA_PRIVATE_KEY missing or invalid.",
      "Rules that require a verified context will not match.",
      e?.message
    );
  }

  return { pretaUser, token };
}

export default async function RootLayout({ children }) {
  const { pretaUser, token } = await getPretaContext();

  // GTM is switched OFF in code for now, whatever NEXT_PUBLIC_GTM_ID / NEXT_PUBLIC_PRETA_VIA_GTM
  // say in Vercel. The container GTM-53VCW5ZG still injects the old v1 loader
  // (loader-v1 …/boot), which would race the yash test loader below and put two Preta loaders on
  // the page while this site is the v4 analytics test bed. The loader is loaded directly in
  // <head> instead. To test the tag-manager install path again, restore the two env reads:
  //   const gtmId = process.env.NEXT_PUBLIC_GTM_ID || "";
  //   const pretaViaGtm = process.env.NEXT_PUBLIC_PRETA_VIA_GTM === "true";
  // and update the container's Preta tag to the loader this site should use.
  const gtmId = "";
  const pretaViaGtm = false;

  return (
    <html lang="en">
      <head>
        {/* Preta anti-flicker — hide instantly, reveal once the loader injects. */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              "(function(){document.documentElement.style.opacity='0';var t=setTimeout(function(){document.documentElement.style.opacity='';},1500);window.__preta_af_clear=function(){clearTimeout(t);document.documentElement.style.transition='opacity .15s';document.documentElement.style.opacity='1';setTimeout(function(){document.documentElement.style.transition='';document.documentElement.style.opacity='';},200);};})();",
          }}
        />
        {/* Preta context — signed server-side, exposed for the loader BEFORE it runs.
            window.pretaUser feeds client-side targeting; window.__PRETA_CTX__ is the
            signed JWT the edge verifies (data-ctx-var). No network fetch → no 401. */}
        {(pretaUser || token) && (
          <script
            dangerouslySetInnerHTML={{
              __html: [
                pretaUser ? `window.pretaUser=${JSON.stringify(pretaUser)};` : "",
                token ? `window.__PRETA_CTX__=${JSON.stringify(token)};` : "",
              ].join(""),
            }}
          />
        )}
        {/* Preta loader — the "yash" test loader with the v4 dashboard API. This site is the test
            bed for Preta's own analytics on v4, with its own company. The loader host and
            data-api must point at the SAME dashboard: a loader asking another dashboard's API
            finds no config for this domain and silently renders nothing, so the test loader's
            API_URL must be the v4 API too. Context comes from the window var above, so there is
            no /users/preta-token fetch to fail. */}
        {!pretaViaGtm && (
          <>
            {/* Warm the loader connection early. No crossOrigin: a plain <script src> uses a
                credentialed connection, and a crossorigin preconnect would warm the wrong pool. */}
            <link rel="preconnect" href="https://yash-loader-worker.pushkarnagwekar.workers.dev" />
            {/* Two tags instead of /boot, so the preload scanner starts both with the document
                and nothing waits on /boot to name them. Order matters: the bundle reads
                window.PRETA_CONFIG as it initialises, so config must execute first. No async
                (bundle could run before config) and no defer (runs too late to paint early).
                data-* belong on the loader tag — the bundle finds them via document.currentScript. */}
            {/* eslint-disable-next-line @next/next/no-sync-scripts */}
            <script src="https://yash-loader-worker.pushkarnagwekar.workers.dev/config?d=saas-tan-omega.vercel.app"></script>
            {/* eslint-disable-next-line @next/next/no-sync-scripts */}
            <script
              src="https://yash-loader-worker.pushkarnagwekar.workers.dev/l/pretaloader.js?d=saas-tan-omega.vercel.app"
              data-api="https://app.pretasystems.com/v4/api"
              data-measure="https://preta-ingest-worker-test.pushkarnagwekar.workers.dev"
              data-ctx-var="__PRETA_CTX__"
              data-debug="true"
            ></script>
          </>
        )}

        {/* Google Tag Manager. Loads after the page starts, which is exactly why installing
            Preta through it costs the anti-flicker guard above: by the time a GTM-injected
            loader runs, the page has already painted. Kept here so that trade-off can be seen
            rather than argued about. */}
        {gtmId && (
          <script
            dangerouslySetInnerHTML={{
              __html:
                "(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','" +
                gtmId +
                "');",
            }}
          />
        )}
      </head>
      <body className={`${geistSans.variable} ${geistMono.variable} antialiased`}>
        {/* GTM's noscript half. Only reached by visitors with JavaScript off - who by definition
            never run Preta either - but GTM's own install check looks for it, so leaving it out
            makes a correct install report as incomplete. */}
        {gtmId && (
          <noscript>
            <iframe
              src={`https://www.googletagmanager.com/ns.html?id=${gtmId}`}
              height="0"
              width="0"
              style={{ display: "none", visibility: "hidden" }}
            />
          </noscript>
        )}
        {/* App-shell wrapper the loader keys off for clean banner layout. */}
        <div id="__next">
          <ClientShell>{children}</ClientShell>
        </div>
      </body>
    </html>
  );
}
