"use client";

import { useEffect, type ReactNode } from "react";
import { DEFAULT_LANGUAGE, isLanguage, type Language } from "@/config/languages";
import styles from "./BuilderDocument.module.css";

/**
 * L7-B — the document around the Builder: the active language is declared,
 * and external page translation is switched off.
 *
 * A browser translator rewrites the page's text nodes behind React's back;
 * the next update then fails (`removeChild`: « not a child of this node »)
 * and takes the whole screen down. The Builder already exists in FR/EN/ES,
 * chosen by the family: nothing is lost by refusing a second translation.
 */

/** Wraps the Builder routes (server-rendered, so it holds before hydration),
 * and marks `<html>` too: dialogs rendered outside this subtree are covered. */
export function BuilderDocument({ children }: { children: ReactNode }) {
  useEffect(() => {
    const root = document.documentElement;
    const previous = root.getAttribute("translate");
    root.setAttribute("translate", "no");
    return () => {
      if (previous === null) root.removeAttribute("translate");
      else root.setAttribute("translate", previous);
    };
  }, []);

  return (
    <div data-heritage-builder="" className={`${styles.scope} notranslate`} translate="no">
      {children}
    </div>
  );
}

let lastLanguage: Language | null = null;

/** Declares the family's language on `<html>` while the caller is mounted. */
export function useDocumentLanguage(language: Language | null): void {
  useEffect(() => {
    if (language === null) return;
    lastLanguage = language;
    const root = document.documentElement;
    const previous = root.lang;
    root.lang = language;
    return () => {
      root.lang = previous;
    };
  }, [language]);
}

/** For a screen that no longer knows the memorial (an error boundary): the
 * language last shown in this tab, else the browser's, else the default. */
export function recoveryLanguage(): Language {
  if (lastLanguage !== null) return lastLanguage;
  const preferred = typeof navigator === "undefined" ? "" : navigator.language.slice(0, 2).toLowerCase();
  return isLanguage(preferred) ? preferred : DEFAULT_LANGUAGE;
}
