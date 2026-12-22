import { chromium } from 'playwright';

const BASE = 'http://127.0.0.1:3000';
const MAILPIT = 'http://127.0.0.1:54324';

async function getMagicLink(email, sinceMs) {
  for (let i = 0; i < 30; i++) {
    const res = await fetch(`${MAILPIT}/api/v1/messages?limit=20`);
    const json = await res.json();
    const msg = json.messages.find(
      (m) => m.To.some((t) => t.Address === email) && new Date(m.Created).getTime() >= sinceMs,
    );
    if (msg) {
      const full = await (await fetch(`${MAILPIT}/api/v1/message/${msg.ID}`)).json();
      const text = full.Text || full.HTML;
      const match = text.match(/https?:\/\/[^\s"<>]+/g);
      if (match) {
        const link = match.find((u) => u.includes('token') || u.includes('verify') || u.includes('auth'));
        return link || match[0];
      }
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`No magic link email found for ${email}`);
}

async function loginViaMagicLink(page, email) {
  const since = Date.now();
  await page.goto(`${BASE}/login`);
  await page.fill('input[type="email"]', email);
  await page.click('button[type="submit"]');
  await page.waitForSelector('text=Check your inbox', { timeout: 15000 });
  const link = await getMagicLink(email, since - 5000);
  console.log(`[${email}] magic link:`, link);
  await page.goto(link);
  await page.waitForTimeout(2000);
}

(async () => {
  const browser = await chromium.launch();

  const aliceCtx = await browser.newContext();
  const alice = await aliceCtx.newPage();
  await loginViaMagicLink(alice, 'alice-vote-test@example.com');

  const bobCtx = await browser.newContext();
  const bob = await bobCtx.newPage();
  await loginViaMagicLink(bob, 'bob-vote-test@example.com');

  const bobErrors = [];
  bob.on('console', (msg) => {
    if (msg.type() === 'error') bobErrors.push(msg.text());
  });

  await bob.goto(`${BASE}/explore?tab=weekly`);
  await bob.waitForTimeout(2500);
  await bob.screenshot({ path: '/tmp/vote-04-bob-weekly-tab.png', fullPage: true });

  const voteButtons = await bob.$$('.vote-button');
  console.log('Bob sees vote buttons count:', voteButtons.length);

  if (voteButtons.length > 0) {
    const btn = voteButtons[0];
    console.log('Vote button text before click:', (await btn.textContent()).trim());
    console.log('Vote button class before click:', await btn.getAttribute('class'));
    await btn.click();
    await bob.waitForTimeout(1500);
    console.log('Vote button text after click:', (await btn.textContent()).trim());
    console.log('Vote button class after click:', await btn.getAttribute('class'));
    await bob.screenshot({ path: '/tmp/vote-05-bob-after-vote.png', fullPage: true });
    await bob.screenshot({ path: '/tmp/vote-05b-bob-vote-crop.png' });
  } else {
    console.log('No .vote-button found in DOM for Bob');
  }

  console.log('Console errors on Bob page:', bobErrors);

  await alice.goto(`${BASE}/explore?tab=weekly`);
  await alice.waitForTimeout(2500);
  await alice.screenshot({ path: '/tmp/vote-06-alice-weekly-tab.png', fullPage: true });
  const readonly = await alice.$$('.vote-count-readonly');
  console.log('Alice sees read-only vote count elements:', readonly.length);
  if (readonly.length > 0) {
    console.log('Read-only vote label text:', (await readonly[0].textContent()).trim());
  }
  const aliceVoteButtons = await alice.$$('.vote-button');
  console.log('Alice sees interactive vote buttons (should be 0, self-vote blocked):', aliceVoteButtons.length);

  await browser.close();
})().catch((err) => {
  console.error('SCRIPT FAILED:', err);
  process.exit(1);
});
