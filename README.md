# Genkan Swap

**One reviewed entrance between your business system and cloud AI.** Built with **Firebase AI Logic** (`firebase/ai`) and **Firebase App Check** for `#BuildHybridAI 2026`.

*Genkan* (玄関) is the entrance of a Japanese home, where you take off your shoes before going inside. Here, personal data is swapped for IDs before a request goes out, and swapped back when the reply comes in.

```js
const result = await genkan(data, 'What you want');
if (result.status === 'done') show(result.output);
```

Many teams cannot use cloud AI because their everyday records contain personal data. `genkan()` gives different tasks the same entrance. Pass it text or JSON and a request, with no separate masking code for each task. The demo uses the same function to draft a customer reply, summarize meeting notes, and check suspicious invoice emails.

## How it works

| Step | What happens | Where |
|---|---|---|
| 1. Find | Gemini Nano and local rules look for personal data in both the data and the request | On this device |
| 2. Mask | Code, not AI, replaces each value found with an ID such as `[PERSON_1]`. The lookup table stays in browser memory | On this device |
| 3. Review | **A person checks the exact prompt. This step cannot be turned off** | On this device |
| 4. Work | Cloud Gemini does the task. Only the approved prompt is sent to the model | Cloud |
| 5. Check | Code checks the IDs and the reply format. A broken reply is retried up to twice, with the same approved prompt | On this device |
| 6. Restore | Real values are put back only if the reply passes the check | On this device |

**Why hybrid?** Asking a cloud model "Is there personal data here?" would already send the personal data. Detection and restoring therefore stay on the device. Open-ended tasks need a larger model, so the approved prompt goes to the cloud.

### Finding personal data

- **Gemini Nano** (`InferenceMode.ONLY_ON_DEVICE`) looks for people, for organizations, and for addresses, IDs, and bank details, in three separate passes. It then rechecks the masked text until it finds nothing new, up to four times. Finally, it labels each capitalized word that is still visible as a person, a company, or something else. This last step mainly helps with English.
- **Local rules** find emails, phone numbers, URLs, amounts, bank and card numbers, birth dates, API keys, passwords, and other structured values. They also cover some disguised contacts, such as `name [at] example [dot] com` and phone numbers written as words. Other dates are not targeted, so deadlines can stay visible.
- **If detection does not finish** (an error, an unexpected answer, new values in the last recheck, or no Gemini Nano), the review shows a warning. Sending stays off until the person confirms that they checked the prompt. If the app cannot find a reported value in the text, or Gemini Nano reports that a JSON field name may be personal data, the person must check that too.
- **Detection never falls back to the cloud.** In `@firebase/ai` 2.16.0, if `window.LanguageModel` is missing, the SDK calls the cloud *even with* `ONLY_ON_DEVICE`. We reproduced this in Chrome with network requests blocked. So for on-device calls, the app checks that the model is available first, points any cloud request to an address that cannot resolve (`.invalid`), and confirms that the answer came from the device.

### Review

- The screen shows the full prompt, including the fixed instructions. **That exact text is sent.** You can mask more text or unmask values before sending.
- Clicks made by page scripts cannot send the prompt: the Send button accepts only real user input. Cancel has the initial focus, so pressing Enter by accident does not send.
- The screen, including the lookup table, is removed from the page when it closes. The app does not save records, prompts, replies, or lookup tables.

### JSON

Field names, order, and structure do not change; only text and number values can be masked. A masked number is sent as text. Field names give Gemini Nano extra context. Field names cannot be masked, so if one matches a rule for personal data or contains a value masked elsewhere, the request is blocked.

## API

```js
import { genkan } from './src/genkan.js';

const result = await genkan(ticket, 'Draft a reply to the customer.', {
  fields: { 'customer.company': 'COMPANY', 'items.*.owner': 'PERSON' }, // always mask
  keep: ['WorkDesk'],              // leave visible (values found by the pattern rules are still masked)
  keepMasked: ['PHONE', 'EMAIL'],  // never restore these types
  output: 'text'                   // or 'json'
});
```

All options are optional. Only one request can run at a time, so process several records one by one; each one has its own review and lookup table. Invalid data or options throw a `TypeError` before detection starts.

| `status` | Meaning | Sent? |
|---|---|---|
| `done` | The reply passed the check. `output` has the restored values | Yes |
| `needs_review` | The reply failed the check, even after retries. Nothing was restored | Yes |
| `cancelled` | The person cancelled the review | No |
| `blocked` | A field name contains personal data | No |
| `error` | The request failed, or took longer than 60 seconds. The prompt may have left the device, so it is treated as sent | Treated as sent |

Types: `PERSON`, `COMPANY`, `EMAIL`, `PHONE`, `URL`, `ADDRESS`, `BANK`, `CARD`, `AMOUNT`, `DATE` (birth dates), and `ID`.

**Checking suspicious messages:** The invoice demo uses `keepMasked` for contacts, bank accounts, and card numbers, because they may belong to a scammer. The type found by AI can be wrong, so the app also checks each value itself before restoring it. Official reporting sites come from a fixed list, never from AI.

## Command line (development only)

The [CLI](cli/README.md) uses the same `genkan()` function and review screen in Chrome. It runs on your computer with the development server, and is not part of the hosted app. Automated tests run the complete CLI and review flow in real Chrome, with a simulated on-device model and cloud. One fictional invoice email also worked from start to finish with real Gemini Nano and cloud Gemini on Windows.

```bash
cat data.json | node cli/genkan.mjs "What you want"
node cli/genkan.mjs "What you want" --file data.json   # use this in Windows PowerShell
```

## Measured results

We wrote the scoring script before the final round of tuning, then froze the detection code and scored it **once**, with real Gemini Nano (Chrome 158, RTX 5060 Ti). The 30 short, fictional text messages were written by AI: 10 by Claude, which also wrote this code, and 20 by Gemini. They were not used for tuning or run on Gemini Nano before scoring, and the Gemini messages were not opened during development. Each message was tested three times.

| Messages | Values left fully visible | Tries with no fully visible value | Text masked by mistake | Values needing a person's check | Median / longest time |
|---|---|---|---|---|---|
| English, by Claude (10) | 0 of 177 | 30 of 30 | 11 of 207 (5.3%) | 4 | 5.4 s / 8.0 s |
| English, by Gemini (15) | 5 of 330 (1.5%) | 40 of 45 | 51 of 246 (20.7%) | 1 | 5.8 s / 8.6 s |
| **All English (25)** | **5 of 507 (1.0%)** | **70 of 75** | 62 of 453 (13.7%) | 5 | 5.5 s / 8.6 s |
| **Japanese, by Gemini (5)** | **9 of 111 (8.1%)** | **7 of 15** | 11 of 75 (14.7%) | 10 | 4.2 s / 7.0 s |

- Counts cover all three tries. "Text masked by mistake" counts selected phrases that should have stayed visible.
- No try had a detection error, and no cloud AI calls were made. These results cover detection only, before the human review.
- **Some values were only partly visible:** 9 in English and 7 in Japanese, not included in the "fully visible" column. Some expected values may include ordinary words next to a name, so this is an upper limit. If we also count partly visible values, every value was fully hidden in 64 of 75 English tries and 4 of 15 Japanese tries.
- **Japanese results are weak, and five messages are too few for a reliable rate.** On the tuning messages, the final code left 0 of 387 values visible in English and 0 of 180 in Japanese. The scored results were worse, so the tuning results should not be used as a measure of accuracy.
- This is a small test on fictional messages, not real business data. JSON was not scored. We did not tune detection after scoring.

**Attack examples:** We also tried 11 short fictional examples, three times each. They included text telling the detector to find nothing, disguised contacts, and a fake ID. In the final run, none of the values we checked was left fully visible. **We also used these examples for tuning, so they do not show how well it handles new attacks.** Earlier versions missed a birth date in three of three tries and an API key in one of three, so we added rules for both.

## Known limits

- **Automatic detection misses some values.** The human review is essential, especially for Japanese, but people can miss things too.
- **Detection can mask too much or choose the wrong type**, for example by treating a date as a company. This can make the cloud reply worse. You can unmask these values during review.
- **The reply check cannot find** a real value guessed without an ID, or two valid IDs that were swapped. A missing ID is not treated as an error, because many tasks do not use every ID.
- **Masking does not guarantee anonymity.** The remaining details may still identify someone. Do not use it for content that is sensitive by itself, such as medical history. It also does not suit tasks that need the real values.
- **It handles only text and JSON data**, not images, PDFs, or audio.
- **Performance will vary** with the device and Chrome version. We measured it on one computer.

## Security and privacy

- **Firebase AI Logic:** All AI calls, on the device and in the cloud, use `firebase/ai`. The Prompt API is used directly only to check whether the on-device model is available.
- **App Check:** The hosted app is set up to use reCAPTCHA Enterprise; enforcement is managed in Firebase. The badge shows that App Check is set up in the app, not that a request was verified. Debug tokens are used only by the development server.
- **Use only the fictional demo records.** This demo uses the Gemini Developer API free tier, where Google may use submitted content to improve its products. AI monitoring is off for this project. Before using real data, review your own data policy and choose a suitable service and settings.
- **Browser translation is turned off for this page**, because translation could send visible text, including the lookup table, to another service. Browser extensions and other tools may ignore this setting.
- **Record values and AI replies are shown as plain text**, never as HTML or clickable links.

## Set up

You need desktop Chrome with Gemini Nano for AI detection. Without it, only the rules and manual masking work, and you must confirm that you checked the prompt before sending. The first model download may take several gigabytes and some time.

```bash
npm install
cp .env.example .env.local
# Add your Firebase web app config and App Check site key to .env.local.
# If you use reCAPTCHA Enterprise, also set VITE_APPCHECK_PROVIDER=recaptcha_enterprise
# For localhost only: put VITE_APPCHECK_DEBUG_TOKEN=... in .env.development.local, never in .env.local
npm run dev     # http://localhost:5174
npm test        # tests for masking, JSON, review order, reply checks, restoring, and the CLI
npm run build   # production files in dist/
```

| File | Role |
|---|---|
| `src/genkan.js` | The public `genkan()` function. It always uses the built-in review screen |
| `src/genkan-core.js` | Fixed order of steps, reply checks, retries, and restoring |
| `src/payload.js` | Combines the request and data for detection, and builds the prompt to send |
| `src/review.js` | Review screen |
| `src/ai-pipeline.js` | Firebase setup and on-device detection |
| `src/masking.js` | Rules, finding positions, and replacing values |
| `src/verify.js` | ID checks and restoring values |
| `src/cloud.js` | Sends the approved prompt with Firebase AI Logic |
| `src/main.js`, `src/demos.js` | Demo business system |
| `cli/` | Command-line tool and its review page (development only) |

## License

MIT License — see [LICENSE](./LICENSE).
