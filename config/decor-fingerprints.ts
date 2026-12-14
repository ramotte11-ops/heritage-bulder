/**
 * Mission 06-D — content-addressed URLs for the twelve audited decors.
 *
 * The original Studio files remain in place for rollback compatibility.
 * Each `src` below points to a byte-identical copy whose filename starts
 * with the complete SHA-256 of its contents. A changed image must therefore
 * receive a new URL; reusing an existing URL with different bytes is caught
 * by `decor-fingerprints.test.ts` in the normal CI test suite.
 */
export const DECOR_FINGERPRINTS = {
  heroLightDesktopMaster: {
    originalSrc: "/assets/hero/intemporel/runtime/hero-runtime-light-desktop.png",
    src: "/assets/fingerprinted/5c850e322a5d564b47e4ca672bb3c2b32a8f26e7ea95620f4fecb72052aaa17e-hero-runtime-light-desktop.png",
    sha256: "5c850e322a5d564b47e4ca672bb3c2b32a8f26e7ea95620f4fecb72052aaa17e",
    bytes: 1_696_763,
  },
  heroLightMobileMaster: {
    originalSrc: "/assets/hero/intemporel/runtime/hero-runtime-light-mobile.png",
    src: "/assets/fingerprinted/b21b7238c2a0a254e923cc1e722ef0b799e2a468bcf0e938c4566bc34631d48f-hero-runtime-light-mobile.png",
    sha256: "b21b7238c2a0a254e923cc1e722ef0b799e2a468bcf0e938c4566bc34631d48f",
    bytes: 1_843_804,
  },
  heroDarkDesktopMaster: {
    originalSrc: "/assets/hero/intemporel/runtime/hero-runtime-dark-desktop.png",
    src: "/assets/fingerprinted/d65effe0466f82c897d1ea7c850e26ee30efe48982b3f574b942fb7c9a6710d0-hero-runtime-dark-desktop.png",
    sha256: "d65effe0466f82c897d1ea7c850e26ee30efe48982b3f574b942fb7c9a6710d0",
    bytes: 1_662_819,
  },
  heroDarkMobileMaster: {
    originalSrc: "/assets/hero/intemporel/runtime/hero-runtime-dark-mobile.png",
    src: "/assets/fingerprinted/f3f0605c8dcd75512714a7bffb670970fa92ed60a9c7d53dace9cffdcfa0601d-hero-runtime-dark-mobile.png",
    sha256: "f3f0605c8dcd75512714a7bffb670970fa92ed60a9c7d53dace9cffdcfa0601d",
    bytes: 1_848_435,
  },
  heroMobileLightPlate: {
    originalSrc: "/assets/hero/intemporel/runtime/HERO_INTEMPOREL_MOBILE_LIGHT_PHOTO_PLATE_RUNTIME_CLEAN_V2.png",
    src: "/assets/fingerprinted/91c902ee25725b0fafbccb4a2f4138026947a30fc06f94ae0132c0710fc14a6e-HERO_INTEMPOREL_MOBILE_LIGHT_PHOTO_PLATE_RUNTIME_CLEAN_V2.png",
    sha256: "91c902ee25725b0fafbccb4a2f4138026947a30fc06f94ae0132c0710fc14a6e",
    bytes: 2_393_048,
  },
  heroMobileLightMask: {
    originalSrc: "/assets/hero/intemporel/runtime/HERO_INTEMPOREL_MOBILE_LIGHT_PHOTO_MASK_RUNTIME_CLEAN_V1.png",
    src: "/assets/fingerprinted/8df35f9e9222e0dca243e70e629c600cf9c0f1ff72028735f459db2ed82653f8-HERO_INTEMPOREL_MOBILE_LIGHT_PHOTO_MASK_RUNTIME_CLEAN_V1.png",
    sha256: "8df35f9e9222e0dca243e70e629c600cf9c0f1ff72028735f459db2ed82653f8",
    bytes: 8_042,
  },
  heroMobileDarkOverlay: {
    originalSrc: "/assets/hero/intemporel/runtime/HERO_INTEMPOREL_MOBILE_DARK_ALPHA_RUNTIME_ASSET_V2(1).png",
    src: "/assets/fingerprinted/aab7752aad7d707a0db4c46cef344d852b32dfd86ee3dcfa4eeac1e09c1a36c0-HERO_INTEMPOREL_MOBILE_DARK_ALPHA_RUNTIME_ASSET_V2(1).png",
    sha256: "aab7752aad7d707a0db4c46cef344d852b32dfd86ee3dcfa4eeac1e09c1a36c0",
    bytes: 2_856_502,
  },
  heroDesktopLightOverlay: {
    originalSrc: "/assets/hero/intemporel/runtime/HERO_INTEMPOREL_DESKTOP_LIGHT_ALPHA_RUNTIME_ASSET_V2.png",
    src: "/assets/fingerprinted/6a614a9db6367eb7a9ad11a353df167504140b3d16455bd31615315382b86651-HERO_INTEMPOREL_DESKTOP_LIGHT_ALPHA_RUNTIME_ASSET_V2.png",
    sha256: "6a614a9db6367eb7a9ad11a353df167504140b3d16455bd31615315382b86651",
    bytes: 2_347_961,
  },
  heroDesktopDarkOverlay: {
    originalSrc: "/assets/hero/intemporel/runtime/HERO_INTEMPOREL_DESKTOP_DARK_ALPHA_RUNTIME_ASSET_V1(1).png",
    src: "/assets/fingerprinted/9e8419e9446838367210893897f1f02434e30a34e61f1231f04634d95a2d2f8b-HERO_INTEMPOREL_DESKTOP_DARK_ALPHA_RUNTIME_ASSET_V1(1).png",
    sha256: "9e8419e9446838367210893897f1f02434e30a34e61f1231f04634d95a2d2f8b",
    bytes: 2_632_136,
  },
  builderDesktopBackground: {
    originalSrc: "/assets/builder/backgrounds/heritage-builder-background-desktop.png",
    src: "/assets/fingerprinted/1dbc4e705f8e056cd42622cddd769b658c49d776ecd99f5891d87cce64f57393-heritage-builder-background-desktop.png",
    sha256: "1dbc4e705f8e056cd42622cddd769b658c49d776ecd99f5891d87cce64f57393",
    bytes: 2_187_624,
  },
  builderMobileBackground: {
    originalSrc: "/assets/builder/backgrounds/heritage-builder-background-mobile.png",
    src: "/assets/fingerprinted/a45b42834151d61381e88e010b742a15e8a851adf803bea14a375c780775d4f3-heritage-builder-background-mobile.png",
    sha256: "a45b42834151d61381e88e010b742a15e8a851adf803bea14a375c780775d4f3",
    bytes: 2_376_514,
  },
  ceremonyLightTitleSprig: {
    originalSrc: "/assets/ceremony/intemporel/runtime/light/title-sprig.png",
    src: "/assets/fingerprinted/5c40b5f9ea6aee479618fc71ab4151b62cfe860596c66a5c8f6955c6001b4396-title-sprig.png",
    sha256: "5c40b5f9ea6aee479618fc71ab4151b62cfe860596c66a5c8f6955c6001b4396",
    bytes: 10_976,
  },
  // 13-L2 — Hero Épure Light V1.1 FINAL (Studio package, SHA-256 verified).
  epureHeroMobilePaperAvif: {
    originalSrc: "/assets/hero/epure/runtime/epure-hero-mobile-light-paper.avif",
    src: "/assets/fingerprinted/ec85f0552aaccf33c6184f0dad92536f8b205a3673704474f940bf8c01d63d36-epure-hero-mobile-light-paper.avif",
    sha256: "ec85f0552aaccf33c6184f0dad92536f8b205a3673704474f940bf8c01d63d36",
    bytes: 154_128,
  },
  epureHeroMobilePaper: {
    originalSrc: "/assets/hero/epure/runtime/epure-hero-mobile-light-paper.png",
    src: "/assets/fingerprinted/3b3723a73798fee409fcbdbebd4e3773e09a264aab28eded1a8f5a69d0347a7b-epure-hero-mobile-light-paper.png",
    sha256: "3b3723a73798fee409fcbdbebd4e3773e09a264aab28eded1a8f5a69d0347a7b",
    bytes: 1_833_762,
  },
  epureHeroMobileLineartAvif: {
    originalSrc: "/assets/hero/epure/runtime/epure-hero-mobile-light-lineart.avif",
    src: "/assets/fingerprinted/c43d931ca1f26a33add9bffd312ff5b8c237d05e94cd4b15b924912d8bf6e776-epure-hero-mobile-light-lineart.avif",
    sha256: "c43d931ca1f26a33add9bffd312ff5b8c237d05e94cd4b15b924912d8bf6e776",
    bytes: 39_384,
  },
  epureHeroMobileLineart: {
    originalSrc: "/assets/hero/epure/runtime/epure-hero-mobile-light-lineart.png",
    src: "/assets/fingerprinted/1b4c94b900234f9ff0498468d7fe5463b7aad768e81901430b6c9d1c2d432e12-epure-hero-mobile-light-lineart.png",
    sha256: "1b4c94b900234f9ff0498468d7fe5463b7aad768e81901430b6c9d1c2d432e12",
    bytes: 110_998,
  },
  epureHeroMobilePhotoMask: {
    originalSrc: "/assets/hero/epure/runtime/epure-hero-mobile-light-photo-mask.png",
    src: "/assets/fingerprinted/da3ddf9505065bb1f78e575ad3d5f19ad919b632ccaa458604f4a9636d791a8d-epure-hero-mobile-light-photo-mask.png",
    sha256: "da3ddf9505065bb1f78e575ad3d5f19ad919b632ccaa458604f4a9636d791a8d",
    bytes: 14_013,
  },
  epureHeroMobileSeparator: {
    originalSrc: "/assets/hero/epure/runtime/epure-hero-mobile-light-separator.svg",
    src: "/assets/fingerprinted/bf3a3195199580c8ca24564bf3950fb09ed973ceb058ef32549006804ab2f458-epure-hero-mobile-light-separator.svg",
    sha256: "bf3a3195199580c8ca24564bf3950fb09ed973ceb058ef32549006804ab2f458",
    bytes: 700,
  },
  epureHeroDesktopPaperAvif: {
    originalSrc: "/assets/hero/epure/runtime/epure-hero-desktop-light-paper.avif",
    src: "/assets/fingerprinted/a426e28135159b0824c5ecaf940c625a2ec002bbf3a691f64b9aa842ee748e25-epure-hero-desktop-light-paper.avif",
    sha256: "a426e28135159b0824c5ecaf940c625a2ec002bbf3a691f64b9aa842ee748e25",
    bytes: 114_644,
  },
  epureHeroDesktopPaper: {
    originalSrc: "/assets/hero/epure/runtime/epure-hero-desktop-light-paper.png",
    src: "/assets/fingerprinted/6486fe501540333e533318dfce1c03b2151958a0681b768def6130e79dee9526-epure-hero-desktop-light-paper.png",
    sha256: "6486fe501540333e533318dfce1c03b2151958a0681b768def6130e79dee9526",
    bytes: 1_681_706,
  },
  epureHeroDesktopLineartAvif: {
    originalSrc: "/assets/hero/epure/runtime/epure-hero-desktop-light-lineart.avif",
    src: "/assets/fingerprinted/20c7958f68dcf6a214720c967a8490810249b0e74076f4a97a62c2081d9f9417-epure-hero-desktop-light-lineart.avif",
    sha256: "20c7958f68dcf6a214720c967a8490810249b0e74076f4a97a62c2081d9f9417",
    bytes: 45_102,
  },
  epureHeroDesktopLineart: {
    originalSrc: "/assets/hero/epure/runtime/epure-hero-desktop-light-lineart.png",
    src: "/assets/fingerprinted/3ff26c5ee7562a2fc0703d2ffe507393c983b2cd80af849f2467c3d9ee8ce290-epure-hero-desktop-light-lineart.png",
    sha256: "3ff26c5ee7562a2fc0703d2ffe507393c983b2cd80af849f2467c3d9ee8ce290",
    bytes: 123_920,
  },
  epureHeroDesktopPhotoMask: {
    originalSrc: "/assets/hero/epure/runtime/epure-hero-desktop-light-photo-mask.png",
    src: "/assets/fingerprinted/f75008db794696c85ccd29e03f35a36211a1b6a35c730a8ced29bad6f797de71-epure-hero-desktop-light-photo-mask.png",
    sha256: "f75008db794696c85ccd29e03f35a36211a1b6a35c730a8ced29bad6f797de71",
    bytes: 8_537,
  },
  epureHeroDesktopSeparator: {
    originalSrc: "/assets/hero/epure/runtime/epure-hero-desktop-light-separator.svg",
    src: "/assets/fingerprinted/0f7e80cbb86a9e8d12a168538bef3bf51c310c1937a079c8b175c9b3c3ecf8e3-epure-hero-desktop-light-separator.svg",
    sha256: "0f7e80cbb86a9e8d12a168538bef3bf51c310c1937a079c8b175c9b3c3ecf8e3",
    bytes: 701,
  },
  // 13-L2-R1 — illustrations des cartes du sélecteur de collection, recadrées
  // à l'identique dans les décors Studio (papier ancien + sceau ; papier blanc + Line Art).
  collectionCardIntemporelAvif: {
    originalSrc: "/assets/builder/collections/collection-card-intemporel.avif",
    src: "/assets/fingerprinted/8b63560f89b57e07be78c62faf1b2dafa40304da170182b9e5db75aa09641703-collection-card-intemporel.avif",
    sha256: "8b63560f89b57e07be78c62faf1b2dafa40304da170182b9e5db75aa09641703",
    bytes: 29_028,
  },
  collectionCardIntemporel: {
    originalSrc: "/assets/builder/collections/collection-card-intemporel.jpg",
    src: "/assets/fingerprinted/56a73ca4f15d6db77756a170993737f0df4a53189f679dff0dad71f1974d6956-collection-card-intemporel.jpg",
    sha256: "56a73ca4f15d6db77756a170993737f0df4a53189f679dff0dad71f1974d6956",
    bytes: 58_339,
  },
  collectionCardEpureAvif: {
    originalSrc: "/assets/builder/collections/collection-card-epure.avif",
    src: "/assets/fingerprinted/f41a1334071da2e4090bf12feac1f56fea03d760265a28eca027fa372269a199-collection-card-epure.avif",
    sha256: "f41a1334071da2e4090bf12feac1f56fea03d760265a28eca027fa372269a199",
    bytes: 20_586,
  },
  collectionCardEpure: {
    originalSrc: "/assets/builder/collections/collection-card-epure.jpg",
    src: "/assets/fingerprinted/2d7dd8515c770cdcefbbc06b69523971985a677f6cd9578c0f8e04895f3d515b-collection-card-epure.jpg",
    sha256: "2d7dd8515c770cdcefbbc06b69523971985a677f6cd9578c0f8e04895f3d515b",
    bytes: 45_565,
  },
} as const;

export type DecorFingerprintKey = keyof typeof DECOR_FINGERPRINTS;
