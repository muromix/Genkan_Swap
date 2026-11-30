/**
 * A receiver for one job, open only on this computer (127.0.0.1) and only while the CLI waits.
 * It gives the job to the review page once and accepts one result. Nothing is written to files.
 *
 * Every request needs all of these:
 * - Host is this exact address (so another site name pointing to 127.0.0.1 is refused)
 * - Origin is the review page (so other sites are refused)
 * - the random secret made for this run
 *
 * この PC の中だけ（127.0.0.1）で、CLI が待つ間だけ開く、1 件用の受付です。
 * 仕事を渡すのも結果を受け取るのも一度だけで、ファイルには保存しません。
 * どの要求でも、宛先（Host）、呼び出し元（Origin）、毎回作る合言葉の 3 つを確かめます。
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import http from 'node:http';

const MAX_RESULT_BYTES = 5 * 1024 * 1024;
const STATUSES = ['done', 'needs_review', 'cancelled', 'blocked', 'error', 'failed'];

const digest = (text) => createHash('sha256').update(text).digest();

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_RESULT_BYTES) {
        reject(new Error('too large'));
        // Drop the rest without keeping it / 残りは保存せずに捨てる
        req.removeAllListeners('data');
        req.resume();
      } else chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/** `result` resolves with the page's one result. `wasTaken()` is true once the page has the job. */
export async function openReceiver({ job, origin }) {
  const secret = randomBytes(32).toString('base64url');
  const expected = digest(`Bearer ${secret}`);
  let taken = false;
  let finished = false;
  let address = '';
  let finish;
  const result = new Promise((resolve) => {
    finish = resolve;
  });

  const server = http.createServer(async (req, res) => {
    const reply = (code, body) => {
      const allowed = req.headers.origin === origin;
      res.writeHead(code, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        ...(allowed && { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' })
      });
      res.end(body === undefined ? '' : JSON.stringify(body));
    };

    if (req.headers.host !== address || req.headers.origin !== origin) return reply(403);
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Methods': 'POST',
        'Access-Control-Allow-Headers': 'authorization, content-type',
        Vary: 'Origin'
      });
      return res.end();
    }
    const given = digest(String(req.headers.authorization ?? ''));
    if (!timingSafeEqual(given, expected)) return reply(403);
    if (req.method !== 'POST') return reply(405);

    if (req.url === '/job') {
      if (taken || finished) return reply(409);
      taken = true;
      return reply(200, job);
    }
    // The page asks this before sending, and stops when the CLI is gone
    // ページは送る前にこれを確かめ、CLI が終わっていれば止まる
    if (req.url === '/alive') return reply(finished ? 410 : 204);
    if (req.url === '/result') {
      if (!taken || finished) return reply(409);
      let value;
      try {
        value = JSON.parse(await readBody(req));
      } catch {
        return reply(400);
      }
      if (!STATUSES.includes(value?.status)) return reply(400);
      // Another result may have arrived while this one was read / 読んでいる間に別の結果が届くことがある
      if (finished) return reply(409);
      finished = true;
      reply(204);
      return finish(value);
    }
    return reply(404);
  });
  server.headersTimeout = 10000;
  server.requestTimeout = 30000;

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    // Port 0 asks the system for a free port / 0 を指定すると、空いた番号が選ばれる
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address();
  address = `127.0.0.1:${port}`;

  return {
    port,
    secret,
    result,
    wasTaken: () => taken,
    close: () => {
      finished = true;
      server.close();
      server.closeAllConnections();
    }
  };
}
