const RETRY_WAIT = new Int32Array(new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT));

/** Put a writable SQLite database in WAL mode without re-requesting a global mode change on reopen. */
export function enableWal(db, busyTimeoutMs) {
  const mode = () => db.prepare('PRAGMA journal_mode').get()?.journal_mode;
  const confirmModeWithoutAnotherWait = () => {
    db.exec('PRAGMA busy_timeout = 0');
    try {
      return mode();
    } finally {
      db.exec(`PRAGMA busy_timeout = ${busyTimeoutMs}`);
    }
  };
  if (!Number.isSafeInteger(busyTimeoutMs) || busyTimeoutMs < 0 || busyTimeoutMs > 60_000) {
    throw new RangeError('SQLite WAL busy timeout must be an integer from 0 through 60000');
  }
  // Avoid requesting a database-wide change on reopen. During first-open races,
  // SQLite can return BUSY for the mode change before the other initializer's
  // WAL transition becomes visible. Retry only inside the caller's total bound.
  if (mode() === 'wal') return;

  const deadline = Date.now() + busyTimeoutMs;
  let requestedMode;
  for (;;) {
    const remaining = Math.max(0, deadline - Date.now());
    db.exec(`PRAGMA busy_timeout = ${remaining}`);
    try {
      requestedMode = db.prepare('PRAGMA journal_mode = WAL').get()?.journal_mode;
      break;
    } catch (error) {
      if (![5, 6].includes(error?.errcode)) throw error;
      // Another connection may have enabled WAL after the first read. Confirm
      // that state with no second busy wait before retrying the bounded change.
      try {
        if (confirmModeWithoutAnotherWait() === 'wal') return;
      } catch {
        // Preserve the original mode-change error when the confirming read also
        // cannot obtain a stable answer.
      }
      const waitMs = deadline - Date.now();
      if (waitMs <= 0) throw error;
      Atomics.wait(RETRY_WAIT, 0, 0, Math.min(waitMs, 25));
    } finally {
      db.exec(`PRAGMA busy_timeout = ${busyTimeoutMs}`);
    }
  }
  if (requestedMode === 'wal') return;
  const confirmedMode = confirmModeWithoutAnotherWait();
  if (confirmedMode === 'wal') return;
  throw new Error(`SQLite WAL is required; database reports journal_mode=${requestedMode ?? confirmedMode ?? 'unknown'}`);
}
