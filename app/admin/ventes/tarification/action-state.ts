export type FormState =
  | { mode: "idle" }
  | { mode: "message" | "blocked"; message: string }
  | { mode: "mfa"; token: string; message: string; interrupted: boolean }
  | { mode: "continue"; token: string; message: string }
  | { mode: "review"; href: string; message: string };
