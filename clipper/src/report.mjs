import { config } from './config.mjs';

/** POST the run summary to the Cloudflare Worker (optional — skipped if not configured). */
export async function sendReport(report) {
  if (!config.reportUrl || !config.reportToken) return;
  try {
    const res = await fetch(config.reportUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${config.reportToken}` },
      body: JSON.stringify(report),
    });
    if (!res.ok) console.error(`Report upload failed: HTTP ${res.status}`);
  } catch (err) {
    console.error(`Report upload failed: ${err.message}`);
  }
}
