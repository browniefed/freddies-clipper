import { homedir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

export const KEYCHAIN_SERVICE = 'fredmeyer-clipper';

export const config = {
  // Where the logged-in Chrome profile lives (cookies survive between runs).
  profileDir: process.env.PROFILE_DIR || join(homedir(), '.fredmeyer-clipper', 'profile'),
  logDir: process.env.LOG_DIR || join(homedir(), '.fredmeyer-clipper', 'logs'),
  email: process.env.FM_EMAIL || '',
  // Akamai is much friendlier to a visible browser; set HEADLESS=1 to try without a window.
  headless: process.env.HEADLESS === '1',
  reportUrl: process.env.REPORT_URL || '', // e.g. https://fredmeyer-clipper.<you>.workers.dev/api/report
  reportToken: process.env.REPORT_TOKEN || '',
  // Pause between clips so we look like a person, not a firehose.
  minDelayMs: Number(process.env.MIN_DELAY_MS || 400),
  maxDelayMs: Number(process.env.MAX_DELAY_MS || 1100),
};

/** Password from FM_PASSWORD in .env if set, otherwise the macOS Keychain. */
export function getPassword() {
  if (process.env.FM_PASSWORD) return process.env.FM_PASSWORD;
  if (!config.email) return null;
  try {
    return execFileSync(
      'security',
      ['find-generic-password', '-s', KEYCHAIN_SERVICE, '-a', config.email, '-w'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
    ).trim();
  } catch {
    return null;
  }
}

export function notify(title, message) {
  try {
    const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    execFileSync('osascript', ['-e', `display notification "${esc(message)}" with title "${esc(title)}"`]);
  } catch {
    /* not on macOS or no GUI session — fine */
  }
}
