import { UnavailablePage } from "@/components/unavailable/UnavailablePage";

/** 09-Q — a page of the family space that does not exist, is someone else's, or could not be read: one answer. */
export default function FamilyPageNotFound() {
  return <UnavailablePage kind="lost" />;
}
