// Server vero per i test della modifica condivisa: lo costruisce con
// dentro la pagina appena costruita e lo avvia su una porta libera.
const { execFileSync, spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const PIN = '123456';

/** Costruisce il programma del server con la pagina web/dist/index.html dentro. */
function buildServer() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sale-pranzo-'));
  // About 10 MB of program and data: gone with the test process.
  process.once('exit', () => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));
  // Two test files may build at once: the page takes its place whole, never half written.
  const web = path.join(ROOT, 'server', 'internal', 'web');
  const next = path.join(web, `.index-${process.pid}.html`);
  fs.copyFileSync(path.join(ROOT, 'web', 'dist', 'index.html'), next);
  fs.renameSync(next, path.join(web, 'assets', 'index.html'));
  const bin = path.join(dir, 'sale-pranzo-server');
  execFileSync('go', ['build', '-o', bin, './cmd/sale-pranzo-server'], {
    cwd: path.join(ROOT, 'server'),
    stdio: 'inherit',
  });
  return { bin, data: path.join(dir, 'data') };
}

// Runs the server ($0) and kills it as soon as the pipe on stdin closes, which
// the system does when the test process ends, however it ends: a failed test
// that never reaches stop(), or a killed runner, leaves no server behind.
const WATCHED = `exec 3<&0; "$0" </dev/null & server=$!
{ cat <&3; kill "$server"; } >/dev/null 2>&1 &
wait "$server"`;

/** Avvia il server; addr vuoto: porta libera. Restituisce { url, addr, stop }. */
function startServer({ bin, data }, addr = '127.0.0.1:0') {
  const child = spawn('sh', ['-c', WATCHED, bin], {
    env: { ...process.env, PIN, ADDR: addr, DATA: data },
    stdio: ['pipe', 'ignore', 'pipe'],
  });
  const exited = new Promise((done) => child.once('exit', done));
  const hold = (held) => [child, child.stdin, child.stderr].forEach((h) => (held ? h.ref() : h.unref()));
  return new Promise((resolve, reject) => {
    let log = '';
    child.stderr.on('data', (b) => {
      log += b;
      const m = log.match(/in ascolto su ([^\s,]+)/);
      if (m) {
        const at = m[1];
        // Running: it must not keep the test process alive by itself.
        hold(false);
        resolve({
          addr: at,
          url: 'http://' + at,
          /** Safe to call again, or when the server is already gone. */
          stop: () => {
            hold(true);
            child.stdin.end();
            return exited;
          },
        });
      }
    });
    exited.then((code) => reject(new Error(`server exited (${code}): ${log}`)));
  });
}

module.exports = { PIN, buildServer, startServer };
