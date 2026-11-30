// Run with: npm test  /  実行: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { createDraft, createPayload, hasPersonalKey } from '../src/payload.js';
import { checkReply, restoreValue, runGenkan } from '../src/genkan-core.js';
import { createMaskPlan } from '../src/masking.js';

// Stands in for the on-device model: the listed names are found, and the rules are real
// 端末内モデルの代わり。指定した名前を見つけ、規則は本物を使う
const detector = (entities = [], extra = {}) => async (text) => ({
  ...createMaskPlan(text, entities),
  detectionOk: true,
  source: 'on_device',
  latencyMs: 1,
  ...extra
});
const PEOPLE = [
  { original: 'Dana Fisk', type: 'PERSON' },
  { original: 'Northmere Ltd', type: 'COMPANY' }
];
const TICKET = {
  id: 'REQ-40917',
  customer: { name: 'Dana Fisk', company: 'Northmere Ltd', phone: 2065550194 },
  urgent: true,
  note: null,
  count: 2,
  message: 'Dana said "hello".\nPlease reply.'
};
const draftOf = async (data, request, { entities = PEOPLE, options } = {}) => {
  const payload = createPayload(data, request);
  return createDraft(payload, await detector(entities)(payload.text), options);
};
const sentData = (prompt) => JSON.parse(prompt.slice(prompt.indexOf('\nData:\n') + 7));

test('JSON: only values change; field names, shape, and other types stay the same', async () => {
  const draft = await draftOf(TICKET, 'Write a reply to Dana Fisk.');
  assert.deepEqual(sentData(draft.prompt), {
    id: '[ID_1]',
    customer: { name: '[PERSON_1]', company: '[COMPANY_1]', phone: '[BANK_1]' },
    urgent: true,
    note: null,
    count: 2,
    message: '[PERSON_1] said "hello".\nPlease reply.'
  });
  // The request uses the same ID as the data / 「頼みたいこと」も同じ ID になる
  assert.match(draft.prompt, /Task:\nWrite a reply to \[PERSON_1\]\./);
  assert.doesNotMatch(draft.prompt, /Dana|Fisk|Northmere|2065550194|40917/);
});

test('JSON: a detected field name is not changed, but needs a check', async () => {
  const entities = [{ original: 'Tavrin', type: 'COMPANY' }];
  const draft = await draftOf({ Tavrin: 'late', other: 'ok' }, 'Summarize.', { entities });
  assert.deepEqual(sentData(draft.prompt), { Tavrin: 'late', other: 'ok' });
  assert.deepEqual(draft.unresolved.map(({ original, isKey }) => [original, isKey]), [['Tavrin', true]]);
  draft.dismiss(0);
  assert.equal(draft.unresolved.length, 0);
});

test('JSON: odd keys, nesting, and empty values keep their place', async () => {
  const data = JSON.parse('{"__proto__":"Dana Fisk","a.b":["x","Dana Fisk",{"":"Dana Fisk"}],"empty":"","list":[],"0":1}');
  const draft = await draftOf(data, 'Summarize.');
  const expected = JSON.parse('{"__proto__":"[PERSON_1]","a.b":["x","[PERSON_1]",{"":"[PERSON_1]"}],"empty":"","list":[],"0":1}');
  assert.equal(JSON.stringify(sentData(draft.prompt)), JSON.stringify(expected));
});

test('text data and the request share one lookup table', async () => {
  const draft = await draftOf('Dana Fisk will call Northmere Ltd today', 'List the owners for Dana.');
  assert.match(draft.prompt, /Task:\nList the owners for \[PERSON_1\]\.\n\nData:\n\[PERSON_1\] will call \[COMPANY_1\] today$/);
});

test('options: forced fields, kept words, and pattern values', async () => {
  const data = { items: [{ owner: 'zed' }, { owner: 'amy' }], product: 'WorkDesk', mail: 'a@northmere.com' };
  const options = { fields: { 'items.*.owner': 'PERSON' }, keep: ['workdesk', 'a@northmere.com'] };
  const entities = [{ original: 'WorkDesk', type: 'COMPANY' }];
  const draft = await draftOf(data, 'Ask zed about WorkDesk.', { entities, options });
  assert.deepEqual(sentData(draft.prompt), {
    items: [{ owner: '[PERSON_1]' }, { owner: '[PERSON_2]' }],
    product: 'WorkDesk',
    mail: '[EMAIL_1]'
  });
  assert.match(draft.prompt, /Ask \[PERSON_1\] about WorkDesk\./);
  // A forced field stays masked / 必ず伏せる項目は、戻しても伏せたまま
  draft.unmask('[PERSON_2]');
  assert.equal(sentData(draft.prompt).items[1].owner, '[PERSON_2]');
});

test('options and data that cannot be handled safely are rejected before detection', async () => {
  const run = (data, request, options) =>
    runGenkan(data, request, options, {
      detect: () => assert.fail('detection must not run'),
      review: () => assert.fail('review must not open'),
      send: () => assert.fail('nothing must be sent')
    });
  for (const [data, request, options] of [
    ['', 'x'],
    ['x', ' '],
    [42, 'x'],
    [null, 'x'],
    [{ when: new Date() }, 'x'],
    [{ value: undefined }, 'x'],
    [{ value: NaN }, 'x'],
    ['x', 'y', { fields: { a: 'NICKNAME' } }],
    ['x', 'y', { keep: 'word' }],
    ['x', 'y', { keepMasked: ['CONTACTS'] }],
    ['x', 'y', { output: 'html' }]
  ]) {
    await assert.rejects(run(data, request, options), TypeError);
  }
});

test('field names with personal data block the request, and nothing is sent', async () => {
  for (const data of [{ 'dana@northmere.com': 'x' }, { 'Dana Fisk': 'x', name: 'Dana Fisk' }]) {
    const result = await runGenkan(data, 'Summarize.', {}, {
      detect: detector(PEOPLE),
      review: () => assert.fail('review must not open'),
      send: () => assert.fail('nothing must be sent')
    });
    assert.deepEqual([result.status, result.sent], ['blocked', false]);
  }
  const draft = await draftOf({ zed: 1, note: 'ask zed' }, 'Summarize.', { entities: [] });
  assert.equal(hasPersonalKey(draft), false);
  const at = draft.payload.text.lastIndexOf('zed');
  draft.maskSelection(at, at + 3, 'PERSON');
  assert.equal(hasPersonalKey(draft), true);
});

test('a manual mask never changes a field name', async () => {
  const draft = await draftOf({ topic: 'late delivery' }, 'Summarize.', { entities: [] });
  const at = draft.payload.text.indexOf('topic');
  draft.maskSelection(at, at + 'topic: late'.length, 'ID');
  assert.deepEqual(sentData(draft.prompt), { topic: '[ID_1] delivery' });
});

test('nothing is sent without an explicit approval', async () => {
  for (const answer of [false, undefined, null, 'yes', {}]) {
    const result = await runGenkan('Dana Fisk', 'Summarize.', {}, {
      detect: detector(PEOPLE),
      review: async () => answer,
      send: () => assert.fail('nothing must be sent')
    });
    assert.deepEqual([result.status, result.sent], ['cancelled', false]);
  }
});

test('a good reply is restored; the lookup table is not returned', async () => {
  let shown = '';
  const prompts = [];
  const result = await runGenkan(TICKET, 'Reply to Dana Fisk.', {}, {
    detect: detector(PEOPLE),
    review: async (draft) => { shown = draft.prompt; return true; },
    send: async (prompt) => { prompts.push(prompt); return 'Hello [PERSON_1] at [COMPANY_1].'; }
  });
  assert.equal(result.status, 'done');
  assert.equal(result.output, 'Hello Dana Fisk at Northmere Ltd.');
  assert.equal(result.maskedOutput, 'Hello [PERSON_1] at [COMPANY_1].');
  assert.deepEqual(prompts, [shown]);
  assert.ok(!('vault' in result));
});

test('a broken reply is retried with the same prompt only, then left unrestored', async () => {
  const run = async (replies) => {
    const prompts = [];
    let shown = '';
    const result = await runGenkan('Dana Fisk called.', 'Summarize.', {}, {
      detect: detector(PEOPLE),
      // Changes after approval must not reach the cloud / 承認後の変更は送られない
      review: async (draft) => {
        shown = draft.prompt;
        setTimeout(() => draft.unmask('[PERSON_1]'), 0);
        return true;
      },
      send: async (prompt) => {
        await new Promise((resolve) => setTimeout(resolve, 2));
        prompts.push(prompt);
        return replies[prompts.length - 1];
      }
    });
    assert.ok(prompts.every((prompt) => prompt === shown));
    return { result, count: prompts.length };
  };
  const fixed = await run(['Call [PERSON_9]', 'Call PERSON_1', 'Call [PERSON_1]']);
  assert.deepEqual([fixed.result.status, fixed.result.output, fixed.count], ['done', 'Call Dana Fisk', 3]);

  const broken = await run(['Call [PERSON_9]', '', 'Call [PERSON_1 ]']);
  assert.deepEqual([broken.result.status, broken.count], ['needs_review', 3]);
  assert.equal(broken.result.output, undefined);
  assert.doesNotMatch(JSON.stringify(broken.result), /Dana|Fisk/);
});

test('a failed request counts as sent, is not retried, and does not return the error text', async () => {
  let count = 0;
  const result = await runGenkan('Dana Fisk', 'Summarize.', {}, {
    detect: detector(PEOPLE),
    review: async () => true,
    send: async () => { count += 1; throw new Error('secret reply'); }
  });
  assert.deepEqual([result.status, result.sent, count], ['error', true, 1]);
  assert.doesNotMatch(JSON.stringify(result), /secret reply/);
});

test('JSON replies: values are restored, and broken JSON or hidden IDs are refused', () => {
  const vault = [{ placeholder: '[PERSON_1]', original: 'Dana "D" Fisk', type: 'PERSON' }];
  const check = (reply) => checkReply(reply, { vault, output: 'json' });
  const good = check('```json\n{"owner":"[PERSON_1]","n":[1,"[PERSON_1]"]}\n```');
  assert.deepEqual(restoreValue(good.value, vault, []), { owner: 'Dana "D" Fisk', n: [1, 'Dana "D" Fisk'] });
  for (const reply of ['{"owner":', 'Sure! {"a":1}', '{"a":"\\u005bPERSON_7\\u005d"}', '']) {
    assert.equal(check(reply).ok, false, reply);
  }
});

test('keepMasked: contacts are not restored anywhere, even with the wrong type', () => {
  const vault = [
    { placeholder: '[PHONE_1]', original: '020 7946 0958', type: 'PHONE' },
    { placeholder: '[COMPANY_1]', original: 'call 020 7946 0958', type: 'COMPANY' },
    { placeholder: '[COMPANY_2]', original: 'Northmere', type: 'COMPANY' }
  ];
  assert.equal(
    restoreValue('[COMPANY_2]: [PHONE_1], [COMPANY_1]', vault, ['PHONE']),
    'Northmere: [PHONE_1], [COMPANY_1]'
  );
});
