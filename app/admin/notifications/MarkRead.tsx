"use client";

import { useActionState } from "react";
import { markAllNotificationsReadAction, markNotificationReadAction } from "./actions";
import styles from "./notifications.module.css";

const ACTIONS = { one: markNotificationReadAction, all: markAllNotificationsReadAction };

export function MarkRead({ scope, fields, children, describedBy }: {
  scope: keyof typeof ACTIONS;
  fields: Record<string, string>;
  children: string;
  describedBy?: string;
}) {
  const [state, action, pending] = useActionState(ACTIONS[scope], "idle");
  return (
    <form className={styles.mark} action={action}>
      {Object.entries(fields).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
      <button
        type="submit"
        aria-disabled={pending}
        aria-describedby={describedBy}
        onClick={(event) => { if (pending) event.preventDefault(); }}
      >
        {pending ? "Enregistrement…" : children}
      </button>
      {state === "failed" && !pending ? <p role="alert">Non enregistré. Réessayez dans quelques instants.</p> : null}
    </form>
  );
}
