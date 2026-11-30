#!/usr/bin/env node
/**
 * genkan for the command line. Detection, review, and sending all happen in Chrome.
 * Node never calls Firebase AI Logic: without the browser's on-device model, the SDK would send
 * the original text to the cloud, even with ONLY_ON_DEVICE.
 *
 * コマンドで使う genkan です。検出・確認・送信は、すべて Chrome で行います。
 * Node から Firebase AI Logic は呼びません。ブラウザの端末内モデルがないと、SDK は
 * ONLY_ON_DEVICE でも元の文面をクラウドに送ろうとするためです。
 */
import { spawn } from 'node:child_process';
import { createReadStream, existsSync } from 'node:fs';
import path from 'node:path';
import { createDraft, createPayload } from '../src/payload.js';
import { MAX_INPUT_BYTES, parseArgs, parseInput, USAGE, UsageError } from './args.mjs';
import { openReceiver } from './receiver.mjs';

const EXIT = { done: 0, needs_review: 2, cancelled: 3, blocked: 4, error: 5, failed: 5 };
const MESSAGES = {
  needs_review: 'Needs review: the reply did not pass the check, so nothing was restored. The reply still uses IDs:',
  cancelled: 'Cancelled in Chrome. Nothing was sent.',
  blocked: 'Blocked: a field name contains personal data. Nothing was sent.',
  error: 'The cloud request failed. The approved prompt may have left this computer.',
  failed: 'The review page could not finish. Check the options, and check Chrome before you try again.'
};

// Messages go to stderr, so only a finished result reaches stdout
// 案内は stderr に出し、stdout には完成した結果だけを出す
const say = (text) => process.stderr.write(`${text}\n`);

/** The page must be on localhost, because this page works only with the development server. */
function appOrigin() {
  const url = new URL(process.env.GENKAN_APP_URL || 'http://localhost:5174');
  if (url.protocol !== 'http:' || url.hostname !== 'localhost') {
    throw new UsageError('GENKAN_APP_URL must be a http://localhost address.');
  }
  return url.origin;
}

async function checkPage(origin) {
  try {
    const page = await fetch(`${origin}/cli/`, { signal: AbortSignal.timeout(5000), redirect: 'error' });
    if (page.ok && (await page.text()).includes('name="genkan-cli"')) return;
  } catch {
    // Reported below / 下で知らせる
  }
  throw new UsageError(`The review page was not found at ${origin}. Start it first: npm run dev`);
}

function findChrome() {
  const { GENKAN_CHROME, ProgramFiles, LOCALAPPDATA } = process.env;
  const programFilesX86 = process.env['ProgramFiles(x86)'];
  const windows = [ProgramFiles, programFilesX86, LOCALAPPDATA]
    .filter(Boolean)
    .map((folder) => path.join(folder, 'Google', 'Chrome', 'Application', 'chrome.exe'));
  return [
    GENKAN_CHROME,
    ...(process.platform === 'win32' ? windows : []),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome'
  ].find((file) => file && existsSync(file));
}

async function openChrome(url) {
  const chrome = findChrome();
  if (!chrome) throw new UsageError('Chrome was not found. Set GENKAN_CHROME, or use --no-open.');
  // No shell, so nothing in the address can run as a command / シェルを通さず、アドレスの中身がコマンドにならないようにする
  const child = spawn(chrome, [url], { detached: true, stdio: 'ignore', shell: false });
  await new Promise((resolve, reject) => {
    child.once('spawn', resolve);
    child.once('error', () => reject(new UsageError('Chrome could not be started. Use --no-open.')));
  });
  child.unref();
}

/** Stop reading once the data is too large. parseInput() then rejects it. / 大きすぎたら読むのをやめる（parseInput() が断る） */
async function readLimited(stream) {
  const chunks = [];
  let size = 0;
  for await (const chunk of stream) {
    chunks.push(chunk);
    size += chunk.length;
    if (size > MAX_INPUT_BYTES) break;
  }
  return Buffer.concat(chunks);
}

async function readStdin() {
  if (process.stdin.isTTY) throw new UsageError('No data. Use a pipe or --file. Run with --help for examples.');
  return readLimited(process.stdin);
}

async function readInputFile(file) {
  try {
    return await readLimited(createReadStream(file));
  } catch {
    throw new UsageError('The file could not be read.');
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    process.stdout.write(USAGE);
    return 0;
  }
  const origin = appOrigin();
  const data = parseInput(await (args.file ? readInputFile(args.file) : readStdin()), args);
  try {
    // Same checks as genkan(), before Chrome opens. These messages never contain input text.
    // genkan() と同じ確認を、Chrome を開く前に行う。この案内に入力の文は入らない
    createDraft(createPayload(data, args.request), { spans: [], unresolved: [], detectionOk: false }, args.options);
  } catch (error) {
    throw error instanceof TypeError ? new UsageError(error.message) : error;
  }
  await checkPage(origin);

  const receiver = await openReceiver({ job: { data, request: args.request, options: args.options }, origin });
  let timer;
  try {
    // The part after # is not sent to any server / # の後ろは、どのサーバーにも送られない
    const url = `${origin}/cli/#${new URLSearchParams({ port: String(receiver.port), secret: receiver.secret })}`;
    if (args.open) await openChrome(url);
    else say(`Open this address in Chrome (it works once):\n${url}`);
    say('Waiting for your review in Chrome. Nothing is sent until you press Send. Ctrl+C stops waiting.');

    const stopped = new Promise((resolve) => {
      timer = setTimeout(() => resolve({ stopped: 'Timed out.' }), args.timeoutMinutes * 60000);
      for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => resolve({ stopped: 'Stopped.' }));
    });
    const result = await Promise.race([receiver.result, stopped]);

    if (result.stopped) {
      if (!receiver.wasTaken()) {
        say(`${result.stopped} Chrome did not receive the job, so nothing was sent.`);
        return 1;
      }
      say(`${result.stopped} The review in Chrome closes. If you already pressed Send, the approved prompt may have been sent.`);
      return 5;
    }
    if (result.status === 'done') {
      const { output } = result;
      process.stdout.write(`${typeof output === 'string' ? output : JSON.stringify(output, null, 2)}\n`);
      return 0;
    }
    say(MESSAGES[result.status]);
    if (result.status === 'needs_review') say(String(result.maskedOutput ?? ''));
    return EXIT[result.status];
  } finally {
    clearTimeout(timer);
    receiver.close();
  }
}

try {
  process.exitCode = await main();
} catch (error) {
  // Unexpected errors may contain input text, so only known messages are shown
  // 想定外のエラーには入力の文が入ることがあるため、決まった文だけを表示する
  say(error instanceof UsageError ? error.message : 'An unexpected error stopped the command.');
  process.exitCode = 1;
}
