/**
 * Takes one job from the CLI's receiver, runs the same genkan() (with the same review screen),
 * and returns the result to the CLI. The result is not shown or stored on this page.
 * CLI の受付から仕事を 1 件受け取り、同じ genkan()（同じ確認画面）で処理して、結果を CLI に返します。
 * 結果は、このページに表示も保存もしません。
 */
import { checkOnDeviceCapability } from '../src/ai-pipeline.js';
import { genkan } from '../src/genkan.js';
import { getLang, onLangChange, setLang, t } from '../src/i18n.js';

const TEXT = {
  en: {
    start: 'Download the on-device model and start',
    ready: 'The on-device model must be downloaded first. Press the button to start.',
    invalid: 'This address cannot be used. Run the command again to get a new one.',
    gone: 'The command has stopped. If you did not press Send, nothing was sent. You can close this tab.',
    finished: 'The result was returned to the command. You can close this tab.',
    stopped: 'The request ended without a result. See the message in the command window. You can close this tab.'
  },
  ja: {
    start: '端末内モデルをダウンロードして始める',
    ready: '先に端末内モデルのダウンロードが必要です。ボタンを押すと始まります。',
    invalid: 'このアドレスは使えません。コマンドをもう一度実行してください。',
    gone: 'コマンドは終了しています。送信ボタンを押していなければ、何も送っていません。このタブは閉じてかまいません。',
    finished: '結果をコマンドに返しました。このタブは閉じてかまいません。',
    stopped: '結果が出ないまま終わりました。コマンドの画面に出た案内を確認してください。このタブは閉じてかまいません。'
  }
};

const status = document.getElementById('cli-status');
const startButton = document.getElementById('cli-start');
let message = () => t('step_detecting');
const render = () => {
  document.documentElement.lang = getLang();
  for (const name of ['en', 'ja']) document.getElementById(`lang-${name}`).classList.toggle('active', getLang() === name);
  status.textContent = message();
  startButton.textContent = TEXT[getLang()].start;
};
const show = (next) => {
  message = next;
  render();
};
const showText = (key) => show(() => TEXT[getLang()][key]);

// Read the address once, then remove it from the address bar and the tab's history
// アドレスの中身は一度だけ読み、アドレス欄とタブの履歴から消す
const params = new URLSearchParams(location.hash.slice(1));
history.replaceState(null, '', location.pathname);
const port = Number(params.get('port'));
const secret = params.get('secret') ?? '';

let gone = false;
let watch;
async function call(name, body) {
  return fetch(`http://127.0.0.1:${port}/${name}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body ?? {}),
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer'
  });
}

/** When the CLI has stopped, close the review so that nothing can be sent. / CLI が終わっていれば確認画面を閉じ、送れないようにする */
async function checkAlive() {
  if (gone) return;
  try {
    gone = !(await call('alive')).ok;
  } catch {
    gone = true;
  }
  if (!gone) return;
  clearInterval(watch);
  document.querySelector('dialog.review-dialog')?.close();
  // Still waiting for the download button / ダウンロードのボタンを待っている間に止まったとき
  if (!startButton.classList.contains('hidden')) {
    startButton.classList.add('hidden');
    showText('gone');
  }
}

async function run(job) {
  if (gone) return showText('gone');
  startButton.classList.add('hidden');
  let result;
  try {
    result = await genkan(job.data, job.request, {
      ...job.options,
      onStatus: (step) => {
        // Throwing here stops genkan() before it sends or retries / ここで止めると、genkan() は送信もやり直しもしない
        if (gone && ['sending', 'retrying'].includes(step)) throw new Error('The command has stopped.');
        show(() => t(`step_${step}`));
      },
      onDownloadProgress: (loaded) => show(() => `${t('step_downloading')} ${Math.round(loaded * 100)}%`)
    });
  } catch {
    // The error text may contain a value, so it is not returned / エラーに値が入ることがあるため、文は返さない
    result = { status: 'failed' };
  } finally {
    clearInterval(watch);
  }

  if (gone) return showText('gone');
  try {
    const { status: name, output, maskedOutput, sent } = result;
    if (!(await call('result', { status: name, output, maskedOutput, sent })).ok) return showText('gone');
    return showText(name === 'done' ? 'finished' : 'stopped');
  } catch {
    return showText('gone');
  }
}

async function bootstrap() {
  if (!Number.isInteger(port) || port < 1 || port > 65535 || !/^[\w-]{43}$/.test(secret)) return showText('invalid');
  let job;
  try {
    const response = await call('job');
    if (!response.ok) return showText('invalid');
    job = await response.json();
  } catch {
    return showText('invalid');
  }
  watch = setInterval(checkAlive, 1000);

  // Chrome starts a model download only after a person clicks / ダウンロードは、人が押した後だけ始められる
  const { status: nano } = await checkOnDeviceCapability();
  if (gone) return showText('gone');
  if (!['downloadable', 'downloading'].includes(nano)) return run(job);
  startButton.classList.remove('hidden');
  startButton.addEventListener('click', () => run(job), { once: true });
  return showText('ready');
}

document.getElementById('lang-en').addEventListener('click', () => setLang('en'));
document.getElementById('lang-ja').addEventListener('click', () => setLang('ja'));
onLangChange(render);
render();

// The production build does not include this page. This check is a second guard.
// 本番ビルドにこのページは入らない。念のため、ここでも確かめる
if (import.meta.env.DEV) bootstrap();
else showText('invalid');
