"use client";

import type { Language } from "@/config/languages";
import { translate } from "@/lib/i18n/translate";
import { WaitingLink } from "../WaitingLink";
import { FloatingInvitation } from "./publication/FloatingInvitation";
import styles from "./publication/publication.module.css";
import { useInvitation } from "./publication/use-invitation";

/**
 * UX-D3 — the same invitation in the guest Builder. Nothing can be published
 * from here: it leads to the durable save, where the family signs in, and its
 * action says so. A plain link — the guest Builder reaches no server action.
 */
export function GuestInvitation({
  language,
  ambiance,
  signInHref,
  signedIn = false,
  suspended,
}: {
  language: Language;
  ambiance: "light" | "dark";
  signInHref: string;
  signedIn?: boolean;
  suspended: boolean;
}) {
  const { end, arrival, pill, show, dismiss } = useInvitation({ watching: !suspended, proposes: true });
  if (suspended) return null;
  return (
    <FloatingInvitation
      language={language}
      ambiance={ambiance}
      end={end}
      state="sign-in"
      title={translate(language, "publish.inviteTitle")}
      lede={translate(language, "publish.inviteLede")}
      arrival={arrival}
      pill={pill}
      proposes
      review
      onOpen={show}
      onClose={dismiss}
    >
      <WaitingLink className={styles.primary} href={signInHref} pendingLabel={translate(language, "common.pleaseWait")} data-publication-sign-in="">
        {translate(language, signedIn ? "publish.saveToPublish" : "publish.signInToPublish")}
      </WaitingLink>
    </FloatingInvitation>
  );
}
