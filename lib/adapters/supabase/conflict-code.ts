/**
 * A conflict decided by a HERITAGE database function: someone else wrote first. Final, never to be replayed.
 *
 * `HA409` since migration 20261228090000. `40001` is what the same functions said before it: a PostgREST older than
 * 16 takes that code for a passing failure and replays the transaction forever. It stays readable here because it is
 * also PostgreSQL's own word for a conflict; no HERITAGE function may raise it again.
 */
export function isConflictCode(code: string | undefined): boolean {
  return code === "HA409" || code === "40001";
}
