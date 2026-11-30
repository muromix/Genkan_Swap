/**
 * Demo of a business system that calls genkan(). Every record uses the same function.
 * genkan() を呼ぶ業務システムのデモです。どのデータでも同じ関数を使います。
 *
 * AI text and record values are always set with textContent, never as HTML.
 * AI の文やデータの値は、HTML としてではなく必ず textContent で表示します。
 */
import { checkOnDeviceCapability, initFirebaseAI } from './ai-pipeline.js';
import { DEMOS, SIMULATED } from './demos.js';
import { checkReply } from './genkan-core.js';
import { genkan } from './genkan.js';
import { getLang, onLangChange, setLang, t } from './i18n.js';
import { OFFICIAL_RESOURCES } from './resources.js';

// Older versions could store real names in the history / 以前の版の履歴には、実名が入ることがある
const OLD_STORAGE_KEYS = ['scamcheck_gate_local_history_v1', 'genkan_swap_history_v2'];

const byId = (id) => document.getElementById(id);

const state = {
  demo: 'inquiry',
  item: 0,
  running: false,
  step: '',
  progress: '',
  sent: false,
  result: null,
  simulated: false,
  appCheck: 'badgeAppCheck',
  nanoStatus: 'unavailable'
};

const demo = () => DEMOS[state.demo];
const record = () => demo().items[state.item];

function button(text, className, onClick) {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = className;
  el.textContent = text;
  el.disabled = state.running;
  el.addEventListener('click', onClick);
  return el;
}

function choose(name, item) {
  if (state.running) return;
  Object.assign(state, { demo: name, item, step: '', progress: '', sent: false, result: null, simulated: false });
  byId('request-input').value = record().request;
  render();
}

function renderCode() {
  const { variable, options } = demo();
  const request = JSON.stringify(byId('request-input').value.trim());
  const extra = options ? `, ${JSON.stringify(options)}` : '';
  byId('code-line').textContent = `const result = await genkan(${variable}, ${request}${extra});`;
}

function renderStatus() {
  byId('status-line').textContent = state.step ? t(state.step) + state.progress : '';
  byId('sent-pill').textContent = t(state.sent ? 'sent' : 'notSent');
  byId('sent-pill').className = `pill ${state.sent ? 'pill-cloud' : 'pill-local'}`;
}

function renderResult() {
  const { result, simulated } = state;
  byId('result-section').classList.toggle('hidden', !result);
  const show = (id, text) => {
    byId(id).textContent = text ?? '';
  };
  if (!result) {
    // Remove restored values from the page / 戻した実値をページから消す
    for (const id of ['masked-output', 'restored-output', 'sent-prompt']) show(id, '');
    return;
  }

  show('result-status', t(`status_${result.status}`));
  byId('result-status').className = `pill ${result.status === 'done' ? 'pill-local' : 'pill-warn'}`;
  show('result-message', t(simulated ? 'message_simulated' : `message_${result.status}`));
  byId('simulated-label').classList.toggle('hidden', !simulated);

  byId('masked-column').classList.toggle('hidden', result.maskedOutput === undefined);
  byId('restored-column').classList.toggle('hidden', result.output === undefined);
  show('masked-output', result.maskedOutput);
  show('restored-output', result.output);

  const notes = [];
  if (result.attempts) notes.push(`${t('note_attempts')} ${result.attempts}`);
  if (result.output !== undefined && demo().options?.keepMasked) notes.push(t('note_keepMasked'));
  show('result-note', notes.join(' / '));
  byId('sent-details').classList.toggle('hidden', !result.prompt);
  show('sent-prompt', result.prompt);

  byId('resources-box').classList.toggle('hidden', !demo().showResources || !result.sent);
  byId('resources-list').replaceChildren(
    ...OFFICIAL_RESOURCES[getLang()].map((item) => {
      const link = document.createElement('a');
      link.className = 'resource-card';
      link.href = item.url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      const name = document.createElement('div');
      name.className = 'resource-name';
      name.textContent = `${item.name} ↗`;
      const description = document.createElement('div');
      description.className = 'resource-desc';
      description.textContent = item.description;
      link.append(name, description);
      return link;
    })
  );
}

function render() {
  document.documentElement.lang = getLang();
  for (const el of document.querySelectorAll('[data-t]')) el.textContent = t(el.dataset.t);
  for (const el of document.querySelectorAll('[data-t-label]')) el.setAttribute('aria-label', t(el.dataset.tLabel));
  for (const name of ['en', 'ja']) byId(`lang-${name}`).classList.toggle('active', getLang() === name);

  const nanoKey =
    state.nanoStatus === 'available'
      ? 'badgeNanoReady'
      : ['downloadable', 'downloading'].includes(state.nanoStatus)
        ? 'badgeNanoDownload'
        : 'badgeNanoUnavailable';
  byId('pill-nano').textContent = t(nanoKey);
  byId('pill-nano').className = `pill ${nanoKey === 'badgeNanoReady' ? 'pill-local' : 'pill-warn'}`;
  byId('pill-appcheck').textContent = t(state.appCheck);
  byId('pill-appcheck').className = `pill ${state.appCheck === 'badgeAppCheck' ? 'pill-cloud' : 'pill-warn'}`;

  byId('demo-tabs').replaceChildren(
    ...Object.keys(DEMOS).map((name) => {
      const tab = button(t(`demo_${name}`), `chip-btn${name === state.demo ? ' active' : ''}`, () => choose(name, 0));
      tab.dataset.demo = name;
      tab.setAttribute('aria-pressed', String(name === state.demo));
      return tab;
    })
  );
  const items = demo().items;
  byId('record-items').replaceChildren(
    ...(items.length < 2 ? [] : items).map((_, index) => {
      const chip = button(
        `${t('item')} ${index + 1}`,
        `chip-btn${index === state.item ? ' active' : ''}`,
        () => choose(state.demo, index)
      );
      chip.dataset.item = index;
      chip.setAttribute('aria-pressed', String(index === state.item));
      return chip;
    })
  );

  const { data } = record();
  byId('record-desc').textContent = t(`desc_${state.demo}`);
  byId('record-view').textContent = typeof data === 'string' ? data : JSON.stringify(data, null, 2);
  byId('request-input').readOnly = state.running;
  byId('run-btn').textContent = t('runBtn');
  byId('run-btn').disabled = state.running || !byId('request-input').value.trim();
  byId('simulate-btn').textContent = t('simulateBtn');
  byId('simulate-btn').classList.toggle('hidden', !demo().canSimulate);
  byId('simulate-btn').disabled = state.running;
  renderCode();
  renderStatus();
  renderResult();
}

async function refreshNano() {
  state.nanoStatus = (await checkOnDeviceCapability()).status;
}

async function run() {
  const request = byId('request-input').value.trim();
  if (state.running || !request) return;
  Object.assign(state, { running: true, result: null, simulated: false, sent: false, step: '', progress: '' });
  render();

  try {
    state.result = await genkan(record().data, request, {
      ...demo().options,
      onStatus: (step) => {
        Object.assign(state, { step: `step_${step}`, progress: '' });
        if (step === 'sending') state.sent = true;
        renderStatus();
      },
      onDownloadProgress: (loaded) => {
        Object.assign(state, { step: 'step_downloading', progress: ` ${Math.round(loaded * 100)}%` });
        renderStatus();
      }
    });
    state.sent = state.result.sent;
    state.step = '';
  } catch {
    // The error text may contain a value, so it is not shown / エラーに値が入ることがあるため、文は表示しない
    state.step = 'message_failed';
  } finally {
    state.running = false;
    state.progress = '';
  }
  // The model may have been downloaded during this run / この間にモデルがダウンロードされた可能性がある
  await refreshNano();
  render();
  byId('result-section').scrollIntoView({ block: 'nearest' });
}

/** Shows the real reply check with a prepared broken reply. Nothing is sent. / 用意した崩れた返事で、本物の照合を見せる（送信なし） */
function simulate() {
  if (state.running) return;
  const { ok } = checkReply(SIMULATED.reply, { vault: SIMULATED.vault, output: 'text' });
  if (ok) return;
  Object.assign(state, {
    step: '',
    sent: false,
    simulated: true,
    result: { status: 'needs_review', maskedOutput: SIMULATED.reply, sent: false, review: [] }
  });
  render();
}

async function bootstrap() {
  try {
    for (const key of OLD_STORAGE_KEYS) localStorage.removeItem(key);
  } catch {
    // Storage may be blocked / 保存領域が使えない場合がある
  }
  try {
    state.appCheck = initFirebaseAI().appCheckActive ? 'badgeAppCheck' : 'badgeAppCheckOff';
  } catch {
    state.appCheck = 'badgeConfigMissing';
  }
  await refreshNano();
  choose('inquiry', 0);
  document.documentElement.dataset.ready = 'true';
}

byId('lang-en').addEventListener('click', () => setLang('en'));
byId('lang-ja').addEventListener('click', () => setLang('ja'));
onLangChange(render);
byId('request-input').addEventListener('input', () => {
  byId('run-btn').disabled = state.running || !byId('request-input').value.trim();
  renderCode();
});
byId('run-btn').addEventListener('click', run);
byId('simulate-btn').addEventListener('click', simulate);

bootstrap();
