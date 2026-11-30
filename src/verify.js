/**
 * Check the AI result against what was sent, and restore values only where it is safe.
 * AI の結果を送った内容と照合し、戻してよい場所でだけ実値に戻します。
 *
 * Limit: if the model swaps two valid IDs in its own explanation, this check cannot detect it.
 * 限界: AI が説明文の中で正しい ID 同士を入れ替えた場合は、見つけられません。
 */
import { ENTITY_TYPES, findPatternSpans, mergeSpans } from './masking.js';

const PLACEHOLDER = /\[([A-Z]+)_(\d+)\]/g;
const TYPES = ENTITY_TYPES.join('|');

// ID-like text that is not an exact "[TYPE_1]" / 正しい形ではない、ID に似た文字列
const BROKEN_IDS = [
  new RegExp(`(?<![A-Za-z])(?:${TYPES})[_-]?\\d+`, 'i'),
  new RegExp(`(?<![A-Za-z])(?:${TYPES})\\s+\\d+`),
  new RegExp(`\\[\\s*(?:${TYPES})(?![A-Za-z])`, 'i'),
  /[[【][^\]】\s]{1,20}_\s?\d+\s?[\]】]/
];

// Never show the real value of these types in verification steps: they may belong to the scammer.
// 確認手順では実値に戻さない種類。詐欺師の連絡先や口座の可能性があるため。
export const UNSAFE_IN_STEPS = new Set(['PHONE', 'EMAIL', 'URL', 'BANK', 'CARD']);

/**
 * True when this value must stay masked. The detected type can be wrong, so the value itself is checked too.
 * 実値に戻してはいけないか。検出した種類は間違うことがあるため、値そのものも調べます。
 */
function isBlocked(item, blockedTypes) {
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
  const folded = rest.normalize('NFKC');
  return allKnown && !BROKEN_IDS.some((pattern) => pattern.test(folded));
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
