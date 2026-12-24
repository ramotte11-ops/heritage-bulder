"use client";

import { useLayoutEffect, useState } from "react";
import { BuilderOpening } from "@/components/builder/BuilderOpening";
import { GuestBuilderRuntime } from "@/components/builder/guest/GuestBuilderRuntime";
import { GuestRecoveryScreen } from "@/components/builder/guest/GuestRecoveryScreen";
import { isLanguage } from "@/config/languages";
import { useSameAccount } from "./use-same-account";
import styles from "./AccountWorkshop.module.css";

/**
 * UX-F (F09) — the Builder on the local drafts of one account. Shown only
 * while that account is the one signed in; hidden, never unmounted, while
 * the question is asked again.
 */
export function AccountWorkshop({ account }: { account: string }) {
  const { state, check } = useSameAccount(account);
  const [opened, setOpened] = useState(false);
  if (state === "same" && !opened) setOpened(true);
  const hidden = opened && state !== "same";

  // The whole page, its dialogs and windows included.
  useLayoutEffect(() => {
    if (!hidden) return;
    const focused = document.activeElement;
    const root = document.documentElement;
    root.style.visibility = "hidden";
    return () => {
      root.style.visibility = "";
      if (focused instanceof HTMLElement && focused.isConnected) focused.focus({ preventScroll: true });
    };
  }, [hidden]);

  return (
    <>
      {opened ? <GuestBuilderRuntime account={account} /> : null}
      {state === "unreachable" ? (
        <div className={opened ? styles.cover : undefined}>
          <GuestRecoveryScreen
            reason="account_unverified"
            language={browserLanguage()}
            title="guestRecovery.slowTitle"
            body="guestRecovery.accountBody"
            action="guestRecovery.retry"
            onAction={check}
          />
        </div>
      ) : opened ? null : (
        <BuilderOpening />
      )}
    </>
  );
}

function browserLanguage() {
  const preferred = navigator.language.slice(0, 2).toLowerCase();
  return isLanguage(preferred) ? preferred : "fr";
}
