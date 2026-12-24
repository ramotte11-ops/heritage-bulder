import type { Metadata } from "next";
import { BuilderDocument } from "@/components/builder/BuilderDocument";
import { NO_TRANSLATION_METADATA } from "@/components/builder/no-translation";

export const metadata: Metadata = NO_TRANSLATION_METADATA;

export default function SpaceCreationLayout({ children }: { children: React.ReactNode }) {
  return <BuilderDocument>{children}</BuilderDocument>;
}
