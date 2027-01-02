"use client";

import Link from "next/link";
import { useState, type ComponentProps } from "react";

/**
 * COR-07 — `next/link`, prepared when the family reaches for it instead of as
 * soon as it is on screen. Every page behind these links is private and built
 * on each request: preparing them all cost two server calls per visible link,
 * most of them for pages nobody opened. The pointer, the finger or the
 * keyboard arriving on the link prepares it just before the click.
 */
export default function IntentLink({ prefetch, onPointerEnter, onFocus, ...props }: ComponentProps<typeof Link>) {
  const [wanted, setWanted] = useState(false);
  return (
    <Link
      {...props}
      prefetch={prefetch ?? (wanted ? null : false)}
      onPointerEnter={(event) => {
        setWanted(true);
        onPointerEnter?.(event);
      }}
      onFocus={(event) => {
        setWanted(true);
        onFocus?.(event);
      }}
    />
  );
}
