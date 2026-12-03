// One-time (or whenever the session expires): open Chrome with the clipper's profile so you
// can sign in by hand — CAPTCHA, texted codes and all. Cookies are saved for scheduled runs.
import { openBrowser, loadCouponsPage, isSignedIn } from './fredmeyer.mjs';

const context = await openBrowser();
const page = context.pages()[0] ?? (await context.newPage());
await loadCouponsPage(page);

if (await isSignedIn(page)) {
  console.log('Already signed in. Closing.');
} else {
  console.log('Sign in to Fred Meyer in the Chrome window. Waiting up to 10 minutes…');
  const deadline = Date.now() + 10 * 60_000;
  while (Date.now() < deadline) {
    await page.waitForTimeout(3000);
    if (!page.url().includes('/signin') && (await isSignedIn(page))) {
      console.log('Signed in — session saved.');
      break;
    }
  }
}
await context.close();
