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
  // 13-B.01 — déclinaison culturelle pilote « musulman » (Intemporel Dark, Épure
  // Light) : décors sans photo ni texte ; l'inscription est un calque à part,
  // provisoire. Cartes recadrées dans ces mêmes décors.
  musulmanIntemporelMobileOverlay: {
    originalSrc: "/assets/hero/intemporel/cultures/musulman/intemporel-musulman-dark-mobile-overlay.png",
    src: "/assets/fingerprinted/040a90a8144666670608477068afdf94baec2d11f7265c47501d592657912996-intemporel-musulman-dark-mobile-overlay.png",
    sha256: "040a90a8144666670608477068afdf94baec2d11f7265c47501d592657912996",
    bytes: 2_215_666,
  },
  musulmanIntemporelDesktopOverlay: {
    originalSrc: "/assets/hero/intemporel/cultures/musulman/intemporel-musulman-dark-desktop-overlay.png",
    src: "/assets/fingerprinted/00c49dde7608a1b22b0ba12b3fa77085430d099221e8c53b932fdb7ee2e832ef-intemporel-musulman-dark-desktop-overlay.png",
    sha256: "00c49dde7608a1b22b0ba12b3fa77085430d099221e8c53b932fdb7ee2e832ef",
    bytes: 1_992_251,
  },
  musulmanIntemporelMobileSeparator: {
    originalSrc: "/assets/hero/intemporel/cultures/musulman/intemporel-musulman-dark-mobile-separator.png",
    src: "/assets/fingerprinted/db7496bac0fe7b67af8d27db09f517f5a6c2230dbe8778bc4c1e290f38a22306-intemporel-musulman-dark-mobile-separator.png",
    sha256: "db7496bac0fe7b67af8d27db09f517f5a6c2230dbe8778bc4c1e290f38a22306",
    bytes: 19_488,
  },
  musulmanIntemporelDesktopSeparator: {
    originalSrc: "/assets/hero/intemporel/cultures/musulman/intemporel-musulman-dark-desktop-separator.png",
    src: "/assets/fingerprinted/a5a871ba5ed9252226e140a3a471cdb396535ca8c506a5fe917ec6238f22961b-intemporel-musulman-dark-desktop-separator.png",
    sha256: "a5a871ba5ed9252226e140a3a471cdb396535ca8c506a5fe917ec6238f22961b",
    bytes: 22_753,
  },
  musulmanIntemporelInscription: {
    originalSrc: "/assets/hero/intemporel/cultures/musulman/intemporel-musulman-inscription-provisoire.svg",
    src: "/assets/fingerprinted/bae42819734eab51bedccf8df48bf6f9406b8cbfcaa5533486c4c7bacd6af282-intemporel-musulman-inscription-provisoire.svg",
    sha256: "bae42819734eab51bedccf8df48bf6f9406b8cbfcaa5533486c4c7bacd6af282",
    bytes: 11_737,
  },
  musulmanEpureMobilePaperAvif: {
    originalSrc: "/assets/hero/epure/cultures/musulman/epure-musulman-light-mobile-paper.avif",
    src: "/assets/fingerprinted/ef8ae6731333be613a585f6ac6ba594af4c09659f1fcf32d0467c274afba7829-epure-musulman-light-mobile-paper.avif",
    sha256: "ef8ae6731333be613a585f6ac6ba594af4c09659f1fcf32d0467c274afba7829",
    bytes: 121_786,
  },
  musulmanEpureMobilePaper: {
    originalSrc: "/assets/hero/epure/cultures/musulman/epure-musulman-light-mobile-paper.png",
    src: "/assets/fingerprinted/f732733627bc8a9c8ee6f4b4e6cf2e9df7d437316ee350586288e61595dc35fc-epure-musulman-light-mobile-paper.png",
    sha256: "f732733627bc8a9c8ee6f4b4e6cf2e9df7d437316ee350586288e61595dc35fc",
    bytes: 1_673_676,
  },
  musulmanEpureMobileLineartAvif: {
    originalSrc: "/assets/hero/epure/cultures/musulman/epure-musulman-light-mobile-lineart.avif",
    src: "/assets/fingerprinted/787945034e055a2e69dadc6cb973d22f8f7f8cd389e605d37acb0bda6ab5678e-epure-musulman-light-mobile-lineart.avif",
    sha256: "787945034e055a2e69dadc6cb973d22f8f7f8cd389e605d37acb0bda6ab5678e",
    bytes: 109_650,
  },
  musulmanEpureMobileLineart: {
    originalSrc: "/assets/hero/epure/cultures/musulman/epure-musulman-light-mobile-lineart.png",
    src: "/assets/fingerprinted/b966e74700368d62c1deee719cae42a8cc2d2c4e375af6f0de060a688dc1f63b-epure-musulman-light-mobile-lineart.png",
    sha256: "b966e74700368d62c1deee719cae42a8cc2d2c4e375af6f0de060a688dc1f63b",
    bytes: 366_861,
  },
  musulmanEpureMobilePhotoMask: {
    originalSrc: "/assets/hero/epure/cultures/musulman/epure-musulman-light-mobile-photo-mask.png",
    src: "/assets/fingerprinted/f2eda7afa494d07032075a57c5cdeb9956e6f5a6e6545a62733b37673c8c92b1-epure-musulman-light-mobile-photo-mask.png",
    sha256: "f2eda7afa494d07032075a57c5cdeb9956e6f5a6e6545a62733b37673c8c92b1",
    bytes: 126_807,
  },
  musulmanEpureMobileSeparator: {
    originalSrc: "/assets/hero/epure/cultures/musulman/epure-musulman-light-mobile-separator.svg",
    src: "/assets/fingerprinted/def466a1442b412c77644a590530aaf9c9c40212cbe755046163ba61f749547f-epure-musulman-light-mobile-separator.svg",
    sha256: "def466a1442b412c77644a590530aaf9c9c40212cbe755046163ba61f749547f",
    bytes: 523,
  },
  musulmanEpureDesktopPaperAvif: {
    originalSrc: "/assets/hero/epure/cultures/musulman/epure-musulman-light-desktop-paper.avif",
    src: "/assets/fingerprinted/3b92797b4746bc13a8895f954cca7641176f8ad6b4d05ebbcf06d934d0052ecd-epure-musulman-light-desktop-paper.avif",
    sha256: "3b92797b4746bc13a8895f954cca7641176f8ad6b4d05ebbcf06d934d0052ecd",
    bytes: 114_153,
  },
  musulmanEpureDesktopPaper: {
    originalSrc: "/assets/hero/epure/cultures/musulman/epure-musulman-light-desktop-paper.png",
    src: "/assets/fingerprinted/a271bf558f2d8b3162fdc4a5529951ee016f5dd937412e13da656b918de78efc-epure-musulman-light-desktop-paper.png",
    sha256: "a271bf558f2d8b3162fdc4a5529951ee016f5dd937412e13da656b918de78efc",
    bytes: 1_685_079,
  },
  musulmanEpureDesktopLineartAvif: {
    originalSrc: "/assets/hero/epure/cultures/musulman/epure-musulman-light-desktop-lineart.avif",
    src: "/assets/fingerprinted/baf7084d8447c9439b8cde32cd705a6af55f02c61705b76a18d7bad8fa7a18ac-epure-musulman-light-desktop-lineart.avif",
    sha256: "baf7084d8447c9439b8cde32cd705a6af55f02c61705b76a18d7bad8fa7a18ac",
    bytes: 118_827,
  },
  musulmanEpureDesktopLineart: {
    originalSrc: "/assets/hero/epure/cultures/musulman/epure-musulman-light-desktop-lineart.png",
    src: "/assets/fingerprinted/78a916c0b5b6167baed6718dc9dd7705453551c5c5967aaadd6c3034b324c1f8-epure-musulman-light-desktop-lineart.png",
    sha256: "78a916c0b5b6167baed6718dc9dd7705453551c5c5967aaadd6c3034b324c1f8",
    bytes: 360_705,
  },
  musulmanEpureDesktopPhotoMask: {
    originalSrc: "/assets/hero/epure/cultures/musulman/epure-musulman-light-desktop-photo-mask.png",
    src: "/assets/fingerprinted/85d662f8db38c2e1a19c4afcf8eda1a6e479e225e0d570cfa6c50a8422ca2798-epure-musulman-light-desktop-photo-mask.png",
    sha256: "85d662f8db38c2e1a19c4afcf8eda1a6e479e225e0d570cfa6c50a8422ca2798",
    bytes: 172_462,
  },
  musulmanEpureDesktopSeparator: {
    originalSrc: "/assets/hero/epure/cultures/musulman/epure-musulman-light-desktop-separator.svg",
    src: "/assets/fingerprinted/ae872d77e63ca3e100a0dee6d12129abec8a910a85e4928cce48aec91754bfda-epure-musulman-light-desktop-separator.svg",
    sha256: "ae872d77e63ca3e100a0dee6d12129abec8a910a85e4928cce48aec91754bfda",
    bytes: 521,
  },
  musulmanEpureInscription: {
    originalSrc: "/assets/hero/epure/cultures/musulman/epure-musulman-inscription-provisoire.svg",
    src: "/assets/fingerprinted/4ad5bd5c8423ad566a3c98676c455488582031e34a469d43e307fbcad39e3d82-epure-musulman-inscription-provisoire.svg",
    sha256: "4ad5bd5c8423ad566a3c98676c455488582031e34a469d43e307fbcad39e3d82",
    bytes: 11_737,
  },
  musulmanIntemporelCardAvif: {
    originalSrc: "/assets/builder/collections/collection-card-intemporel-musulman.avif",
    src: "/assets/fingerprinted/503ef8737f7d6b537b538983147faf191b18bcea40604b05663159d64e69b5a5-collection-card-intemporel-musulman.avif",
    sha256: "503ef8737f7d6b537b538983147faf191b18bcea40604b05663159d64e69b5a5",
    bytes: 31_393,
  },
  musulmanIntemporelCard: {
    originalSrc: "/assets/builder/collections/collection-card-intemporel-musulman.jpg",
    src: "/assets/fingerprinted/2707c657d274c51e7f9e5c3e849ba00a53f273d25fd88b715f7f579c58e2a5bb-collection-card-intemporel-musulman.jpg",
    sha256: "2707c657d274c51e7f9e5c3e849ba00a53f273d25fd88b715f7f579c58e2a5bb",
    bytes: 56_638,
  },
  musulmanEpureCardAvif: {
    originalSrc: "/assets/builder/collections/collection-card-epure-musulman.avif",
    src: "/assets/fingerprinted/3b9451ddcf12b15fd9d9761eb688ad8eff4b92730a5ce4243a3224d1d058bc28-collection-card-epure-musulman.avif",
    sha256: "3b9451ddcf12b15fd9d9761eb688ad8eff4b92730a5ce4243a3224d1d058bc28",
    bytes: 23_173,
  },
  musulmanEpureCard: {
    originalSrc: "/assets/builder/collections/collection-card-epure-musulman.jpg",
    src: "/assets/fingerprinted/1b0a55d86c5ec04e4e03d963e3199ee52c8153d1d2a987ecb255cb94c95f09df-collection-card-epure-musulman.jpg",
    sha256: "1b0a55d86c5ec04e4e03d963e3199ee52c8153d1d2a987ecb255cb94c95f09df",
    bytes: 45_203,
  },
} as const;

export type DecorFingerprintKey = keyof typeof DECOR_FINGERPRINTS;
