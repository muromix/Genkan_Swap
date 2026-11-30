/**
 * genkan(data, request, options): one entrance between a business system and a cloud AI.
 *
 *   const result = await genkan(ticket, 'Write a reply to the customer.');
 *   if (result.status === 'done') show(result.output);
 *
 * The same function is used for every task. It finds and masks personal data on this device, shows
 * the exact prompt to a person, sends only what that person approved, checks the reply, and restores
 * the values on this device. There is no option to skip the review.
 *
 * Automatic detection can miss values, so the review matters. See README.md for the limits.
 *
 * genkan(data, request, options)：業務システムとクラウド AI の間に置く、1 つの入口です。
 * どの仕事でも同じ関数を使います。端末内で個人情報を探して伏せ、送る文の全文を人に見せ、承認された
 * 内容だけを送り、返事を照合してから、端末内で実値に戻します。確認を省く設定はありません。
 * 自動検出には漏れがあり得るため、確認が大切です。限界は README.md に書いています。
 *
 * data:    text, or JSON data (an object or array) / 文章、または JSON のデータ
 * request: what you want / 頼みたいこと
 * options:
 *   fields     { 'customer.company': 'COMPANY', 'items.*.owner': 'PERSON' }  always mask / 必ず伏せる
 *   keep       ['WorkDesk']          words to leave visible / 残す言葉
 *   keepMasked ['PHONE', 'EMAIL']    types that are never restored / 実値に戻さない種類
 *   output     'text' or 'json'      shape of the reply / 結果の形
 *   onStatus   (step) => {}          'detecting', 'reviewing', 'sending', or 'retrying'
 *   onDownloadProgress (0 to 1) => {}  first download of the on-device model / 端末内モデルの初回の取得
 *
 * Returns { status, output?, maskedOutput?, sent, attempts?, prompt?, reason?, review }
 *   status: 'done', 'needs_review' (nothing restored), 'cancelled', 'blocked', or 'error'
 */
import { runAirlockMasking } from './ai-pipeline.js';
import { sendReviewedPrompt } from './cloud.js';
import { runGenkan } from './genkan-core.js';
import { openReview } from './review.js';

// One review at a time, so two requests cannot be mixed up on screen
// 2 つの依頼が画面で混ざらないように、確認は 1 件ずつ行う
let running = false;

export async function genkan(data, request, options = {}) {
  if (running) throw new Error('Another genkan() request is still running.');
  running = true;
  try {
    const { onStatus, onDownloadProgress, ...settings } = options ?? {};
    return await runGenkan(data, request, settings, {
      detect: (text) => runAirlockMasking(text, { onDownloadProgress }),
      review: openReview,
      send: sendReviewedPrompt,
      onStatus
    });
  } finally {
    running = false;
  }
}
