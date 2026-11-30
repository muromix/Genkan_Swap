/**
 * Read the command line and the input. No network, no files written.
 * コマンドの引数と入力を読みます。通信もファイルへの保存もしません。
 */
export const USAGE = `Usage:
  cat data.json | node cli/genkan.mjs "what you want"
  node cli/genkan.mjs "what you want" --file data.json

Chrome opens a review screen. Nothing is sent until a person checks the prompt and presses Send.
There is no option to skip the review.

Options:
  --file <path>          Read the data from a file instead of standard input (UTF-8)
  --text                 Treat the data as text, even if it is valid JSON
  --field <path>=<TYPE>  Always mask this JSON field (can be repeated), such as customer.company=COMPANY
  --keep <word>          Leave this word visible (can be repeated)
  --keep-masked <TYPES>  Never restore these types, separated by commas, such as PHONE,EMAIL,URL,BANK,CARD
  --output <text|json>   Shape of the result (default: text)
  --timeout <minutes>    Stop waiting after this time (default: 30)
  --no-open              Print the review address instead of opening Chrome
  --help                 Show this help

Exit codes:
  0 done / 1 not started, or a usage error / 2 needs review (nothing restored) / 3 cancelled /
  4 blocked / 5 failed or stopped after Chrome received the job (the approved prompt may have been sent)
`;

export const MAX_INPUT_BYTES = 1024 * 1024;

export class UsageError extends Error {}

export function parseArgs(argv) {
  const parsed = {
    request: '',
    file: '',
    asText: false,
    open: true,
    help: false,
    timeoutMinutes: 30,
    options: { fields: {}, keep: [], keepMasked: [], output: 'text' }
  };
  const words = [];
  const args = [...argv];
  const next = (name) => {
    const value = args.shift();
    if (value === undefined || value === '') throw new UsageError(`${name} needs a value.`);
    return value;
  };

  while (args.length > 0) {
    const arg = args.shift();
    if (arg === '--help') parsed.help = true;
    else if (arg === '--text') parsed.asText = true;
    else if (arg === '--no-open') parsed.open = false;
    else if (arg === '--file') parsed.file = next(arg);
    else if (arg === '--keep') parsed.options.keep.push(next(arg));
    else if (arg === '--keep-masked') {
      parsed.options.keepMasked.push(...next(arg).split(',').map((type) => type.trim().toUpperCase()));
    } else if (arg === '--output') parsed.options.output = next(arg);
    else if (arg === '--field') {
      const value = next(arg);
      const at = value.lastIndexOf('=');
      if (at < 1 || at === value.length - 1) throw new UsageError('--field must look like customer.company=COMPANY.');
      parsed.options.fields[value.slice(0, at)] = value.slice(at + 1).toUpperCase();
    } else if (arg === '--timeout') {
      parsed.timeoutMinutes = Number(next(arg));
      if (!(parsed.timeoutMinutes > 0 && parsed.timeoutMinutes <= 1440)) {
        throw new UsageError('--timeout must be between 0 and 1440 minutes.');
      }
    } else if (arg.startsWith('--')) throw new UsageError('Unknown option. Run with --help.');
    else words.push(arg);
  }

  if (parsed.help) return parsed;
  // One quoted request only, so a forgotten quote cannot change the request silently
  // 引用符を忘れて頼みごとが変わらないように、1 つだけ受け付ける
  if (words.length !== 1 || !words[0].trim()) throw new UsageError('Write what you want as one quoted text.');
  parsed.request = words[0].trim();
  return parsed;
}

/** Decode strictly, so broken characters are never sent by accident. / 壊れた文字を誤って送らないように、厳密に読みます */
export function parseInput(bytes, { asText }) {
  if (bytes.length > MAX_INPUT_BYTES) throw new UsageError('The data is larger than 1 MB.');
  let text;
  try {
    // TextDecoder also removes a byte order mark / BOM も取り除かれる
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new UsageError('The data is not UTF-8. In Windows PowerShell, use --file instead of a pipe.');
  }
  if (!text.trim()) throw new UsageError('The data is empty.');
  if (asText) return text;
  try {
    const value = JSON.parse(text);
    return value !== null && typeof value === 'object' ? value : text;
  } catch {
    return text;
  }
}
