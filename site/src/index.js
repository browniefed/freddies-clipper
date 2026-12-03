// Cloudflare Worker: receives run reports from the Mac mini, shows a clean status page.
const HISTORY_KEEP = 60;
const COOKIE = 'fmc_auth';

export default {
  async fetch(req, env) {
    const url = new URL(req.url);

    if (url.pathname === '/api/report' && req.method === 'POST') {
      if (!env.REPORT_TOKEN || req.headers.get('authorization') !== `Bearer ${env.REPORT_TOKEN}`) {
        return new Response('unauthorized', { status: 401 });
      }
      const report = await req.json();
      const history = (await env.REPORTS.get('history', 'json')) ?? [];
      history.unshift(slim(report));
      await Promise.all([
        env.REPORTS.put('latest', JSON.stringify(report)),
        env.REPORTS.put('history', JSON.stringify(history.slice(0, HISTORY_KEEP))),
      ]);
      return Response.json({ ok: true });
    }

    if (url.pathname === '/login' && req.method === 'POST') {
      const form = await req.formData();
      if (env.DASHBOARD_PASSWORD && form.get('password') === env.DASHBOARD_PASSWORD) {
        return new Response(null, {
          status: 303,
          headers: {
            location: '/',
            'set-cookie': `${COOKIE}=${await authValue(env)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=31536000`,
          },
        });
      }
      return html(loginPage('Wrong password.'), 401);
    }

    if (url.pathname === '/') {
      if (!(await isAuthed(req, env))) return html(loginPage());
      const [latest, history] = await Promise.all([
        env.REPORTS.get('latest', 'json'),
        env.REPORTS.get('history', 'json'),
      ]);
      return html(dashboard(latest, history ?? []));
    }

    return new Response('not found', { status: 404 });
  },
};

function slim(r) {
  const count = (k) => r.clipped?.filter((c) => c.kind === k).length ?? 0;
  return {
    startedAt: r.startedAt,
    status: r.status,
    coupons: count('coupon'),
    cashBack: count('cashBack'),
    value: total(r.clipped),
    stoppedEarly: r.stoppedEarly ?? {},
    message: r.message ?? '',
  };
}

const total = (items = []) => items.reduce((s, c) => s + (Number(c.value) || 0), 0);

async function authValue(env) {
  const data = new TextEncoder().encode(`fmc:${env.DASHBOARD_PASSWORD}`);
  const hash = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function isAuthed(req, env) {
  if (!env.DASHBOARD_PASSWORD) return false;
  const cookie = req.headers.get('cookie') ?? '';
  const m = cookie.match(new RegExp(`${COOKIE}=([a-f0-9]+)`));
  return !!m && m[1] === (await authValue(env));
}

// ---------- HTML ----------

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const money = (n) => `$${(Number(n) || 0).toFixed(2)}`;
const when = (iso) =>
  iso ? new Date(iso).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', dateStyle: 'medium', timeStyle: 'short' }) : '—';
const day = (iso) => (iso ? new Date(iso).toLocaleDateString('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric' }) : '');

function html(body, status = 200) {
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Coupons</title><style>${CSS}</style></head><body>${body}</body></html>`,
    { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } },
  );
}

function loginPage(err = '') {
  return `<main class="narrow"><h1>Coupons</h1>
<form method="post" action="/login"><input type="password" name="password" placeholder="Password" autofocus required>
<button>Open</button></form>${err ? `<p class="err">${esc(err)}</p>` : ''}</main>`;
}

const STATUS_TEXT = {
  ok: ['good', 'All set'],
  needs_login: ['warn', 'Sign-in needed'],
  blocked: ['bad', 'Blocked by Fred Meyer'],
  error: ['bad', 'Something broke'],
};

function dashboard(r, history) {
  if (!r) return `<main><h1>Coupons</h1><p class="muted">No runs yet. Run <code>npm run clip</code> on the Mac mini.</p></main>`;
  const [tone, label] = STATUS_TEXT[r.status] ?? ['bad', r.status];
  const coupons = r.clipped.filter((c) => c.kind === 'coupon');
  const cash = r.clipped.filter((c) => c.kind === 'cashBack');
  const limits = Object.entries(r.stoppedEarly ?? {});

  return `<main>
<header><h1>Coupons</h1><span class="pill ${tone}">${label}</span></header>
<p class="muted">Last run ${esc(when(r.startedAt))}${r.dryRun ? ' · dry run' : ''}</p>
${r.message ? `<p class="note ${tone}">${esc(r.message)}</p>` : ''}

<section class="stats">
  <div><b>${coupons.length}</b><span>coupons clipped</span></div>
  <div><b>${cash.length}</b><span>cash back clipped</span></div>
  <div><b>${money(total(r.clipped))}</b><span>face value</span></div>
  <div><b>${(r.eligible?.coupon ?? 0) + (r.eligible?.cashBack ?? 0)}</b><span>in-store available</span></div>
</section>

${limits.length ? `<p class="note warn">Stopped early (likely a clip limit): ${limits.map(([k, m]) => `<b>${k === 'cashBack' ? 'cash back' : 'coupons'}</b> — ${esc(m)}`).join('; ')}</p>` : ''}

${list('Cash back', cash)}
${list('Coupons', coupons)}
${r.failed?.length ? `<details><summary>${r.failed.length} failed</summary>${rows(r.failed, true)}</details>` : ''}

<h2>History</h2>
<table class="hist"><tr><th>When</th><th>Status</th><th>Coupons</th><th>Cash back</th><th>Value</th></tr>
${history.map((h) => `<tr><td>${esc(when(h.startedAt))}</td><td>${esc(STATUS_TEXT[h.status]?.[1] ?? h.status)}</td><td>${h.coupons}</td><td>${h.cashBack}</td><td>${money(h.value)}</td></tr>`).join('')}
</table>
</main>`;
}

function list(title, items) {
  if (!items.length) return '';
  return `<h2>${title} <span class="muted">${items.length}</span></h2>${rows(items)}`;
}

function rows(items, showErr = false) {
  return `<ul class="offers">${items
    .map(
      (c) => `<li>${c.imageUrl ? `<img src="${esc(c.imageUrl)}" alt="" loading="lazy">` : '<i></i>'}
<div><span class="t">${esc(c.title)}</span><span class="muted">${esc(c.brand && c.brand !== 'Other' ? c.brand + ' · ' : '')}until ${esc(day(c.expires))}${showErr ? ' · ' + esc(c.error) : ''}</span></div>
${c.value ? `<span class="v">${money(c.value)}</span>` : ''}</li>`,
    )
    .join('')}</ul>`;
}

const CSS = `
:root{--bg:#fafaf7;--fg:#1d1d1b;--mut:#77776f;--line:#e6e5df;--good:#1f7a4d;--warn:#a86a00;--bad:#b3261e}
@media (prefers-color-scheme:dark){:root{--bg:#141413;--fg:#ecebe6;--mut:#9a9990;--line:#2b2b28;--good:#5cc28d;--warn:#e0a63a;--bad:#ef6b62}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.45 -apple-system,BlinkMacSystemFont,"Inter",system-ui,sans-serif}
main{max-width:720px;margin:0 auto;padding:32px 20px 64px}.narrow{max-width:340px;padding-top:18vh}
header{display:flex;align-items:center;gap:12px}h1{font-size:26px;margin:0;letter-spacing:-.02em}h2{font-size:15px;margin:36px 0 8px;text-transform:uppercase;letter-spacing:.06em}
.muted{color:var(--mut);font-weight:400}.pill{font-size:12px;font-weight:600;padding:3px 10px;border-radius:99px;border:1px solid currentColor}
.good{color:var(--good)}.warn{color:var(--warn)}.bad{color:var(--bad)}.note{border-left:3px solid currentColor;padding:6px 12px;margin:16px 0}.note b{color:var(--fg)}
.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:1px;background:var(--line);border:1px solid var(--line);border-radius:10px;overflow:hidden;margin-top:20px}
.stats div{background:var(--bg);padding:14px}.stats b{display:block;font-size:24px;font-variant-numeric:tabular-nums}.stats span{color:var(--mut);font-size:13px}
@media (max-width:560px){.stats{grid-template-columns:1fr 1fr}}
.offers{list-style:none;margin:0;padding:0}.offers li{display:flex;align-items:center;gap:12px;padding:9px 0;border-bottom:1px solid var(--line)}
.offers img,.offers i{width:40px;height:40px;object-fit:contain;border-radius:6px;background:#fff;flex:none}
.offers div{flex:1;min-width:0;display:flex;flex-direction:column}.t{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.offers .muted{font-size:13px}
.v{font-variant-numeric:tabular-nums;font-weight:600}
.hist{width:100%;border-collapse:collapse;font-size:14px;font-variant-numeric:tabular-nums}.hist th{text-align:left;color:var(--mut);font-weight:500}.hist td,.hist th{padding:6px 4px;border-bottom:1px solid var(--line)}
details{margin-top:20px}summary{cursor:pointer;color:var(--mut)}
form{display:flex;gap:8px;margin-top:16px}input{flex:1;padding:10px 12px;border:1px solid var(--line);border-radius:8px;background:transparent;color:inherit;font:inherit}
button{padding:10px 16px;border:0;border-radius:8px;background:var(--fg);color:var(--bg);font:inherit;font-weight:600;cursor:pointer}.err{color:var(--bad)}
code{background:var(--line);padding:1px 5px;border-radius:4px}
`;
