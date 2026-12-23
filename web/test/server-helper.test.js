// The helper of the browser tests that starts the real server: no server it
// started may outlive the test process, however that one ends.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const HELPER = fileURLToPath(new URL('../tests/server.cjs', import.meta.url));

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

const gone = async (pid) => {
  for (let i = 0; i < 100 && alive(pid); i++) await new Promise((r) => setTimeout(r, 50));
  return !alive(pid);
};

/** A program that answers like the server and stays. */
function fakeServer(dir) {
  const bin = path.join(dir, 'fake-server');
  fs.writeFileSync(bin, '#!/bin/sh\necho "$$" > "$DATA"\necho "in ascolto su 127.0.0.1:1, x" >&2\nexec sleep 60\n');
  fs.chmodSync(bin, 0o755);
  return { bin, data: path.join(dir, 'pid') };
}

/** Runs a test process that starts a server and then does what then says. */
function testProcess(build, then) {
  const script = `
    const { startServer } = require(${JSON.stringify(HELPER)});
    startServer(${JSON.stringify(build)}).then((server) => { ${then} });
  `;
  return spawn(process.execPath, ['-e', script], { stdio: ['ignore', 'pipe', 'ignore'] });
}

for (const [name, then, end] of [
  ['fails without stopping it', 'throw new Error("failed assertion");'],
  ['ends without stopping it', ''],
  ['is terminated', 'process.stdout.write("up"); setInterval(() => {}, 1000);', 'SIGTERM'],
  ['is killed', 'process.stdout.write("up"); setInterval(() => {}, 1000);', 'SIGKILL'],
]) {
  test(`no server is left when the test process ${name}`, async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'helper-'));
    const build = fakeServer(dir);
    const child = testProcess(build, then);
    const closed = new Promise((done) => child.once('exit', done));
    if (end) {
      await new Promise((done) => child.stdout.once('data', done));
      child.kill(end);
    }
    const hung = setTimeout(() => child.kill('SIGKILL'), 10000);
    await closed;
    clearTimeout(hung);
    const pid = +fs.readFileSync(build.data, 'utf8');
    const left = !(await gone(pid));
    if (left) process.kill(pid, 'SIGKILL');
    assert.equal(left, false);
    fs.rmSync(dir, { recursive: true });
  });
}

test('stopping twice, or a server already gone, does not hang', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'helper-'));
  const { default: helper } = await import('../tests/server.cjs');
  const server = await helper.startServer(fakeServer(dir));
  await server.stop();
  await server.stop();
  assert.ok(await gone(+fs.readFileSync(path.join(dir, 'pid'), 'utf8')));
  fs.rmSync(dir, { recursive: true });
});
