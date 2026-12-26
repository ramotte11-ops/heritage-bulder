"use client";

import { artisticIdentity, type ArtisticIdentity } from "@/config/artistic-catalogue";
import type { Language } from "@/config/languages";
import type { SkinVariant } from "@/config/skins";
import { translate, translateWith } from "@/lib/i18n/translate";
import { availableUniverses } from "@/lib/memorial/artistic-choices";
import { shownVariant, type ArtisticTrial } from "@/lib/memorial/artistic-trial";
import { AmbianceChoice, StyleOptions } from "./StyleOptions";
import { StyleThumbnail, collectionName, creationName, universeName } from "./StyleGallery";
import styles from "./style.module.css";

/**
 * UX-H04 — « Mon style »: what is stored, and another style to see. It only
 * selects; the personalised trial it opens holds the one confirmation.
 */
export function StyleMenu({
  language,
  identities,
  trial,
  onIdentity,
  onAmbiance,
  onSee,
  onBrowse,
  onCancel,
}: {
  language: Language;
  identities: readonly ArtisticIdentity[];
  trial: ArtisticTrial;
  onIdentity: (identity: ArtisticIdentity) => void;
  onAmbiance: (variant: SkinVariant) => void;
  onSee: () => void;
  onBrowse: () => void;
  onCancel: () => void;
}) {
  const shown = artisticIdentity(trial.shownIdentity);
  const stored = artisticIdentity(trial.storedIdentity);
  const universes = availableUniverses(identities);
  const collections = identities.filter((entry) => entry.universe === shown.universe);

  return (
    <div className={styles.menu}>
      <p className={styles.current} data-style-current={trial.storedIdentity}>
        {translateWith(language, "style.current", {
          name: [
            creationName(language, stored, universes.length > 1),
            // The ambiance only where it is a choice.
            ...(stored.ambiances.length > 1
              ? [translate(language, trial.stored.skinVariant === "light" ? "hero.ambianceLight" : "hero.ambianceDark")]
              : []),
          ].join(" · "),
        })}
      </p>
      <StyleThumbnail identity={shown} />
      {universes.length > 1 && (
        <StyleOptions
          legend={translate(language, "style.universe")}
          name="style-universe"
          value={shown.universe}
          options={universes.map((id) => ({ id, label: universeName(language, id) }))}
          onChange={(universe) => {
            const there = identities.filter((entry) => entry.universe === universe);
            onIdentity(there.find((entry) => entry.collection === shown.collection) ?? there[0]);
          }}
        />
      )}
      {collections.length > 0 && (
        <StyleOptions
          legend={translate(language, "preview.collection")}
          name="style-collection"
          value={shown.collection}
          options={collections.map((entry) => ({ id: entry.collection, label: collectionName(language, entry) }))}
          onChange={(collection) => onIdentity(collections.find((entry) => entry.collection === collection)!)}
        />
      )}
      <AmbianceChoice language={language} identity={shown} value={shownVariant(trial)} onChange={onAmbiance} />
      <div className={styles.menuActions}>
        <button type="button" className={styles.primary} onClick={onSee} data-style-see="">
          {translate(language, "style.see")}
        </button>
        {universes.length > 1 && (
          <button type="button" className={styles.quiet} onClick={onBrowse} data-style-browse="">
            {translate(language, "style.allUniverses")}
          </button>
        )}
        <button type="button" className={styles.quiet} onClick={onCancel} data-style-cancel="">
          {translate(language, "hero.changeStyleCancel")}
        </button>
      </div>
    </div>
  );
}
