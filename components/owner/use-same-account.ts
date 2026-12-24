"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ACCOUNT_CHECK_HREF } from "@/lib/guest-draft/guest-entry";

export type SameAccount = "checking" | "same" | "unreachable";

async function currentAccount(): Promise<string | null | undefined> {
  try {
    const response = await fetch(ACCOUNT_CHECK_HREF, { cache: "no-store", credentials: "same-origin" });
    if (!response.ok) return undefined;
    const { account } = (await response.json()) as { account?: unknown };
    return typeof account === "string" ? account : null;
  } catch {
    return undefined;
  }
}

function leaveForSpace(): void {
  window.location.replace("/owner");
}

/**
 * UX-F (F09) — is `account` still the one signed in?
 *
 * The page was rendered for one account, but a browser keeps pages: the Back
 * button, an older tab. Asked when the page is shown, then each time it is
 * shown again. Another account (or none): the page is left at once, for the
 * family space, which knows who is there. No answer: nothing of the draft is
 * shown until there is one.
 */
export function useSameAccount(account: string, enabled = true, leave: () => void = leaveForSpace) {
  const [state, setState] = useState<SameAccount>("checking");
  const latest = useRef(0);
  const leaving = useRef(leave);
  useEffect(() => {
    leaving.current = leave;
  }, [leave]);

  const verify = useCallback(() => {
    const turn = ++latest.current;
    void currentAccount().then((current) => {
      if (turn !== latest.current) return;
      if (current === undefined) setState("unreachable");
      else if (current === account) setState("same");
      else leaving.current();
    });
  }, [account]);

  /** Hides the page until the answer. */
  const check = useCallback(() => {
    setState("checking");
    verify();
  }, [verify]);

  useEffect(() => {
    if (!enabled) return;
    const shown = () => {
      if (document.visibilityState === "visible") check();
    };
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) check();
    };
    // A window beside another one was on screen all along: it is only asked.
    const focused = () => verify();
    verify();
    document.addEventListener("visibilitychange", shown);
    window.addEventListener("pageshow", restored);
    window.addEventListener("focus", focused);
    window.addEventListener("online", focused);
    return () => {
      latest.current += 1;
      document.removeEventListener("visibilitychange", shown);
      window.removeEventListener("pageshow", restored);
      window.removeEventListener("focus", focused);
      window.removeEventListener("online", focused);
    };
  }, [check, enabled, verify]);

  return { state, check };
}
