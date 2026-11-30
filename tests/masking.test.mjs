// Run with: npm test  /  実行: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addManualSpan,
  applyMask,
  createMaskPlan,
  findContextNames,
  findNameCandidates,
  removeByPlaceholder,
  splitForDetection,
  withoutPlaceholders
} from '../src/masking.js';
import { hasOnlySentIds, restoreParts, UNSAFE_IN_STEPS } from '../src/verify.js';
import { DEMO_SAMPLES } from './samples.mjs';

const mask = (text, entities = []) => {
  const plan = createMaskPlan(text, entities);
  return { ...applyMask(text, plan.spans), ...plan };
};

test('every part of structured values is masked', () => {
  const cases = [
    ['Pay $14850 now', 'Pay [AMOUNT_1] now'],
    ['Pay $14,850.00 now', 'Pay [AMOUNT_1] now'],
    ['合計128万円です', '合計[AMOUNT_1]です'],
    ['合計1億2,000万円です', '合計[AMOUNT_1]です'],
    ['ご請求 ￥1,280,000 です', 'ご請求 [AMOUNT_1] です'],
    ['電話 ０３－１２３４－５６７８', '電話 [PHONE_1]'],
    ['電話 03ー1234ー5678 まで', '電話 [PHONE_1] まで'],
    ['Call +1-206-555-0194 today', 'Call [PHONE_1] today'],
    ['Call (206) 555-0194 today', 'Call [PHONE_1] today'],
    ['携帯は09012345678です', '携帯は[PHONE_1]です'],
    ['カード 4111 1111 1111 1111', 'カード [CARD_1]'],
    ['Routing: 021000021', 'Routing: [BANK_1]'],
    ['Account: 4491-8820-113', 'Account: [BANK_1]'],
    ['普通 1234567 カ）', '普通 [BANK_1] カ）'],
    ['〒160-0022 東京都', '[ADDRESS_1] 東京都'],
    ['see https://evil.example/a?mail=1.', 'see [URL_1].'],
    ['（https://evil.example/a）より', '（[URL_1]）より'],
    ['go to pay.evil.com/login now', 'go to [URL_1] now'],
    ['mail ｋ．ｓａｔｏ＠ｍｉｄｏｒｉ．ｊｐ', 'mail [EMAIL_1]'],
    ['注文番号：AB-12345', '注文番号：[ID_1]'],
    ['受付番号：20418', '受付番号：[ID_1]'],
    ['code QX-90210 is yours', 'code [ID_1] is yours']
  ];
  for (const [input, expected] of cases) assert.equal(mask(input).redactedText, expected, input);
});

test('dates, deadlines, and ordinary words stay visible', () => {
  for (const text of [
    '期日は2026年12月1日、本日15時まで',
    'Due 2026-12-01 15:00, by 3:00 PM tomorrow',
    'Please check the reference, the order, and the invoice.'
  ]) {
    assert.equal(mask(text).redactedText, text);
  }
});

test('width and spacing differences are still located', () => {
  assert.equal(mask('宛先: 佐藤健二様', [{ original: '佐藤 健二', type: 'PERSON' }]).redactedText, '宛先: [PERSON_1]様');
  assert.equal(mask('担当 ｻﾄｳｹﾞﾝ です', [{ original: 'サトウゲン', type: 'PERSON' }]).redactedText, '担当 [PERSON_1] です');
  assert.equal(mask('KENJI SATO and Kenji  Sato', [{ original: 'Kenji Sato', type: 'PERSON' }]).redactedText, '[PERSON_1] and [PERSON_1]');
});

test('values that cannot be located are reported, not dropped', () => {
  const result = mask('宛先: 佐藤様。林です', [
    { original: '鈴木一郎', type: 'PERSON' },
    { original: '林', type: 'PERSON' },
    { original: 'Invoice', type: 'ID' }
  ]);
  assert.deepEqual(result.unresolved.map((u) => u.original), ['鈴木一郎', '林']);
});

test('family words are not treated as names', () => {
  const result = mask('お父さんとMom', [{ original: 'お父さん', type: 'PERSON' }, { original: 'Mom', type: 'PERSON' }]);
  assert.equal(result.redactedText, 'お父さんとMom');
  assert.deepEqual(result.unresolved, []);
});

test('parts of words are not masked', () => {
  const result = mask('Ann sent the Annual report. I will ask Will.', [
    { original: 'Ann', type: 'PERSON' },
    { original: 'Will', type: 'PERSON' }
  ]);
  assert.equal(result.redactedText, '[PERSON_1] sent the Annual report. I will ask [PERSON_2].');
});

test('placeholders are never changed by later replacements', () => {
  // The second value ("ID") also appears inside the first placeholder ("[ID_1]")
  // 2 つ目の値（ID）は、1 つ目の ID（[ID_1]）の中にも出てくる
  const result = applyMask('Order ORD-12345 ID is set', [
    { start: 6, end: 15, type: 'ID' },
    { start: 16, end: 18, type: 'ID' }
  ]);
  assert.equal(result.redactedText, 'Order [ID_1] [ID_2] is set');
});

test('overlapping values are masked as one range', () => {
  const result = mask('Contact Apex Supply Co. Ltd today', [
    { original: 'Apex Supply', type: 'COMPANY' },
    { original: 'Supply Co. Ltd', type: 'COMPANY' }
  ]);
  assert.equal(result.redactedText, 'Contact [COMPANY_1] today');
});

test('a short name shares an ID only when one person fits', () => {
  const one = mask('Kenji Sato here. Hi Kenji,', [
    { original: 'Kenji Sato', type: 'PERSON' },
    { original: 'Kenji', type: 'PERSON' }
  ]);
  assert.equal(one.redactedText, '[PERSON_1] here. Hi [PERSON_1],');
  assert.deepEqual(one.vault.map((v) => v.original), ['Kenji Sato']);

  const ja = mask('佐藤健二様。佐藤さんへ', [
    { original: '佐藤健二', type: 'PERSON' },
    { original: '佐藤さん', type: 'PERSON' }
  ]);
  assert.equal(ja.redactedText, '[PERSON_1]様。[PERSON_1]へ');

  const two = mask('Kenji Sato, Kenji Abe, and Kenji', [
    { original: 'Kenji Sato', type: 'PERSON' },
    { original: 'Kenji Abe', type: 'PERSON' },
    { original: 'Kenji', type: 'PERSON' }
  ]);
  assert.equal(two.redactedText, '[PERSON_1], [PERSON_2], and [PERSON_3]');
});

test('a company is also masked without its legal form, using the same ID', () => {
  const ja = mask('カ）アペックス。株式会社アペックスの高橋です', [{ original: '株式会社アペックス', type: 'COMPANY' }]);
  assert.equal(ja.redactedText, 'カ）[COMPANY_1]。[COMPANY_1]の高橋です');
  assert.deepEqual(ja.vault.map((v) => v.original), ['株式会社アペックス']);

  const en = mask('Apex Supply Co. and Apex Supply. Summit Inc. reached the summit.', [
    { original: 'Apex Supply Co.', type: 'COMPANY' },
    { original: 'Summit Inc.', type: 'COMPANY' }
  ]);
  assert.equal(en.redactedText, '[COMPANY_1] and [COMPANY_1]. [COMPANY_2] reached the summit.');
});

test('parts of a full name are masked with the same ID', () => {
  const en = mask('To: Maria Lopez. Ask Maria or Ms. Lopez. Good maria wine.', [{ original: 'Maria Lopez', type: 'PERSON' }]);
  assert.equal(en.redactedText, 'To: [PERSON_1]. Ask [PERSON_1] or Ms. [PERSON_1]. Good maria wine.');
  const spaced = mask('田中 一郎 様。田中より', [{ original: '田中 一郎', type: 'PERSON' }]);
  assert.equal(spaced.redactedText, '[PERSON_1] 様。[PERSON_1]より');
  const joined = mask('田中一郎です。田中（担当）、田中町', [{ original: '田中一郎', type: 'PERSON' }]);
  assert.equal(joined.redactedText, '[PERSON_1]です。[PERSON_1]（担当）、田中町');
});

test('names are found from greetings, honorifics, titles, and company forms', () => {
  const names = (text) => findContextNames(text).map((n) => n.original);
  assert.deepEqual(names('Hi Maria,\nDear Ms. Lopez:\nOmar,\nThanks,'), ['Maria', 'Lopez', 'Omar']);
  assert.deepEqual(names('Hi all,\nDear Customer,\nDear Hiring Team,\nBest,\nRegards,'), []);
  assert.deepEqual(names('田中 一郎 様、佐々木さん、林様、マリアさん、渡辺部長'), ['田中 一郎', '佐々木', '林', 'マリア', '渡辺']);
  assert.deepEqual(names('同様に仕様と模様、多様な様子。お客様、皆様、担当者様、お父さん、二名様、氏名、営業部長、代表取締役社長'), []);
  assert.deepEqual(names('株式会社サンプル商事の件。サンプル工業有限会社、中央支店、Sample Works Ltd.'), [
    '株式会社サンプル商事', 'サンプル工業有限会社', '中央支店', 'Sample Works Ltd.'
  ]);
});

test('a one-character name with an honorific is masked only there', () => {
  assert.equal(mask('林様、森林の写真です。林の中。').redactedText, '[PERSON_1]様、森林の写真です。林の中。');
});

test('a value that is only inside masked text needs no check; a visible one does', () => {
  const entities = [{ original: 'DHL', type: 'COMPANY' }];
  assert.deepEqual(mask('See https://dhl-pay.example/x', entities).unresolved, []);
  assert.equal(mask('See https://dhl-pay.example/x or dhlpay', entities).unresolved.length, 1);

  // A company name read from a domain is accepted only if no spelling of it is visible
  const read = [{ original: 'Sample Works', type: 'COMPANY' }];
  assert.deepEqual(mask('Mail a@sample-works.example', read).unresolved, []);
  assert.equal(mask('Mail a@sample-works.example at sample-works', read).unresolved.length, 1);
});

test('recheck results: inserted IDs are dropped, and text next to them is kept', () => {
  const vault = [{ placeholder: '[PERSON_1]' }];
  const originals = (...list) => withoutPlaceholders(list.map((original) => ({ original, type: 'PERSON' })), vault).map((e) => e.original);
  assert.deepEqual(originals('[PERSON_1]', 'PERSON_1', '[PERSON_1]様', '[PERSON_1] Omar', 'Maria', '[PERSON_9]'), ['Omar', 'Maria', '[PERSON_9]']);
});

test('IDs already written in the message are not reused', () => {
  const result = mask('Keep [PERSON_1]. From Kenji', [{ original: 'Kenji', type: 'PERSON' }]);
  assert.equal(result.redactedText, 'Keep [PERSON_1]. From [PERSON_2]');
});

test('segments rebuild the masked text and cover the whole message', () => {
  const text = DEMO_SAMPLES.en_bec.text;
  const { redactedText, segments } = mask(text, [{ original: 'Kenji Sato', type: 'PERSON' }]);
  assert.equal(segments.map((s) => s.text).join(''), redactedText);
  assert.equal(segments[0].start, 0);
  assert.equal(segments.at(-1).end, text.length);
  for (let i = 1; i < segments.length; i += 1) assert.equal(segments[i].start, segments[i - 1].end);
});

test('the user can add and undo a mask', () => {
  const text = '林です。林より。佐藤です。佐藤より。';
  let spans = addManualSpan(text, [], 0, 1, 'PERSON');
  assert.equal(applyMask(text, spans).redactedText, '[PERSON_1]です。林より。佐藤です。佐藤より。');
  const at = text.indexOf('佐藤');
  spans = addManualSpan(text, spans, at, at + 2, 'PERSON');
  assert.equal(applyMask(text, spans).redactedText, '[PERSON_1]です。林より。[PERSON_2]です。[PERSON_2]より。');
  spans = removeByPlaceholder(text, spans, '[PERSON_2]');
  assert.equal(applyMask(text, spans).redactedText, '[PERSON_1]です。林より。佐藤です。佐藤より。');
});

test('a sentence or a date returned as an ID does not hide ordinary words, but numbers stay masked', () => {
  const id = (original, type = 'ID') => [{ original, type }];
  const sentence = 'Express delivery takes 2 to 4 days, and it is free.';
  assert.equal(mask(sentence, id(sentence)).redactedText, sentence);
  for (const date of ['May 7', 'Friday, March 3rd', '12 October 2027', 'Monday']) {
    assert.equal(mask(`Due on ${date}.`, id(date)).redactedText, `Due on ${date}.`, date);
  }
  const mixed = 'your code for the gate is 5520 or R7 until noon';
  assert.equal(mask(mixed, id(mixed)).redactedText, 'your code for the gate is [ID_1] or [ID_2] until noon');
  const spaced = 'please pay to the account 4491 8820 113 today';
  assert.doesNotMatch(mask(spaced, id(spaced, 'BANK')).redactedText, /4491|8820|113/);
  const japanese = '特別な商品を、本日限りでご案内します。番号はＡＢ５５２０です。';
  assert.equal(
    mask(japanese, id(japanese)).redactedText,
    '特別な商品を、本日限りでご案内します。番号は[ID_1]です。'
  );
  // Short values without digits are still masked / 数字のない短い値は、今までどおり伏せる
  assert.equal(mask('Use BLUEFOX now', id('BLUEFOX')).redactedText, 'Use [ID_1] now');
});

test('a name that is also an ordinary word masks only its capitalized uses', () => {
  const r = mask('Frank and Olive met. To be frank, the olive oil was late.', [
    { original: 'Frank', type: 'PERSON' },
    { original: 'Olive', type: 'PERSON' }
  ]);
  assert.equal(r.redactedText, '[PERSON_1] and [PERSON_2] met. To be frank, the olive oil was late.');
  // A name written only in lower case is still masked / 小文字だけで書かれた名前は、今までどおり伏せる
  assert.equal(mask('ask frank', [{ original: 'frank', type: 'PERSON' }]).redactedText, 'ask [PERSON_1]');
});

test('job titles and "none" answers are not names', () => {
  const r = mask('The CEO will call. None of us can.', [
    { original: 'CEO', type: 'PERSON' },
    { original: 'None', type: 'PERSON' }
  ]);
  assert.equal(r.redactedText, 'The CEO will call. None of us can.');
  assert.deepEqual(r.unresolved, []);
});

test('the first word of a company name is masked with the same ID, unless it is a common word', () => {
  const r = mask('Tavrin Foods called. Tavrin is late.', [{ original: 'Tavrin Foods', type: 'COMPANY' }]);
  assert.equal(r.redactedText, '[COMPANY_1] called. [COMPANY_1] is late.');
  assert.deepEqual(r.vault.map((v) => v.original), ['Tavrin Foods']);
  // Two companies with the same first word must not share one ID / 同じ言葉で始まる会社が2つなら、まとめない
  const two = mask('Tavrin Foods and Tavrin Motors met. Tavrin is late.', [
    { original: 'Tavrin Foods', type: 'COMPANY' },
    { original: 'Tavrin Motors', type: 'COMPANY' }
  ]);
  assert.equal(two.redactedText, '[COMPANY_1] and [COMPANY_2] met. [COMPANY_3] is late.');
  const common = mask('First Tavrin Bank called. First, call back.', [{ original: 'First Tavrin Bank', type: 'COMPANY' }]);
  assert.equal(common.redactedText, '[COMPANY_1] called. First, call back.');
});

test('contacts written to avoid filters keep a contact type, whatever the model says', () => {
  const cases = [
    ['Reach me at dana.fisk [at] northmere [dot] example today', 'dana.fisk [at] northmere [dot] example', 'EMAIL'],
    ['Write to d.fisk(at)northmere(dot)com now', 'd.fisk(at)northmere(dot)com', 'EMAIL'],
    ['Write to dana at northmere dot com now', 'dana at northmere dot com', 'EMAIL'],
    ['連絡先は dana（アット）northmere.com です', 'dana（アット）northmere.com', 'EMAIL'],
    ['Open northmere[.]com today', 'northmere[.]com', 'URL'],
    ['Call 0 2 0 - 7 9 4 6\n0 9 5 8 today', '0 2 0 - 7 9 4 6\n0 9 5 8', 'PHONE'],
    ['Call 020 7946\n0958 today', '020 7946\n0958', 'PHONE'],
    ['Call zero two zero, seven nine four six, zero nine today', 'zero two zero, seven nine four six, zero nine', 'PHONE']
  ];
  for (const [text, value, type] of cases) {
    for (const entities of [[], [{ original: value, type: 'COMPANY' }], [{ original: value, type: 'ADDRESS' }]]) {
      const r = mask(text, entities);
      assert.equal(r.redactedText, text.replace(value, `[${type}_1]`), text);
    }
  }
  for (const text of ['Meet at noon. Two people will be there.', 'Pick one or two, not three.', 'Scores: 3 5 8 and 1 2 4']) {
    assert.equal(mask(text).redactedText, text);
  }
});

test('a contact with the wrong type still stays masked in steps', () => {
  const vault = [
    { placeholder: '[COMPANY_1]', original: 'Fisk, call 020 7946 0958', type: 'COMPANY' },
    { placeholder: '[ADDRESS_1]', original: 'me at dana [at] northmere [dot] com', type: 'ADDRESS' },
    { placeholder: '[COMPANY_2]', original: 'Northmere Ltd', type: 'COMPANY' },
    { placeholder: '[ID_1]', original: 'INV-2026-8841', type: 'ID' }
  ];
  const parts = restoreParts('Ask [COMPANY_2] about [ID_1], not [COMPANY_1] or [ADDRESS_1].', vault, {
    blockedTypes: UNSAFE_IN_STEPS
  });
  assert.equal(
    parts.map((p) => p.text).join(''),
    'Ask Northmere Ltd about INV-2026-8841, not [COMPANY_1] or [ADDRESS_1].'
  );
});

test('birth dates are masked, and other dates stay visible', () => {
  for (const [text, value] of [
    ['Date of birth: 14 March 1988', '14 March 1988'],
    ['DOB 03/14/1988', '03/14/1988'],
    ['She was born on March 14, 1988 in May', 'March 14, 1988'],
    ['{"dateOfBirth": "1988-03-14"}', '1988-03-14'],
    ['{"birth_date":"1988-03-14"}', '1988-03-14'],
    ['生年月日：1988年3月14日', '1988年3月14日'],
    ['生年月日は昭和63年3月14日です', '昭和63年3月14日'],
    ['1988年3月14日生まれです', '1988年3月14日']
  ]) {
    assert.equal(mask(text).redactedText, text.replace(value, '[DATE_1]'), text);
  }
  for (const text of ['Reply by 14 March 2027', 'Due date: 2027-03-14', '締切は2027年3月14日です']) {
    assert.equal(mask(text).redactedText, text);
  }
});

test('times, pronouns, and headings returned by the model stay visible', () => {
  const text = 'Attendees: call me by 5pm or 10:30. The Project Manager knows.';
  const r = mask(text, [
    { original: 'Attendees', type: 'PERSON' },
    { original: 'me', type: 'PERSON' },
    { original: '5pm', type: 'ID' },
    { original: '10:30', type: 'ID' },
    { original: 'Project Manager', type: 'PERSON' }
  ]);
  assert.equal(r.redactedText, text);
});

test('keys, passwords, and tokens are always masked', () => {
  // Built from parts, so that no line looks like a real key / 本物のキーに見えないように、分けて書く
  const key = ['sk', 'test', 'Zq81LmT0vXw72RbY5cKd'].join('-');
  const google = 'AI' + 'za' + 'Sy0123456789abcdefghijABCDEFGHIJ012';
  for (const [text, value] of [
    [`const API_KEY = "${key}";`, key],
    [`use ${google} here`, google],
    ['{"password": "blue-Heron"}', 'blue-Heron'],
    ['Password: blueheron9', 'blueheron9'],
    ['The password is Heron-5520.', 'Heron-5520'],
    ['パスワードは Heron5520 です', 'Heron5520'],
    ['hash a81Lm0vXw72RbY5cKd90q end', 'a81Lm0vXw72RbY5cKd90q']
  ]) {
    const r = mask(text);
    assert.equal(r.redactedText, text.replace(value, '[ID_1]'), text);
  }
  for (const text of ['The password is wrong.', 'Reset your password today', 'The internationalization guide']) {
    assert.equal(mask(text).redactedText, text);
  }
});

test('a literal ID in the message is never broken by the model answer', () => {
  const text = '[PERSON_1] is not real. Name: Dana Fisk';
  const r = mask(text, [
    { original: 'PERSON', type: 'PERSON' },
    { original: 'Name', type: 'PERSON' },
    { original: 'Dana Fisk', type: 'PERSON' }
  ]);
  assert.equal(r.redactedText, '[PERSON_1] is not real. Name: [PERSON_2]');
  assert.deepEqual(r.unresolved, []);
  for (const original of ['[PERSON_1]', 'PERSON_1', 'person_1]', 'PERSON']) {
    const again = mask(text, [{ original, type: 'PERSON' }]);
    assert.ok(again.redactedText.startsWith('[PERSON_1] is not real.'), original);
  }
  const list = findNameCandidates(r.redactedText, r.vault);
  assert.ok(!list.some((value) => /PERSON|Name/.test(value)), list.join());
});

test('label candidates: visible capitalized words only, without IDs or common words', () => {
  const vault = [{ placeholder: '[PERSON_1]', original: 'x', type: 'PERSON' }];
  const list = findNameCandidates('Hello [PERSON_1], the QZB team met Dana de la Fisk on Monday. The CEO agreed.', vault);
  for (const value of ['QZB', 'Dana de la Fisk', 'Dana', 'Fisk']) assert.ok(list.includes(value), value);
  for (const value of ['PERSON', 'Hello', 'Monday', 'The', 'CEO']) assert.ok(!list.includes(value), value);
});

test('samples: no expected value remains when the names are detected', () => {
  const expected = {
    en_bec: [
      ['Kenji Sato', 'PERSON'], ['Kenji', 'PERSON'], ['David Miller', 'PERSON'], ['Apex Supply Co.', 'COMPANY'],
      ['First Metro Trust', 'COMPANY'], ['MUFG', 'COMPANY']
    ],
    en_delivery: [['Emily Chen', 'PERSON'], ['742 Evergreen Terrace, Apt 4B, Seattle, WA 98101', 'ADDRESS']],
    ja_invoice: [
      ['株式会社ミドリ商事', 'COMPANY'], ['佐藤健二', 'PERSON'], ['株式会社アペックス', 'COMPANY'], ['高橋', 'PERSON'],
      ['みずほ銀行 新宿支店', 'COMPANY'], ['カ）アペックス', 'COMPANY']
    ]
  };
  const structured = {
    en_bec: ['apex-supply-co.com', 'midori-logistics.jp', 'INV-2026-8841', '14,850', '4491', '8820', '021000021'],
    en_delivery: ['dhl-express', 'northstar', 'JD0146000092817', '38.50', 'dhl-fee', '555', '98101'],
    ja_invoice: ['apex-billing', 'INV-2026-0412', '1,280,000', '1234567']
  };
  for (const [id, entities] of Object.entries(expected)) {
    const { redactedText, unresolved } = mask(
      DEMO_SAMPLES[id].text,
      entities.map(([original, type]) => ({ original, type }))
    );
    assert.deepEqual(unresolved, [], id);
    for (const value of [...entities.map(([v]) => v), ...structured[id]]) {
      assert.ok(!redactedText.includes(value), `${id}: "${value}" remains in:\n${redactedText}`);
    }
  }
});

test('long messages are split with enough overlap and nothing is lost', () => {
  const text = Array.from({ length: 200 }, (_, i) => `Line ${i}: some text here.`).join('\n');
  const parts = splitForDetection(text, { maxLength: 600, overlap: 100 });
  assert.ok(parts.length > 1);
  let position = 0;
  for (const part of parts) {
    const at = text.indexOf(part, Math.max(0, position - 100));
    assert.ok(at >= 0 && at <= position);
    assert.ok(part.length <= 600);
    position = at + part.length;
  }
  assert.equal(position, text.length);
  assert.deepEqual(splitForDetection('short'), ['short']);
});

test('returned IDs: known ones pass; unknown or broken ones do not', () => {
  const sent = new Set(['[PERSON_1]', '[COMPANY_1]']);
  for (const text of ['Ask [PERSON_1] at [COMPANY_1].', 'No IDs here.', 'COVID-19 and bank 24 hours', 'Call #9110 or 188']) {
    assert.equal(hasOnlySentIds(text, sent), true, text);
  }
  for (const text of [
    '[PERSON_2]', '[PERSON_10]', '［PERSON＿1］', 'PERSON 1', 'PERSON_1', '[Person_1]', '[PERSON_１]', '[PERSON]', '[人物_1]', '【会社_1】'
  ]) {
    assert.equal(hasOnlySentIds(text, sent), false, text);
  }
});

test('values are restored in one pass, and unsafe contacts stay masked in steps', () => {
  const vault = [
    { placeholder: '[PERSON_1]', original: 'Literal [PHONE_1]', type: 'PERSON' },
    { placeholder: '[PHONE_1]', original: '+1-206-555-0194', type: 'PHONE' }
  ];
  const join = (parts) => parts.map((p) => p.text).join('');
  const text = 'Ask [PERSON_1], then call [PHONE_1].';
  assert.equal(join(restoreParts(text, vault)), 'Ask Literal [PHONE_1], then call +1-206-555-0194.');
  assert.equal(
    join(restoreParts(text, vault, { blockedTypes: UNSAFE_IN_STEPS })),
    'Ask Literal [PHONE_1], then call [PHONE_1].'
  );
  assert.equal(join(restoreParts(text, vault, { restore: false })), text);
});
