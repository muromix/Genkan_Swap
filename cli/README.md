# genkan for the command line

This CLI runs on your own computer with the development server. It is not part of the hosted app. It uses the same `genkan()` function and review screen as the web demo. **Detection, review, and sending all happen in Chrome.** Node never calls Firebase AI Logic: without Chrome's on-device model, the SDK would send the original text to the cloud, even with `ONLY_ON_DEVICE`.

日本語の説明は、[この後](#日本語)にあります。

## Use

1. Set up the project as described in the [main README](../README.md#set-up), including the App Check debug token, and run `npm run dev`.
2. In another terminal, run one of these:

   ```bash
   cat data.json | node cli/genkan.mjs "What you want"
   node cli/genkan.mjs "What you want" --file data.json
   ```

3. Chrome opens the review screen. Check the prompt, then press Send. **The command waits until you do.** There is no option to skip the review.
4. The restored result is printed to standard output.

- **In Windows PowerShell, use `--file`.** PowerShell 5.1 can change non-English text in a pipe to `?`, and the CLI cannot detect this.
- The CLI opens your usual Chrome. If Gemini Nano is not available there, only the rules and manual masking work. To use another Chrome, add `--no-open` and open the printed address there. The address contains a secret, so do not share it.
- To try a fictional invoice email: `node cli/genkan.mjs "List suspicious cues and how to verify them." --file cli/examples/invoice-email.txt --keep-masked "PHONE,EMAIL,URL,BANK,CARD"`
- Run the command once for each record. Each record needs its own review.
- Run `node cli/genkan.mjs --help` to see all options.

| Exit code | Meaning |
|---|---|
| 0 | Done. Standard output has only the result (except with `--help`); messages go to standard error |
| 1 | Not started, or a mistake in the options or data. Nothing was sent |
| 2 | The reply did not pass the check. Nothing was restored; the reply, with IDs, goes to standard error |
| 3 | Cancelled in Chrome. Nothing was sent |
| 4 | A field name contains personal data. Nothing was sent |
| 5 | It failed, timed out, or was stopped after Chrome received the job. **If you had pressed Send, the approved prompt may have been sent** |

## How it stays local

- Each run opens a receiver for one job on a free port at `127.0.0.1`, and closes it when the run ends. The CLI does not write the data or result to files.
- Every request must have the exact address (`Host`), the review page as its source (`Origin`), and a new random secret. Chrome's `OPTIONS` check before a request does not carry the secret, so only the first two are checked there. The job is given out once, and only one result is accepted.
- The secret follows `#` in the address, so it is not sent to a web server. The page removes it from the address bar after reading it.
- **If the CLI stops, the page closes the review and blocks later sending.** The page checks about once a second, so a prompt may still be sent if you press Send just after the CLI stops.
- The review page works only at `http://localhost`, with the development server. The production build does not include it.

**Limits:** The CLI cannot protect data from other software on the same computer. When the CLI opens Chrome, the secret is part of Chrome's start command, so software running as the same user may be able to see it. The result contains real values, so be careful where you save it.

**Tested:** `npm test` covers the receiver, options, and input. On Windows, we also tested the complete CLI and review flow in real Chrome, with a simulated on-device model and cloud. With version 1, one fictional invoice email also worked from start to finish with real Gemini Nano and cloud Gemini; a test script pressed Send after checking the prompt. We have not tested macOS, Linux, or automatically opening your usual Chrome.

---

## 日本語

自分の PC で、開発サーバーと一緒に使う CLI です。公開サイトには入っていません。画面のデモと同じ `genkan()` と確認画面を使い、**検出、確認、送信はすべて Chrome で行います。** Node から Firebase AI Logic は呼びません（Chrome の端末内モデルがないと、SDK は `ONLY_ON_DEVICE` でも元の文面をクラウドに送ろうとするため）。

### 使い方

1. [メインの README](../README.md#set-up) のとおりに準備し（App Check のデバッグトークンも必要）、`npm run dev` を起動します。
2. 別のターミナルで、次のどちらかを実行します。

   ```bash
   cat data.json | node cli/genkan.mjs "頼みたいこと"
   node cli/genkan.mjs "頼みたいこと" --file data.json
   ```

3. Chrome で確認画面が開きます。送る文を確認し、送信ボタンを押します。**押すまで、コマンドは待ちます。** 確認を省く設定はありません。
4. 実値に戻した結果が、標準出力に出ます。

- **Windows PowerShell では `--file` を使ってください。** PowerShell 5.1 のパイプでは、日本語が `?` に変わることがあり、CLI では気づけません。
- 普段使う Chrome が開きます。**その Chrome で Nano を使えないと、規則と手作業だけで伏せることになります。** 別の Chrome を使うときは `--no-open` を付け、表示されたアドレスをそこで開きます。アドレスには合言葉が入っているので、ほかの人に渡さないでください。
- 複数件は、1件ずつ実行します（1件ごとに確認が必要）。設定の一覧は `--help` で見られます。

| コード | 意味 |
|---|---|
| 0 | 完了。標準出力に出るのは結果だけ（`--help` を除く）。案内は標準エラーに出す |
| 1 | 始められなかった、または設定やデータの誤り。送っていない |
| 2 | 照合に合格しなかった。実値に戻さず、ID のままの返事を標準エラーに出す |
| 3 | Chrome でやめた。送っていない |
| 4 | 項目名に個人情報があるので、送らなかった |
| 5 | Chrome に仕事を渡した後で、失敗、時間切れ、または停止した。**送信ボタンを押していれば、送った可能性がある** |

### 安全の決まりと限界

- 実行のたびに、その1件だけの受付を `127.0.0.1` で開き、終わったら閉じます。データも結果もファイルに保存しません。
- 宛先、呼び出し元、毎回作る合言葉を確かめます（Chrome が先に送る `OPTIONS` では、宛先と呼び出し元だけ）。仕事を渡すのも、結果を受け取るのも一度だけです。
- **CLI が止まると確認画面を閉じ、その後は送れないようにします。** 確かめるのは約1秒ごとなので、止まった直後に送信ボタンを押すと、送られる可能性があります。
- 同じ PC で動くほかのソフトからは守れません。合言葉は Chrome の起動時の引数に入るため、同じ利用者のソフトから見えることがあります。結果には実値が入るので、保存先にも気を付けてください。
- **確かめたこと：** `npm test` で、受付、設定、入力を確かめました。Windows では、模擬の端末内モデルとクラウドを使い、本物の Chrome で CLI から確認画面までを通して確かめました。版1では、架空の請求メール1件を、本物の Nano とクラウドでも最後まで試しました（確認用スクリプトが送る文を点検し、送信ボタンを押しました）。
- **未確認：** 普段使う Chrome の自動起動、macOS と Linux。
