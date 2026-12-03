// Talks to fredmeyer.com's own JSON API from *inside* a real, logged-in browser page.
// Calls go out with the browser's cookies + Akamai tokens, so they look like the website itself.
import { chromium } from 'playwright';
import { config, getPassword } from './config.mjs';

const ORIGIN = 'https://www.fredmeyer.com';
const COUPONS_PAGE = `${ORIGIN}/savings/cl/coupons/`;
const LIST_PATH = '/atlas/v1/savings-coupons/v2/coupons';
const CLIP_PATH = '/atlas/v1/savings-coupons/v1/clip-unclip';
// Headers the site attaches to every coupons call (store / location context). Copied, not invented.
const CONTEXT_HEADERS = ['x-kroger-channel', 'x-laf-object', 'x-facility-id', 'x-modality', 'x-modality-type'];
const PAGE_SIZE = 96;

export async function openBrowser() {
  return chromium.launchPersistentContext(config.profileDir, {
    channel: 'chrome', // real Google Chrome, not bundled Chromium
    headless: config.headless,
    viewport: { width: 1280, height: 900 },
    args: ['--disable-blink-features=AutomationControlled'],
  });
}

export async function isSignedIn(page) {
  // Signed out → header shows a "Sign In" button; signed in → your first name.
  const signIn = page.getByRole('button', { name: /^sign in$/i }).first();
  return !(await signIn.isVisible().catch(() => false));
}

/**
 * Load the coupons page and capture the headers the site's own coupons request used.
 * Returns null if the page never made that request (blocked, layout change, etc).
 */
export async function loadCouponsPage(page) {
  const reqPromise = page
    .waitForRequest((r) => r.url().includes(LIST_PATH) && r.method() === 'GET', { timeout: 45_000 })
    .catch(() => null);
  await page.goto(COUPONS_PAGE, { waitUntil: 'domcontentloaded' });
  const req = await reqPromise;
  if (!req) return null;
  const all = await req.allHeaders();
  const headers = { accept: 'application/json, text/plain, */*' };
  for (const h of CONTEXT_HEADERS) if (all[h]) headers[h] = all[h];
  headers['x-kroger-channel'] ||= 'WEB';
  return headers;
}

/** Best-effort automatic sign-in with Keychain credentials. Returns true if it worked. */
export async function trySignIn(page) {
  const password = getPassword();
  if (!config.email || !password) return false;
  // fredmeyer.com/signin redirects to Kroger's shared login (login.kroger.com, Azure AD B2C).
  await page.goto(`${ORIGIN}/signin?redirectUrl=/savings/cl/coupons/`, { waitUntil: 'domcontentloaded' });
  try {
    const email = page.locator('#signInName, input[type="email"]').first();
    await email.waitFor({ timeout: 30_000 });
    await email.fill(config.email);
    await page.locator('#password, input[type="password"]').first().fill(password);
    const remember = page.locator('#kr_remember_me_adi_true');
    if (await remember.isVisible().catch(() => false)) await remember.check().catch(() => {});
    await page.locator('#continue, button[type="submit"]').first().click();
    // Done when we're back on fredmeyer.com (not the login host, not /signin).
    await page.waitForURL((u) => u.hostname === 'www.fredmeyer.com' && !u.pathname.startsWith('/signin'), {
      timeout: 45_000,
    });
    return true;
  } catch {
    const err = await page.locator('.error.pageLevel, [role="alert"]').first().innerText().catch(() => '');
    if (err.trim()) console.log(`Sign-in page said: ${err.trim()}`);
    return false; // CAPTCHA, texted code, wrong password → needs a human (npm run login)
  }
}

// The site sometimes navigates on its own mid-run (e.g. a background sign-in refresh that
// bounces through login.kroger.com). That kills any in-flight page.evaluate, so wait for the
// page to land back on fredmeyer.com and try again.
const NAV_ERROR = /Execution context was destroyed|navigation|Cannot find context/i;

async function api(page, path, headers, opts = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await apiOnce(page, path, headers, opts);
    } catch (err) {
      if (attempt >= 4 || !NAV_ERROR.test(String(err?.message))) throw err;
      await page
        .waitForURL((u) => u.hostname === 'www.fredmeyer.com', { timeout: 30_000, waitUntil: 'domcontentloaded' })
        .catch(() => {});
      await page.waitForTimeout(2000 * attempt);
    }
  }
}

async function apiOnce(page, path, headers, { method = 'GET', body } = {}) {
  return page.evaluate(
    async ({ path, headers, method, body }) => {
      const r = await fetch(path, {
        method,
        headers: body ? { ...headers, 'content-type': 'application/json' } : headers,
        body: body ? JSON.stringify(body) : undefined,
        credentials: 'include',
      });
      const text = await r.text();
      let json = null;
      try { json = JSON.parse(text); } catch {}
      return { ok: r.ok, status: r.status, json, text: json ? undefined : text.slice(0, 300) };
    },
    { path, headers, method, body },
  );
}

/** Every active, unclipped offer of one type ('coupon' | 'cash_back'). */
export async function listOffers(page, headers, type) {
  const out = [];
  for (let offset = 0; offset < 5000; offset += PAGE_SIZE) {
    const qs = new URLSearchParams({ 'page.size': PAGE_SIZE, 'page.offset': offset });
    qs.append('filter.status', 'unclipped');
    qs.append('filter.status', 'active');
    if (type === 'cash_back') qs.append('filter.type', 'cash_back');
    const res = await api(page, `${LIST_PATH}?${qs}`, headers);
    if (!res.ok) throw new Error(`List ${type} failed: HTTP ${res.status} ${JSON.stringify(res.json?.errors ?? res.text)}`);
    const batch = res.json?.data?.coupons ?? [];
    out.push(...batch);
    if (batch.length < PAGE_SIZE) break;
  }
  return out;
}

export const clip = (page, headers, couponId) => clipAction(page, headers, couponId, 'CLIP');
export const unclip = (page, headers, couponId) => clipAction(page, headers, couponId, 'UNCLIP');

async function clipAction(page, headers, couponId, action) {
  const res = await api(page, CLIP_PATH, headers, { method: 'POST', body: { action, couponId: String(couponId) } });
  const modified = res.json?.data?.modifiedCoupons ?? [];
  return {
    ok: res.ok && modified.length > 0,
    status: res.status,
    error: res.ok ? (modified.length ? null : 'not modified') : JSON.stringify(res.json?.errors ?? res.text),
  };
}
