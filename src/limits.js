// Daily caps, so one user (or all of them together) cannot run up the bill.
// Only user ids and counts are saved, never code or cards.
import { readFileSync, renameSync, writeFileSync } from 'node:fs';

export function createLimits({ perUser = 20, total = 500, file, now = () => new Date() } = {}) {
  let state = { day: '', total: 0, users: {} };
  if (file) {
    try {
      state = JSON.parse(readFileSync(file, 'utf8'));
    } catch (error) {
      if (error.code !== 'ENOENT') throw new Error(`Cannot read the usage file ${file}: ${error.message}`);
    }
  }

  const today = () => {
    const day = now().toISOString().slice(0, 10);
    if (state.day !== day) state = { day, total: 0, users: {} };
    return state;
  };
  const save = () => {
    if (!file) return;
    writeFileSync(`${file}.tmp`, JSON.stringify(state));
    renameSync(`${file}.tmp`, file);
  };

  return {
    /** Counts one request. Returns null if allowed, or why it is not. */
    take(user) {
      const s = today();
      if ((s.users[user] ?? 0) >= perUser) return 'You have reached today\'s card limit. It resets at midnight UTC.';
      if (s.total >= total) return 'The service has reached its limit for today. Try again tomorrow.';
      s.users[user] = (s.users[user] ?? 0) + 1;
      s.total += 1;
      save();
      return null;
    },
    /** Gives the request back when the AI provider failed. */
    refund(user) {
      const s = today();
      if (!s.users[user]) return;
      s.users[user] -= 1;
      s.total -= 1;
      save();
    },
  };
}
