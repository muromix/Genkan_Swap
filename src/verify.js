/**
 * Check the AI result against what was sent, and restore values only where it is safe.
 * AI の結果を送った内容と照合し、戻してよい場所でだけ実値に戻します。
 *
 * Limit: if the model swaps two valid IDs in its own explanation, this check cannot detect it.
 * 限界: AI が説明文の中で正しい ID 同士を入れ替えた場合は、見つけられません。
 */
import { ENTITY_TYPES, findPatternSpans, mergeSpans, removeInvisible } from './masking.js';

const PLACEHOLDER = /\[([A-Z]+)_(\d+)\]/g;
const TYPES = ENTITY_TYPES.join('|');
// The type names in Japanese. Only the types that were sent are checked, so a heading such as 【メール1】
// is ordinary text when no email was masked. [図1] and 【第1回】 are always ordinary text.
// 種類の名前を日本語にした言葉。送った種類だけを調べるので、メールを伏せていなければ【メール1】という
// 見出しは普通の文として扱う。[図1] や【第1回】は、いつも普通の文として扱う
const JA_TYPES = {
  PERSON: '人物|個人|人名|氏名|名前',
  COMPANY: '会社|会社名|企業|企業名|組織|法人',
  EMAIL: 'メール|メールアドレス|電子メール',
  PHONE: '電話|電話番号',
  ADDRESS: '住所|所在地',
  BANK: '銀行|口座|銀行口座|口座番号',
  CARD: 'カード|カード番号',
  AMOUNT: '金額',
  DATE: '日付|生年月日',
  ID: '識別子|識別番号'
};

// ID-like text that is not an exact "[TYPE_1]" / 正しい形ではない、ID に似た文字列
const BROKEN_IDS = [
  new RegExp(`(?<![A-Za-z])(?:${TYPES})[_-]?\\d+`, 'i'),
  new RegExp(`(?<![A-Za-z])(?:${TYPES})\\s+\\d+`),
  new RegExp(`\\[\\s*(?:${TYPES})(?![A-Za-z])`, 'i'),
  /[[【][^\]】\s]{1,20}_\s?\d+\s?[\]】]/
];

/** "[人物1]" or "【会社 2】", for the types that were sent. / 送った種類の「[人物1]」「【会社 2】」など */
function hasTranslatedId(text, sentPlaceholders) {
  const sentTypes = new Set([...sentPlaceholders].map((placeholder) => placeholder.slice(1, placeholder.lastIndexOf('_'))));
  const words = [...sentTypes].map((type) => JA_TYPES[type]).filter(Boolean);
  if (words.length === 0) return false;
  return new RegExp(`[[【]\\s*(?:${words.join('|')})\\s*[-:]?\\s*[\\d一二三四五六七八九十]+\\s*[\\]】]`).test(text);
}

// Never show the real value of these types in verification steps: they may belong to the scammer.
// 確認手順では実値に戻さない種類。詐欺師の連絡先や口座の可能性があるため。
export const UNSAFE_IN_STEPS = new Set(['PHONE', 'EMAIL', 'URL', 'BANK', 'CARD']);

/**
 * True when this value must stay masked. The detected type can be wrong, so the value itself is checked too.
 * 実値に戻してはいけないか。検出した種類は間違うことがあるため、値そのものも調べます。
 */
function isBlocked(item, blockedTypes) {
  // Marked by createDraft(), which knows every type found for the value / createDraft() が、見つけた種類をすべて調べて付ける
  if (item.blocked) return true;
  if (blockedTypes.size === 0) return false;
  return (
    blockedTypes.has(item.type) ||
    mergeSpans(findPatternSpans(item.original)).some((span) => blockedTypes.has(span.type))
  );
}

/** True when every ID is exact and was sent. / すべての ID が正しい形で、送ったものか */
export function hasOnlySentIds(text, sentPlaceholders) {
  let allKnown = true;
  const rest = text.replace(PLACEHOLDER, (placeholder) => {
    if (!sentPlaceholders.has(placeholder)) allKnown = false;
    return ' ';
  });
  const folded = removeInvisible(rest.normalize('NFKC'));
  return (
    allKnown && !BROKEN_IDS.some((pattern) => pattern.test(folded)) && !hasTranslatedId(folded, sentPlaceholders)
  );
}

/**
 * Split text into plain and restored parts in one pass. Restored values are never scanned again.
 * 文を、そのままの部分と実値に戻す部分に 1 回で分けます。戻した値の中は、もう置換しません。
 */
export function restoreParts(text, vault, { restore = true, blockedTypes = new Set() } = {}) {
  const byPlaceholder = new Map(vault.map((item) => [item.placeholder, item]));
  const parts = [];
  let position = 0;

  for (const match of text.matchAll(PLACEHOLDER)) {
    if (match.index > position) parts.push({ kind: 'text', text: text.slice(position, match.index) });
    const item = byPlaceholder.get(match[0]);
    if (restore && item && !isBlocked(item, blockedTypes)) {
      parts.push({ kind: 'restored', text: item.original, placeholder: match[0] });
    } else {
      parts.push({ kind: 'placeholder', text: match[0] });
    }
    position = match.index + match[0].length;
  }
  if (position < text.length) parts.push({ kind: 'text', text: text.slice(position) });
  return parts;
}
