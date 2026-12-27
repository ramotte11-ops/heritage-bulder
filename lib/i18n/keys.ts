/**
 * Mission 022 — the i18n foundation's canonical key set.
 *
 * Every system text this codebase can resolve through `lib/i18n/translate.ts`
 * has a key here, and only here. This list is deliberately tiny: just
 * enough generic, reusable text to prove `language + key -> text` end to
 * end (mission brief section 4), not a place to pre-translate real
 * product copy. Adding a key is a deliberate, reviewed step — never a
 * dumping ground for one component's specific wording.
 *
 * Convention (mission brief section 5): "<namespace>.<name>", flat, one
 * level deep on purpose (no deeper tree, no key-building framework).
 * `common` is generic actions reusable anywhere, `nav` is minimal
 * navigation, `errors` is generic failure text. A key never encodes the
 * English string itself (no `common.continueButton` echoing "Continue"),
 * and never names a component when the concept is generic (no
 * `builder.saveButton` — see `common.save`). The Builder's own
 * French-hardcoded interface text (`lib/builder/section-labels.ts`) is a
 * deliberate, separate, pre-existing exception this mission does not
 * touch — see that file's own docstring.
 *
 * Mission 023 adds two keys, in the same convention, for T01 (Welcome +
 * choix de langue): `onboarding` for the one concept T01 itself asks
 * ("choose your language", displayed in all three languages at once on
 * that screen — never a component name, since a later onboarding step
 * could reuse it just as well), and `builder` for the minimal stopgap
 * notice a memorial reaches right after a language is chosen but before
 * it is otherwise configured (see app/builder/[memorialId]/page.tsx).
 * T01's own CTA reuses the existing `common.continue` rather than a
 * third key for the same concept.
 *
 * Mission 024 adds a `context` namespace for T02 (choix du contexte
 * éditorial): the title, subtitle, and each of the two cards' title +
 * description, in the QG's own validated copy (mission brief section
 * 7) — six keys, one per distinct piece of text, none of them named
 * after a component. T02's CTA reuses `common.continue` again, and
 * reaching an unconfigured memorial past T02 reuses the same
 * `builder.notConfiguredYet` T01 already uses — no third stopgap text.
 *
 * Mission 026 adds a `preview` namespace for the Live Preview layout
 * mechanic's three own controls (mission brief sections 5, 6, 8) — the
 * discreet access label shown once the preview is unlocked but closed
 * ("Voir l'aperçu", reused verbatim on mobile for the same concept), the
 * desktop dismiss label ("Masquer l'aperçu"), and the mobile-only return
 * label ("Revenir à la création"), which is deliberately its own key
 * rather than reusing `common.back` — the QG-validated copy names the
 * destination ("la création"), a concept `common.back` does not carry.
 * None of the three is named after a component, same convention as
 * every namespace above.
 *
 * Mission 032 adds a `hero` namespace for PAGE A (T03 nom affiché + T04
 * dates) and PAGE B (T05 quelques mots) — one key per distinct piece of
 * text, none named after a component. `identityTitle`/`identitySubtitle`
 * are PAGE A's copy; `displayNameLabel`/`displayNameRequired`,
 * `birthLabel`/`deathLabel` and `dateModeYear`/`dateModeFull` are its
 * field-level labels. `dateInvalid`/`chronologyImpossible` are the two
 * human, local date errors section 19 of the mission brief asks for —
 * never a technical message. `dataUnavailable` is the one notice shown
 * instead of the form when the stored Hero is corrupted (never silently
 * treated as empty — mission brief section 10). PAGE B's copy is
 * `phraseTitle`/`phraseSubtitle`, whatever A00 says (UX-C: the phrase now
 * comes first), with `phraseOptional`/`phraseUnit` as its optional/length reminder. PAGE B's own CTA reuses
 * `common.continue`, same as PAGE A.
 *
 * Mission 033 adds `hero.photo*` for PAGE C (T06, the Hero photo
 * upload) — one key per distinct piece of text, none named after a
 * component. `photoTitle`/`photoSubtitle` are the page's own copy;
 * `photoAddLabel`/`photoChangeLabel` label the add/replace control;
 * `photoCroppingNote` is the exact QG-validated reassurance shown once a
 * photo is selected (mission brief section 3 — deliberately NOT a
 * promise about the final crop, which Mission 034 alone decides);
 * `photoUploading` is the one in-flight status text (section 11 — no
 * invented percentage); `photoAlt` is the selected photo's alt text
 * (section 23). The four `photoError*` keys are section 12's closed,
 * human error vocabulary — `lib/media/media-error-copy.ts` is the one
 * place a `MediaErrorCode` resolves to one of them, so no technical
 * detail (a status code, "MIME", "Supabase", a stack) can ever reach
 * this dictionary. PAGE C's own CTA reuses `common.continue`, same as
 * PAGE A/PAGE B; its corrupted-Hero notice reuses the existing
 * `hero.dataUnavailable`, same as both of them too.
 *
 * Mission 039 adds a `deathNotice` namespace for A01 (l'annonce, quelques
 * mots) and A02 (précisions facultatives) — one key per distinct piece of
 * text. `announcementTitle`/`announcementSubtitle` are A01's own
 * QG-validated copy ("Quelques mots pour annoncer son départ"), never a
 * label naming `name`/`dates`/`photo`/`cause`/`ceremony` (mission brief
 * section 2 — those have their own, later screens).
 * `announcementPlaceholder` is the neutral HERITAGE amorce shown as
 * placeholder text ONLY — never persisted until the family actually types
 * something (mission brief section 3), so it is never read through
 * `announcementText` itself. `announcementRequired` is A01's one human
 * error, shown only if Continue is somehow reached with no real text.
 * `precisionsTitle`/`precisionsSubtitle` are A02's own copy ("Souhaitez-
 * vous ajouter quelques précisions ?"); `precisionsAddLocation`/
 * `precisionsAddFamilyMessage`/`precisionsAddThought`/`precisionsAddQuote`/
 * `precisionsAddOther` are the five discreet "Ajouter…" actions (section
 * 5 — never five large fields shown at once); `precisionsFieldLocation`/
 * `precisionsFieldFamilyMessage`/`precisionsFieldThought`/
 * `precisionsFieldQuote`/`precisionsFieldOther` are each opened field's
 * own accessible label; `precisionsSkip` is the explicit "Passer cette
 * étape" action (section 8). Both screens' Continue reuses
 * `common.continue`; their corrupted-Death-Notice notice reuses the
 * existing `hero.dataUnavailable` — the same honest, non-inventing
 * refusal every other Guided Flow screen already shows on corrupted data,
 * never a bespoke "deathNotice" wording for the identical concept.
 *
 * Mission 039B adds seven more `deathNotice` keys for A03 (aperçu de
 * l'avis de décès) — the minimum system texts the mission brief itself
 * names, reusing `common.continue` (A03's own Continue) rather than
 * duplicating it (its former "Annonce & Hommage" eyebrow, read from the
 * T02 keys, was removed with T02 in B02-L2). `previewTitle` is the fixed "Avis de
 * décès" card title. `blockLocation`/`blockFamilyMessage`/`blockThought`/
 * `blockQuote`/`blockOther` are A03's own DISPLAY labels for the five A02
 * precisions — deliberately separate keys from A02's own
 * `precisionsFieldLocation`/etc. (which phrase the same concept as an
 * accessible FIELD label at data-entry time) because A03 needs its own
 * literal heading wording instead — two different UI moments for the same
 * underlying `DeathNoticePrecisionField`, never silently merged into one
 * key whose wording would be wrong in one of the two places.
 * `editNotice` (« Modifier mon avis de décès », UX-C) opens A03's own two
 * links back to A01/A02 (`editNoticeText`/`editNoticeDetails`) — distinct from
 * `common.back`, which names no destination. `previewSkinUnavailable` is
 * the skin guard's own notice: shown instead of the Intemporel renderer
 * for any `memorial.skin` this A03 has no real renderer for yet — honest
 * and calm, never implying a failure (distinct wording from
 * `hero.dataUnavailable`, which means "could not load", not "not built
 * yet").
 *
 * Mission 040 adds a `ceremony` namespace for A04 ("Un moment est-il
 * prévu ?") and A05-A08 (date/heure, nom du lieu, adresse/accès, note
 * pratique facultative). `momentTitle`/`momentSubtitle` are A04's own
 * copy; `momentYes`/`momentUndecided`/`momentNo` label its three choice
 * cards (mirrors `context.*`'s own choice-card convention). Each of the
 * four following screens has its own `Title`/`Subtitle` plus one field
 * label per field it owns — `dateTimeTitle`/`dateTimeSubtitle` +
 * `dateLabel`/`timeLabel` (A05); `venueTitle`/`venueSubtitle` +
 * `venueLabel` (A06); `addressTitle`/`addressSubtitle` +
 * `addressLabel`/`accessLabel` (A07); `noteTitle`/`noteSubtitle` +
 * `noteLabel` (A08). `skip` is the one "Passer cette étape" action
 * reused across all four (A05-A08) — its own key, distinct from
 * `deathNotice.precisionsSkip`, so either branch can reword its own skip
 * action later without touching the other. Every screen's own Continue
 * reuses `common.continue`; a corrupted stored Ceremony reuses the
 * existing `hero.dataUnavailable`, same as every other Guided Flow
 * screen.
 *
 * Mission 042 adds a `traditions` namespace for A09 ("Traditions &
 * repères") — one key per distinct piece of text, none named after a
 * component. `title`/`subtitle` are A09's own QG-validated copy
 * ("Traditions & repères" / "Souhaitez-vous partager une tradition, une
 * pratique ou une consigne particulière avec les proches ?").
 * `suggestionsHeading` introduces the (possibly empty — mission brief
 * section 6, V1 ships zero editorial suggestions) list of catalog
 * suggestions; `addSuggestionAction` is each suggestion card's own
 * explicit confirm action — never shown pre-selected. `addCustomAction`
 * is the discreet "+ Ajouter un repère personnalisé" entry point,
 * following the same discreet-action convention as
 * `deathNotice.precisionsAdd*`; `titleFieldLabel`/`textFieldLabel` label
 * the small composer form it reveals. `confirmAdd` confirms a new entry
 * (custom or adopted from a suggestion); `editAction`/`removeAction`
 * label each already-confirmed entry's own controls, and `saveEdit`
 * confirms an in-place edit. `skip` is A09's own "Passer cette étape"
 * action — its own key, distinct from `ceremony.skip`/
 * `deathNotice.precisionsSkip`, same convention as every other branch's
 * skip action. Continue reuses `common.continue`, and a corrupted stored
 * Traditions list reuses the existing `hero.dataUnavailable`, same as
 * every other Guided Flow screen.
 *
 * Mission 043 originally added a `personWords` namespace for A10's own
 * single screen ("Quelques mots sur la personne"). Mission 044 (QG
 * Produit/UX decision) merges A10 with A11 ("Ce qu'elle aimait") and A12
 * ("Ce qu'elle laisse") into ONE Builder screen — three open invitations
 * on a single sheet, not three successive screens — so those keys are
 * replaced by a `personSheet` namespace: `title` is the sheet's own
 * shared heading (the former `personWords.title`, general enough to
 * introduce all three matières at once); `a10Question`/`a10Helper`,
 * `a11Question`/`a11Helper` and `a12Question`/`a12Helper` are each
 * matière's own QG-validated question + secondary aid, one key per
 * distinct piece of text, none named after a component (same discipline
 * as `traditions` above) — `a10Question`/`a10Helper` are word-for-word
 * the former `personWords.subtitle`/`personWords.helper`. Each
 * question doubles as its own field's accessible label (no separate
 * `textLabel` key needed — three fields cannot share one generic "Votre
 * texte" label). `skip` is the sheet's own single "Passer cette étape"
 * action — its own key, distinct from `traditions.skip`/`ceremony.skip`,
 * same convention as every other branch's skip action. Continue reuses
 * `common.continue`, and a corrupted stored value (in any of the three
 * matières) reuses the existing `hero.dataUnavailable`, same as every
 * other Guided Flow screen.
 *
 * Mission 034 adds `hero.crop*` for PAGE D (T07, the Hero photo crop) —
 * one key per distinct piece of text. `cropTitle`/`cropSubtitle` are the
 * page's own QG-validated copy ("Ajustez votre photo"); `cropZoomLabel`
 * is the zoom slider's accessible label; `cropMoveUp`/`Down`/`Left`/
 * `Right` label the four directional nudge buttons that give the focal
 * point a keyboard/pointer-independent path (mission brief section 23);
 * `cropReset` is the discreet secondary "Réinitialiser" action (section
 * 10); `cropChangePhoto` is PAGE D's own "Retour -> Changer la photo"
 * link (section 11) — a distinct key from `hero.photoChangeLabel`
 * because its destination context differs (it reads as a navigation
 * back to PAGE C, not PAGE C's own inline replace control), even though
 * both ultimately trigger the same underlying photo-change path. PAGE
 * D's own CTA reuses `common.continue`, same as every other Guided Flow
 * screen; its corrupted-Hero/no-photo notice reuses the existing
 * `hero.dataUnavailable`.
 */
export const TRANSLATION_KEYS = [
  "common.continue",
  "common.back",
  "memorial.backToMemorial",
  "common.cancel",
  "common.save",
  "common.pleaseWait",
  "nav.home",
  "errors.generic",
  "errors.notFound",
  // Mission 023 — T01 (Welcome + choix de langue).
  "onboarding.chooseLanguage",
  "builder.notConfiguredYet",
  // Builder Welcome — between T01 and the Guided Flow.
  "welcome.title",
  "welcome.intro",
  "welcome.reassurance",
  "welcome.cta",
  // A00 — choix de l'annonce de décès (après la courte phrase, avant la photo).
  "announcementChoice.title",
  "announcementChoice.subtitle",
  "announcementChoice.yesTitle",
  "announcementChoice.yesDescription",
  "announcementChoice.laterTitle",
  "announcementChoice.laterDescription",
  "announcementChoice.changeLater",
  // Mission 026 — Live Preview layout mechanic.
  "preview.view",
  "preview.short",
  "preview.hide",
  "preview.backToCreation",
  "preview.changeAmbiance",
  "preview.unavailable",
  "preview.loading",
  // B03 — « Mon parcours » (sommaire permanent et révision des réponses).
  "answer.erase",
  "answer.eraseConfirm",
  "answer.eraseKeep",
  "answer.eraseNow",
  "journey.previous",
  "journey.next",
  "journey.editSection",
  "journey.optional",
  "journey.styleAndAmbiance",
  "journey.state.filled",
  "journey.state.skipped",
  "journey.state.toComplete",
  "journey.state.notApplicable",
  "tribute.stage.preparing",
  "tribute.stage.finished",
  "tribute.stage.published",
  "tribute.stage.publishedWithChanges",
  "resume.title",
  "resume.titleNamed",
  "resume.saved",
  "resume.continue",
  "resume.continueNext",
  "resume.continueLast",
  "space.entry",
  "resume.edit",
  "resume.editHint",
  "resume.rereadHint",
  "resume.previewFinishedGuest",
  "resume.previewChangesHint",
  "resume.previewPublished",
  "resume.continuePublished",
  "journey.open",
  "journey.title",
  "journey.intro",
  "journey.close",
  "journey.resume",
  "journey.finishReview",
  "journey.revising",
  "journey.revisingAndBack",
  "journey.revisingSection",
  "journey.revisingFromPreview",
  "journey.backToPreview",
  "journey.review",
  "journey.continueHere",
  "journey.saveFailed",
  "journey.hiddenNote",
  "journey.section.person",
  "journey.section.deathNotice",
  "journey.section.ceremony",
  "journey.section.traditions",
  "journey.section.personSheet",
  "journey.section.gallery",
  "journey.section.contributions",
  "journey.section.video",
  "journey.screen.identity",
  "journey.screen.announcementChoice",
  "journey.screen.phrase",
  "journey.screen.photo",
  "journey.screen.crop",
  "journey.screen.reveal",
  "journey.screen.revealStyle",
  "journey.ambiance.light",
  "journey.ambiance.dark",
  // Chef 03 / O03 — Traditions holding repères not confirmed yet.
  "journey.traditionsUnconfirmed",
  // Chef 03 / O04 — « Mon parcours » : revenir sur un choix, verrous après publication.
  "journey.changeChoice",
  "journey.deathNoticeHiddenNote",
  "journey.ceremonyDeferredNote",
  "journey.lockedAfterPublication",
  "journey.locked",
  "journey.mode.edit",
  "journey.mode.reread",
  // Chef 03 / O05 — « Reprendre mon parcours depuis le début ».
  "journey.fullReviewStart",
  "journey.rereadShort",
  "journey.fullReviewNotice",
  "journey.fullReviewFinish",
  "traditions.reviewConfirm",
  // « Mon parcours » simplifié + « Gérer les rubriques visibles ».
  "journey.manageVisibility",
  "journey.hiddenFromMemorial",
  "visibility.title",
  "visibility.back",
  "visibility.intro",
  "visibility.hero",
  "visibility.alwaysVisible",
  "visibility.visible",
  "visibility.hidden",
  "visibility.hide",
  "visibility.show",
  "visibility.pendingNote",
  "visibility.archivedNote",
  "visibility.hiddenNote",
  "visibility.empty",
  "visibility.saveFailed",
  "visibility.section.deathNotice",
  "visibility.section.story",
  "visibility.section.ceremony",
  "visibility.section.traditions",
  "visibility.section.gallery",
  "visibility.section.testimonials",
  "visibility.section.condolences",
  "visibility.section.video",
  "visibility.section.memoryMessage",
  "visibility.section.symbolicOfferings",
  "memorial.archive.deathNotice",
  "memorial.archive.ceremony",
  "journey.screen.announcementText",
  "journey.screen.announcementDetails",
  "journey.screen.announcementPreview",
  "journey.screen.ceremonyMoment",
  "journey.screen.ceremonyDateTime",
  "journey.screen.ceremonyVenue",
  "journey.screen.ceremonyAddress",
  "journey.screen.ceremonyProgramme",
  "journey.screen.ceremonyNote",
  "journey.screen.traditions",
  "journey.screen.personSheet",
  "journey.screen.gallery",
  "journey.screen.contributions",
  "journey.screen.video",
  "journey.status.done",
  "journey.status.current",
  "journey.status.toComplete",
  "journey.status.upcoming",
  "journey.status.hidden",
  "journey.sectionStatus.done",
  "journey.sectionStatus.inProgress",
  "journey.sectionStatus.upcoming",
  "journey.sectionStatus.hidden",
  "journey.status.deferred",
  "journey.sectionStatus.deferred",
  "journey.deferredNote",
  "journey.pending",
  "journey.pendingStay",
  "journey.pendingLeave",
  // Mission 032 — PAGE A (T03 + T04) and PAGE B (T05).
  "hero.identityTitle",
  "hero.identitySubtitle",
  "hero.displayNameLabel",
  "hero.displayNameRequired",
  "hero.birthLabel",
  "hero.deathLabel",
  "hero.dateModeYear",
  "hero.dateModeFull",
  "hero.dateInvalid",
  "hero.chronologyImpossible",
  "hero.dataUnavailable",
  "hero.phraseTitle",
  "hero.phraseSubtitle",
  "hero.phraseOptional",
  "hero.phraseUnit",
  // Mission 033 — PAGE C (T06 photo Hero).
  "hero.photoTitle",
  "hero.photoSubtitle",
  "hero.photoAddLabel",
  "hero.photoChangeLabel",
  "hero.photoCroppingNote",
  "hero.photoUploading",
  // Optimisation photographique V1 — la photo est préparée dans le navigateur avant l'envoi.
  "hero.photoPreparing",
  "hero.photoAlt",
  "hero.photoErrorTooLarge",
  "hero.photoErrorUnsupportedFormat",
  "hero.photoErrorInvalidFile",
  "hero.photoErrorStorageBudgetReached",
  // 10-B3-A — capacité photographique.
  "hero.photoErrorGalleryFull",
  "hero.photoErrorCapacityBusy",
  "hero.photoErrorGeneric",
  // Mission 034 — PAGE D (T07 photo crop).
  "hero.cropTitle",
  "hero.cropSubtitle",
  "hero.cropZoomLabel",
  "hero.cropMoveUp",
  "hero.cropMoveDown",
  "hero.cropMoveLeft",
  "hero.cropMoveRight",
  "hero.cropReset",
  "hero.cropChangePhoto",
  "hero.cropDoubleSubtitle",
  "hero.cropCounter",
  "hero.cropBackToFirst",
  "hero.collectionIntemporel",
  "hero.collectionEpure",
  "hero.cropPhoneOnly",
  "hero.selectionTitle",
  "hero.selectionIntemporelText",
  "hero.selectionEpureText",
  "hero.selectionLightAndDark",
  "hero.selectionLightOnly",
  "hero.selectionDiscover",
  "hero.revealOtherCollection",
  "hero.revealNamedCollection",
  "hero.revealAdjustPhoto",
  // UX-H — the whole Hero at a glance, and the same one at full width.
  "hero.enlarge",
  "hero.enlargedLabel",
  "hero.wholeView",
  "hero.changeStyle",
  "hero.changeStyleCancel",
  "hero.changeStyleConfirm",
  "preview.back",
  "preview.collection",
  "preview.ambiance",
  "preview.compareNotice",
  "preview.compareAdopt",
  // UX-H — the gallery of universes, the trial and « Mon style ».
  "style.menu",
  "style.menuTitle",
  "style.current",
  "style.inviteTitle",
  "style.inviteText",
  "style.inviteDiscover",
  "style.inviteContinue",
  "style.universes",
  "style.universesText",
  "style.allUniverses",
  "style.collectionsText",
  "style.universe",
  "style.universe.universel",
  "style.universe.chretien",
  "style.universe.musulman",
  "style.universe.juif",
  "style.universe.indien",
  "style.universe.africain",
  "style.see",
  "style.choose",
  "style.other",
  "style.close",
  "style.applyCrop",
  "style.loadFailed",
  "style.saveFailed",
  "style.saveUnsure",
  "style.verify",
  "style.conflict",
  "style.reload",
  // Mission 035 — PAGE E (T08, Hero reveal).
  "hero.revealTitle",
  // Correction Light / Dark — the ambiance selector above the Hero.
  "hero.ambianceLabel",
  "hero.ambianceLight",
  "hero.ambianceDark",
  // Mission 039 — A01 (l'annonce) and A02 (précisions facultatives).
  "deathNotice.announcementTitle",
  "deathNotice.announcementSubtitle",
  "deathNotice.announcementPlaceholder",
  "deathNotice.announcementRequired",
  "deathNotice.precisionsTitle",
  "deathNotice.precisionsSubtitle",
  "deathNotice.precisionsAddLocation",
  "deathNotice.precisionsAddFamilyMessage",
  "deathNotice.precisionsAddThought",
  "deathNotice.precisionsAddQuote",
  "deathNotice.precisionsAddOther",
  "deathNotice.precisionsFieldLocation",
  "deathNotice.precisionsFieldFamilyMessage",
  "deathNotice.precisionsFieldThought",
  "deathNotice.precisionsFieldQuote",
  "deathNotice.precisionsFieldOther",
  "deathNotice.precisionsSkip",
  "deathNotice.precisionsHintLocation",
  "deathNotice.precisionsHintFamilyMessage",
  "deathNotice.precisionsHintThought",
  "deathNotice.precisionsHintQuote",
  "deathNotice.precisionsHintOther",
  // Mission 039B — A03 (aperçu de l'avis de décès).
  "deathNotice.previewTitle",
  "deathNotice.blockLocation",
  "deathNotice.blockFamilyMessage",
  "deathNotice.blockThought",
  "deathNotice.blockQuote",
  "deathNotice.blockOther",
  "deathNotice.noticeTitle",
  "deathNotice.editNotice",
  "deathNotice.editNoticeText",
  "deathNotice.editNoticeDetails",
  "deathNotice.previewSkinUnavailable",
  "deathNotice.reviewedContinue",
  // Mission 040 — A04 (moment prévu ?) and A05-A08 (informations cérémonie).
  "ceremony.momentTitle",
  "ceremony.momentSubtitle",
  "ceremony.momentYes",
  "ceremony.momentUndecided",
  "ceremony.momentNo",
  "ceremony.dateTimeTitle",
  "ceremony.dateTimeSubtitle",
  "ceremony.dateLabel",
  "ceremony.timeLabel",
  "ceremony.minutesLabel",
  "ceremony.venueTitle",
  "ceremony.venueSubtitle",
  "ceremony.venueLabel",
  "ceremony.addressTitle",
  "ceremony.addressSubtitle",
  "ceremony.addressLabel",
  "ceremony.accessLabel",
  "ceremony.noteTitle",
  "ceremony.noteSubtitle",
  "ceremony.noteLabel",
  "ceremony.skip",
  // Mission 040B — CeremonyIntemporel (the real Memorial renderer).
  "ceremony.sectionTitle",
  "ceremony.zoneDateTime",
  "ceremony.zonePlace",
  "ceremony.zonePractical",
  // Cérémonie V2 (B2) — A14 « Le déroulement de la cérémonie ».
  "ceremony.programmeTitle",
  "ceremony.programmeSubtitle",
  "ceremony.programmeListLabel",
  "ceremony.programmeAddAction",
  "ceremony.programmeTimeLabel",
  "ceremony.programmeLabelLabel",
  "ceremony.programmeLabelPlaceholder",
  "ceremony.programmeDetailLabel",
  "ceremony.programmeDetailPlaceholder",
  "ceremony.programmeConfirmAdd",
  "ceremony.programmeEditAction",
  "ceremony.programmeRemoveAction",
  "ceremony.programmeMoveUp",
  "ceremony.programmeMoveDown",
  "ceremony.programmeEditNamed",
  "ceremony.programmeRemoveNamed",
  "ceremony.programmeMoveUpNamed",
  "ceremony.programmeMoveDownNamed",
  "ceremony.programmeMoved",
  "ceremony.programmeRemoved",
  "ceremony.programmePendingHint",
  "ceremony.programmeDamaged",
  "ceremony.programmeRepairAction",
  // Mission 042 — A09 (Traditions & repères).
  "traditions.title",
  "traditions.subtitle",
  "traditions.suggestionsHeading",
  "traditions.addSuggestionAction",
  "traditions.addCustomAction",
  "traditions.titleFieldLabel",
  "traditions.textFieldLabel",
  "traditions.confirmAdd",
  "traditions.editAction",
  "traditions.removeAction",
  "traditions.saveEdit",
  "traditions.skip",
  // Mission 044 — the combined A10+A11+A12 sheet (Quelques mots sur la
  // personne / Ce qu'elle aimait / Ce qu'elle laisse), replacing Mission
  // 043's own single-A10-screen `personWords.*` keys.
  "personSheet.title",
  "personSheet.a10Question",
  "personSheet.a10Helper",
  "personSheet.a11Question",
  "personSheet.a11Helper",
  "personSheet.a12Question",
  "personSheet.a12Helper",
  // Récit de vie — limite de 240 caractères par chapitre (compteur et
  // indications douces ; jamais de troncature).
  "personSheet.longTexts",
  "personSheet.count",
  "personSheet.tooLong",
  "personSheet.skip",
  // Mission — Récit de vie Intemporel V1.3.1 (the real Memorial renderer
  // for A10/A11/A12, spec/localization.json's own `recit.*` keys).
  "recit.title",
  // Récit de vie V2 (Mobile, prototype local) — textes communs aux deux
  // matières, indépendants de la variante.
  "recit.v2.surtitle",
  "recit.v2.title",
  "recit.v2.intro",
  "recit.v2.introNoName",
  "recit.v2.a10",
  "recit.v2.a11",
  "recit.v2.a12",
  "recit.readMore",
  "recit.closeReading",
  // Traditions & repères V2 (pilotes Mobile Light et Dark) — textes HERITAGE
  // fixes des Masters (décision PO) : surtitre, titre, introduction, phrase
  // manuscrite finale et mention du coin (Dark). Jamais des données de la
  // famille.
  "traditions.v2.surtitle",
  "traditions.v2.title",
  "traditions.v2.intro",
  "traditions.v2.closing",
  "traditions.v2.cornerNote",
  // Cérémonie Intemporel V2 (pilote C1) — textes HERITAGE fixes ; le titre et
  // les intitulés des cartouches reprennent ceremony.sectionTitle / zone*.
  "ceremony.v2.surtitle",
  "ceremony.v2.intro",
  "ceremony.v2.programme",
  "ceremony.v2.mapLink",
  "ceremony.v2.closing",
  // Mention manuscrite du coin, Master Desktop Light seulement (pilote C3).
  "ceremony.v2.cornerNote",
  "recit.person",
  "recit.loved",
  "recit.legacy",
  "recit.decorativeMemories",
  // Handoff GREEN QG HERITAGE_RDV_HANDOFF_RUNTIME_V1_0_QG_AUDIT — the
  // HERITAGE editorial fallback shown in a matter's own body box when
  // the family's normalized text is empty (never generated, never
  // inferred, never stored in content.personWords/lovedThings/legacy —
  // see lib/memorial/life-story-content.ts). FR is QG-validated GREEN
  // product copy; EN/ES are explicitly NOT validated yet (see the en/es
  // dictionaries' own docstring note on these three keys).
  "recit.a10Fallback",
  "recit.a11Fallback",
  "recit.a12Fallback",
  // Builder continuity mission — the discreet save-status line every
  // autosaving Guided Flow screen shows (components/builder/AutosaveIndicator.tsx),
  // bound to the existing `useAutosave` states, nothing new tracked.
  "autosave.saving",
  "autosave.saved",
  "autosave.error",
  "autosave.offline",
  "autosave.retry",
  "autosave.stepPartial",
  "autosave.conflictTitle",
  "autosave.conflictBody",
  "autosave.conflictDownload",
  "autosave.conflictReload",
  "autosave.conflictReloadConfirm",
  // Builder continuity mission — the Guided Flow's own resting screen
  // once every step built so far is behind the family
  // (components/builder/GuidedFlowPause.tsx). Replaces
  // `builder.notConfiguredYet` on that path; announces no future step.
  "flowPause.title",
  "flowPause.body",
  "flowPause.backToSpace",
  // A13 Builder — "Vos souvenirs en images" (components/builder/GalleryStep.tsx),
  // the family's photographic register: one key per distinct piece of
  // text, none named after a component. `itemLabel` ({index}) names a
  // memory for assistive technology; `captionCounter` ({count}/{max})
  // appears only near the limit; `moved` ({position}/{total}), `added`,
  // `replaced` and `removed` are polite announcements. The upload
  // errors reuse `mediaErrorTranslationKey` (lib/media/media-error-copy.ts),
  // Continue reuses `common.continue`, Cancel `common.cancel`, and a
  // corrupted stored Gallery `hero.dataUnavailable`.
  "galleryStep.title",
  "galleryStep.subtitle",
  "galleryStep.addPhotos",
  "galleryStep.listLabel",
  "galleryStep.itemLabel",
  "galleryStep.captionLabel",
  "galleryStep.captionCounter",
  "galleryStep.replace",
  "galleryStep.remove",
  "galleryStep.removeQuestion",
  "galleryStep.removeConfirm",
  "galleryStep.removing",
  "galleryStep.moveUp",
  "galleryStep.moveDown",
  "galleryStep.moved",
  "galleryStep.added",
  "galleryStep.replaced",
  "galleryStep.removed",
  "galleryStep.uploading",
  "galleryStep.preparing",
  "galleryStep.replacing",
  "galleryStep.photoUnavailable",
  "galleryStep.dismiss",
  "galleryStep.removeFailed",
  "galleryStep.singleHint",
  "galleryStep.signatureHint",
  // 10-B3-A — 500 photographies hors Hero, dès la préparation.
  "galleryStep.placesCount",
  "galleryStep.full",
  "galleryStep.someNotAdded",
  "galleryStep.skip",
  "contributionsStep.title",
  "contributionsStep.subtitle",
  "contributionsStep.featuresLegend",
  "contributionsStep.condolences",
  "contributionsStep.condolencesHint",
  "contributionsStep.stories",
  "contributionsStep.storiesHint",
  "contributionsStep.photos",
  "contributionsStep.photosHint",
  "contributionsStep.condolencesShort",
  "contributionsStep.storiesShort",
  "contributionsStep.photosShort",
  "contributionsStep.previewLabel",
  "contributionsStep.previewNote",
  "contributionsStep.previewViewAllNote",
  "contributionsStep.previewEmpty",
  "contributionsStep.previewUnavailable",
  "contributionsStep.skip",
  // Chef 03 / O04 — « Passer » avec des choix modifiés non enregistrés.
  "videoStep.title",
  "videoStep.subtitle",
  "videoStep.localNotice",
  "videoStep.premiumNotice",
  "videoStep.addFirst",
  "videoStep.add",
  "videoStep.addHint",
  "videoStep.opening",
  "videoStep.listLabel",
  "videoStep.titleLabel",
  "videoStep.titleCounter",
  "videoStep.duration",
  "videoStep.durationUnknown",
  "videoStep.fileMissing",
  "videoStep.notPlayable",
  "videoStep.reselect",
  "videoStep.replace",
  "videoStep.remove",
  "videoStep.removeConfirm",
  "videoStep.removeYes",
  "videoStep.removeNo",
  "videoStep.moveUp",
  "videoStep.moveDown",
  "videoStep.budget",
  "videoStep.budgetUnverified",
  "videoStep.limitCount",
  "videoStep.limitTime",
  "videoStep.errorNotVideo",
  "videoStep.errorUnreadable",
  "videoStep.errorTooLong",
  "videoStep.previewLabel",
  "videoStep.previewNote",
  "videoStep.skip",
  "videoStep.hostedNotice",
  "videoStep.transferPreparing",
  "videoStep.transferProgress",
  "videoStep.transferProgressLabel",
  "videoStep.transferCancel",
  "videoStep.transferInterrupted",
  "videoStep.transferResume",
  "videoStep.transferNeedsFile",
  "videoStep.hostedProcessing",
  "videoStep.hostedReady",
  "videoStep.hostedFailedTotal",
  "videoStep.hostedFailedCount",
  "videoStep.hostedFailedDuration",
  "videoStep.hostedFailedProcessing",
  "videoStep.hostedFailedUpload",
  "videoStep.refusedTooMany",
  "videoStep.refusedDuration",
  "videoStep.refusedUnknownPending",
  "videoStep.refusedInProgress",
  "videoStep.refusedOffer",
  "videoStep.refusedOther",
  "videoStep.removeFailed",
  "videoStep.replacedPublished",
  "videoStep.summaryRemaining",
  "videoStep.summaryReady",
  "videoStep.summaryReadyLocal",
  "videoStep.summaryProcessing",
  "videoStep.summaryReselect",
  "videoStep.replaceRoom",
  "videoStep.reselectNotice",
  "videoStep.errorTooLarge",
  "videoStep.refusedPhysicalCap",
  "contributionsScene.title",
  "contributionsScene.subtitle",
  "contributionsScene.subtitleNoName",
  "contributionsScene.closing",
  "contributionsScene.closingEmpty",
  "contributionsScene.emptyWelcome",
  "contributionsScene.emptyInvitation",
  "contributionsScene.leaveMessage",
  "contributionsScene.previewLeaveNote",
  "contributionsScene.viewAll",
  "contributionsScene.readMore",
  "contributionsScene.close",
  "contributionsScene.condolenceOverline",
  "contributionsScene.condolenceOf",
  "contributionsScene.storyOf",
  "contributionsScene.photoBy",
  "contributionsScene.messageFrom",
  "contributionsScene.openCondolence",
  "contributionsScene.openStory",
  "contributionsScene.openPhoto",
  "contributionsDeposit.title",
  "contributionsDeposit.choose",
  "contributionsDeposit.typeCondolence",
  "contributionsDeposit.typeStory",
  "contributionsDeposit.typePhoto",
  "contributionsDeposit.typeCondolenceHint",
  "contributionsDeposit.typeStoryHint",
  "contributionsDeposit.typePhotoHint",
  "contributionsDeposit.name",
  "contributionsDeposit.message",
  "contributionsDeposit.story",
  "contributionsDeposit.photoPick",
  "contributionsDeposit.photoChange",
  "contributionsDeposit.caption",
  "contributionsDeposit.placeholderCondolence",
  "contributionsDeposit.placeholderStory",
  "contributionsDeposit.placeholderCaption",
  "contributionsDeposit.placeholderName",
  "contributionsDeposit.counter",
  "contributionsPrivacy.status",
  "contributionsPrivacy.mentionCondolence",
  "contributionsPrivacy.mentionStory",
  "contributionsPrivacy.mentionPhoto",
  "contributionsPrivacy.withdrawalSubject",
  "contributionsPrivacy.learnMore",
  "contributionsPrivacy.noticeTitle",
  "contributionsPrivacy.noticeReceived",
  "contributionsPrivacy.noticeVisibility",
  "contributionsPrivacy.noticeFamily",
  "contributionsPrivacy.noticePhotos",
  "contributionsPrivacy.noticeWithdrawal",
  "contributionsPrivacy.noticeController",
  "contributionsPrivacy.noticeLegalBasis",
  "contributionsPrivacy.noticeRetention",
  "contributionsPrivacy.noticeRights",
  "contributionsDeposit.send",
  "contributionsDeposit.sending",
  "contributionsDeposit.back",
  "contributionsDeposit.close",
  "contributionsDeposit.published",
  "contributionsDeposit.pending",
  "contributionsDeposit.another",
  "contributionsDeposit.busyTitle",
  "contributionsDeposit.busyBody",
  "contributionsDeposit.busyRetry",
  "contributionsDeposit.errorName",
  "contributionsDeposit.errorText",
  "contributionsDeposit.errorCaption",
  "contributionsDeposit.errorPhoto",
  "contributionsDeposit.errorPhotoMissing",
  "contributionsDeposit.errorGeneric",
  "contributionsDeposit.closed",
  // A13 Desktop (dette D5) — the HERITAGE product text of the Gallery,
  // the Full Album and the Viewer. Family content (captions, alt texts,
  // the deceased's name) is never a key. `memory.position` takes
  // `{index}`/`{total}` and `viewer.dialogLabel` takes `{subject}`
  // (a family caption or alt text, inserted untranslated) — resolved with
  // `translateWith`. Titles/subtitles of the Gallery are NOT keys (QG, D5):
  // they stay props provided by the host, untranslated — their product
  // authority belongs to D2 (host integration); they drive the G2–G5
  // title-glyph authority.
  "gallery.seeMoreMemories",
  "memory.position",
  "album.label",
  "album.title",
  "viewer.close",
  "viewer.dialogLabel",
  "viewer.preparing",
  "viewer.photoUnavailable",
  // QG 008 Lot 2 — enregistrement durable du Builder invité (lien e-mail,
  // transfert du brouillon local). Textes produit à relire par la PO.
  "durableSave.entry",
  "durableSave.entryHint",
  "durableSave.entryHintSpace",
  "durableSave.title",
  "durableSave.intro",
  "durableSave.sameBrowser",
  "durableSave.emailLabel",
  "durableSave.submit",
  "durableSave.sending",
  "durableSave.sent",
  "durableSave.sendFailed",
  "durableSave.backToBuilder",
  "durableSave.transferring",
  "durableSave.uploadingPhotos",
  "durableSave.done",
  "durableSave.noLocalDraft",
  "durableSave.activeDraftExists",
  "durableSave.openExisting",
  "durableSave.failed",
  "durableSave.retry",
  "durableSave.identityRefused",
  "durableSave.signInAgain",
  // QG 017 — aperçu explicite avant transfert et changement de compte local.
  "durableSave.previewing",
  "durableSave.connectedAccount",
  "durableSave.createDraftUntil",
  "durableSave.resumeAlreadySaved",
  "durableSave.freePublicationAvailable",
  "durableSave.freePublicationUnavailable",
  "durableSave.activeDraftCount",
  "durableSave.limitReached",
  "durableSave.lifeStoryTooLong",
  "durableSave.previewRefused",
  "durableSave.changeAccount",
  "durableSave.changingAccount",
  "durableSave.changeAccountFailed",
  "durableSave.storageBudgetReached",
  // QG 017 — informations fonctionnelles de l'espace famille.
  "owner.eyebrow",
  "owner.title",
  "owner.activeDraftCount",
  "owner.freePublicationAvailable",
  "owner.freePublicationAvailableOnSave",
  "owner.freePublicationUsed",
  "owner.freePublicationExpired",
  "owner.freePublicationRenewsAt",
  "owner.freePublicationUnknown",
  "owner.defaultName",
  "owner.createdAt",
  "owner.publishUntil",
  "owner.draftUntil",
  "owner.openBuilder",
  "owner.openingBuilder",
  "owner.viewTribute",
  "owner.none",
  "owner.activate",
  "owner.loadFailed",
  "owner.spaceTitle",
  "owner.account",
  "owner.tributesHeading",
  "owner.createTribute",
  "owner.unsavedTitle",
  "owner.unsavedResume",
  "owner.unsavedResumeNamed",
  "owner.unsavedFailed",
  "owner.guestDraft",
  "owner.guestDraftOpen",
  "owner.createLimit",
  "owner.stateInPreparation",
  "owner.statePublished",
  "owner.stateEditing",
  "owner.stateNoLongerVisible",
  "owner.stateArchived",
  "owner.stateWithdrawn",
  "owner.stateKeptPrivate",
  "owner.premiumMark",
  "owner.premiumUntil",
  "owner.premiumStartsAtPublication",
  "owner.contribCondolencesNote",
  "owner.contribCondolencesOpen",
  "owner.keptPrivateNote",
  "owner.visibilityMenu",
  "owner.withdrawAction",
  "owner.withdrawTitle",
  "owner.withdrawText",
  "owner.withdrawConfirm",
  "owner.restoreAction",
  "owner.restoreTitle",
  "owner.restoreText",
  "owner.visibilityDeadlines",
  "owner.visibilityCancel",
  "owner.deleteDraftTitle",
  "owner.deleteDraftAction",
  "owner.deleteDraftText",
  "owner.deleteIrreversible",
  "owner.deleteAction",
  "owner.deleteTitle",
  "owner.deleteText",
  "owner.deleteNoRefund",
  "owner.deleteWord",
  "owner.deleteContinue",
  "owner.deleteCheck",
  "owner.deleteCode",
  "owner.deleteResend",
  "owner.deleteVerified",
  "owner.deleteFinalTitle",
  "owner.deleteFinalText",
  "owner.deleteFinalWarning",
  "owner.deleteConfirmDraft",
  "owner.deletePending",
  "owner.deleteError",
  "owner.deleteLimited",
  "owner.deleteSuccess",
  "owner.visibilityPending",
  "owner.visibilityError",
  "owner.visibilityExpired",
  "owner.resumeBuilder",
  "owner.viewTributeShort",
  "owner.editTribute",
  "owner.addPhoto",
  "owner.photoAlt",
  "owner.noPhoto",
  "owner.switcherLabel",
  "owner.contributionsTitle",
  "owner.contributionsBody",
  "owner.comingSoon",
  "owner.offeringsTitle",
  "owner.offeringCoeur",
  "owner.offeringBougie",
  "owner.offeringLys",
  "owner.offeringDouaa",
  "owner.offeringPierre",
  "owner.offeringDiya",
  "owner.offeringGraine",
  "owner.attentionsTitle",
  "owner.attentionCoeur",
  "owner.attentionBougie",
  "owner.attentionLys",
  "owner.attentionDouaa",
  "owner.attentionPierre",
  "owner.attentionDiya",
  "owner.attentionGraine",
  "owner.attentionCoeurSigned",
  "owner.attentionBougieSigned",
  "owner.attentionLysSigned",
  "owner.attentionDouaaSigned",
  "owner.attentionPierreSigned",
  "owner.attentionDiyaSigned",
  "owner.attentionGraineSigned",
  "owner.attentionsEmpty",
  "owner.attentionsNotPublished",
  "owner.attentionsAll",
  "owner.attentionsUnavailable",
  "owner.attentionsPrivate",
  "owner.attentionsOlder",
  "owner.attentionsNewer",
  "owner.contributionsPendingNone",
  "owner.contributionsPendingOne",
  "owner.contributionsPendingMany",
  "owner.contributionsPendingUnavailable",
  "owner.contributionsOpen",
  "owner.contribPageTitle",
  "owner.contribViewsLabel",
  "owner.contribViewPending",
  "owner.contribViewPublished",
  "owner.contribViewHidden",
  "owner.contribViewRejected",
  "owner.contribIntro",
  "owner.contribEmptyPending",
  "owner.contribEmptyPublished",
  "owner.contribEmptyHidden",
  "owner.contribEmptyRejected",
  "owner.contribUnavailable",
  "owner.contribRetry",
  "owner.contribTypeCondolence",
  "owner.contribTypeTestimonial",
  "owner.contribTypePhoto",
  "owner.contribTypeMemory",
  "owner.contribStatusPending",
  "owner.contribStatusPublished",
  "owner.contribStatusHidden",
  "owner.contribStatusRejected",
  "owner.contribReceived",
  "owner.contribMemoryReadOnly",
  "owner.contribRejectedNote",
  "owner.contribApprove",
  "owner.contribReject",
  "owner.contribHide",
  "owner.contribUnhide",
  "owner.contribDelete",
  "owner.contribDeleteConfirm",
  "owner.contribRejectConfirm",
  "owner.contribRejectYes",
  "owner.contribDeleteYes",
  "owner.contribDeleteNo",
  "owner.contribDoneApprove",
  "owner.contribDoneReject",
  "owner.contribDoneHide",
  "owner.contribDoneUnhide",
  "owner.contribDoneDelete",
  "owner.contribChanged",
  "owner.contribDenied",
  "owner.contribFailure",
  "owner.contribMore",
  "owner.contribLoading",
  "owner.contribPhotoAlt",
  "owner.contribPhotoPreparing",
  "owner.contribSettingsTitle",
  "owner.contribSettingsBody",
  "owner.contribSettingsDraft",
  "owner.contribSettingsSave",
  "owner.contribSettingsSaved",
  "owner.contribSettingsStale",
  "owner.contribSettingsCorrupted",
  "owner.contribSettingsUnavailable",
  "owner.backToSpace",
  "owner.signOut",
  "owner.signingOut",
  // QG 003 — écran de reprise du Builder invité (jamais d'écran vide).
  "guestRecovery.title",
  "guestRecovery.kept",
  "guestRecovery.photoBody",
  "guestRecovery.photoAction",
  "guestRecovery.cropBody",
  "guestRecovery.cropAction",
  "guestRecovery.variantBody",
  "guestRecovery.variantAction",
  "guestRecovery.slowTitle",
  "guestRecovery.slowBody",
  "guestRecovery.blockedBody",
  "guestRecovery.unavailableBody",
  "guestRecovery.accountBody",
  "guestRecovery.retry",
  "guestRecovery.actionFailed",
  // L7-B — écran d'erreur HERITAGE (Builder et dernier recours global).
  "screenError.body",
  "screenError.kept",
  "screenError.reload",
  // QG 003 — compte famille : e-mail + mot de passe, code à 6 chiffres.
  "account.tabSignup",
  "account.loginTitle",
  "account.loginLede",
  "account.loginCallbackError",
  "account.tabSignin",
  "account.forgot",
  "account.forgotTitle",
  "account.email",
  "account.password",
  "account.newPassword",
  "account.passwordHint",
  "account.showPassword",
  "account.signupSubmit",
  "account.signinSubmit",
  "account.forgotSubmit",
  "account.pending",
  "account.confirmTitle",
  "account.confirmBody",
  "account.resetTitle",
  "account.resetBody",
  "account.code",
  "account.codeSubmit",
  "account.resend",
  "account.resendWait",
  "account.codeResent",
  "account.notConfirmed",
  "account.newPasswordTitle",
  "account.newPasswordSubmit",
  "account.back",
  "account.errorInvalidEmail",
  "account.errorMissingPassword",
  "account.errorPasswordShort",
  "account.errorPasswordLong",
  "account.errorPasswordCommon",
  "account.errorPasswordCompromised",
  "account.errorPasswordSame",
  "account.errorCredentials",
  "account.errorAccountUnavailable",
  "account.errorCodeFormat",
  "account.errorCode",
  "account.errorRateLimited",
  "account.errorSessionExpired",
  "account.errorFailed",
  "account.errorConnectionLost",
  // QG 004-B — vérification différée de l'adresse, première sauvegarde.
  "account.emailConfirm",
  "account.errorEmailsDiffer",
  "verify.intro",
  "verify.send",
  "verify.codeSentTo",
  "verify.done",
  "verify.readyToPublish",
  "verify.notMyAddress",
  "verify.changeIntro",
  "verify.newEmail",
  "verify.currentPassword",
  "verify.changeSubmit",
  "verify.errorSignedOut",
  "verify.errorEmailTaken",
  "verify.errorEmailLocked",
  "verify.errorSameEmail",
  "verify.eyebrow",
  "verify.heading",
  "verify.changeHeading",
  "verify.accountAddress",
  "verify.codeToAccount",
  "verify.stepsLabel",
  "verify.stepRecap",
  "verify.stepRecapText",
  "verify.stepEmail",
  "verify.stepEmailText",
  "verify.stepPublish",
  "verify.stepPublishText",
  "firstSave.title",
  "firstSave.body",
  "firstSave.freeTitle",
  "firstSave.freeBody",
  "firstSave.prepTitle",
  "firstSave.prepBody",
  "firstSave.dismiss",
  "publish.freeAccountWarning",
  "publish.confirm",
  "publish.cancel",
  "publish.pending",
  "publish.done",
  "publish.heroPhotoRequired",
  "publish.addHeroPhoto",
  "publish.gallerySelection",
  "publish.galleryLimit",
  "publish.galleryPhoto",
  "publish.outdated",
  "publish.windowClosed",
  "publish.quotaReached",
  "publish.freeUsedTitle",
  "publish.freeUsedText",
  "publish.freeExpiredTitle",
  "publish.freeExpiredText",
  "publish.freeWays",
  "publish.signedOut",
  "publish.signIn",
  "publish.accessRefused",
  "publish.failed",
  "publish.alreadyPublished",
  "republish.currentTitle",
  "republish.currentText",
  "republish.changedTitle",
  "republish.changedText",
  "republish.cta",
  "republish.doneTitle",
  "republish.doneText",
  "republish.failed",
  "republish.waitingForVideo",
  "republish.videoUnavailable",
  "republish.mediaUnavailable",
  "republish.closed",
  "publish.recapHero",
  "publish.freeGalleryLimit",
  "publish.completeVideos",
  "publish.recapCondolences",
  "publish.recapStoriesPhotos",
  "publish.recapStories",
  "publish.recapPhotos",
  "publish.freeReserved",
  "publish.freeQuota",
  "publish.recapAfter",
  "publish.recapLocked",
  "publish.shareTitle",
  "publish.shareLink",
  "publish.shareFreeAccess",
  "publish.shareCompleteAccess",
  "publish.viewTribute",
  "publish.newTab",
  "publish.copyAddress",
  "publish.addressCopied",
  "publish.copyFallback",
  "publish.addressLabel",
  "publish.share",
  "publish.backToSpace",
  "publish.inviteTitle",
  "publish.inviteAlmost",
  "publish.inviteLede",
  "publish.inviteCta",
  "publish.inviteSaved",
  "publish.seeOptions",
  "publish.signInToPublish",
  "publish.saveToPublish",
  "publish.continueReview",
  "publish.notNow",
  "publish.freeEyebrow",
  "publish.completeEyebrow",
  "publish.recapTitle",
  "publish.freeLede",
  "publish.completeLede",
  "publish.tagPublic",
  "publish.tagPrivate",
  "publish.sectionCount",
  "publish.sectionCountOne",
  "publish.photoCount",
  "publish.photoCountOne",
  "publish.videoCount",
  "publish.videoCountOne",
  "publish.archivedDetail",
  "publish.freeGalleryChoose",
  "publish.galleryPublic",
  "publish.pickerOf",
  "publish.pickerHint",
  "publish.privateVideos",
  "publish.privateVideosDetail",
  "publish.privatePhotos",
  "publish.privatePhotosOne",
  "publish.privatePhotosDetail",
  "publish.privatePhotosDetailOne",
  "publish.privateHiddenDetail",
  "publish.privateNote",
  "publish.durationLabel",
  "publish.durationDays",
  "publish.freeDurationText",
  "publish.freeDurationAfter",
  "publish.completeYears",
  "publish.completeYearsText",
  "publish.termStart",
  "publish.termPublic",
  "publish.termPublicLength",
  "publish.termPublicText",
  "publish.termRecovery",
  "publish.termRecoveryLength",
  "publish.termRecoveryText",
  "publish.termArchive",
  "publish.termArchiveLength",
  "publish.termArchiveText",
  "publish.termsLabel",
  "publish.completeTermPending",
  "publish.footerFree",
  "publish.footerComplete",
  "publish.footerCompleteNeutral",
  "publish.footerNothingYet",
  "publish.verifyFooter",
  "publish.verifyFooterMore",
  "publish.readyEyebrow",
  "publish.readyTitle",
  "publish.readyLede",
  "publish.stageLabel",
  "publish.brandSubtitle",
  "offer.eyebrow",
  "offer.title",
  "offer.lede",
  "offer.freeName",
  "offer.freePrice",
  "offer.sections",
  "offer.galleryCount",
  "offer.shareLink",
  "offer.freeCta",
  "offer.freeLater",
  "offer.freeUsed",
  "offer.freeExpired",
  "offer.completeName",
  "offer.allSections",
  "offer.galleryUpTo",
  "offer.videos",
  "offer.videosUpTo",
  "offer.priceTerms",
  "offer.pricePending",
  "offer.completeCta",
  "offer.completeSoon",
  "offer.keyLink",
  "offer.keySoon",
  "offer.footer",
  "offer.stepLabel",
  "flowPause.openPreview",
  // Chef 10, 10-C.1-C — parcours familial de paiement (textes proposés à la PO).
  "commerce.preparing",
  "commerce.secureNote",
  "commerce.confirmedTitle",
  "commerce.confirmedText",
  "commerce.notPublishedYet",
  "commerce.alreadyCompleteTitle",
  "commerce.alreadyCompleteText",
  "commerce.verifyingTitle",
  "commerce.verifyingText",
  "commerce.activationPendingTitle",
  "commerce.activationPendingText",
  "commerce.deferredTitle",
  "commerce.deferredText",
  "commerce.notFinalizedTitle",
  "commerce.notFinalizedText",
  "commerce.failedTitle",
  "commerce.failedText",
  "commerce.reviewTitle",
  "commerce.reviewText",
  "commerce.closedTitle",
  "commerce.closedText",
  "commerce.unavailableTitle",
  "commerce.unavailableText",
  "commerce.priceChanged",
  "commerce.unknownTitle",
  "commerce.unknownText",
  "commerce.pendingText",
  "commerce.emailUnverified",
  "commerce.refused",
  "commerce.resume",
  "commerce.retry",
  "commerce.checkAgain",
  "commerce.checking",
  "commerce.stillVerifying",
  "commerce.continue",
  "commerce.backToSpace",
  "commerce.planFree",
  "commerce.planComplete",
  "commerce.planVerifying",
  "commerce.planActivationPending",
  "commerce.planFailed",
  "commerce.planReview",
  "commerce.discoverComplete",
  "commerce.useKey",
  "commerce.offerEyebrow",
  "commerce.offerTitle",
  "commerce.offerLede",
  "commerce.offerStaysPrivate",
  "commerce.pageTitle",
  "commerce.yearsFromActivation",
] as const;

export type TranslationKey = (typeof TRANSLATION_KEYS)[number];

/**
 * Runtime guard for a value that TypeScript hasn't already narrowed to
 * `TranslationKey` — e.g. a caller that bypassed the type (an `as`
 * cast, or a key value arriving from outside typed application code).
 * `lib/i18n/translate.ts` is the only place this matters in practice.
 */
export function isTranslationKey(value: string): value is TranslationKey {
  return (TRANSLATION_KEYS as readonly string[]).includes(value);
}
