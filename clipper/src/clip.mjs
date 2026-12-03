// Main job: sign in if needed, find in-store offers, clip them, report.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { config, notify } from './config.mjs';
import { openBrowser, loadCouponsPage, isSignedIn, trySignIn, listOffers, clip, unclip } from './fredmeyer.mjs';
import { isEligible, prioritize, shouldUnclip } from './policy.mjs';
import { sendReport } from './report.mjs';

const DRY_RUN = process.argv.includes('--dry-run');
// After this many failures in a row for one kind (coupon / cash back), assume we hit
// that kind's clip limit and stop trying it. The other kind keeps going.
const MAX_CONSECUTIVE_FAILURES = 3;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const jitter = () => config.minDelayMs + Math.random() * (config.maxDelayMs - config.minDelayMs);
const kindOf = (o) => (o.type === 'CASH_BACK' ? 'cashBack' : 'coupon');

function summarize(o) {
  return {
    id: o.id,
    kind: kindOf(o),
    title: (o.shortDescription || o.title || '').trim(),
    categories: o.categories,
    brand: o.brand,
    value: o.value,
    expires: o.expirationDate,
    imageUrl: o.imageUrl,
  };
}

async function run() {
  const startedAt = new Date().toISOString();
  const report = {
    startedAt,
    finishedAt: null,
    status: 'ok', // ok | needs_login | blocked | error
    dryRun: DRY_RUN,
    found: { coupon: 0, cashBack: 0 },
    eligible: { coupon: 0, cashBack: 0 },
    unclipped: [],
    clipped: [],
    failed: [],
    stoppedEarly: {}, // kind → last error message (likely the limit)
    message: '',
  };

  const context = await openBrowser();
  const page = context.pages()[0] ?? (await context.newPage());
  try {
    let headers = await loadCouponsPage(page);
    if (!(await isSignedIn(page))) {
      console.log('Not signed in — trying saved credentials…');
      if (!(await trySignIn(page))) {
        report.status = 'needs_login';
        report.message = 'Fred Meyer session expired. On the Mac mini, run: npm run login';
        return report;
      }
      headers = await loadCouponsPage(page);
    }
    if (!headers) {
      report.status = 'blocked';
      report.message = 'Coupons page never loaded its data (bot check or site change).';
      return report;
    }

    const [coupons, cashBack] = await Promise.all([
      listOffers(page, headers, 'coupon'),
      listOffers(page, headers, 'cash_back'),
    ]);
    report.found = { coupon: coupons.length, cashBack: cashBack.length };

    // The cash-back list can overlap with the main list; dedupe by id.
    const byId = new Map([...coupons, ...cashBack].map((o) => [o.id, o]));
    // 1) Free space: remove unwanted offers already on the card.
    const toRemove = [...byId.values()].filter(shouldUnclip);
    let unclipFails = 0;
    for (const offer of toRemove) {
      if (DRY_RUN) { report.unclipped.push(summarize(offer)); continue; }
      const res = await unclip(page, headers, offer.id);
      if (res.ok) {
        report.unclipped.push(summarize(offer));
        process.stdout.write('-');
      } else {
        report.failed.push({ ...summarize(offer), action: 'unclip', status: res.status, error: res.error });
        if (++unclipFails >= MAX_CONSECUTIVE_FAILURES) { console.log(`\nUnclip failing, skipping the rest: ${res.error}`); break; }
      }
      await sleep(jitter());
    }
    if (toRemove.length) console.log(`\n${DRY_RUN ? 'Would unclip' : 'Unclipped'} ${report.unclipped.length} of ${toRemove.length}.`);

    // 2) Clip what we want.
    const eligible = [...byId.values()].filter(isEligible);
    for (const o of eligible) report.eligible[kindOf(o)]++;

    const queue = prioritize(eligible);
    console.log(`Found ${byId.size} offers, ${eligible.length} in-store eligible, ${queue.length} queued.`);

    const streak = { coupon: 0, cashBack: 0 };
    for (const offer of queue) {
      const kind = kindOf(offer);
      if (report.stoppedEarly[kind]) continue;
      if (DRY_RUN) {
        report.clipped.push(summarize(offer));
        continue;
      }
      const res = await clip(page, headers, offer.id);
      if (res.ok) {
        streak[kind] = 0;
        report.clipped.push(summarize(offer));
        process.stdout.write('.');
      } else {
        streak[kind]++;
        report.failed.push({ ...summarize(offer), status: res.status, error: res.error });
        process.stdout.write('x');
        if (res.status === 401 || res.status === 403) {
          report.status = 'blocked';
          report.message = `Clip rejected with HTTP ${res.status}: ${res.error}`;
          break;
        }
        // One shared cap for coupons + cash back: once the card is full, nothing else will clip.
        if (res.error?.includes('TooManyCouponsOnCard')) {
          report.cardFull = true;
          report.message = 'Card is at the maximum number of clipped coupons.';
          console.log('\nCard is full (TooManyCouponsOnCard) — stopping.');
          break;
        }
        if (streak[kind] >= MAX_CONSECUTIVE_FAILURES) {
          report.stoppedEarly[kind] = res.error || `HTTP ${res.status}`;
          console.log(`\nStopping ${kind}: ${MAX_CONSECUTIVE_FAILURES} failures in a row (probably the limit) — ${res.error}`);
        }
      }
      await sleep(jitter());
    }
    console.log();
    return report;
  } catch (err) {
    report.status = 'error';
    report.message = String(err?.message || err);
    return report;
  } finally {
    report.finishedAt = new Date().toISOString();
    await context.close().catch(() => {});
  }
}

const report = await run();
const n = (k) => report.clipped.filter((c) => c.kind === k).length;
const line = `${report.dryRun ? '[dry run] would unclip' : 'Unclipped'} ${report.unclipped.length}; ${report.dryRun ? 'would clip' : 'clipped'} ${n('coupon')} coupons, ${n('cashBack')} cash back`;
console.log(report.status === 'ok' ? line : `${report.status}: ${report.message}`);

mkdirSync(config.logDir, { recursive: true });
writeFileSync(join(config.logDir, `run-${report.startedAt.replace(/[:.]/g, '-')}.json`), JSON.stringify(report, null, 2));

if (!report.dryRun) await sendReport(report);
if (report.status !== 'ok') notify('Fred Meyer clipper', report.message);
process.exitCode = report.status === 'ok' ? 0 : 1;
