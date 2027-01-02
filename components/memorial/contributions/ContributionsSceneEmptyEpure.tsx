"use client";

import type { CSSProperties } from "react";
import type { ContributionsFormat } from "@/config/contributions-master-measurements";
import {
  CONTRIBUTIONS_EPURE_CHROME,
  CONTRIBUTIONS_EPURE_EMPTY,
  CONTRIBUTIONS_EPURE_FILES as FILES,
  CONTRIBUTIONS_EPURE_INK as INK,
  CONTRIBUTIONS_EPURE_MOBILE_BACKGROUND as MOBILE_BG,
  CONTRIBUTIONS_EPURE_RATIOS as RATIO,
} from "@/config/contributions-epure-v1";
import { decorLayers, decorVars } from "@/lib/memorial/decor/decor-layers";
import { EpureActions, EpureHeader } from "./ContributionsEpureChrome";
import desktop from "./ContributionsSceneDesktop.module.css";
import mobile from "./ContributionsSceneMobile.module.css";
import styles from "./ContributionsSceneEmpty.module.css";
import { useContributionsLabels } from "./contributions-labels-context";
import { culturalGround, culturalInk, useContributionsComposition } from "./contributions-composition";

/**
 * 13-L5 — état public SANS contribution, collection Épure (proposition C09 :
 * il n'existe pas de Master d'état vide Épure). Composition dynamique sur le
 * fond vierge : l'en-tête Épure, une carte ivoire centrale (accueil, cœur
 * terre cuite entre deux filets, invitation, rameaux ivoire et pêche) et
 * « Laisser un message » seul. Textes du moteur (`contributionsScene.*`).
 */

const u = (v: number) => `calc(var(--u) * ${Math.round(v * 100) / 100})`;

export function ContributionsSceneEmptyEpure({ frame, title, subtitle }: { frame: ContributionsFormat; title: string; subtitle: string }) {
  const labels = useContributionsLabels();
  const chrome = CONTRIBUTIONS_EPURE_CHROME[frame];
  const card = CONTRIBUTIONS_EPURE_EMPTY[frame];
  const base = frame === "desktop" ? desktop : mobile;
  const composition = useContributionsComposition();
  const vars: Record<string, string> = {
    "--u": `calc(100cqw / ${chrome.width})`,
    "--gold": INK.focus,
    aspectRatio: `${chrome.width} / ${chrome.height}`,
    ...(frame === "desktop"
      ? { ...(composition ? {} : decorVars({ backgroundImage: `url(${FILES.backgroundDesktop})` })), backgroundSize: "100% 100%", backgroundRepeat: "no-repeat" }
      : {
          ...(composition ? {} : decorVars({ backgroundImage: `url(${MOBILE_BG.top}), url(${MOBILE_BG.bottom}), url(${MOBILE_BG.middle})` })),
          backgroundSize: "100% auto, 100% auto, 100% auto",
          backgroundPosition: "top center, bottom center, top center",
          backgroundRepeat: "no-repeat, no-repeat, repeat-y",
        }),
    // 13-B.12 — le décor et les encres de l'identité ; la carte reste celle de la collection.
    ...(composition ? ({ ...culturalInk(composition, frame), ...culturalGround(composition[frame]) } as Record<string, string>) : {}),
  };
  const w = card.width;
  const h = card.height;
  const ivoryH = h * 0.4;
  const peachH = h * 0.34;
  return (
    <div className={base.frame} data-contributions-scene={frame} data-contributions-state="empty" data-theme-variant="epure" data-composition={composition?.id}>
      <section className={`${base.stage} ${styles.stage}`} style={vars as CSSProperties} aria-label={title}>
        <EpureHeader chrome={chrome} title={title} subtitle={subtitle} />
        <div
          className={styles.epureCard}
          style={{
            left: u(card.center.x - w / 2),
            top: u(card.center.y - h / 2),
            width: u(w),
            height: u(h),
            transform: `rotate(${card.rotationDeg}deg)`,
            ...decorLayers({ backgroundImage: `url(${FILES.paperIvory})` }),
          }}
          data-empty-card=""
        >
          <div className={styles.epureCardText} style={{ top: u(h * card.welcomeTop) }}>
            <p className={styles.epureWelcome} style={{ fontSize: u(card.welcome) }}>
              {labels.emptyWelcome}
            </p>
            <span className={styles.epureHeart} aria-hidden="true" style={{ height: u(30), margin: `${u(card.welcome * 0.45)} 0` }}>
              <span style={{ width: u(48), height: `max(1px, ${u(1.4)})` }} />
              <svg viewBox="0 0 24 22" style={{ width: u(28), height: u(26) }}>
                <path d="M12 20.3 3.6 12.2A5.2 5.2 0 0 1 11 4.9l1 1 1-1a5.2 5.2 0 0 1 7.4 7.3Z" fill="none" stroke={INK.emptyHeart} strokeWidth="1.6" strokeLinejoin="round" />
              </svg>
              <span style={{ width: u(48), height: `max(1px, ${u(1.4)})` }} />
            </span>
            <p className={styles.epureInvitation} style={{ fontSize: u(card.invitation) }}>
              {labels.emptyInvitation}
            </p>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element -- ornement statique de la carte */}
          <img className={styles.epureSprig} src={FILES.sprigIvory} alt="" style={{ left: u(w * 0.035), bottom: u(h * 0.04), height: u(ivoryH), width: u(ivoryH * RATIO.sprigIvory) }} />
          {/* eslint-disable-next-line @next/next/no-img-element -- ornement statique de la carte */}
          <img className={styles.epureSprig} src={FILES.sprigPeach} alt="" style={{ right: u(w * 0.03), bottom: u(h * 0.04), height: u(peachH), width: u(peachH * RATIO.sprigPeach) }} />
        </div>
        <EpureActions chrome={chrome} viewAll={false} labels={{ leaveMessage: labels.leaveMessage, viewAll: labels.viewAll }} />
      </section>
    </div>
  );
}
