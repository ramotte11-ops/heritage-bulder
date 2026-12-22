"use client";

import { BuilderErrorScreen } from "@/components/builder/BuilderErrorScreen";

export default function BuilderError({ error, retry }: { error: unknown; retry: () => void }) {
  return <BuilderErrorScreen error={error} retry={retry} />;
}
