import type { ComponentType, CSSProperties } from "react";
import type { RendererKey } from "@/config/memorial-section-renderers";
import type { AssembledMemorial } from "@/lib/memorial/assembly/assemble-memorial";
import type { AssembledSection, RendererPropsMap } from "@/lib/memorial/assembly/renderer-adapters";
import { decorGround } from "@/lib/memorial/decor/decor-ground";
import { RENDERER_COMPONENTS } from "./renderer-registry";
import { MemorialArchives } from "./MemorialArchives";
import { MemorialCards } from "./MemorialCards";

/**
 * Étape 2 — Assembleur du Memorial: renders an `AssembledMemorial`
 * (lib/memorial/assembly/assemble-memorial.ts) — its sections, in
 * order, each through its own real renderer.
 *
 * Deliberately inert: no state, no hooks, no `"use client"` (a server
 * page can mount it; each renderer is its own client boundary), no
 * page chrome, no background, no spacing, no extra `SkinScope` (every
 * renderer brings its own). Each section sits in one neutral block
 * `<div data-memorial-section>` carrying no class of its own — only, since
 * COR-01, what the cards need while a decor is on its way: `data-decor`
 * (every rubrique after the Hero waits for the reader) and its paper's tone.
 *
 * Cartes mémorielles V2.1 (validées PO) : the blocks sit inside
 * `MemorialCards`, the one client engine that turns each of them into a
 * card the next one slides over — for the Preview and the public page
 * alike. The engine never reaches inside a renderer; it only writes its
 * measurement variables on the neutral blocks. The former Récit →
 * Traditions fade (`data-previous-section`) is no longer emitted: each
 * Master keeps its own native edge and the cards separate them.
 *
 * An `unavailable` Memorial renders nothing at all (QG D1): what to say
 * instead belongs to the caller (the future Preview), never to a
 * placeholder here. A failed section is simply absent from `sections`.
 *
 * Assumes, like the four renderers, a full-viewport-width mount.
 *
 * « Gérer les rubriques visibles »: a section the family hid is simply
 * absent from `sections`; when it is archivable (death notice, ceremony)
 * it comes back, after the flow, behind a discreet link
 * (`MemorialArchives`) — never in the flow itself.
 */
export interface MemorialAssemblyProps {
  assembled: AssembledMemorial;
}

function renderSection<K extends RendererKey>(section: AssembledSection & { rendererKey: K }) {
  const Renderer = RENDERER_COMPONENTS[section.rendererKey] as ComponentType<RendererPropsMap[K]>;
  return <Renderer {...(section.props as RendererPropsMap[K] & object)} />;
}

export function MemorialAssembly({ assembled }: MemorialAssemblyProps) {
  if (assembled.status !== "assembled") return null;

  const { skin, skinVariant, artisticIdentity, sections } = assembled;
  const decorKey = [skin, artisticIdentity, skinVariant, ...sections.map((section) => section.sectionId)].join("/");

  return (
    <div data-memorial-assembly="">
      <MemorialCards decorKey={decorKey}>
        {sections.map((section, index) => (
          // COR-01 — the decors below the Hero wait for the reader (decor-gate.ts).
          <div
            key={section.sectionId}
            data-memorial-section={section.sectionId}
            data-decor={index === 0 ? undefined : "wait"}
            style={{ "--decor-ground": decorGround(section.sectionId, assembled) } as CSSProperties}
          >
            {renderSection(section)}
          </div>
        ))}
      </MemorialCards>
      <MemorialArchives sections={assembled.archivedSections ?? []} language={assembled.language} />
    </div>
  );
}
