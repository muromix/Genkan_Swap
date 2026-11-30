/**
 * The fixed order of genkan(): detect → review → send → check → restore.
 * genkan() の決まった順番：探す → 確認する → 送る → 照合する → 実値に戻す
 *
 * Internal: apps must call genkan() in genkan.js, which always uses the built-in review screen.
 * The steps are passed in here only so that this order can be tested without a browser or network.
 * 内部用です。アプリからは genkan.js の genkan() を呼びます（確認画面を必ず通ります）。
 * 各処理を引数で受け取るのは、ブラウザや通信を使わずに順番をテストするためです。
 */
import { createDraft, createPayload, hasPersonalKey } from './payload.js';
import { hasOnlySentIds, restoreParts } from './verify.js';

// One send, plus up to two retries of the same reviewed prompt
// 最初の送信に加えて、確認済みの同じ文字列を最大 2 回送り直す
const MAX_ATTEMPTS = 3;

/**
 * Check the reply: every ID must be exact and must have been sent, and JSON must be readable.
 * This cannot find a guessed real value without an ID, or two valid IDs that were swapped.
 * 返事を照合します。ID はすべて正しい形で送ったもの、JSON は読める形であることを確かめます。
 * ID を使わずに推測した実名と、正しい ID 同士の入れ替わりは見つけられません。
 */
export function checkReply(reply, { vault, output }) {
  if (typeof reply !== 'string' || !reply.trim()) return { ok: false };
  if (!hasOnlySentIds(reply, new Set(vault.map((item) => item.placeholder)))) return { ok: false };
  if (output !== 'json') return { ok: true, value: reply };
  try {
    const value = JSON.parse(reply.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, '$1'));
    // IDs written with escapes ([...) are visible only after parsing / エスケープされた ID は、読み込んだ後に分かる
    return hasOnlySentIds(JSON.stringify(value), new Set(vault.map((item) => item.placeholder)))
      ? { ok: true, value }
      : { ok: false };
  } catch {
    return { ok: false };
  }
}

/** Restore values once, also inside JSON. Restored text is never scanned again. / 実値に 1 回だけ戻す（JSON の中も） */
export function restoreValue(value, vault, keepMasked) {
  const blockedTypes = new Set(keepMasked);
  const restore = (text) =>
    restoreParts(text, vault, { blockedTypes })
      .map((part) => part.text)
      .join('');
  const walk = (item) => {
    if (typeof item === 'string') return restore(item);
    if (Array.isArray(item)) return item.map(walk);
    if (item !== null && typeof item === 'object') {
      return Object.fromEntries(Object.entries(item).map(([key, child]) => [restore(key), walk(child)]));
    }
    return item;
  };
  return walk(value);
}

/**
 * `review(draft)` must resolve to true only after the person presses Send.
 * `sent` in the result is true from the moment a send starts, because a failed request may still
 * have left the device.
 * review(draft) は、人が送信ボタンを押したときだけ true を返します。
 * 失敗した通信でも端末の外に出た可能性があるため、送信を始めた時点で sent を true にします。
 */
export async function runGenkan(data, request, options, { detect, review, send, onStatus = () => {} }) {
  const payload = createPayload(data, request);
  // Check the options before any work / 処理を始める前に、設定を確かめる
  createDraft(payload, { spans: [], unresolved: [], detectionOk: false }, options);

  onStatus('detecting');
  const draft = createDraft(payload, await detect(payload.text), options);
  if (hasPersonalKey(draft)) {
    return { status: 'blocked', reason: 'personal_field_name', sent: false, review: [] };
  }

  onStatus('reviewing');
  const approved = (await review(draft)) === true;
  if (!approved) return { status: 'cancelled', sent: false, review: [] };
  // Masking by hand can reveal a field name that holds the same value
  // 手作業で伏せた値が、項目名にも入っていることがある
  if (hasPersonalKey(draft)) {
    return { status: 'blocked', reason: 'personal_field_name', sent: false, review: [] };
  }

  // Freeze what the person approved. Only this string is sent, even on a retry.
  // 承認された内容を固定する。やり直しでも、この文字列だけを送る
  const { prompt, output, keepMasked } = draft;
  const vault = draft.vault.map((item) => ({ ...item }));

  let reply = '';
  let attempts = 0;
  while (attempts < MAX_ATTEMPTS) {
    attempts += 1;
    onStatus(attempts === 1 ? 'sending' : 'retrying');
    try {
      reply = await send(prompt, { output });
    } catch {
      // The error may contain a reply, so its text is not returned / エラーに返事が入ることがあるため、文は返さない
      return { status: 'error', reason: 'cloud_request_failed', sent: true, attempts, prompt, review: [] };
    }
    const checked = checkReply(reply, { vault, output });
    if (checked.ok) {
      return {
        status: 'done',
        output: restoreValue(checked.value, vault, keepMasked),
        maskedOutput: checked.value,
        sent: true,
        attempts,
        prompt,
        review: []
      };
    }
  }
  return {
    status: 'needs_review',
    maskedOutput: reply,
    sent: true,
    attempts,
    prompt,
    review: ['The reply has a changed or unknown ID, or its format is wrong. Nothing was restored.']
  };
}
