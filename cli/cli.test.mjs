// Run with: npm test  /  実行: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseArgs, parseInput, UsageError } from './args.mjs';
import { openReceiver } from './receiver.mjs';

const ORIGIN = 'http://localhost:5174';
const JOB = { data: { name: 'Dana Fisk' }, request: 'Summarize.', options: {} };

// http.request, because fetch cannot change Host or Origin / fetch では Host と Origin を変えられないため
const ask = (receiver, url, { method = 'POST', headers = {}, body = '{}', secret = receiver.secret } = {}) =>
  new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port: receiver.port,
        path: url,
        method,
        headers: {
          Host: `127.0.0.1:${receiver.port}`,
          Origin: ORIGIN,
          ...(secret && { Authorization: `Bearer ${secret}` }),
          ...headers
        }
      },
      (res) => {
        let text = '';
        res.on('data', (chunk) => (text += chunk));
        res.on('end', () => resolve({ code: res.statusCode, text, headers: res.headers }));
      }
    );
    req.on('error', reject);
    req.end(method === 'POST' ? body : undefined);
  });

test('receiver: wrong host, origin, or secret never gets the job', async () => {
  const receiver = await openReceiver({ job: JOB, origin: ORIGIN });
  try {
    for (const request of [
      { headers: { Host: `localhost:${receiver.port}` } },
      { headers: { Host: 'evil.example' } },
      { headers: { Origin: 'https://evil.example' } },
      { headers: { Origin: 'http://localhost:5175' } },
      { headers: { Origin: 'null' } },
      { secret: '' },
      { secret: 'x'.repeat(43) },
      { secret: `${receiver.secret}x` }
    ]) {
      const { code, text } = await ask(receiver, '/job', request);
      assert.equal(code, 403, JSON.stringify(request));
      assert.doesNotMatch(text, /Dana/);
    }
    assert.equal((await ask(receiver, '/job', { method: 'GET' })).code, 405);
    assert.equal((await ask(receiver, '/other')).code, 404);
    assert.equal(receiver.wasTaken(), false);

    const preflight = (origin) => ask(receiver, '/job', { method: 'OPTIONS', secret: '', headers: { Origin: origin } });
    assert.equal((await preflight(ORIGIN)).headers['access-control-allow-origin'], ORIGIN);
    const refused = await preflight('https://evil.example');
    assert.equal(refused.code, 403);
    assert.equal(refused.headers['access-control-allow-origin'], undefined);
  } finally {
    receiver.close();
  }
});

test('receiver: each run has its own secret, and one job and one result only', async () => {
  const receiver = await openReceiver({ job: JOB, origin: ORIGIN });
  const other = await openReceiver({ job: JOB, origin: ORIGIN });
  try {
    assert.notEqual(receiver.secret, other.secret);
    assert.match(receiver.secret, /^[\w-]{43}$/);
    const send = (result) => ask(receiver, '/result', { body: JSON.stringify(result) });

    assert.equal((await send({ status: 'done', output: 'early' })).code, 409);
    assert.equal((await ask(receiver, '/alive')).code, 204);
    assert.deepEqual(JSON.parse((await ask(receiver, '/job')).text), JOB);
    assert.equal(receiver.wasTaken(), true);
    assert.equal((await ask(receiver, '/job')).code, 409);

    assert.equal((await ask(receiver, '/result', { body: 'not json' })).code, 400);
    assert.equal((await send({ status: 'anything' })).code, 400);
    assert.equal((await ask(receiver, '/result', { body: `"${'x'.repeat(5 * 1024 * 1024)}"` })).code, 400);

    assert.equal((await send({ status: 'done', output: 'first' })).code, 204);
    assert.equal((await send({ status: 'done', output: 'second' })).code, 409);
    assert.equal((await ask(receiver, '/alive')).code, 410);
    assert.equal((await receiver.result).output, 'first');
  } finally {
    receiver.close();
    other.close();
  }
  await assert.rejects(ask(receiver, '/alive'));
});

test('arguments: the options are read, and mistakes are refused', () => {
  const parsed = parseArgs([
    'Write a reply.', '--file', 'a.json', '--field', 'items.*.owner=person', '--keep', 'WorkDesk',
    '--keep-masked', 'phone, EMAIL', '--output', 'json', '--no-open', '--timeout', '5'
  ]);
  assert.equal(parsed.request, 'Write a reply.');
  assert.deepEqual([parsed.file, parsed.open, parsed.timeoutMinutes], ['a.json', false, 5]);
  assert.deepEqual(parsed.options, {
    fields: { 'items.*.owner': 'PERSON' }, keep: ['WorkDesk'], keepMasked: ['PHONE', 'EMAIL'], output: 'json'
  });
  for (const argv of [
    [], [' '], ['Write', 'a', 'reply.'], ['x', '--file'], ['x', '--field', 'COMPANY'], ['x', '--field', 'a='],
    ['x', '--timeout', '0'], ['x', '--timeout', 'soon'], ['x', '--yes'], ['x', '--no-review']
  ]) {
    assert.throws(() => parseArgs(argv), UsageError, argv.join(' '));
  }
});

test('input: JSON and text are told apart, and broken text is refused', () => {
  const bytes = (text) => Buffer.from(text, 'utf8');
  assert.deepEqual(parseInput(bytes('﻿{"a":[1]}'), {}), { a: [1] });
  assert.equal(parseInput(bytes('{"a":1}'), { asText: true }), '{"a":1}');
  assert.equal(parseInput(bytes('佐藤さんへ'), {}), '佐藤さんへ');
  assert.equal(parseInput(bytes('42'), {}), '42');
  // Shift_JIS bytes are not valid UTF-8 / Shift_JIS の文字は UTF-8 ではない
  assert.throws(() => parseInput(Buffer.from([0x8d, 0xb2, 0x93, 0xa1]), {}), UsageError);
  assert.throws(() => parseInput(bytes(' \n'), {}), UsageError);
  assert.throws(() => parseInput(Buffer.alloc(1024 * 1024 + 1, 0x61), {}), UsageError);
});

test('input: reading stops once the data is too large, even if it never ends', { timeout: 20000 }, async () => {
  const child = spawn(process.execPath, [fileURLToPath(new URL('./genkan.mjs', import.meta.url)), 'Summarize.', '--no-open']);
  let message = '';
  child.stderr.on('data', (chunk) => (message += chunk));
  // The CLI closes its input, so later writes fail / CLI が入力を閉じるので、その後の書き込みは失敗する
  child.stdin.on('error', () => {});
  child.stdin.write(Buffer.alloc(3 * 1024 * 1024, 0x61));
  const code = await new Promise((resolve) => child.once('close', resolve));
  assert.deepEqual([code, message.trim()], [1, 'The data is larger than 1 MB.']);
});
