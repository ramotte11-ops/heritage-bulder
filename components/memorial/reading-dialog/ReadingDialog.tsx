"use client";

import { useEffect, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";

/**
 * 13-B.06 — la fenêtre de lecture d'un hommage : celle des condoléances et
 * des récits (A15), désormais partagée avec les chapitres du Récit de vie.
 *
 * Une fenêtre modale native (`<dialog>`, portée hors de la pile des cartes),
 * montée seulement à la demande et fermée en se démontant ; le focus va au
 * bouton de fermeture, Échap et le fond la ferment. Elle ne dessine rien : la
 * rubrique fournit le feuillet et ses classes, et rend le focus à ce qui l'a
 * ouverte.
 */
export function ReadingDialog({ trigger, inherited, labelledBy, closeLabel, onClose, className, closeClassName, style, data, lockPage = false, children }: {
  /** Ce qui a été touché : le portail sort de l'arbre qui définit les polices
   * (next/font), leurs variables sont relues ici. */
  trigger: HTMLElement;
  inherited: readonly string[];
  labelledBy: string;
  closeLabel: string;
  onClose: () => void;
  className: string;
  closeClassName: string;
  style?: CSSProperties;
  data?: Record<`data-${string}`, string | undefined>;
  /** L'hommage ne défile pas dessous : il est retrouvé où il était. */
  lockPage?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog) {
      const computed = getComputedStyle(trigger);
      for (const name of inherited) {
        const value = computed.getPropertyValue(name);
        if (value) dialog.style.setProperty(name, value);
      }
      if (!dialog.open) dialog.showModal?.();
    }
    closeRef.current?.focus({ preventScroll: true });
  }, [trigger, inherited]);

  // Même verrou que la page secondaire : sur <body>, à largeur constante.
  useLayoutEffect(() => {
    if (!lockPage) return;
    const { style: body } = document.body;
    const saved = { overflow: body.overflow, paddingRight: body.paddingRight };
    const scrollbar = window.innerWidth - document.documentElement.clientWidth;
    body.overflow = "hidden";
    if (scrollbar > 0) body.paddingRight = `${scrollbar}px`;
    return () => {
      body.overflow = saved.overflow;
      body.paddingRight = saved.paddingRight;
    };
  }, [lockPage]);

  return createPortal(
    <dialog
      ref={ref}
      className={className}
      style={style}
      aria-labelledby={labelledBy}
      onClose={onClose}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        // Toucher le fond (hors du feuillet) ferme la lecture.
        if (event.target === event.currentTarget) onClose();
      }}
      {...data}
    >
      {children}
      <button ref={closeRef} type="button" className={closeClassName} onClick={onClose} data-reading-close="">
        <span aria-hidden="true">×</span>
        <span>{closeLabel}</span>
      </button>
    </dialog>,
    document.body,
  );
}
