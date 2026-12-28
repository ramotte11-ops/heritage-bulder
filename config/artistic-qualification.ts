/**
 * UX-H — the local qualification of the six universes.
 *
 * True when a workstation may open the whole path (gallery, trial, « Mon
 * style », publication) before a universe is open to families. Always false
 * here, and so in every build. `next dev` alone, started with
 * `HERITAGE_LOCAL_UNIVERSES=1`, reads `artistic-qualification.local.ts` in
 * its place (`localUniversesAlias`, next.config.ts): a build cannot contain
 * that file, whatever its environment says.
 */
export const LOCAL_QUALIFICATION: boolean = false;
