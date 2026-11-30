# Genkan Swap

**One reviewed entrance between your business system and cloud AI.** Built with **Firebase AI Logic** (`firebase/ai`) and **Firebase App Check** for `#BuildHybridAI 2026`.

**Watch the demo (2:46):** https://youtu.be/xhJp3Gkl-Rs

**Try the demo:** https://genkan-swap.web.app (desktop Chrome with Gemini Nano; use only the fictional demo records). See [how to turn on Gemini Nano 4](#turn-on-gemini-nano-4).

**For teams that need a person to approve data before it goes to cloud AI.** `genkan()` puts that step into one function for support, meetings, invoices, and other text or JSON tasks. No option skips it.

| 1. A person reviews the exact prompt | 2. Real values are restored on the device |
|---|---|
| ![Review screen: a local lookup table next to the exact masked prompt that will be sent](docs/review.png) | ![Result: the cloud reply has only IDs, and the restored reply has the real names](docs/result.png) |

*Fictional data, recorded on the hosted app with the Gemini Nano 4 setting. A script checked the prompt and pressed Send. Normally, a person does this.*

## For judges: requirements and where to check them

| Hackathon requirement | What this project does, and where to check |
|---|---|
| **Generative AI app built with Firebase AI Logic** | All AI inference uses `firebase/ai`. It is **imported and called at runtime**, both [on the device](src/ai-pipeline.js#L149) and [in the cloud](src/cloud.js#L14). The Prompt API is used directly only to check whether the model is available |
| **Platform: Web (Chrome) with Gemini Nano 4 through Firebase AI Logic** | [`generateOnDevice()`](src/ai-pipeline.js#L149) uses `InferenceMode.ONLY_ON_DEVICE`. We [turned on](#turn-on-gemini-nano-4) **Gemma 4 for Built-in AI**, as the hackathon FAQ says, to [score the app](#third-test-this-app-version-5-with-gemini-nano-4) and record the demo. Chrome chooses the model. Its records after scoring and recording showed only `prompt_api_gemma4` for the Prompt API |
| **Hybrid inference** | Detection runs only on the device. Open-ended tasks run in the cloud with [`InferenceMode.ONLY_IN_CLOUD`](src/cloud.js#L14), but only after a person approves the prompt |
| **Firebase App Check** | [`initializeAppCheck()`](src/ai-pipeline.js#L87). The hosted app uses reCAPTCHA Enterprise |
| **Demo video** | [Public on YouTube](https://youtu.be/xhJp3Gkl-Rs): 2:46, in English with English captions. It shows the hosted app running in Chrome |
| **Working project, free to test** | https://genkan-swap.web.app (no login). Use only the fictional demo records. To run the code, see [Set up](#set-up) |
| **Source code, assets, and instructions** | All of them are in this repository. Add your own Firebase settings to run the code. No API keys or tokens are included |
| **New project** | We built all of our own app code during the submission period and did not reuse our older code. It uses the open-source `firebase` package and Vite |
| **English and open source** | The app, this README, and the main instructions are in English (the app also has Japanese). [MIT License](LICENSE) |

**Judging criteria**

| Criterion | What to look at |
|---|---|
| **Technological Implementation** | Several on-device Gemini Nano passes, local rules, rechecks, and one on-device retry after a failed call. [Three safeguards](#finding-personal-data) stop on-device calls from falling back to the cloud. Run the tests with `npm test` |
| **Design** | One flow from a business record to a restored result. People can mask or unmask text before sending. Send stays off after changes or when values need checking. [Review](#review) |
| **Potential Impact** | It is for teams that need a person to approve data before it goes to cloud AI. One function handles the customer inquiry, meeting notes, and invoice email demos. It handles only text and JSON. [Known limits](#known-limits) |
| **Quality of the Idea** | It splits the work by **what may leave the device**, not only by speed or whether the device is online. The cloud works with IDs, and the device restores the real values. We also report [the weak results](#measured-results) |

## What it does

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

- **Gemini Nano** (`InferenceMode.ONLY_ON_DEVICE`) looks for people, for organizations, and for addresses, IDs, and bank details, in three separate passes. Text with Japanese characters also gets two passes with Japanese instructions, for people and organizations. Other text gets one more pass for names that are easy to miss, such as names written only in lowercase. Nano then rechecks the masked text until it finds nothing new, up to four times. Finally, it labels each capitalized word that is still visible as a person, a company, or something else. This last step mainly helps with English.
- **Local rules** find emails, phone numbers, URLs, amounts, bank and card numbers, birth dates, API keys, passwords, and other structured values. They also cover Japanese addresses from a prefecture, city, ward, or county name to the block number, values after some field names, and some disguised contacts, such as `name [at] example [dot] com` and phone numbers written as words. Zero-width and other invisible characters are ignored when searching for values, and are masked together with the value around them. Other dates are not targeted, so deadlines can stay visible.
- **If a call to the on-device model fails, the app tries it once more on the device.** If an answer has the wrong form, the app asks once more. It never sends these calls to the cloud. If it still fails, detection does not finish.
- **If detection does not finish** (an error, an unexpected answer, new values in the last recheck, or no Gemini Nano), the review shows a warning. Sending stays off until the person confirms that they checked the prompt. If the app cannot find a reported value in the text, or Gemini Nano reports that a JSON field name may be personal data, the person must check that too.
- **On-device detection is kept from falling back to the cloud.** In `@firebase/ai` 2.16.0, if `window.LanguageModel` is missing, the SDK calls the cloud *even with* `ONLY_ON_DEVICE`. We reproduced this in Chrome with network requests blocked. So for on-device calls, the app checks that the model is available first, points any cloud request to an address that cannot resolve (`.invalid`), and confirms that the answer came from the device.

### Review

- The screen shows the full prompt, including the fixed instructions. **That exact text is sent.** You can mask more text or unmask values before sending.
- The buttons that mask, unmask, mark a value as checked, and send, and the confirmation checkbox, ignore clicks made by page scripts. Cancel has the initial focus, so pressing Enter by accident does not send. After any change, Send stays off for one second.
- The screen, including the lookup table, is removed from the page when it closes. The app does not save records, prompts, replies, or lookup tables.

### JSON

Field names, order, and structure do not change; only text and number values can be masked. A masked number is sent as text. Field names give Gemini Nano extra context. Field names cannot be masked. If one matches a rule for personal data or contains a value masked elsewhere, in any form that was masked (such as a first name alone), the request is blocked. The names of empty fields are checked too.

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

All options are optional. If a field name contains dots, use the full name in `fields`: `customer.company` matches both a `company` field inside `customer` and a field named `customer.company`. Only one request can run at a time, so process several records one by one; each one has its own review and lookup table. Invalid data or options throw a `TypeError` before detection starts.

| `status` | Meaning | Sent? |
|---|---|---|
| `done` | The reply passed the check. `output` has the restored values | Yes |
| `needs_review` | The reply failed the check, even after retries. Nothing was restored | Yes |
| `cancelled` | The person cancelled the review | No |
| `blocked` | A field name contains personal data | No |
| `error` | The request failed, or took longer than 60 seconds. The prompt may have left the device, so it is treated as sent | Treated as sent |

Types: `PERSON`, `COMPANY`, `EMAIL`, `PHONE`, `URL`, `ADDRESS`, `BANK`, `CARD`, `AMOUNT`, `DATE` (birth dates), and `ID`.

**Checking suspicious messages:** The invoice demo uses `keepMasked` for contacts, URLs, bank accounts, and card numbers, because they may belong to a scammer. The type found by AI can be wrong, so the app also checks each value itself before restoring it. If any part of a value was found as a `keepMasked` type, or the same value has that type somewhere else, it is not restored. Official reporting sites come from a fixed list, never from AI.

## Command line (development only)

The [CLI](cli/README.md) uses the same `genkan()` function and review screen in Chrome. It runs on your computer with the development server, and is not part of the hosted app. Automated tests run the complete CLI and review flow in real Chrome, with a simulated on-device model and cloud. With version 1, one fictional invoice email also worked from start to finish with real Gemini Nano and cloud Gemini on Windows.

```bash
cat data.json | node cli/genkan.mjs "What you want"
node cli/genkan.mjs "What you want" --file data.json   # use this in Windows PowerShell
```

## Measured results

**The score for this app is 27 of 975 (2.8%).** The 7 of 975 (0.7%) in the second test is for an earlier version. Both tests happen to have 975 values in total, but they used different records, models, and app versions. **Do not compare the rates.**

| | Values left fully visible | Version | Model | Records | Tries |
|---|---|---|---|---|---|
| **Third test: this app** | **27 of 975 (2.8%)** | **5** | Gemini Nano 4 setting | 40 new records | 120 |
| Second test: earlier version | 7 of 975 (0.7%) | 2 | `v3Nano` | 40 other records | 119 (one was left out) |

All results below cover detection only, **before the human review**. All test records are fictional and were written by AI. They were run on real Gemini Nano, on one computer (Chrome 158, RTX 5060 Ti). They are not real business data. "Text masked by mistake" counts selected phrases that should have stayed visible. Some expected values may include ordinary words next to a name, so the "partly visible" counts are upper limits.

**Gemini Nano versions:** The app does not choose the Nano version; Chrome does. The [hackathon FAQ](https://firebasehybridaihackathon.devpost.com/details/faqs) says to turn on **Gemma 4 for Built-in AI** to use Gemini Nano 4 in Chrome. The third test used this setting. Chrome called the model `Optimization Guide On-Device Gemma4 Model` (2026.11.3.1140). The first and second tests did not use this setting. On our test computer, Chrome used a model labeled `v3Nano`.

### Third test: this app (version 5) with Gemini Nano 4

**This app uses version 5.** We scored it **once**, with **Gemma 4 for Built-in AI** turned on, on 40 new records written by Gemini (24 text and 16 JSON), with three tries each.

- We chose version 5 before scoring, using separate tuning messages. Versions 3 and 4 were development versions, so we did not score them.
- We have not opened the new records or used them for tuning. We recorded their hash and the hash of version 5 before scoring. Neither changed during scoring, and we have not changed the detection or masking code since then.
- Chrome's records before and after scoring showed `prompt_api_gemma4` as the only Prompt API model used. There were no signs that `v3Nano` had been loaded. Chrome does not report the model for each try, so this is not a check of every try.

| Records (tries) | Values left fully visible | Partly visible | Text masked by mistake | Detection not finished | Median / longest time |
|---|---|---|---|---|---|
| English text (36) | **0 of 291** | 0 | 10 of 171 (5.8%) | 0 | 6.9 s / 90 s |
| English JSON (24) | **12 of 201 (6.0%)** | 0 | 11 of 111 (9.9%) | 0 | 6.9 s / 89 s |
| Japanese text (36) | **0 of 282** | 0 | 11 of 168 (6.5%) | 0 | 7.2 s / 12.1 s |
| Japanese JSON (24) | **15 of 201 (7.5%)** | 0 | 8 of 108 (7.4%) | 0 | 7.4 s / 11.8 s |
| **All English (60)** | **12 of 492 (2.4%)** | 0 | 21 of 282 (7.4%) | 0 | 6.9 s / 90 s |
| **All Japanese (60)** | **15 of 483 (3.1%)** | 0 | 19 of 276 (6.9%) | 0 | 7.3 s / 12.1 s |
| **All (120)** | **27 of 975 (2.8%)** | 0 | 40 of 558 (7.2%) | 0 | 7.2 s / 90 s |

- **All 27 missed values were in JSON** (27 of 402, 6.7%). In 21 of 120 tries, at least one value was fully visible, and the "detection did not finish" warning did not appear. **A person must check the whole prompt, even when there is no warning.**
- 24 values needed a person's check.
- Some tries were slow: the longest took 90 seconds.
- The on-device model returned an error 21 times. One retry fixed each error. The retry for an answer in the wrong form was not needed in this test.
- No records or tries were left out, and no cloud AI calls were made.
- **Do not compare these rates with the first two tests.** The records, model, and app version are different.

### Second test: earlier versions 1 and 2, not this app (v3Nano)

**Versions 1 and 2 are earlier versions.** After the first test (below), we opened its 30 messages, used them for tuning, and built version 2. We then compared both versions **once** on 40 new records written by Gemini (24 text and 16 JSON), with three tries each.

- We wrote the rules and the scoring script before opening the new records or running either version on them. We did not open the records or use them for tuning. We recorded the hashes of version 2 before scoring and did not change either version while it ran.
- Both versions ran on the same record one after the other, and the version that went first alternated.
- **We chose the version using this same test.** Our rule was to use version 2 unless it left more values fully visible than version 1. Because of this, version 2's score may look slightly better than its real accuracy. We will not run a third test on these records.

| Records (tries) | Version | Values left fully visible | Partly visible | Text masked by mistake | Detection not finished | Median / longest time |
|---|---|---|---|---|---|---|
| English text (36) | 1 | 0 of 315 | 3 | 23 of 198 (11.6%) | 0 | 7.6 s / 44.0 s |
| | **2** | **0 of 315** | 2 | 19 of 198 (9.6%) | 0 | 6.5 s / 30.0 s |
| English JSON (24) | 1 | 24 of 171 (14.0%) | 0 | 23 of 105 (21.9%) | 1 | 5.2 s / 11.0 s |
| | **2** | **3 of 171 (1.8%)** | 0 | 8 of 105 (7.6%) | 0 | 4.9 s / 8.5 s |
| Japanese text (36) | 1 | 2 of 315 (0.6%) | 3 | 8 of 192 (4.2%) | 0 | 4.0 s / 26.9 s |
| | **2** | **1 of 315 (0.3%)** | 1 | 10 of 192 (5.2%) | 0 | 5.4 s / 26.1 s |
| Japanese JSON (23) | 1 | 24 of 174 (13.8%) | 0 | 4 of 93 (4.3%) | 0 | 4.7 s / 7.4 s |
| | **2** | **3 of 174 (1.7%)** | 0 | 9 of 93 (9.7%) | 1 | 5.9 s / 8.2 s |
| **All English (60)** | 1 | 24 of 486 (4.9%) | 3 | 46 of 303 (15.2%) | 1 | 6.7 s / 44.0 s |
| | **2** | **3 of 486 (0.6%)** | 2 | 27 of 303 (8.9%) | 0 | 6.3 s / 30.0 s |
| **All Japanese (59)** | 1 | 26 of 489 (5.3%) | 3 | 12 of 285 (4.2%) | 0 | 4.3 s / 26.9 s |
| | **2** | **4 of 489 (0.8%)** | 1 | 19 of 285 (6.7%) | 1 | 5.7 s / 26.1 s |
| **All (119)** | 1 | 50 of 975 (5.1%) | 6 | 58 of 588 (9.9%) | 1 | 5.1 s / 44.0 s |
| | **2** | **7 of 975 (0.7%)** | 3 | 46 of 588 (7.8%) | 1 | 5.9 s / 30.0 s |

- **Version 2 still misses values.** In 7 of 119 tries, at least one value was fully visible (version 1: 35). If we also count partly visible values, it was 10 of 119 (version 1: 40).
- **Version 2 is worse in two ways for Japanese:** it masked more text by mistake (19 instead of 12) and took longer (median 5.7 s instead of 4.3 s).
- Most of the improvement came from JSON (48 fully visible values down to 6). For text, the number went from 2 to 1.
- Values left visible when detection did not finish are included. There was one in version 1 and none in version 2. Each version had 13 values that needed a person's check.
- **One try was left out for both versions**, because version 2 returned no result. It was a Japanese JSON record. We do not know the cause. That record had no values to hide, so this did not change the number of visible values or which version we chose.
- No records were left out because of their format, and no cloud AI calls were made. We did not change the detection or masking code of version 2 after scoring it. Later versions changed this code. We made one small change to the reply check, which was not part of this test.
- **Tuning results are not a measure of accuracy.** On the tuning messages, the final version 2 code left 0 of 960 values fully visible in English and 0 of 396 in Japanese. The scored results were worse.

### First test: earlier version 1, not this app (v3Nano)

We wrote the scoring script before the final round of tuning, then froze version 1 and scored it once. The 30 short text messages were written by AI: 10 by Claude, which also wrote this code, and 20 by Gemini. They were not used for tuning or run on Gemini Nano before scoring, and the Gemini messages were not opened before then. Each message was tested three times. JSON was not scored.

| Messages | Values left fully visible | Tries with no fully visible value | Text masked by mistake | Values needing a person's check | Median / longest time |
|---|---|---|---|---|---|
| English, by Claude (10) | 0 of 177 | 30 of 30 | 11 of 207 (5.3%) | 4 | 5.4 s / 8.0 s |
| English, by Gemini (15) | 5 of 330 (1.5%) | 40 of 45 | 51 of 246 (20.7%) | 1 | 5.8 s / 8.6 s |
| **All English (25)** | **5 of 507 (1.0%)** | **70 of 75** | 62 of 453 (13.7%) | 5 | 5.5 s / 8.6 s |
| **Japanese, by Gemini (5)** | **9 of 111 (8.1%)** | **7 of 15** | 11 of 75 (14.7%) | 10 | 4.2 s / 7.0 s |

Another 9 English values and 7 Japanese values were only partly visible. If we also count these, every value was fully hidden in 64 of 75 English tries and 4 of 15 Japanese tries. No try had a detection error, and no cloud AI calls were made. Five Japanese messages are too few for a reliable rate. The first and second tests use different records, so their rates cannot be compared directly.

### Attack examples

We also tried 11 short fictional examples, three times each. They included text telling the detector to find nothing, disguised contacts, and a fake ID. In the last run of version 2, none of the values we checked were left fully visible, and detection did not finish in one of the 33 tries. With Gemini Nano 4, version 5 left one value fully visible in each of two tries. Detection finished in all 33 tries. **We also used these examples for tuning, so they do not show how well it handles new attacks.** Early development versions missed a birth date in three of three tries and an API key in one of three, so we added rules for both.

## Known limits

- **Automatic detection misses some values, especially in JSON.** In our third test, every missed value was in JSON, and the app did not warn that detection had not finished. The human review is essential in every language, but people can miss things too.
- **Detection can mask too much or choose the wrong type**, for example by treating a date as a company. In our third test, this happened to 40 of 558 selected phrases. This can make the cloud reply worse. You can unmask these values during review.
- **`keepMasked` can keep more values masked than you asked for.** If any part of a value matches a listed type, the whole value stays masked. For example, with `BANK`, the invoice number `INV-2026-7731` is not restored, because the rules also treat its eight digits as a possible account number.
- **The reply check cannot find** a real value guessed without an ID, or two valid IDs that were swapped. A missing ID is not treated as an error, because many tasks do not use every ID.
- **Masking does not guarantee anonymity.** The remaining details may still identify someone. Do not use it for content that is sensitive by itself, such as medical history. It also does not suit tasks that need the real values.
- **It handles only text and JSON data**, not images, PDFs, or audio.
- **Performance will vary** with the device, Chrome version, and Nano version. We measured it on one computer. With Gemini Nano 4, the slowest scored tries took about 90 seconds. We did not measure how many values version 5 misses with `v3Nano`.

## Security and privacy

- **Firebase AI Logic:** All AI calls, on the device and in the cloud, use `firebase/ai`. The Prompt API is used directly only to check whether the on-device model is available.
- **App Check:** The hosted app is set up to use reCAPTCHA Enterprise; enforcement is managed in Firebase. The badge shows that App Check is set up in the app, not that a request was verified. Debug tokens are used only by the development server.
- **Use only the fictional demo records.** This demo uses the Gemini Developer API free tier, where Google may use submitted content to improve its products. AI monitoring is off for this project. Before using real data, review your own data policy and choose a suitable service and settings.
- **Browser translation is turned off for this page**, because translation could send visible text, including the lookup table, to another service. Browser extensions and other tools may ignore this setting.
- **Record values and AI replies are shown as plain text**, never as HTML or clickable links.

## Set up

You need desktop Chrome with Gemini Nano for AI detection. Without it, only the rules and manual masking work, and you must confirm that you checked the prompt before sending. The first model download may take several gigabytes and some time.

### Turn on Gemini Nano 4

1. Open `chrome://flags` in desktop Chrome.
2. Search for **Gemma 4 for Built-in AI**, choose **Enabled**, and relaunch Chrome.
3. Open the demo and run a record. The first run may download a model of several gigabytes.

This is the method in the [hackathon FAQ](https://firebasehybridaihackathon.devpost.com/details/faqs). On-device AI works only in Chrome versions and on devices that support Nano. The "On-Device Nano Ready" badge does not show the Nano version.

### Run the code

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
