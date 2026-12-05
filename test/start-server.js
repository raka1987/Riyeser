// Starts Payroll's server (server.js) for a test file and waits until it answers.
//
// Windows CI (the release's Payroll job, run 47542126158) failed with "Server did not start" in account.test.js,
// app.test.js, branding.test.js and rosterpay.test.js: `node --test` runs the test files side by side, each starts its own
// server, and on a busy Windows runner a server can take longer than the 5 seconds the files used to wait. Three files
// also shared port 3989 and two shared 3993, so one server could fail to start (port in use) or a test could talk to
// another file's server. The ports are now all different, and this waits longer, starts again if the server stopped,
// and says why (the server's own last lines) instead of only "Server did not start".
const { spawn } = require('node:child_process');
const path = require('node:path');

const SERVER = path.join(__dirname, '..', 'server.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * url: the address to ask (…/api/public/info); env: the server's environment (PORT etc.).
 * tries: how many times to start it; waitMs: how long each try may take. -> the server's ChildProcess.
 */
async function startServer(url, env, { tries = 3, waitMs = 30000 } = {}) {
  let why = '';
  for (let t = 1; t <= tries; t++) {
    const proc = spawn(process.execPath, ['--no-warnings', SERVER], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    const keep = (d) => { out = (out + d).slice(-4000); };   // read always, so the server never waits on a full pipe
    proc.stdout.on('data', keep); proc.stderr.on('data', keep);
    let exited = null; proc.once('exit', (code, signal) => { exited = signal || code; });
    const end = Date.now() + waitMs;
    while (Date.now() < end && exited === null) {
      try { await fetch(url, { signal: AbortSignal.timeout(5000) }); return proc; } catch { await sleep(200); }
    }
    why = exited === null ? `no answer from ${url} within ${Math.round(waitMs / 1000)} s` : `the server stopped (${exited})`;
    if (exited === null) { proc.kill(); await Promise.race([new Promise((r) => proc.once('exit', r)), sleep(5000)]); }
    if (out.trim()) why += `: ${out.trim().split('\n').slice(-8).join(' | ')}`;
    if (t < tries) await sleep(1000 * t);
  }
  throw new Error(`Server did not start after ${tries} tries (${why})`);
}

module.exports = { startServer };
