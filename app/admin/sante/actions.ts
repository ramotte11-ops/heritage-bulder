"use server";

import { revalidatePath } from "next/cache";
import { loadServicesHealth } from "@/lib/admin/services-health-session";

/** Checks again, at most once every thirty seconds. Reads nothing from the form; the gate is in the loader. */
export async function refreshServicesHealthAction(): Promise<void> {
  const outcome = await loadServicesHealth({ refresh: true });
  if (outcome.status === "completed") revalidatePath("/admin/sante");
}
