/**
 * Local masking: pattern rules, locating detected values, and one-pass replacement.
 * ローカルの伏せ処理: 形式ルール、検出した値の位置の特定、1 回だけの置換。
 *
 * Pure functions only (no DOM, no network), so they can be tested with Node.
 * 画面や通信を使わない関数だけなので、Node でテストできます。
 */

export const ENTITY_TYPES = [
  'PERSON',
  'COMPANY',
  'EMAIL',
  'PHONE',
  'URL',
  'ADDRESS',
  'BANK',
  'CARD',
  'AMOUNT',
  'DATE',
  'ID'
];

// Generic words that small models sometimes return as "entities"
// 小さいモデルが誤って返すことがある一般的な語
const GENERIC_WORDS = new Set([
  'invoice', 'bank', 'account', 'routing', 'subject', 'from', 'to', 'urgent', 'controller', 'billing',
  '請求書', '銀行', '口座', '金額', '件名', '差出人', '宛先', '経理部',
  // Family words are not names / 家族の呼び方は名前ではない
  'mom', 'dad', 'mother', 'father', 'grandma', 'grandpa', 'お父さん', 'お母さん', '父', '母', '父さん', '母さん',
  'おじいさん', 'おばあさん', 'お兄さん', 'お姉さん', '奥様', '奥さん', 'ご主人', '息子', '娘',
  // Job titles and "no value" answers / 役職と「値なし」の答え
  'ceo', 'cfo', 'coo', 'cto', 'cio', 'ciso', 'vp', 'svp', 'evp', 'hr', 'manager', 'director', 'president',
  'none', 'null', 'n/a', 'unknown',
  // Pronouns and headings / 代名詞と見出し
  'i', 'me', 'my', 'we', 'us', 'our', 'your', 'she', 'her', 'him', 'his', 'it', 'its', 'they', 'them', 'their',
  'attendees', 'participants', 'agenda', 'notes', 'summary', 'decision', 'decisions', 'action', 'deadline',
  'project', 'customer', 'customs', 'driver', 'son', 'daughter', 'wife', 'husband', 'brother', 'sister',
  'name', 'school', 'title', 'role', 'contact', 'message', 'call', 'reply', 'status', 'order', 'product',
  // ID types and common technical words / ID の種類名と、よくある技術用語
  ...ENTITY_TYPES.map((type) => type.toLowerCase()),
  'api', 'key', 'api_key', 'apikey', 'token', 'secret', 'password', 'pdf', 'csv', 'json', 'html', 'sql', 'http', 'https'
]);

/** True when every word is generic ("Project Manager"). / すべての単語が一般的な語か */
function isGeneric(value) {
  const words = value.split(/\s+/u).map(entityKey).filter(Boolean);
  return GENERIC_WORDS.has(entityKey(value)) || (words.length > 0 && words.every((word) => GENERIC_WORDS.has(word)));
}

// A phrase is a job title only when every word is one of these, so company names are not dropped
// すべての単語がこの中にあるときだけ役職とみなし、会社名を除かないようにする
const TITLE_NOUNS = new Set(
  (
    'manager director engineer designer coordinator representative lead leader specialist counsel analyst officer ' +
    'assistant developer consultant administrator supervisor president technician recruiter accountant editor ' +
    'architect intern associate planner operator advisor strategist scientist researcher controller secretary ' +
    'treasurer receptionist trainer buyer clerk agent rep executive partner owner instructor chair chairperson head'
  ).split(' ')
);
const TITLE_WORDS = new Set(
  (
    'team senior junior chief principal staff deputy vice general regional national global interim acting product ' +
    'project program programme sales marketing finance financial operations warehouse logistics customer client support ' +
    'success service services human resources hr it qa quality assurance software hardware backend frontend ' +
    'fullstack data security platform infrastructure network systems system release on-call oncall engineering design ' +
    'legal compliance account accounts payable receivable procurement purchasing facilities office business ' +
    'development technical technology tech research content community media public relations training talent recruitment ' +
    'hiring shift store branch field site tier level event travel web mobile cloud devops database payroll ' +
    'billing delivery shipping order front desk help information risk audit tax strategy planning production ' +
    'manufacturing maintenance safety health education vp svp evp of and the for'
  ).split(' ')
);

/** "Senior Finance Manager" or "VP of Sales", but not a name. / 役職だけの言葉か（名前は含まない） */
function isJobTitle(value) {
  const words = value.toLowerCase().replace(/[(),.&/]/g, ' ').split(/\s+/u).filter(Boolean);
  if (words.length === 0) return false;
  const known = (word) => TITLE_WORDS.has(word) || TITLE_NOUNS.has(word) || /^\d{1,2}$/.test(word);
  if (!words.every(known)) return false;
  return TITLE_NOUNS.has(words.at(-1)) || /^(?:vp|svp|evp|head|director|manager|president|chief)$/.test(words[0]);
}

const JA_AREAS =
  '(?:営業|総務|人事|経理|財務|法務|技術|開発|企画|広報|製造|生産|管理|事業|物流|倉庫|購買|調達|品質|品質管理|情報|情報システム|システム|' +
  'カスタマーサポート|カスタマー|サポート|お客様|プロジェクト|マーケティング|セールス|設計|研究|業務|配送|受付|第[一二三四五\\d]+)';
const JA_PLACE_OR_ROLE = new RegExp(
  `^(?:${JA_AREAS}{0,3}(?:本部|部門|部|課|室|係|チーム|グループ|担当者?|責任者|マネージャー|リーダー|ディレクター|エンジニア|` +
    `デザイナー|アーキテクト|アナリスト|部長|課長|係長|室長|主任|センター)(?:様|さん)?|(?:(?:本社|支社|本店|支店|[東西南北]棟|[A-Z]棟|\\d+階)の?)?(?:第\\s?\\d+|大|小)?(?:会議室|応接室)[A-Z\\d]*)$`,
  'u'
);

const NUMERIC_DATE =
  /^(?:(?:19|20)\d{2}[-/.年]\s?\d{1,2}[-/.月]\s?\d{1,2}日?|\d{1,2}月\s?\d{1,2}日)(?:\s?\([月火水木金土日]\))?(?:[T ]?\d{1,2}(?::\d{2}){1,2}(?:Z|[+-]\d{2}:?\d{2})?)?$|^\d{1,2}時(?:\d{1,2}分|半)?$/u;

/** True when the value is only a date or a time. Birth dates are found by the rules instead. */
/** 日付や時刻だけの値か（生年月日は、別の規則で見つける） */
const isDateOrTime = (value) => {
  const trimmed = foldWidth(value.trim());
  return DATE_ONLY.test(trimmed) || TIME_ONLY.test(trimmed) || NUMERIC_DATE.test(trimmed);
};

/** True for a phrase or sentence, such as "Turn off the router". Names rarely contain these words. */
/** 「Turn off the router」のような、文の一部か（名前にはほとんど入らない言葉で判断する） */
function isPhrase(value) {
  const words = value.split(/\s+/u);
  const ordinary = words.filter((word) => /^[a-z][a-z'’]*[,.;:!?]?$/.test(word));
  return (
    ordinary.length >= 2 &&
    words.some((word) => /^(?:your|how|is|are|was|were|this|that|off|please|has|have|takes|when|if|will)$/i.test(word))
  );
}

/** True for job titles, departments, and meeting rooms. / 役職・部署・会議室か */
const isRoleOrPlace = (value) => isJobTitle(value) || JA_PLACE_OR_ROLE.test(foldWidth(value.trim()));

// Names that are also ordinary words / 普通の単語でもある名前
const WORD_NAMES = new Set(
  (
    'will may mark rose hope joy art bill rob sue pat jack gene dean wade drew rich guy ray sky dale reed lane ford ' +
    'rock cash page chip max lily iris ivy ruby dawn june eve jean grey west hill wood lake moon star king duke earl ' +
    'lord bush rice bean cook ball bell bird bond day fox wolf lamb hood hunt lock long love mill park pool read ' +
    'rush self snow song sun wall ward wise gap zoom meta sage box line work best bright case close cross early ' +
    'french gates golden good knight little major miles noble north small south swift weaver bishop shepherd ' +
    'grace faith frank grant chase hunter summer autumn april august angel amber crystal olive pearl daisy robin ' +
    'violet mason baker cooper miller taylor carter porter parker archer fisher potter turner walker young brown ' +
    'green white black short sharp stone woods rivers brooks banks fields price power justice constant ' +
    'apple target shell orange square stripe slack discover oracle amazon indeed progressive general national'
  ).split(' ')
);

// First words that do not identify a company by themselves / それだけでは会社を特定できない最初の言葉
const COMMON_COMPANY_LEADS = new Set(
  (
    'the first second third one new old north south east west northern southern eastern western central upper lower ' +
    'national international global world worldwide united general standard federal royal city state county town ' +
    'american european asian british english french german italian spanish japanese chinese canadian australian indian ' +
    'public private community family home house office group team project product customer client service services ' +
    'support sales finance financial accounting legal human marketing operations security digital data smart super ' +
    'best good great green blue white black gold golden silver star bank credit trust insurance university college ' +
    'school hospital department ministry association institute foundation company store shop market online mobile ' +
    'monday tuesday wednesday thursday friday saturday sunday january february march april june july august ' +
    'september october november december dear hello please thank thanks from this that with your our'
  ).split(' ')
);

const MONTHS = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
const WEEKDAYS = '(?:mon|tues|wednes|thurs|fri|satur|sun)day';
const DATE_ONLY = new RegExp(
  String.raw`^(?:${WEEKDAYS},? *)?(?:(?:${MONTHS})\.? \d{1,2}(?:st|nd|rd|th)?|\d{1,2}(?:st|nd|rd|th)? (?:${MONTHS})\.?)(?:,? (?:19|20)\d{2})?$|^${WEEKDAYS}$`,
  'i'
);
const TIME_ONLY = /^(?:[01]?\d|2[0-4])(?::[0-5]\d)?\s?[ap]\.?m\.?$|^(?:[01]?\d|2[0-4]):[0-5]\d$/i;

// Zero-width characters, soft hyphens, text direction marks, variation selectors, and control codes
// ゼロ幅文字、ソフトハイフン、文字の向きの指定、異体字セレクタ、制御文字
const INVISIBLE = /[\p{Default_Ignorable_Code_Point}\p{Cf}]|(?!\s)\p{Cc}/gu;

/** Remove characters that cannot be seen, so they cannot hide a value from a search. / 見えない文字を除きます */
export const removeInvisible = (text) => text.replace(INVISIBLE, '');

/**
 * The text without invisible characters, and a way to turn its ranges into ranges of the original text.
 * Invisible characters inside a range, or right after it, are part of the original range.
 * 見えない文字を除いた文章と、その範囲を元の文章の範囲に直す関数を返します。
 * 範囲の中とすぐ後ろにある見えない文字は、元の範囲に含めます。
 */
function skipInvisible(text) {
  const clean = removeInvisible(text);
  if (clean.length === text.length) return { clean, toOriginal: (span) => span };

  const offsets = [];
  let at = 0;
  for (const match of text.matchAll(INVISIBLE)) {
    for (; at < match.index; at += 1) offsets.push(at);
    at += match[0].length;
  }
  for (; at <= text.length; at += 1) offsets.push(at);

  const toOriginal = (span) => ({
    ...span,
    start: offsets[span.start],
    end: offsets[span.end],
    ...(span.parts && { parts: span.parts.map(toOriginal) })
  });
  return { clean, toOriginal };
}

const DASHES = /[‐-―−﹘﹣]/;
const LATIN_OR_DIGIT = /[\p{Script=Latin}\p{N}]/u;

/**
 * Fold full-width ASCII, spaces, and dashes. The length never changes, so offsets stay valid.
 * 全角英数字・空白・ダッシュを半角にそろえます。長さは変わらないので、位置がずれません。
 */
export function foldWidth(text) {
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const code = text.charCodeAt(i);
    if (code < 0x80) out += ch;
    else if (code >= 0xff01 && code <= 0xff5e) out += String.fromCharCode(code - 0xfee0);
    else if (/\p{Zs}/u.test(ch)) out += ' ';
    else if (code === 0xffe5) out += '¥';
    else if (DASHES.test(ch)) out += '-';
    else out += ch;
  }
  // A long vowel mark between digits is used as a dash (03ー1234ー5678)
  // 数字の間の長音は、ダッシュの代わりに使われる
  return out.replace(/(?<=\d)ー(?=\d)/g, '-');
}

/**
 * Normalize text (NFKC, no whitespace, lower case) and keep a map back to the original offsets.
 * 文字の幅・空白・大文字小文字の違いをそろえ、元の位置への対応も持ちます。
 */
function normalizeWithMap(text) {
  let value = '';
  const starts = [];
  const ends = [];
  // Keep combining marks (including half-width dakuten) with the character before them
  // 濁点などの結合文字は、前の文字とまとめて扱う
  for (const match of text.matchAll(/[\s\S][\p{M}\uFF9E\uFF9F]*/gu)) {
    const start = match.index;
    const end = start + match[0].length;
    const normalized = removeInvisible(foldWidth(match[0].normalize('NFKC'))).replace(/\s/gu, '').toLowerCase();
    for (let i = 0; i < normalized.length; i += 1) {
      starts.push(start);
      ends.push(end);
    }
    value += normalized;
  }
  return { value, starts, ends };
}

function entityKey(text) {
  return normalizeWithMap(text).value;
}

/** Letters and digits only. / 文字と数字だけ */
const squash = (value) => entityKey(value).replace(/[^\p{L}\p{N}]/gu, '');

/**
 * Returns a function that is true when a text contains any of the values.
 * Numbers also match without spaces and marks (449-123 and 449123).
 * どれかの値が文章の中にあるかを調べる関数を返します。
 * 数字を含む値は、空白や記号の違いも無視します（449-123 と 449123）。
 */
export function createValueFinder(values) {
  const items = values.map((value) => {
    const plain = squash(value);
    return { value, key: entityKey(value), code: plain.length >= 4 && /\p{N}/u.test(plain) ? plain : '' };
  });
  return (text) => {
    const key = entityKey(text);
    const plain = squash(text);
    return items.some(
      (item) =>
        (item.code && plain.includes(item.code)) || (key.includes(item.key) && locateAll(text, item.value).length > 0)
    );
  };
}

/** True when the range cuts a Latin word or a number in two. / 英単語や数字の途中で切れる範囲か */
function cutsWord(text, start, end) {
  const cutAt = (index) =>
    index > 0 && index < text.length && LATIN_OR_DIGIT.test(text[index - 1]) && LATIN_OR_DIGIT.test(text[index]);
  return cutAt(start) || cutAt(end);
}

/**
 * Find every occurrence of a value, ignoring width, whitespace, case, and invisible characters.
 * 文字の幅・空白・大文字小文字・見えない文字の違いを無視して、値が出てくる場所をすべて探します。
 */
export function locateAll(text, original, normalizedText) {
  if (!normalizedText) {
    const { clean, toOriginal } = skipInvisible(text);
    return locateAll(clean, original, normalizeWithMap(clean)).map(toOriginal);
  }
  const needle = entityKey(original);
  if (!needle) return [];

  const ranges = [];
  let from = 0;
  for (;;) {
    const at = normalizedText.value.indexOf(needle, from);
    if (at < 0) break;
    from = at + 1;

    const start = normalizedText.starts[at];
    const end = normalizedText.ends[at + needle.length - 1];
    if (cutsWord(text, start, end)) continue;

    // "Will" or "May" as a name should not mask the ordinary words "will" or "may"
    // 名前の Will や May で、普通の単語 will や may を伏せない
    const found = text.slice(start, end);
    const isOrdinaryWord =
      /^[a-z]+$/.test(found) && /[A-Z]/.test(original) && (WORD_NAMES.has(found) || NOT_CANDIDATES.has(found));
    if (isOrdinaryWord && !isSpokenTo(text, start, end)) continue;

    ranges.push({ start, end });
  }
  return ranges;
}

/** "thanks mark," or "mark: done" uses the word as a name. / "thanks mark," や "mark: done" では名前として使っている */
function isSpokenTo(text, start, end) {
  const before = text.slice(Math.max(0, start - 14), start);
  const after = text.slice(end, end + 3);
  if (/(?:^|\n)[ \t]*$/.test(before) && (start < 14 || before.includes('\n')) && /^:/.test(after)) return true;
  const called = /(?:^|[^A-Za-z])(?:thanks|thank you|thx|hi|hey|hello|dear|cc|ask|tell) $|@$/i.test(before);
  return called && (end === text.length || /^[ \t]*[,.!?;:\n]/.test(after));
}

const LEGAL_FORMS =
  /^(?:株式会社|有限会社|合同会社|[(（]?[株有同][)）]|[㈱㈲])\s*|\s*(?:株式会社|有限会社|合同会社|[(（][株有同][)）]|[㈱㈲])$|[\s,]+(?:co|corp|corporation|company|inc|ltd|limited|llc|plc|gmbh)\.?(?:[\s,]+(?:ltd|inc|llc)\.?)?$/giu;

/** Company name without "株式会社", "Co.", and so on. / 「株式会社」や「Co.」などを除いた会社名 */
function companyCore(name) {
  return name.replace(LEGAL_FORMS, '').trim() || name;
}

/**
 * First word of a longer company name ("Example" in "Example Foods"), when it can identify the company.
 * 会社名の最初の言葉（「Example Foods」の「Example」）。それだけで会社が分かるときだけ返します。
 */
function companyLead(core) {
  const tokens = core.split(/\s+/u);
  const lead = tokens[0];
  if (tokens.length < 2 || !/^\p{Lu}[\p{L}\p{N}'’-]{3,}$/u.test(lead)) return '';
  return COMMON_COMPANY_LEADS.has(lead.toLowerCase()) ? '' : lead;
}

/**
 * A small model sometimes returns a whole sentence, a date, or a time as an ID or account number.
 * From a sentence, keep only the parts that look like numbers or codes. A date or time alone is not an ID.
 * 小さいモデルは、文や日付、時刻をそのまま番号として返すことがあります。
 * 文からは番号らしい部分だけを使い、日付や時刻だけなら番号として扱いません。
 */
export function idParts(original) {
  if (isDateOrTime(original)) return [];
  const ordinaryWords = original.split(/\s+/u).filter((word) => /^[a-z][a-z'’]*[,.;:!?]?$/.test(word));
  // Japanese has no spaces, so look for sentence marks and hiragana / 日本語は、句読点とひらがなで文と判断する
  const isJapaneseSentence = /[、。]/.test(original) && /\p{Script=Hiragana}{2}/u.test(original);
  if (ordinaryWords.length < 3 && !isJapaneseSentence) return [original];
  const runs = foldWidth(original).match(/[A-Za-z0-9#/_-]*\d[A-Za-z0-9#/_-]*(?: [A-Z0-9-]*\d[A-Z0-9-]*)*/g) ?? [];
  return runs.filter((run) => run.length >= 4 || (run.length >= 2 && /[A-Z]/.test(run)));
}

const HONORIFICS = /\s*(?:様|さま|さん|氏|殿|先生|御中)$/u;
const JA_TITLES = '部長|課長|係長|社長|会長|専務|常務|店長|所長|主任|先生|教授|弁護士';
const JA_TITLE_END = new RegExp(`\\s*(?:${JA_TITLES})$`, 'u');
const EN_TITLE_START = /^(?:mr|mrs|ms|miss|dr|prof)\.?\s+/i;

/** Remove honorifics and job titles from a name. / 敬称や役職を除いた名前 */
function bareName(name) {
  return name.replace(HONORIFICS, '').replace(JA_TITLE_END, '').replace(EN_TITLE_START, '').trim() || name;
}

// Common terms that are not company names / 会社名ではない、一般的な略語
const COMMON_ACRONYMS = new Set(
  (
    'AI API APP AM PM ATM BCC BCP BGM BTO CAD CC CD CDN CMS CPU CRM CS CSR CSS CSV CTA CV DB DBA DM DNS DPI DVD EC ECC ' +
    'EOL ERP ETA ETC EU EV FAQ FAX FTP FYI GDP GPS GPU GUI HD HDD HDMI HP HR HTML HTTP HTTPS IC ID IOT IP ISO IT JAN JIS JP ' +
    'JPEG JPY JSON JST KPI KYC LAN LED LTE MAC MBA MFA MTG NAS NDA NFC NG NO NPO OA OB OCR OEM OFF OG OJT OK OKR ON OS OSS ' +
    'OTP PC PDCA PDF PIN PJ PL PNG POP POS PR PRD PTA QA QC QR RAM RFP ROI SAAS SDGS SDK SEO SIM SLA SMS SNS SOP SQL SSD ' +
    'SSH SSL SSO STEP SVG TBD TEL TLS TODO TV UAT UI UK UPS URL US USA USB USD UTC UX VAT VIP VPN VR WBS WEB WIFI WIP XML ' +
    'XS XL XXL ZIP NEW OPEN CLOSE DONE HIGH LOW MEMO NOTE PLAN SALE TEST URGENT INFO FREE STOP START MAX MIN TOP END ' +
    'JSTQB NEET LGBTQ RE FW PS AED CT MRI ICU DIY BBQ CM DJ DX GX HRBP UTM BI ETL MVP POC PMO PMP PM PO QMS RPA RACI'
  ).split(' ')
);

const ROLE =
  '(?:customer|client|contact|user|person|employee|guest|recipient|sender|manager|owner|applicant|candidate|staff|' +
  'member|attendee|participant|assignee|requester|reporter|author|driver|student|teacher|buyer|seller|cardholder|' +
  'account_holder|passenger|organizer|host|interviewer|approver|reviewer|agent|patient|tenant|supervisor)';
const PEOPLE_FIELD = new RegExp(
  '^(?:customer|contact|assignee|owner|requester|reporter|recipient|sender|organizer|approver|reviewer|interviewer|' +
    'applicant|candidate|guest|manager|attendee|participant|author|passenger|cardholder|account_holder)s?$'
);
const hasDigit = (value) => /\d/.test(value);
const isShortText = (value) => value.length <= 80 && !/[.!?。！？]\s*\S/.test(value.replace(/\b[A-Z]\w{0,3}\./g, ''));
const isNameText = (value) => isShortText(value) && !hasDigit(value) && value.split(/\s+/).length <= 5;

// What a field name says about its value. The value must also look right for that type.
// 項目名から分かる値の種類。値の形も、その種類らしいときだけ使う。
const FIELD_RULES = [
  ['PERSON', new RegExp(`^(?:(?:${ROLE}|full|first|last|middle|family|given|legal|preferred)_?name|surname|sei|mei|contact_(?:first|last|person)|(?:.+_)?(?:kana|furigana|yomi|yomigana))$`), isNameText],
  ['PERSON', PEOPLE_FIELD, (value) => isNameText(value) && /^[\p{Lu}\p{Script=Han}ァ-ヶぁ-ん]/u.test(value)],
  ['COMPANY', /^(?:company|organi[sz]ation|org|vendor|supplier|employer|bank|merchant|carrier|partner|school|hospital)(?:_name)?$/, isShortText],
  ['ADDRESS', /^(?:(?:shipping|billing|delivery|home|mailing|return|pickup|office|street|postal|work|current)_)?address(?:_?line)?_?\d?$|^street$|^(?:postal|zip|post)_?code$|^zip$/, (value) => value.length <= 150],
  ['PHONE', /^(?:.+_)?(?:phone|tel|telephone|mobile|cell|fax)(?:_(?:number|no))?$/, (value) => (value.match(/\d/g) ?? []).length >= 4],
  ['CARD', /^(?:.+_)?(?:card_(?:number|no|pan)|pan)$/, hasDigit],
  ['BANK', /^(?:.+_)?(?:account_(?:number|no)|bank_account|iban|routing(?:_(?:number|no))?|swift|bic)$/, hasDigit],
  ['DATE', /^(?:date_of_birth|birth_?date|birthday|dob)$/, hasDigit],
  ['ID', new RegExp(`^(?:.+_)?(?:${ROLE}|order|invoice|ticket|contract|transaction|booking|reservation|tracking|reference|case|claim|policy|account|payment|shipment|request|license|passport|registration|po|quote|receipt|confirmation|serial|subscription)_(?:id|no|number|code|ref)$`), hasDigit],
  ['ID', /^(?:.+_)?(?:pin|passcode|password|secret|token|api_key|access_key)$/, (value) => value.length >= 4],
  ['AMOUNT', /^(?:.+_)?(?:amount|price|total|subtotal|fee|cost|salary|budget|balance|deposit|refund|charge|fare|rent|wage)(?:_(?:due|paid|usd|jpy|eur|gbp|yen|total|amount))*$/, (value) => /^\D{0,4}\d[\d,.]*\D{0,8}$/.test(value) && (value.match(/\d/g) ?? []).length >= 2]
];

/** The type for "customer.lastName", or undefined. / "customer.lastName" のような項目名から種類を決めます */
function fieldType(path, value) {
  const parts = path
    .replace(/([a-z\d])([A-Z])/g, '$1_$2')
    .toLowerCase()
    .replace(/[- ]/g, '_')
    .split('.')
    .filter((part) => part && !/^\d+$/.test(part));
  const last = parts.at(-1) ?? '';
  const parent = parts.at(-2) ?? '';
  if (last === 'name') {
    const isPerson = path === 'Name' || new RegExp(`^(?:.+_)?${ROLE}s?$`).test(parent);
    const isCompany = /^(?:company|organi[sz]ation|org|vendor|supplier|employer|bank|merchant)s?$/.test(parent);
    if (isPerson && isNameText(value)) return 'PERSON';
    return isCompany && isShortText(value) ? 'COMPANY' : undefined;
  }
  if (/(?:^|_)address$/.test(parent) && last !== 'country' && value.length <= 150) return 'ADDRESS';
  return FIELD_RULES.find(([, name, accept]) => name.test(last) && accept(value))?.[0];
}

/** Values after a field name: `"lastName": "x"` in JSON, or `customer.name: x` on its own line. / 項目名の後の値 */
function findFieldValues(text) {
  const found = [];
  const add = (path, [start, end]) => {
    const value = text.slice(start, end);
    const isEmpty = !/[\p{L}\p{N}]/u.test(value) || /^(?:true|false|null|none|n\/a)$/i.test(value);
    const type = isEmpty || isGeneric(value) || isRoleOrPlace(value) ? undefined : fieldType(path, value);
    if (type) found.push({ start, end, original: value, type });
  };
  for (const match of text.matchAll(/"([A-Za-z][\w.-]*)"[ \t]*:[ \t]*(?:"([^"\n]+)"|(-?\d[\d.]*))/gd)) {
    add(match[1], match.indices[2] ?? match.indices[3]);
  }
  for (const match of text.matchAll(/^[ \t]*([A-Za-z][\w.-]*(?: (?:name|address|number))?):[ \t]+(\S(?:[^\n]*\S)?)[ \t]*$/gmd)) {
    add(match[1], match.indices[2]);
  }
  return found;
}

/**
 * Find names from common wording: greetings, honorifics, job titles, and legal company forms.
 * This catches short names that a small model often misses. `everywhere` means the same value
 * is also masked in other places; one-character names are masked only where they were found.
 * 挨拶、敬称、役職、会社の種類など、よくある書き方から名前を探します。
 * 小さいモデルが見落としやすい短い名前を補います。1 文字の名前は、見つけた場所だけを伏せます。
 */
export function findContextNames(text) {
  const folded = foldWidth(text);
  const found = [];
  const add = (match, group, type) => {
    const value = match[group];
    const start = match.index + match[0].indexOf(value);
    found.push({ start, end: start + value.length, original: text.slice(start, start + value.length), type });
  };

  // "Hi Maria," / "Dear Ms. Lopez," / a line with only "Maria,"
  const notNames =
    /^(?:All|Team|Sir|Sirs|Madam|Customer|Customers|User|Users|Everyone|Everybody|Friend|Friends|Member|Members|Valued|Colleague|Colleagues|Client|Clients|Both|There|Hiring|Human|Support|Account|Accounts|Finance|Accounting|Payroll|Thanks|Thank|Regards|Sincerely|Cheers|Best|Hello|Hi|Hey|Dear|Greetings|Yours|Respectfully|Cordially|Warmly|Kind|Please|Also|However|Finally|First|Second|Note|Urgent|Important|Yes|No|Ok|Okay|Sorry|Welcome|Attention)$/i;
  const name = "[A-Z][A-Za-z'’-]+(?: [A-Z][A-Za-z'’-]+){0,2}";
  for (const pattern of [
    new RegExp(`^[ \\t]*(?:Hi|Hello|Hey|Dear|HI|HELLO|DEAR|Good (?:morning|afternoon|evening)),? (?:(?:Mr|Mrs|Ms|Miss|Dr|Prof)\\.? )?(${name})(?=[ \\t]*(?:[,:!.-]|$))`, 'gm'),
    /^[ \t]*([A-Z][a-z'’-]+),[ \t]*$/gm
  ]) {
    for (const match of folded.matchAll(pattern)) {
      if (!match[1].split(' ').some((word) => notNames.test(word))) add(match, 1, 'PERSON');
    }
  }

  // 佐々木様 / 田中 一郎 様 / マリアさん。「同様」「仕様」「担当者様」「お客様」などは除く
  const han = '[\\p{Script=Han}々ヶ]';
  const notBeforeHonorific =
    /(?:客|者|先|員|社|課|長|仕|模|異)$|^(?:皆|奥|父|母|兄|姉|子|王|神|仏|多|有|同|嬢|左|貴|各|方|何|殿|爺|婆|人|御|お|孫|娘|嫁|息子|叔父|叔母|伯父|伯母|坊|外|内)$|^[一二三四五六七八九十数何両]+(?:人|名)$/u;
  const honorific = new RegExp(
    `(?<!${han})(${han}{1,6}(?: ${han}{1,4})?|[ァ-ヶー]{2,12})[ ]?(?:様(?![子式々相態])|さん|氏(?!名)|殿(?!堂))`,
    'gu'
  );
  for (const match of folded.matchAll(honorific)) {
    // "経理担当 林様" -> "林" / 役職や部署の後にある名前だけを使う
    const [first, second] = match[1].split(' ');
    if (second && (isRoleOrPlace(first) || new RegExp(`(?:${JA_TITLES})$`, 'u').test(first))) {
      const start = match.index + match[0].indexOf(match[1]) + first.length + 1;
      found.push({ start, end: start + second.length, original: text.slice(start, start + second.length), type: 'PERSON' });
    } else if (!notBeforeHonorific.test(match[1])) add(match, 1, 'PERSON');
  }

  // 佐々木部長。「営業部長」「代表取締役社長」などは除く
  const notBeforeTitle =
    /(?:部|課|室|局|店|所|係|班|代表|取締役|担当|執行|名誉|支店|工場|営業|総務|人事|経理|財務|技術|開発|企画|広報|製造|管理|事業|本部|当社|弊社|御社|貴社|副|元|前|新|次|各|全|現|同|大学|高校|小学校|中学校|顧問|小児科|内科|外科)$/u;
  const titled = new RegExp(`(?<!${han})(${han}{1,4})(?:${JA_TITLES})`, 'gu');
  for (const match of folded.matchAll(titled)) {
    if (!notBeforeTitle.test(match[1]) && !/^[両他当某女男総主本支係課部局店町村市区県国会社]$/u.test(match[1])) add(match, 1, 'PERSON');
  }

  // "森: お疲れ様です" (a one-character speaker) / 「森：」のような 1 文字の発言者
  for (const match of folded.matchAll(new RegExp(`^[ \\t]*(${han})[ \\t]*:(?=[ \\t]*\\S)`, 'gmu'))) {
    if (!/^[注例問答宛計題他名姓年月日時分性別続件金税備追]$/u.test(match[1])) add(match, 1, 'PERSON');
  }

  // "参加者: 関（担当）、田中" and "担当: 石井" / 参加者の一覧と、担当者名などの後の名前
  const jaName = `(?:${han}{1,5}(?: ${han}{1,4})?|[ァ-ヶー]{2,12}(?:[ ・][ァ-ヶー]{2,12})?)`;
  const personList =
    /^[ \t・-]*(?:参加者|出席者|参加メンバー|出席メンバー|参加|出席|司会|議長|書記|担当者?名?|ご担当者?|氏名|お名前|名前|お客様名|宛名|代表者)[ \t]*:[ \t]*([^\n]+)$/gmd;
  for (const match of folded.matchAll(personList)) {
    const [from] = match.indices[1];
    // Remove notes in parentheses without moving the positions / 位置を変えずに、かっこの中を消す
    const line = match[1].replace(/\([^)]*\)/g, (note) => '\n'.repeat(note.length));
    for (const item of line.matchAll(new RegExp(`(?:^|[、,;/])[ \\t]*(${jaName})(?=[ \\t]*(?:様|さん|氏)?[ \\t]*(?:[、,;/\\n]|$))`, 'gdu'))) {
      const [start, end] = item.indices[1];
      const original = text.slice(from + start, from + end);
      const isNotName = /(?:部|課|室|係|員|者|名|全員|各位|同上|未定|なし|一同|本人)$/u.test(original) || isRoleOrPlace(original);
      if (!isNotName) found.push({ start: from + start, end: from + end, original, type: 'PERSON' });
    }
  }

  // Account holders such as カ)アペックス, and banks / 口座名義の会社名と、銀行など
  for (const match of folded.matchAll(/(?:[カユド]\)|\([カユド]\))[ ]?([ァ-ヶー・]{2,20})/gu)) add(match, 1, 'COMPANY');
  for (const match of folded.matchAll(/([ァ-ヶー・]{2,20})[ ]?\([カユド]\)/gu)) add(match, 1, 'COMPANY');
  const bank = new RegExp(`(?<![${'\\p{Script=Han}'}々ァ-ヶーA-Za-z0-9])([${'\\p{Script=Han}'}々ァ-ヶーA-Za-z0-9]{2,12}(?:銀行|信用金庫|信用組合|証券))(?!員|口座|振込|業)`, 'gu');
  for (const match of folded.matchAll(bank)) {
    if (!/^(?:地方|都市|中央|ネット|取引|利用|指定|民間|市中|各|他|当|同)(?:の)?(?:銀行|信用金庫|信用組合|証券)$/u.test(match[1])) add(match, 1, 'COMPANY');
  }

  // Acronyms in Japanese text, such as "NKS回線". Nano often misses these, so only common terms stay visible.
  // 日本語の文の英大文字の略称（「NKS回線」など）。Nano が見落としやすいため、一般的な用語だけを残す。
  if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(folded)) {
    for (const match of folded.matchAll(/(?<![A-Za-z0-9_.@/&-]|[A-Za-z0-9] )([A-Z]{2,6})(?![A-Za-z0-9_.@/&-]| [A-Za-z0-9])/g)) {
      const isLiteralId = text[match.index - 1] === '[' || ENTITY_TYPES.includes(match[1]);
      if (!COMMON_ACRONYMS.has(match[1]) && !isGeneric(match[1]) && !isLiteralId) add(match, 1, 'COMPANY');
    }
  }

  found.push(...findFieldValues(folded).map((item) => ({ ...item, original: text.slice(item.start, item.end) })));

  // 株式会社サンプル / サンプル有限会社 / 中央支店 / Sample Works Ltd.
  const legal = '(?:株式会社|有限会社|合同会社|合資会社|合名会社)';
  const word = '[\\p{Script=Han}々ァ-ヶーA-Za-z0-9&・]';
  for (const pattern of [
    new RegExp(`(${legal} ?${word}{2,20})`, 'gu'),
    new RegExp(`(?<!${word})(${word}{2,20}${legal})(?!${word})`, 'gu'),
    new RegExp(`(?<!${word})((?:${han}|[ァ-ヶー]){1,6}支店)(?!長)`, 'gu'),
    // Skip a capitalized word that only starts the sentence / 文の最初にある普通の単語は含めない
    /(?<![\w-])(?:(?:Contact|Please|Dear|The|From|To|At|For|With|Our|Your|By|And|Hi|Hello|Call|Ask|Visit|Pay|Email) )*((?:[A-Z][\w&'’-]*,? ){1,4}(?:Inc|LLC|Ltd|Limited|Corp|Corporation|Co|PLC|GmbH)\b\.?)/g
  ]) {
    for (const match of folded.matchAll(pattern)) add(match, 1, 'COMPANY');
  }
  return found;
}

/**
 * Find separate uses of parts of a full name, such as a first or family name.
 * フルネームの一部（名字だけ、名前だけ）が使われている場所を探します。
 */
function locateNameParts(text, fullName, normalizedText) {
  const name = bareName(fullName);
  const tokens = name.split(/[\s,.・]+/u).filter(Boolean);
  const isLowerName = tokens.length <= 3 && /^[a-z'’\s.-]+$/.test(name) && !isJobTitle(name);

  if (tokens.length > 1) {
    return tokens.flatMap((token) => {
      if (/^[A-Z][\p{L}'’-]+$/u.test(token)) {
        // locateAll skips ordinary words, so a name like Grace does not mask the word "grace"
        // locateAll が普通の単語を除くため、Grace という名前で普通の単語 grace を伏せない
        return locateAll(text, token, normalizedText);
      }
      // "ines quill" written only in lowercase: also look for "ines" alone, unless it is an ordinary word
      // 小文字だけの "ines quill" では、普通の単語を除き、"ines" だけの場所も探す
      if (isLowerName && /^[a-z][a-z'’-]{2,}$/.test(token)) {
        const ordinary = WORD_NAMES.has(token) || NOT_CANDIDATES.has(token) || GENERIC_WORDS.has(token);
        return ordinary ? [] : locateAll(text, token, normalizedText);
      }
      const isCjk = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}々ー]{2,}$/u.test(token);
      return isCjk ? locateAll(text, token, normalizedText) : [];
    });
  }

  // 空白のない「佐々木一郎」は、前後が漢字でない 2 文字（または「々」を含む 3 文字）の名字だけを探す
  if (!/^[\p{Script=Han}々]{3,6}$/u.test(name)) return [];
  const surname = name.slice(0, name[1] === '々' ? 3 : 2);
  if (surname.length >= name.length) return [];
  const followers = new RegExp(`^\\s*(?:様|氏|殿|先生|${JA_TITLES})`, 'u');
  return locateAll(text, surname, normalizedText).filter(({ start, end }) => {
    const before = text[start - 1] ?? '';
    const after = text.slice(end, end + 5);
    return !/[\p{Script=Han}々]/u.test(before) && (!/^[\p{Script=Han}々]/u.test(after) || followers.test(after));
  });
}

// Contacts written to avoid simple filters: "name [at] example [dot] com", split or spelled-out numbers
// 単純な検査を避ける書き方の連絡先：「name [at] example [dot] com」、分けた数字や単語で書いた数字
const bracketed = (words) => String.raw`\s?[\[({<]\s?(?:${words})\s?[\])}>]\s?`;
const AT_MARK = bracketed('at|@|アット|あっと');
const DOT_MARK = bracketed(String.raw`dot|\.|ドット|どっと`);
const LABEL = '[a-z0-9][a-z0-9_-]*';
const NUMBER_WORD = '(?:zero|oh|one|two|three|four|five|six|seven|eight|nine|double|triple)';

// Only a date that is marked as a birth date is masked / 生年月日と分かる日付だけを伏せる
const BIRTH_LABEL = String.raw`(?:date[ _]?of[ _]?birth|birth[ _]?(?:date|day)|(?<![a-z])d\.?o\.?b\.?(?![a-z])|(?<![a-z])born(?: on)?(?![a-z])|生年月日|誕生日)`;
const ANY_DATE = [
  String.raw`(?:19|20)\d{2} ?[-/.年] ?\d{1,2} ?[-/.月] ?\d{1,2}日?`,
  String.raw`\d{1,2}[-/.]\d{1,2}[-/.](?:(?:19|20)\d{2}|\d{2})`,
  String.raw`\d{1,2}(?:st|nd|rd|th)? (?:of )?(?:${MONTHS})\.?,? (?:19|20)\d{2}`,
  String.raw`(?:${MONTHS})\.? \d{1,2}(?:st|nd|rd|th)?,? (?:19|20)\d{2}`,
  String.raw`(?:明治|大正|昭和|平成|令和) ?(?:\d{1,2}|元)年 ?\d{1,2}月 ?\d{1,2}日`,
  String.raw`[MTSHR] ?\d{1,2}[-/.]\d{1,2}[-/.]\d{1,2}`
].join('|');

// A Japanese address from the prefecture, city, ward, or county to the block number, and a building right
// after it. A place name without a block number stays visible.
// 日本語の住所。都道府県・市・区・郡の名前から番地までと、すぐ後の建物名。番地のない地名は伏せない
const JA_ADDRESS = (() => {
  const han = String.raw`\p{Script=Han}々ヶケ`;
  const any = String.raw`${han}ァ-ヶーぁ-ん`;
  const area = [
    String.raw`(?:東京都|北海道|(?:京都|大阪)府|[${han}]{2,3}県) ?[${any}]{1,8}?[市区町村郡](?: ?[${han}]{1,4}区)?`,
    String.raw`[${han}ァ-ヶー]{1,6}(?<!都)市(?![場販況])(?: ?[${han}]{1,4}区)?`,
    String.raw`[${han}]{1,3}(?<![地学管校工])区`,
    String.raw`[${han}]{1,4}郡 ?[${any}]{1,6}?[町村]`
  ].join('|');
  // The town name cannot start or end like an ordinary phrase ("市役所で", "区の", "市では")
  // 町の名前は、「市役所で」「区の」「市では」のような普通の文の形では始まらず、終わらない
  const town = String.raw`(?![のではがをにへとも]|役所|役場|[内外][のでには])[${any}]{0,14}?(?<![でにはをがへともや])`;
  const hyphens = String.raw`\d{1,5}(?:[-の]\d{1,5}){1,3}`;
  const lot = String.raw`\d{1,5}番(?:地(?:の?\d{1,4})?号?| ?\d{1,4}号?)`;
  const chome = String.raw`(?:\d{1,2}|[一二三四五六七八九十]{1,3})丁目(?: ?(?:${lot}|\d{1,5}番|${hyphens}|\d{1,5}))?`;
  const notTime = String.raw`(?![\d:-]| ?(?:時|分|月|日|年|歳|名|人|件|円|%))`;
  const building = String.raw`(?: ?[${han}ァ-ヶーA-Za-z]{1,15}(?:ビル|タワー|マンション|ハイツ|コーポ)(?: ?\d{1,4}(?:階|F|号室|号)?)?)?`;
  return new RegExp(String.raw`(?:${area}) ?${town} ?(?:${chome}|${lot}|${hyphens})${notTime}${building}`, 'gu');
})();

const countDigits = (value) => (value.match(/\d/g) || []).length;

/**
 * Pattern rules, in priority order. `group` selects a capture group instead of the whole match.
 * 形式ルール（上ほど優先）。group があれば、全体ではなくその部分だけを伏せます。
 */
const RULES = [
  {
    type: 'EMAIL',
    regex: new RegExp(
      String.raw`[a-z0-9._%+'-]+(?:${DOT_MARK}${LABEL})*${AT_MARK}${LABEL}(?:(?:${DOT_MARK}|\.)${LABEL})*`,
      'gi'
    )
  },
  { type: 'EMAIL', regex: new RegExp(String.raw`[a-z0-9._%+'-]+ at ${LABEL}(?: dot ${LABEL})+`, 'gi') },
  { type: 'EMAIL', regex: /[a-z0-9._%+'-]+ ?@ ?(?:[a-z0-9-]+\.)+[a-z]{2,}/gi },
  {
    type: 'URL',
    regex: new RegExp(String.raw`${LABEL}(?:(?:${DOT_MARK}|\.)${LABEL})*${DOT_MARK}${LABEL}(?:/[^\s<>"]*)?`, 'gi')
  },
  {
    type: 'DATE',
    regex: new RegExp(
      String.raw`${BIRTH_LABEL}["'”]?[ \t]*(?:[:=|-]|は|is|was)?[ \t]*["'“]?(${ANY_DATE})(?!\d)`,
      'gi'
    ),
    group: 1
  },
  { type: 'DATE', regex: new RegExp(String.raw`(?<!\d)(${ANY_DATE}) ?生まれ`, 'gi'), group: 1 },
  { type: 'URL', regex: /(?:https?|hxxps?|ftp):\/\/[^\s<>"\u3000-\uffef]+/gi, trim: true },
  { type: 'EMAIL', regex: /[a-z0-9._%+'-]+@[a-z0-9.-]+\.[a-z]{2,}/gi },
  {
    type: 'URL',
    regex:
      /(?<![\w@.-])(?:[a-z0-9-]+\.)+(?:com|net|org|info|biz|jp|co|io|me|xyz|top|shop|site|online|app|dev|uk|us|cn|ru|example)(?![\w-])(?:[/:?][^\s<>"\u3000-\uffef]*)?/gi,
    trim: true
  },
  { type: 'CARD', regex: /(?<!\d)\d(?:[ -]?\d){12,18}(?!\d)/g },
  {
    type: 'BANK',
    regex:
      /(?:account|acct|a\/c|routing|aba|sort code|口座番号|口座|普通(?:預金)?|当座(?:預金)?|貯蓄(?:預金)?)(?![a-z])[^\d\n]{0,12}(\d(?:[ -]?\d){3,})/gi,
    group: 1
  },
  { type: 'ID', regex: /(?<![a-z0-9])(?:INV|ORD|REF|PKG|JD|PO)[-#]?(?=[a-z0-9-]*\d)[a-z0-9-]{4,}/gi },
  {
    type: 'ID',
    regex:
      /(?:(?:order|invoice|tracking|customer|reference|case|ticket)(?:\s+(?:no|number|id))?|(?:注文|請求書|請求|お客様|顧客|会員|追跡|伝票|管理|受付|問い合わせ|契約|整理|照会|予約)番号)\s*[.:#]*\s*[.:#]?\s*((?=[a-z0-9-]*\d)[a-z0-9][a-z0-9-]{3,})/gi,
    group: 1
  },
  // Codes such as AB-12345 / AB-12345 のような番号
  { type: 'ID', regex: /(?<![A-Za-z0-9-])[A-Z]{1,6}-\d{4,}(?:-[A-Z0-9]+)*(?![A-Za-z0-9])/g },
  { type: 'BANK', regex: /(?<![a-z0-9])[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){3,7}(?: ?[A-Z0-9]{1,3})?(?![A-Za-z0-9])/g },
  {
    type: 'AMOUNT',
    regex:
      /(?:(?:US|A|C)?\$|[€£¥]|(?<![a-z])(?:USD|EUR|GBP|JPY))\s?\d[\d,]*(?:\.\d+)?(?:\s?(?:万|億|兆|千|million|billion|thousand|k|m)(?![a-z]))*(?:\s?円)?/gi
  },
  {
    type: 'AMOUNT',
    regex: /\d[\d,]*(?:\.\d+)?(?:\s?[百千万億兆]+(?:\s?\d[\d,]*(?:\.\d+)?)?)*\s?(?:円|ドル|ユーロ|ポンド|(?:USD|EUR|GBP|JPY|dollars?|euros?|yen)(?![a-z]))/gi
  },
  { type: 'AMOUNT', regex: /[一二三四五六七八九十百千万億兆〇零壱弐参拾]+\s?円/g },
  { type: 'ADDRESS', regex: JA_ADDRESS, noDates: true },
  { type: 'ADDRESS', regex: /〒\s?\d{3}[- ]?\d{4}(?!\d)|(?<![\d-])\d{3}-\d{4}(?![\d-])/g },
  { type: 'ADDRESS', regex: /(?<![A-Za-z])[A-Z]{2} \d{5}(?:-\d{4})?(?!\d)/g },
  // Digits written one by one, or a number that starts with 0 or + and continues on the next line
  // 1 文字ずつ離した数字と、0 か + で始まり次の行に続く番号
  { type: 'PHONE', regex: /(?<![\d.,])\d(?:(?: ?[-.] ?| |\r?\n)\d(?!\d)){8,}/g, noDates: true },
  {
    type: 'PHONE',
    regex: /(?<![\w.,-])(?:\+|\(?0)(?:[ ()-]{0,3}(?:\r?\n)?[ ()-]{0,3}\d){8,14}(?!\d)/g,
    noDates: true
  },
  {
    type: 'PHONE',
    regex: new RegExp(String.raw`(?<![a-z])${NUMBER_WORD}(?:[\s,.-]+${NUMBER_WORD}){6,}(?![a-z])`, 'gi')
  },
  {
    type: 'PHONE',
    regex: /(?<![\w])(?:\+\d{1,3}[ .-]?)?\(?\d{1,4}\)?(?:[ .-]?\(?\d{1,4}\)?){1,5}(?!\w)/g,
    noDates: true,
    accept: (value) => {
      const digits = countDigits(value);
      if (digits < 9 || digits > 15) return false;
      return value.startsWith('+') || /^\(?0/.test(value) || /\d[ .()-]+\d/.test(value);
    }
  },
  // Secrets: known key formats, values after a label such as "password:", and long mixed codes
  // 秘密の値：決まった形のキー、「password:」などの後の値、英字と数字が混ざった長い文字列
  {
    type: 'ID',
    regex:
      /(?<![A-Za-z0-9])(?:(?:sk|pk|rk)[-_][\w-]{16,}|AIza[\w-]{30,}|gh[pousr]_\w{20,}|github_pat_\w{20,}|xox[a-z]-[\w-]{10,}|AKIA[A-Z0-9]{16}|eyJ[\w-]{8,}\.[\w-]+\.[\w-]*)/g
  },
  {
    type: 'ID',
    regex:
      /(?:(?:api|access|private|secret)[ _-]?key|secret|password|passwd|pwd|passcode|token|パスワード|暗証番号|合言葉)["']?\s*[:=]\s*["']?([^\s"'<>,;]{4,})/gi,
    group: 1
  },
  {
    type: 'ID',
    regex:
      /(?:(?:api|access|private|secret)[ _-]?key|password|passcode|token|パスワード|暗証番号)\s*(?:is|は)\s*["'「]?((?=[^\s"'<>,;」]*\d)[A-Za-z0-9][^\s"'<>,;」]{3,})/gi,
    group: 1,
    trim: true
  },
  { type: 'ID', regex: /(?<![A-Za-z0-9])(?=[A-Za-z]*\d)(?=\d*[A-Za-z])[A-Za-z0-9]{20,}(?![A-Za-z0-9])/g },
  // Safety net: any other run of seven or more digits / それ以外の 7 桁以上の数字
  { type: 'BANK', regex: /\d(?:[ -]?\d){6,}/g, noDates: true }
];

// Dates are found but not masked in the standard preset. Hide them only from the number rules.
// 日付は標準では伏せない。数字のルールが日付を拾わないように、そのルールでだけ隠す。
const DATE = /(?<![\d-])(?:19|20)\d{2}([-/.])(?:0?[1-9]|1[0-2])\1(?:0?[1-9]|[12]\d|3[01])(?![\d-])/g;

/**
 * Find structured values with pattern rules. Returns ranges in the original text.
 * 形式ルールで値を探し、元の文面での範囲を返します。
 */
export function findPatternSpans(text) {
  const { clean, toOriginal } = skipInvisible(text);
  const folded = foldWidth(clean);
  const withoutDates = folded.replace(DATE, (m) => 'x'.repeat(m.length));
  const spans = [];

  RULES.forEach((rule, order) => {
    const source = rule.noDates ? withoutDates : folded;
    for (const match of source.matchAll(rule.regex)) {
      let value = rule.group ? match[rule.group] : match[0];
      let start = rule.group ? match.index + match[0].lastIndexOf(value) : match.index;
      if (rule.trim) value = value.replace(/[.,;:!?)\]}']+$/, '');
      const leading = value.length - value.trimStart().length;
      start += leading;
      value = value.trim();
      if (!value || (rule.accept && !rule.accept(value))) continue;
      spans.push({ start, end: start + value.length, type: rule.type, order });
    }
  });
  return spans.map(toOriginal);
}

/**
 * Join overlapping ranges so that no part of any range stays visible.
 * The longest part decides the type; ties go to the higher-priority rule. `parts` keeps every range
 * and type that was joined, so a bank account inside a longer company name is still known as one.
 * 重なる範囲を 1 つにまとめ、一部だけ残らないようにします。
 * 種類は一番長いものに合わせ、同じ長さなら優先度の高いルールに合わせます。parts に元の範囲と種類を
 * すべて残すので、長い会社名に含まれた口座番号も、口座番号だと分かります。
 */
export function mergeSpans(spans) {
  const sorted = spans
    .filter((s) => s.end > s.start)
    .sort((a, b) => a.start - b.start || b.end - a.end || (a.order ?? 99) - (b.order ?? 99));
  const merged = [];

  for (const span of sorted) {
    const last = merged[merged.length - 1];
    const length = span.end - span.start;
    const order = span.order ?? 99;
    const parts = span.parts ?? [{ start: span.start, end: span.end, type: span.type }];
    if (last && span.start < last.end) {
      last.end = Math.max(last.end, span.end);
      last.parts.push(...parts);
      if (length > last.bestLength || (length === last.bestLength && order < last.order)) {
        last.type = span.type;
        last.bestLength = length;
        last.order = order;
      }
    } else {
      merged.push({ start: span.start, end: span.end, type: span.type, order, bestLength: length, parts: [...parts] });
    }
  }
  return merged.map(({ start, end, type, order, parts }) => ({
    start,
    end,
    type,
    order,
    parts: [...new Map(parts.map((part) => [`${part.start}-${part.end}-${part.type}`, part])).values()]
  }));
}

/**
 * Combine pattern rules and AI results into ranges.
 * AI values that cannot be located are returned in `unresolved`, never dropped.
 * 形式ルールと AI の結果を範囲にまとめます。
 * 位置が分からない AI の値は捨てずに、unresolved で返します。
 */
export function createMaskPlan(originalText, aiEntities = []) {
  const { clean: text, toOriginal } = skipInvisible(originalText);
  const spans = findPatternSpans(text);
  const patterns = [...spans];
  const normalizedText = normalizeWithMap(text);
  const notLocated = [];
  const seen = new Set();

  const addEverywhere = (original, type) => {
    // "牧が" after punctuation uses the one-character name alone / 句読点などの後の「牧が」は、名前だけで使われている
    if (type === 'PERSON' && /^\p{Script=Han}$/u.test(original)) {
      const alone = new RegExp(`(?<![\\p{L}\\p{N}々])${original}(?:(?![\\p{L}\\p{N}々ー])|(?=[がはにをともへや]))`, 'gu');
      for (const match of text.matchAll(alone)) {
        spans.push({ start: match.index, end: match.index + original.length, type });
      }
    }
    const ranges = [...entityKey(original)].length < 2 ? [] : locateAll(text, original, normalizedText);
    for (const range of ranges) spans.push({ ...range, type });

    if (type === 'PERSON' && ranges.length > 0) {
      for (const range of locateNameParts(text, original, normalizedText)) spans.push({ ...range, type });
    }
    // Also mask the short company name (カ）アペックス), but not ordinary lower-case words
    // 短い会社名（カ）アペックス など）も伏せる。ただし、小文字の普通の単語は除く
    const core = type === 'COMPANY' ? companyCore(original) : original;
    if (core !== original && [...entityKey(core)].length >= 3) {
      for (const range of locateAll(text, core, normalizedText)) {
        if (!/^[a-z]/.test(text.slice(range.start, range.end))) spans.push({ ...range, type });
      }
    }
    const lead = type === 'COMPANY' && ranges.length > 0 ? companyLead(core) : '';
    if (lead) {
      for (const range of locateAll(text, lead, normalizedText)) {
        if (/^\p{Lu}/u.test(text.slice(range.start, range.end))) spans.push({ ...range, type });
      }
    }
    // "dhl" found only inside a URL does not show where the name "DHL" is, so other places still need a check
    // URL の中でだけ見つかった短い小文字では、名前の場所が分かったとはいえないため、ほかの場所も確認する
    return ranges.some(
      ({ start, end }) =>
        !(
          /^[a-z]{1,4}$/.test(text.slice(start, end)) &&
          /[A-Z]/.test(original) &&
          patterns.some((pattern) => pattern.start <= start && end <= pattern.end)
        )
    );
  };

  for (const { start, end, original, type } of findContextNames(text)) {
    spans.push({ start, end, type });
    addEverywhere(original, type);
  }

  const items = aiEntities.flatMap((item) => {
    const isNumber = ['ID', 'BANK'].includes(String(item?.type ?? '').toUpperCase());
    if (isNumber) return idParts(String(item.original ?? '')).map((original) => ({ ...item, original }));
    if (String(item?.type ?? '').toUpperCase() !== 'PERSON') return [item];
    // "岡本課長" -> "岡本", "北浜電機の担当者様" -> "北浜電機". One character is too short to search for.
    // 役職などを除いて名前だけを伏せる。1 文字になるときは、元のまま使う
    const value = String(item.original ?? '').trim();
    const name = value.replace(/の(?:ご)?(?:担当者?|責任者)(?:様|さん)?$/u, '').replace(JA_TITLE_END, '');
    return [{ ...item, original: /[\p{Script=Han}ァ-ヶ]/u.test(value) && [...name].length >= 2 ? name : value }];
  });

  for (const item of items) {
    const original = String(item?.original ?? '').trim();
    const key = entityKey(original);
    // Nothing to hide in values without letters or digits / 文字も数字もない値には隠すものがない
    if (!/[\p{L}\p{N}]/u.test(key) || isGeneric(original)) continue;

    const rawType = String(item?.type ?? '').toUpperCase();
    const type = ENTITY_TYPES.includes(rawType) ? rawType : 'ID';
    if (['PERSON', 'COMPANY', 'ADDRESS'].includes(type) && (isRoleOrPlace(original) || isDateOrTime(original))) continue;
    // Each capitalized word of the phrase is still labeled one by one / 文の中の大文字の言葉は、後で 1 つずつ判定する
    if (['PERSON', 'COMPANY'].includes(type) && isPhrase(original)) continue;
    if (seen.has(`${type}:${key}`)) continue;
    seen.add(`${type}:${key}`);

    // One character (such as the surname 林) would match unrelated words. Mask it only where nothing
    // else is attached to it. If it also appears anywhere else, the user decides.
    // 1 文字（「林」など）は無関係な語にも当たるため、単独で使われている場所だけを伏せる。
    // ほかの場所にもあれば、利用者が判断する
    if (!addEverywhere(original, type)) notLocated.push({ original, type, key });
  }

  // A literal "[PERSON_1]" in the message is not a value, so nothing inside it may be replaced
  // 文面にもともとある [PERSON_1] は値ではないので、その中だけの置換はしない
  const literalIds = [
    ...text.matchAll(new RegExp(String.raw`\[(?:${ENTITY_TYPES.join('|')})_\d{1,3}\]`, 'g'))
  ].map((match) => ({ start: match.index, end: match.index + match[0].length }));
  const isInsideLiteralId = (span) => literalIds.some((id) => id.start <= span.start && span.end <= id.end);

  // A value that appears only inside masked text (such as a brand inside a URL) needs no check
  // 伏せた部分の中にしかない値（URL の中のブランド名など）は、確認しなくてよい
  const merged = mergeSpans(spans.filter((span) => !isInsideLiteralId(span)));
  const hiddenParts = merged.map((span) => squash(text.slice(span.start, span.end)));
  const visibleText = squash(
    merged.reduceRight((rest, span) => `${rest.slice(0, span.start)} ${rest.slice(span.end)}`, text)
  );

  const isHidden = (key) => {
    let at = normalizedText.value.indexOf(key);
    if (at < 0) {
      // "Sample Works" may be read from sample-works.example. Accept it only if no spelling is visible.
      // sample-works.example から Sample Works と読んだ場合。どの書き方でも見えていないときだけ認める
      const plain = squash(key);
      return plain.length >= 4 && hiddenParts.some((part) => part.includes(plain)) && !visibleText.includes(plain);
    }
    for (; at >= 0; at = normalizedText.value.indexOf(key, at + 1)) {
      const start = normalizedText.starts[at];
      const end = normalizedText.ends[at + key.length - 1];
      if (!merged.some((span) => span.start <= start && end <= span.end)) return false;
    }
    return true;
  };

  return {
    spans: merged.map(toOriginal),
    unresolved: notLocated.filter(({ key }) => !isHidden(key)).map(({ original, type }) => ({ original, type }))
  };
}

const nameTokens = (name) => name.split(/[\s,.]+/u).map(entityKey).filter(Boolean);

/** True when `short` looks like part of the full name `long`. / short が long の名前の一部か */
function isShortForm(short, long) {
  const shortKey = entityKey(short);
  const longKey = entityKey(long);
  if (shortKey.length >= longKey.length) return false;

  const shortTokens = nameTokens(short);
  const longTokens = nameTokens(long);
  if (longTokens.length > 1 && shortTokens.every((token) => longTokens.includes(token))) return true;

  const isCjkName = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]+$/u;
  return (
    isCjkName.test(shortKey) &&
    isCjkName.test(longKey) &&
    shortKey.length >= 2 &&
    (longKey.startsWith(shortKey) || longKey.endsWith(shortKey))
  );
}

/**
 * Replace each range once and build the local lookup table.
 * 各範囲を 1 回だけ置換し、端末内の対応表を作ります。
 */
export function applyMask(text, spans) {
  const ranges = mergeSpans(spans);

  // Group equal values, regardless of width, whitespace, case, or honorifics
  // 文字の幅・空白・大文字小文字・敬称だけが違う値をまとめる
  const groups = new Map();
  for (const range of ranges) {
    const original = text.slice(range.start, range.end);
    const bare = range.type === 'PERSON' ? bareName(original) : original;
    const key = entityKey(range.type === 'COMPANY' ? companyCore(bare) : bare);
    const group = groups.get(key);
    if (!group) groups.set(key, { type: range.type, original: bare });
    // Show the fullest form of a company name / 会社名は、一番完全な形で示す
    else if (range.type === 'COMPANY' && group.type === 'COMPANY' && bare.length > group.original.length) {
      group.original = bare;
    }
    range.key = key;
  }

  // Link a short name to a full name only when exactly one full name fits
  // 短い名前は、当てはまる人が 1 人だけのときに同じ ID にする
  const aliasOf = new Map();
  const linkShortNames = (type, isShort) => {
    const names = [...groups].filter(([, group]) => group.type === type);
    for (const [key, group] of names) {
      const longer = names.filter(([, other]) => isShort(group.original, other.original));
      // "Kenji" -> "Kenji Sato" -> "Kenji Sato Jr": keep only the full names that are not short forms themselves
      const full = longer.filter(([, a]) => !longer.some(([, b]) => isShort(a.original, b.original)));
      if (full.length === 1) aliasOf.set(key, full[0][0]);
    }
  };
  linkShortNames('PERSON', isShortForm);
  linkShortNames('COMPANY', (short, long) => {
    const lead = companyLead(companyCore(long));
    return lead !== '' && entityKey(short) === entityKey(lead);
  });

  // Skip numbers that already appear in the message, such as a literal "[PERSON_1]"
  // 文面にもともとある [PERSON_1] などの番号は使わない
  const reserved = new Set(
    [...foldWidth(removeInvisible(text)).matchAll(/([a-z]+)[\s_-]*(\d{1,6})/gi)].map((m) => `${m[1].toUpperCase()}_${Number(m[2])}`)
  );

  const counters = {};
  const placeholders = new Map();
  const vault = [];
  const segments = [];
  let redactedText = '';
  let position = 0;

  for (const range of ranges) {
    const key = aliasOf.get(range.key) ?? range.key;
    if (!placeholders.has(key)) {
      const { type, original } = groups.get(key);
      do {
        counters[type] = (counters[type] || 0) + 1;
      } while (reserved.has(`${type}_${counters[type]}`));
      const placeholder = `[${type}_${counters[type]}]`;
      placeholders.set(key, placeholder);
      vault.push({ original, placeholder, type });
    }

    const placeholder = placeholders.get(key);
    if (range.start > position) {
      segments.push({ kind: 'text', start: position, end: range.start, text: text.slice(position, range.start) });
    }
    segments.push({ kind: 'mask', start: range.start, end: range.end, text: placeholder });
    redactedText += text.slice(position, range.start) + placeholder;
    position = range.end;
  }
  if (position < text.length) {
    segments.push({ kind: 'text', start: position, end: text.length, text: text.slice(position) });
  }
  redactedText += text.slice(position);

  return { redactedText, vault, segments };
}

/**
 * Add a range chosen by the user, plus every other occurrence of the same value.
 * 利用者が選んだ範囲と、同じ値が出てくるほかの場所を伏せます。
 */
export function addManualSpan(text, spans, start, end, type) {
  let from = Math.max(0, Math.min(start, end));
  let to = Math.min(text.length, Math.max(start, end));
  while (from < to && /\s/u.test(text[from])) from += 1;
  while (to > from && /\s/u.test(text[to - 1])) to -= 1;
  if (from >= to) return spans;

  const safeType = ENTITY_TYPES.includes(type) ? type : 'ID';
  const value = text.slice(from, to);
  // A single character is masked only where it was selected / 1 文字は、選んだ場所だけを伏せる
  const others = [...entityKey(value)].length < 2 ? [] : locateAll(text, value);
  const manual = [{ start: from, end: to }, ...others].map((range) => ({ ...range, type: safeType, order: -1 }));
  return mergeSpans([...spans, ...manual]);
}

/**
 * Remove every range that uses the given placeholder.
 * 指定した ID の範囲を、すべて元に戻します。
 */
export function removeByPlaceholder(text, spans, placeholder) {
  const removed = new Set(
    applyMask(text, spans)
      .segments.filter((segment) => segment.kind === 'mask' && segment.text === placeholder)
      .map((segment) => segment.start)
  );
  return mergeSpans(spans).filter((span) => !removed.has(span.start));
}

/**
 * Clean the recheck result: drop the IDs we inserted, and keep any other text next to them.
 * 再検査の結果から、アプリが入れた ID だけを除き、隣の文字は残します。
 */
export function withoutPlaceholders(entities, vault) {
  const known = vault.map((item) => item.placeholder);
  return entities.flatMap((item) => {
    const original = String(item?.original ?? '');
    // The model may drop the brackets / モデルが角かっこを落とすことがある
    if (known.some((placeholder) => placeholder.slice(1, -1) === original.trim())) return [];

    let pieces = [original];
    for (const placeholder of known) pieces = pieces.flatMap((piece) => piece.split(placeholder));
    if (pieces.length === 1) return [item];
    return pieces
      .map((piece) => piece.trim())
      .filter((piece) => piece && piece.replace(HONORIFICS, '').trim())
      .map((piece) => ({ ...item, original: piece }));
  });
}

// Words that start sentences or name dates. They are not worth asking the model about.
// 文の最初の言葉や日付の言葉。モデルに聞く必要がないもの。
const NOT_CANDIDATES = new Set(
  (
    'a an and are as at be but by can do for from has have he her his how i if in is it its my no not of on or our ' +
    'she so that the their them then there they this to was we were what when where which who will with you your ' +
    'please thanks thank hello hi hey dear regards best kind sincerely subject re fwd date time today tomorrow ' +
    'yesterday monday tuesday wednesday thursday friday saturday sunday january february march april june july ' +
    'august september october november december'
  ).split(' ')
);

/**
 * List every capitalized word or phrase that is still visible, so that the model must label each one.
 * まだ見えている、大文字で始まる言葉をすべて並べます。モデルに 1 つずつ判定させるために使います。
 */
export function findNameCandidates(redactedText, vault) {
  let visible = foldWidth(redactedText);
  for (const { placeholder } of vault) visible = visible.split(placeholder).join('\n');
  // Text that only looks like an ID, such as a literal "[PERSON_1]", is not a name
  // 元からある [PERSON_1] のような、ID に似た文字列は名前ではない
  visible = visible.replace(new RegExp(String.raw`\[?(?:${ENTITY_TYPES.join('|')})_\d+\]?`, 'g'), '\n');
  const found = new Set();
  const capitalized = String.raw`\p{Lu}[\p{L}\p{N}'’&-]*`;
  const small = '(?:&|de|la|der|van|von|del)';
  for (const match of visible.matchAll(new RegExp(`${capitalized}(?: (?:${small}|${capitalized})){0,4}`, 'gu'))) {
    const words = match[0]
      .replace(new RegExp(` ${small}$`, 'u'), '')
      .split(' ')
      .filter((word) => !NOT_CANDIDATES.has(word.toLowerCase()));
    if (isJobTitle(words.join(' '))) continue;
    for (const value of [words.join(' '), ...words]) {
      if (value.length > 1 && !isGeneric(value) && !isJobTitle(value)) found.add(value);
    }
  }
  return [...found];
}

/**
 * Split a long message into overlapping parts, preferably at line or sentence ends.
 * Values longer than `overlap` can still be cut, so the overlap must stay larger than any expected value.
 * 長い文面を、なるべく行や文の終わりで、重なりを付けて分けます。
 * overlap より長い値は途中で切れることがあるため、想定する値より長くします。
 */
export function splitForDetection(text, { maxLength = 1500, overlap = 200 } = {}) {
  if (text.length <= maxLength) return [text];

  const parts = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(text.length, start + maxLength);
    if (end < text.length) {
      const earliest = start + Math.floor(maxLength / 2);
      const candidates = ['\n', '。', '. '].map((mark) => {
        const at = text.lastIndexOf(mark, end - mark.length);
        return at < 0 ? -1 : at + mark.length;
      });
      const best = Math.max(...candidates);
      if (best > earliest) end = best;
    }
    parts.push(text.slice(start, end));
    if (end >= text.length) break;
    start = end - overlap;
  }
  return parts;
}
