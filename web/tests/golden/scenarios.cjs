// Real cases that fix the behaviour of the automatic layout, the checks and
// the evening simulation. Each scenario drives the app like a person would
// and returns what the person sees: the layout, the assignments, the
// messages and the numbers.

const USER5 =
  'Colombo;20:30;28;120;;A;\nAzzini;20:30;35;120;;A;\nBallo;20:30;14;120;;A;\nSara;20:30;23;120;;A;\nVoluntas;20:30;50;120;;A;';
const TONIGHT =
  'andrea;20:30;4;120;;A;\nsimona;20:30;7;120;;A;\ngobbi;20:30;9;120;;A;\nveronesi;20:30;10;120;;A;\ncinzia;20:30;10;120;;A;\nmaneggio;20:30;92;120;;A;';
const MIX =
  'Rossi;20:30;40;180;;A;;2\nBianchi;20:30;30;180;;A;\nVerdi;20:30;24;180;;A;\nNeri;20:30;18;180;;A;\nGialli;20:30;12;180;;A;';

async function idle(p) {
  await p.waitForFunction(() => document.getElementById('busy').textContent === '', null, { timeout: 600000 });
}

async function paste(p, csv) {
  await p.evaluate(() => document.querySelectorAll('details').forEach((d) => (d.open = true)));
  await p.fill('#rtext', csv);
  await p.click('#pasteR');
  await p.waitForTimeout(200);
}

async function setBox(p, id, on) {
  if ((await p.isChecked(id)) !== on) await p.click(id);
  await p.waitForTimeout(100);
}

async function pack(p) {
  await p.click('#pack');
  await p.waitForTimeout(100);
  await idle(p);
}

async function snapshot(p) {
  await p.evaluate(() => document.querySelectorAll('details').forEach((d) => (d.open = true)));
  await p.click('#copyL');
  return p.evaluate(() => ({
    layout: JSON.parse(document.getElementById('ltext').value),
    kpis: document.getElementById('kpis').innerText.replace(/\s+/g, ' ').trim(),
    messages: [...document.querySelectorAll('#msgs li')].map((li) => li.innerText.replace(/\s+/g, ' ').trim()),
    assigned: [...document.querySelectorAll('#resTable tbody tr')].map((tr) => ({
      name: tr.querySelector('input[id^=rn]').value,
      people: tr.querySelector('input[id^=rp]').value,
      table: tr.querySelector('td.o').innerText.trim(),
    })),
  }));
}

async function evening(p) {
  await p.click('#tab-sim');
  await p.waitForTimeout(300);
  const out = await p.evaluate(() => ({
    stats: document.getElementById('stats').innerText.replace(/\s+/g, ' ').trim(),
    bars: [...document.querySelectorAll('#gantt .gr')].map((r) => r.innerText.replace(/\s+/g, ' ').trim()),
  }));
  await p.click('#tab-layout');
  return out;
}

module.exports = [
  { name: 'default-17-groups-127-people', run: async (p) => snapshot(p) },
  { name: 'default-evening', run: async (p) => evening(p) },
  {
    name: 'user-5-groups-150-normal',
    run: async (p) => {
      await paste(p, USER5);
      await setBox(p, '#p-party', false);
      await pack(p);
      return snapshot(p);
    },
  },
  {
    name: 'user-5-groups-150-party',
    run: async (p) => {
      await paste(p, USER5);
      await setBox(p, '#p-party', true);
      await pack(p);
      return snapshot(p);
    },
  },
  {
    name: 'tonight-92-merged-doors-open',
    run: async (p) => {
      await paste(p, TONIGHT);
      await setBox(p, '#p-merge', true);
      await setBox(p, '#p-doors', true);
      await pack(p);
      return snapshot(p);
    },
  },
  {
    name: 'tonight-92-rooms-separate',
    run: async (p) => {
      await paste(p, TONIGHT);
      await setBox(p, '#p-merge', false);
      await setBox(p, '#p-doors', false);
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
      await p.click('#festa');
      await p.waitForTimeout(300);
      return snapshot(p);
    },
  },
  {
    name: 'capacity-fill',
    run: async (p) => {
      await p.click('#fill');
      await p.waitForTimeout(100);
      await idle(p);
      return snapshot(p);
    },
  },
  {
    name: 'generated-evening-seed-7',
    run: async (p) => {
      await p.evaluate(() => document.querySelectorAll('details').forEach((d) => (d.open = true)));
      await p.click('#gen');
      await p.waitForTimeout(200);
      await pack(p);
      return { layout: await snapshot(p), evening: await evening(p) };
    },
  },
];
