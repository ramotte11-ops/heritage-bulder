"use client";

import { useState } from "react";
import { artisticIdentity } from "@/config/artistic-catalogue";
import type { Language } from "@/config/languages";
import { ArtisticHero } from "@/components/memorial/hero/ArtisticHero";
import { reviewableArtisticIdentities } from "@/lib/memorial/artistic-choices";
import {
  cancelArtisticTrial,
  resolveArtisticConfirmation,
  shownVariant,
  startArtisticTrial,
  tryArtisticIdentity,
} from "@/lib/memorial/artistic-trial";
import type { HeroContent } from "@/types/hero";

/** Preuve d'usage du contrat UX-H — un banc, pas la galerie (Chef 13-A). */
export function ArtisticTrialBench({
  hero,
  photo,
  language,
}: {
  hero: HeroContent;
  photo: { readUrl: string } | null;
  language: Language;
}) {
  const [trial, setTrial] = useState(() => startArtisticTrial({ skin: "intemporel", skinVariant: "light" })!);
  const [previewing, setPreviewing] = useState(false);
  const confirmation = resolveArtisticConfirmation(trial);

  return (
    <main>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 12, padding: 12 }}>
        {reviewableArtisticIdentities().map((entry) => (
          <button
            key={entry.id}
            type="button"
            data-try={entry.id}
            aria-pressed={previewing && trial.shownIdentity === entry.id}
            onClick={() => {
              setTrial((current) => tryArtisticIdentity(current, entry.id));
              setPreviewing(true);
            }}
          >
            {entry.thumbnail !== null && (
              <picture>
                <source srcSet={entry.thumbnail.avif} type="image/avif" />
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={entry.thumbnail.fallback} alt="" width={235} height={105} loading="lazy" />
              </picture>
            )}
            {entry.id} · {entry.stage}
          </button>
        ))}
        <button type="button" data-cancel="" onClick={() => setTrial(cancelArtisticTrial)}>
          Annuler l’essai
        </button>
        <output data-confirmation={confirmation.status}>
          Enregistré : {trial.storedIdentity} · Affiché : {artisticIdentity(trial.shownIdentity).id} · Confirmation :{" "}
          {confirmation.status}
        </output>
      </div>
      {previewing && (
        <ArtisticHero
          identity={trial.shownIdentity}
          skinVariant={shownVariant(trial)}
          hero={hero}
          photo={photo}
          language={language}
        />
      )}
    </main>
  );
}
