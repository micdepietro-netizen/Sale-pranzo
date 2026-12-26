// Real cases that fix the behaviour of the automatic layout, the checks and
// the evening simulation. Each scenario drives the app like a person would
// and returns what the person sees: the layout, the assignments, the
// messages and the numbers.

const assert = require('node:assert/strict');
const { giveStock, idle, keepPlan } = require('../browser.cjs');

const USER5 =
  'Colombo;20:30;28;120;;A;\nAzzini;20:30;35;120;;A;\nBallo;20:30;14;120;;A;\nSara;20:30;23;120;;A;\nVoluntas;20:30;50;120;;A;';
const TONIGHT =
  'andrea;20:30;4;120;;A;\nsimona;20:30;7;120;;A;\ngobbi;20:30;9;120;;A;\nveronesi;20:30;10;120;;A;\ncinzia;20:30;10;120;;A;\nmaneggio;20:30;92;120;;A;';
const MIX =
  'Rossi;20:30;40;180;;A;;2\nBianchi;20:30;30;180;;A;\nVerdi;20:30;24;180;;A;\nNeri;20:30;18;180;;A;\nGialli;20:30;12;180;;A;';

// The values are read from what the page shows and put back in the form of the
// recorded results, so that a number that changes shows up as a difference.
const SHAPES = { I: 'in linea', L: 'a L', U: 'a U' };
const ROOMS = ['Saletta', 'Rettangolare', 'Quadrata'];

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const section = (p, name) => p.getByRole('tabpanel', { name, exact: true });
const go = (p, name) => p.getByRole('tab', { name, exact: true }).click();
const saved = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('simSale2')));
const clean = (text) => text.replace(/\s+/g, ' ').trim();

/** Answers the question of the page, if it asks one. */
async function confirm(p, name) {
  const dialog = p.locator('dialog.confirm');
  await button(dialog, name).click();
  await dialog.waitFor({ state: 'detached' });
}

async function fromMenu(p, from, item) {
  await button(section(p, 'Prenotazioni'), from).click();
  await p.getByRole('menu').locator('button').filter({ hasText: item }).click();
}

async function paste(p, csv) {
  await go(p, 'Prenotazioni');
  await fromMenu(p, 'Altre azioni', 'Incolla prenotazioni');
  await p.getByRole('textbox', { name: 'Incolla prenotazioni', exact: true }).fill(csv);
  await button(p, 'Carica dal testo').click();
  await confirm(p, 'Sostituisci');
  await go(p, 'Pianta');
}

async function generate(p) {
  await go(p, 'Prenotazioni');
  await fromMenu(p, 'Altre azioni', 'Genera un esempio');
  await button(p, 'Genera e sostituisci').click();
  await confirm(p, 'Sostituisci');
  await go(p, 'Pianta');
}

async function setSwitch(p, name, on) {
  const it = p.getByRole('switch', { name });
  if ((await it.getAttribute('aria-checked')) !== String(on)) await it.click();
}

/** The party rules live with the minimum spaces, in Altro. */
async function setParty(p, on) {
  await go(p, 'Altro');
  await setSwitch(p, /^Regole da festa/, on);
  await go(p, 'Pianta');
}

async function press(p, name) {
  await section(p, 'Pianta').getByRole('button', { name }).click();
  await idle(p);
}

/** One of the buttons that replace the plan, with yes to its question. */
async function replacePlan(p, name) {
  await section(p, 'Pianta').getByRole('button', { name }).click();
  await p.locator('dialog.confirm').getByRole('button', { name: 'Sostituisci' }).click();
  await p.locator('dialog.confirm').waitFor({ state: 'detached' });
  await idle(p);
}

/** A table for each group, by the engine, which needs the number of tables. */
async function pack(p) {
  await giveStock(p);
  await press(p, 'Disponi i tavoli');
  await keepPlan(p);
}

/** The tables of the plan, in the order of the list of tables. */
async function planTables(p) {
  const { shape } = await import('../../src/tables/shape.js');
  const { tables } = await saved(p);
  const drawn = await section(p, 'Pianta')
    .locator('[data-table]')
    .evaluateAll((all) =>
      all.map((e) => ({ index: +e.dataset.index, id: e.dataset.table, label: e.getAttribute('aria-label') })),
    );
  assert.equal(drawn.length, tables.length, 'every table is drawn');
  return drawn
    .sort((a, b) => a.index - b.index)
    .map(({ index, id, label }) => {
      // "8 persone" alone when the people are as many as the seats.
      const seats = label.match(/, (\d+) post[oi](,|$)/) ?? label.match(/, (\d+) person[ae](,|$)/);
      const t = tables[index];
      return { id, seats: +seats[1], res: t.p, sh: t.sh || 'I', modules: shape(t).n };
    });
}

/** The messages: the capsule of the plan and the list it opens. */
async function messages(p) {
  const { name } = await saved(p);
  const capsule = section(p, 'Pianta')
    .getByRole('button')
    .filter({ has: p.getByText(name, { exact: true }) });
  const state = clean(await capsule.innerText())
    .slice(name.length)
    .replace(/^ ?!? ?/, '');
  // With nothing to say the capsule opens the saved evenings instead.
  if (state === 'Passaggi rispettati') return ['✓ Passaggi rispettati'];
  await capsule.click();
  const list = p.getByRole('dialog', { name: 'Controlli', exact: true });
  // A single problem with its tables only moves the view: the capsule says it.
  if (!(await list.count())) return ['! ' + state];
  const out = await list.evaluate((panel) =>
    [...panel.querySelectorAll('h3')].flatMap((h) =>
      [...h.nextElementSibling.children].map(
        (row) =>
          (h.textContent === 'Problemi' ? '! ' : '✓ ') +
          row.querySelector('.row-text').innerText.replace(/\s+/g, ' ').trim(),
      ),
    ),
  );
  // Not Escape: the list takes the focus only after it is drawn.
  await list.getByRole('button', { name: 'Chiudi', exact: true }).click();
  await list.waitFor({ state: 'detached' });
  return out;
}

/** The list of reservations in the order they were entered, and its total of people. */
async function reservations(p) {
  await go(p, 'Prenotazioni');
  await fromMenu(p, 'Ordina', 'Come inserite');
  const at = section(p, 'Prenotazioni');
  const title = await at.getByText(/^\d+ grupp[oi], \d+ person/).innerText();
  const rows = await at
    .getByRole('listitem')
    .getByRole('button')
    .evaluateAll((all) =>
      all.map((row) => {
        const own = (e) => (e.firstChild?.nodeType === 3 ? e.firstChild.textContent.trim() : '');
        return {
          name: row.querySelector('b').textContent,
          people: own(row.querySelector('strong')),
          mark: own(row.firstElementChild),
          note: row.querySelector('small').textContent,
        };
      }),
    );
  await go(p, 'Pianta');
  return { rows, people: +title.match(/(\d+) person/)[1] };
}

/** Serata: the hours, the bars of each table and the numbers of the summary. */
async function serata(p) {
  await go(p, 'Serata');
  const at = section(p, 'Serata');
  const slider = at.getByRole('slider', { name: 'Ora della serata' });
  const from = +(await slider.getAttribute('aria-valuemin'));
  const to = +(await slider.getAttribute('aria-valuemax'));
  const rows = await at
    .getByRole('list', { name: 'Tavoli nel tempo' })
    .getByRole('listitem')
    .evaluateAll((all) =>
      all.map((li) => ({
        id: li.querySelector('b').textContent,
        bars: [...li.querySelectorAll('.bar')].map((bar) => ({
          people: bar.querySelector('b').textContent,
          name: bar.querySelector('.who').textContent.trim(),
          from: bar.querySelector('.sr-only').textContent.match(/dalle (\d\d:\d\d)/)[1],
        })),
      })),
    );
  await at.getByRole('radio', { name: 'Riepilogo', exact: true }).click();
  const numbers = await at
    .getByRole('heading', { name: 'Com’è andata' })
    .locator('+ ul > li')
    .evaluateAll((all) =>
      all.map((li) => {
        const label = li.firstElementChild;
        return {
          label: label.firstChild.textContent,
          note: label.querySelector('small')?.textContent ?? '',
          value: li.querySelector('strong').textContent,
        };
      }),
    );
  await at.getByRole('radio', { name: 'Tavoli', exact: true }).click();
  await go(p, 'Pianta');
  return { from, to, rows, numbers };
}

const hhmm = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** What the page shows of the tables, the groups and the checks. */
async function snapshot(p) {
  const tables = await planTables(p);
  const said = await messages(p);
  const { rows, people } = await reservations(p);
  const { res } = await saved(p);
  assert.equal(rows.length, res.length, 'every reservation is listed');
  const seats = (list) => list.reduce((sum, t) => sum + t.seats, 0);
  const legend = section(p, 'Pianta');
  const covers = +(await legend.getByText(/^\d+ copert[oi]$/).innerText()).split(' ')[0];
  const roomSeats = await legend.getByRole('list', { name: 'Posti per sala' }).locator('b').allTextContents();
  assert.equal(covers, seats(tables), 'the legend and the tables agree');
  const rooms = ROOMS.map((name, i) => {
    const n = tables.filter((t) => t.id.startsWith(name[0])).length;
    return `${roomSeats[i]} ${name} · ${n} tavoli`;
  });
  const modules = tables.reduce((sum, t) => sum + t.modules, 0);
  const kpis = `${tables.length} tavoli · ${modules} moduli 80 × 80 ${covers} coperti in pianta ${people} persone prenotate ${rooms.join(' ')}`;

  // Where the evening seats the groups that have no table on the plan.
  let evening;
  const assigned = [];
  for (const [k, row] of rows.entries()) {
    const own = tables.filter((t) => t.res === res[k].id);
    let table;
    if (own.length) {
      const more = own.length > 1 ? ` +${own.length - 1}` : '';
      assert.equal(row.mark, own[0].id + more, `the mark of ${row.name}`);
      table =
        own.length > 1
          ? `${own.map((t) => t.id).join(' + ')} · ${own.length} tavoli · ${seats(own)} posti`
          : `${own[0].id} · ${SHAPES[own[0].sh]} · ${own[0].modules} mod. · ${own[0].seats} posti`;
    } else if (said.some((m) => m.startsWith(`! Non c’è posto per ${row.name} (`))) {
      table = "non c'è posto";
    } else if (row.note.startsWith('senza tavolo, ')) {
      table = 'perso: ' + row.note.slice('senza tavolo, '.length);
    } else {
      evening ??= await serata(p);
      assert.equal(rows.filter((r) => r.name === row.name).length, 1, 'the bars are found by name');
      const found = evening.rows.flatMap((t) => t.bars.filter((b) => b.name === row.name).map((b) => [t.id, b.from]));
      table = found.map(([id, from]) => `${id} alle ${from}`).join(', ');
    }
    assigned.push({ name: row.name, people: row.people, table });
  }

  await go(p, 'Altro');
  await button(section(p, 'Altro'), 'Copia o carica la disposizione').click();
  const layout = JSON.parse(
    await p.getByRole('textbox', { name: 'Copia o carica la disposizione', exact: true }).inputValue(),
  );
  await go(p, 'Pianta');
  return { layout, kpis, messages: said, assigned };
}

async function evening(p) {
  const tables = await planTables(p);
  const { from, to, rows, numbers } = await serata(p);
  const hours = [];
  for (let m = Math.ceil(from / 60) * 60; m <= to; m += 60) hours.push(hhmm(m));
  const bars = rows.map(({ id, bars }) =>
    [`${id} · ${tables.find((t) => t.id === id).seats}`, ...bars.map((b) => `${b.people} · ${b.name}`)].join(' '),
  );
  const of = (label) => numbers.find((n) => n.label === label);
  const lost = numbers.find((n) => /^Grupp[oi] pers/.test(n.label));
  const gone = lost.value.match(/\d+/g)?.map(Number) ?? [0];
  const groups = gone.length > 1 ? gone[0] : lost.note ? lost.note.split('\n').length : 0;
  const peak = of('Picco');
  const stats = [
    `${of('Gruppi serviti').value.replace(' su ', ' / ')} gruppi serviti`,
    `${of('Persone servite').value} persone servite`,
    `${groups} · ${gone.at(-1)} p. gruppi persi · persone`,
    `${of('Attesa media').value} attesa media`,
    `${parseInt(peak.value, 10)}${peak.note && ' ' + peak.note} picco di persone sedute`,
    `${of('Persone per posto').value} rotazione (servite / posti)`,
  ].join(' ');
  return { stats, bars: [hours.join(' '), ...bars] };
}

/**
 * A plan with times has a record for each use of a table, and the plan draws only
 * those of one minute: the records are read as saved, the rest as the person sees it.
 */
async function timed(p) {
  const { tables } = await saved(p);
  const layout = tables.map((t) => ({ ...t, id: undefined }));
  const said = await messages(p);
  const { rows, people } = await reservations(p);
  return { layout, messages: said, people, rows, evening: await serata(p) };
}

module.exports = [
  { name: 'default-17-groups-127-people', run: async (p) => snapshot(p) },
  { name: 'default-evening', run: async (p) => evening(p) },
  {
    name: 'user-5-groups-150-normal',
    run: async (p) => {
      await paste(p, USER5);
      await setParty(p, false);
      await pack(p);
      return snapshot(p);
    },
  },
  {
    name: 'user-5-groups-150-party',
    run: async (p) => {
      await paste(p, USER5);
      await setParty(p, true);
      await pack(p);
      return snapshot(p);
    },
  },
  {
    name: 'tonight-92-merged-doors-open',
    run: async (p) => {
      await paste(p, TONIGHT);
      await setSwitch(p, 'Saletta e Rettangolare unite', true);
      await setSwitch(p, 'Porte della Quadrata aperte', true);
      await pack(p);
      return snapshot(p);
    },
  },
  {
    name: 'tonight-92-rooms-separate',
    run: async (p) => {
      await paste(p, TONIGHT);
      await setSwitch(p, 'Saletta e Rettangolare unite', false);
      await setSwitch(p, 'Porte della Quadrata aperte', false);
      await pack(p);
      return snapshot(p);
    },
  },
  {
    name: 'mix-split-l-u',
    run: async (p) => {
      await paste(p, MIX);
      await pack(p);
      return snapshot(p);
    },
  },
  {
    name: 'party-preset-4-rows',
    run: async (p) => {
      await replacePlan(p, /^Festa/);
      return snapshot(p);
    },
  },
  {
    name: 'capacity-fill',
    run: async (p) => {
      await replacePlan(p, /^Capienza/);
      return snapshot(p);
    },
  },
  {
    name: 'generated-evening-seed-7',
    run: async (p) => {
      await generate(p);
      await pack(p);
      return timed(p);
    },
  },
];
