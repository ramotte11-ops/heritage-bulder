/** The heart separator of the Masters (same Bézier as the Hero), one per
 * format; colours through `--epure-separator-*`. */
export function HeartSeparator({ styles }: { styles: Readonly<Record<string, string>> }) {
  return (
    <>
      <svg className={`${styles.separator} ${styles.separatorMobile}`} viewBox="231 529.5 477 44" aria-hidden="true" focusable="false">
        <g fill="none" strokeLinejoin="round">
          <path d="M232 550.5 H417" stroke="var(--epure-separator-rule, #012126)" strokeWidth="2.2" />
          <path d="M523 550.5 H707" stroke="var(--epure-separator-rule, #012126)" strokeWidth="2.2" />
          <path
            d="M471 571.49 C468.31 567.12 450.5 556.7 450.5 544.61 C450.5 535.53 461.25 531.5 471 541.58 C480.75 531.5 491.5 535.53 491.5 544.61 C491.5 556.7 473.69 567.12 471 571.49Z"
            stroke="var(--epure-separator-heart, #D3583B)"
            strokeWidth="2.2"
          />
        </g>
      </svg>
      <svg className={`${styles.separator} ${styles.separatorDesktop}`} viewBox="611 326.5 448 48.9" aria-hidden="true" focusable="false">
        <g fill="none" strokeLinejoin="round">
          <path d="M612 350 H788" stroke="var(--epure-separator-rule, #012126)" strokeWidth="2" />
          <path d="M881 350 H1058" stroke="var(--epure-separator-rule, #012126)" strokeWidth="2" />
          <path
            d="M834.5 373.37 C831.48 368.47 811.5 356.78 811.5 343.2 C811.5 333.02 823.57 328.5 834.5 339.81 C845.43 328.5 857.5 333.02 857.5 343.2 C857.5 356.78 837.52 368.47 834.5 373.37Z"
            stroke="var(--epure-separator-heart, #D3583B)"
            strokeWidth="2.4"
          />
        </g>
      </svg>
    </>
  );
}
