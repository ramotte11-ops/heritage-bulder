"use client";

import { BuilderErrorScreen } from "@/components/builder/BuilderErrorScreen";

export default function CreateError({ error, retry }: { error: unknown; retry: () => void }) {
  return <BuilderErrorScreen error={error} retry={retry} />;
}
