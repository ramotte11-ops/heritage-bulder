"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { Language } from "@/config/languages";

const OwnerSpaceContext = createContext<Language | null>(null);

/**
 * UX-G — a workshop opened by a signed-in family has a family space to go
 * back to. The guest one (`/creer`) has none: without this provider,
 * « Mon espace » (`SpaceEntry`) renders nothing.
 */
export function OwnerSpaceProvider({ language, children }: { language: Language; children: ReactNode }) {
  return <OwnerSpaceContext.Provider value={language}>{children}</OwnerSpaceContext.Provider>;
}

export function useOwnerSpace(): Language | null {
  return useContext(OwnerSpaceContext);
}
