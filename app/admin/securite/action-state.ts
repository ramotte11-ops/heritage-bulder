export type SecurityFormState =
  | { mode: "idle" }
  | { mode: "message"; message: string }
  | { mode: "enroll"; factorId: string; qr: string; secret: string; message?: string };
