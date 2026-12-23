import { installPopstateRelay } from "@/lib/builder/popstate-relay";

// Runs before React hydrates — the only moment to be heard before the App
// Router's own Back / Forward handling. See `lib/builder/popstate-relay.ts`.
installPopstateRelay();
