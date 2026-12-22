"use client";

import "@/styles/globals.css";
import { BuilderErrorScreen, useRecoveryLanguage } from "@/components/builder/BuilderErrorScreen";

/** L7-B — last resort for every route: replaces the root layout, so it
 * brings its own document and global styles. */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  const language = useRecoveryLanguage();
  return (
    <html lang={language} translate="no">
      <body>
        <BuilderErrorScreen error={error} retry={retry} builder={false} />
      </body>
    </html>
  );
}
