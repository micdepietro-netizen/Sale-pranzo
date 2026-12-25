// Accessibility: connected to a server, reduced motion and what can be selected.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import browserHelpers from '../browser.cjs';
import serverHelpers from '../server.cjs';
import sharing from './sharing.cjs';
import {
  PHONE,
  SCENES,
  TABLET,
  browser,
  cutText,
  dialog,
  everywhere,
  faint,
  more,
  open,
  outOfReach,
  settled,
  show,
  smallTargets,
  through,
  touchTable,
  unnamed,
  unreached,
  unrespected,
  useBrowser,
} from './a11y.kit.mjs';

const { openApp } = browserHelpers;
const { PIN, buildServer, startServer } = serverHelpers;

let server;
before(async () => {
  server = await startServer(buildServer());
});
after(async () => {
  await server.stop();
});

useBrowser();

/** A version of the server to install, so that Altro shows its buttons. */
const UPDATE = {
  version: 'v3.0.1',
  status: { state: 'available', at: 1, version: 'v3.0.1', latest: 'v3.0.2', error: '' },
};

/** The faces the app has only when it is connected to a server. */
const SHARED = [
  ['altro, connected', (page) => more(page)],
  [
    'popup of a new version',
    async (page) => {
      await more(page);
      await page.locator('.updates').getByRole('button', { name: 'Aggiorna', exact: true }).click();
      await page.getByRole('dialog', { name: 'Disponibile v3.0.2' }).waitFor();
    },
  ],
  [
    'saved evenings on the server',
    async (page) => {
      await more(page, /^Serate salvate/);
      await page.getByText('le vedono tutti').waitFor();
    },
  ],
  [
    'question before deleting an evening on the server',
    async (page) => {
      await more(page, /^Serate salvate/);
      await page.getByRole('button', { name: /^Altre azioni per/ }).focus();
      await page.keyboard.press('Enter');
      await page.keyboard.press('Enter');
      await page.locator('dialog.confirm[open]').waitFor();
    },
  ],
  ['server settings, connected', (page) => more(page, /^Impostazioni collegamento/)],
  [
    'plan with the table of another person',
    async (page) => {
      await sharing.evenings(page);
      await sharing.row(page, 'insieme').getByRole('button', { name: 'Apri', exact: true }).click();
      // Asked for a plan saved nowhere on this device.
      await page.locator('dialog.confirm').getByRole('button', { name: 'Apri' }).click();
      await sharing.row(page, 'insieme').getByText('aperta', { exact: true }).waitFor();
      await sharing.tab(page, 'Pianta');
      await page.locator('.plan .other').first().waitFor();
    },
  ],
];

/** Anna's app, connected, while Marco has a table of the evening touched. */
async function connected(size, device) {
  const url = server.url + '/app';
  // The one of the test before, or sharing it again would ask.
  await fetch(server.url + '/api/serata?name=insieme', {
    method: 'DELETE',
    headers: { 'x-pin': PIN, 'x-format': '2' },
  });
  const marco = await openApp(browser, { url });
  await sharing.connect(marco.page, 'Marco', 'Telefono');
  await sharing.connected(marco.page);
  await sharing.share(marco.page, 'insieme');
  await sharing.choose(marco.page, 'Q2');
  const app = await open(size, device, url);
  app.config = { server: server.url, name: 'Anna', device: 'Tablet', pin: PIN, client: 'anna' };
  await app.page.route('**/api/update', (route) => route.fulfill({ json: UPDATE }));
  return { app, marco };
}

for (const size of [PHONE, TABLET]) {
  for (const colorScheme of ['light', 'dark']) {
    test(`connected to a server, ${size.name} ${colorScheme}`, async () => {
      const { app, marco } = await connected(size, { colorScheme });
      const failures = await through(app, SHARED, async (page) => [
        ...(await unnamed(page)),
        ...(await faint(page)),
        ...(await smallTargets(page)),
        ...(await unreached(page)),
      ]);
      app.large = true;
      failures.push(
        ...(await through(app, SHARED, async (page) => [
          ...(await page.evaluate(cutText)),
          ...(await outOfReach(page)),
        ])),
      );
      await app.context.close();
      await marco.context.close();
      assert.deepEqual(failures, []);
    });
  }
}

for (const size of [PHONE, TABLET]) {
  test(`reduced motion and reduced transparency are respected, ${size.name}`, async () => {
    const app = await open(size, { reducedMotion: 'reduce' });
    const cdp = await app.context.newCDPSession(app.page);
    await cdp.send('Emulation.setEmulatedMedia', {
      features: [
        { name: 'prefers-reduced-motion', value: 'reduce' },
        { name: 'prefers-reduced-transparency', value: 'reduce' },
      ],
    });
    const failures = [];
    for (const scene of SCENES) {
      await show(app, scene);
      for (const f of await app.page.evaluate(unrespected)) failures.push(`${scene[0]}: ${f}`);
    }
    await app.context.close();
    assert.deepEqual(failures, []);
  });
}

/** Text a long press would select, outside the fields and what may be copied. */
function selectable() {
  const copied = '.text-error, .more-problem, .notice-stays p';
  const found = [];
  const select = (element) => {
    for (let e = element; e; e = e.parentElement) {
      const value = getComputedStyle(e).userSelect;
      if (value !== 'auto') return value;
    }
    return 'auto';
  };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const element = node.parentElement;
    const text = node.textContent.trim();
    if (!text || element.closest(`style, script, textarea, option, ${copied}`)) continue;
    if (element.checkVisibility() && select(element) !== 'none') found.push(`selectable: "${text.slice(0, 30)}"`);
  }
  for (const field of document.querySelectorAll(`input:not([type="checkbox"]), textarea, ${copied}`))
    if (field.checkVisibility() && select(field) === 'none') found.push(`cannot be selected: ${field.localName}`);
  return [...new Set(found)];
}

for (const size of [PHONE, TABLET]) {
  test(`only the text of the fields and of errors can be selected, ${size.name}`, async () => {
    await everywhere(size, {}, (page) => page.evaluate(selectable));
  });
}

test('the errors of the server and the notices that stay can be copied', async () => {
  const app = await open(PHONE);
  const found = await app.page.evaluate(() => {
    document
      .querySelector('.shell')
      .insertAdjacentHTML(
        'beforeend',
        '<div class="more"><p class="more-problem">a</p></div><div class="notice-stays"><p>b</p></div>',
      );
    return [...document.querySelectorAll('.shell > :nth-last-child(-n + 2) p')].map(
      (p) => getComputedStyle(p).userSelect,
    );
  });
  assert.deepEqual(found, ['text', 'text']);
  await app.context.close();
});

test('light: a control under the sheet leaves no color in it, the plan shows at its top edge', async () => {
  const app = await open(PHONE, { colorScheme: 'light' });
  await show(app, ['sheet of a table', touchTable]);
  await settled(app.page);
  const sheet = await dialog(app.page).boundingBox();
  const shot = async (css) => {
    const style = css && (await app.page.addStyleTag({ content: css }));
    const data = await app.page.screenshot({ animations: 'disabled', scale: 'css' });
    await style?.evaluate((e) => e.remove());
    return data.toString('base64');
  };
  const worst = (one, other, area) =>
    app.page.evaluate(
      async ({ one, other, area }) => {
        const pixels = async (data) => {
          const image = new Image();
          image.src = 'data:image/png;base64,' + data;
          await image.decode();
          const context = new OffscreenCanvas(image.width, image.height).getContext('2d');
          context.drawImage(image, 0, 0);
          return context.getImageData(area.x, area.y, area.width, area.height).data;
        };
        const [a, b] = [await pixels(one), await pixels(other)];
        return a.reduce((max, v, i) => Math.max(max, Math.abs(v - b[i])), 0);
      },
      { one, other, area },
    );
  const whole = await shot();
  // Only what is painted through the glass: the words and pictures of the sheet do not change.
  const inside = { x: sheet.x + 4, y: sheet.y + 4, width: sheet.width - 8, height: sheet.height - 8 };
  const button_ = await worst(whole, await shot('.dock { visibility: hidden !important; }'), inside);
  assert.ok(button_ <= 8, `the button under the sheet shifts a color by ${button_}`);
  const edge = { x: sheet.x + 40, y: sheet.y + 2, width: sheet.width - 80, height: 6 };
  const plan = await worst(whole, await shot('.plan { visibility: hidden !important; }'), edge);
  assert.ok(plan >= 4, `the plan is not seen at the top edge: ${plan}`);
  await app.context.close();
});
