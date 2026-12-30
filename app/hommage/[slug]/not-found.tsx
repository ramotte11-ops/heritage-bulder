import { UnavailablePage } from "@/components/unavailable/UnavailablePage";

/**
 * 09-Q — what a QR code or an address shows when the tribute does not answer.
 * One page for unknown, withdrawn, expired and deleted tributes: nothing can
 * be deduced from it. No commercial message.
 */
export default function TributeNotFound() {
  return <UnavailablePage kind="gone" />;
}
