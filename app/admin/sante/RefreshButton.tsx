"use client";

import { useFormStatus } from "react-dom";

export function RefreshButton() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" aria-disabled={pending} onClick={(event) => { if (pending) event.preventDefault(); }}>
      {pending ? "Contrôle en cours…" : "Actualiser l’état des services"}
    </button>
  );
}
