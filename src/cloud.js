/**
 * Send one reviewed prompt to the cloud model through Firebase AI Logic.
 * Only genkan() calls this, after the person approved this exact string.
 * 確認済みのプロンプトを 1 回、Firebase AI Logic でクラウドに送ります。
 * 人がこの文字列を承認した後に、genkan() だけが呼びます。
 */
import { getApp } from 'firebase/app';
import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode } from 'firebase/ai';
import { initFirebaseAI } from './ai-pipeline.js';

const CLOUD_MODEL = import.meta.env.VITE_CLOUD_MODEL || 'gemini-3.5-flash-lite';
const TIMEOUT_MS = 60000;

export async function sendReviewedPrompt(prompt, { output }) {
  // Sets up App Check before the first request / 最初の送信の前に App Check を準備する
  initFirebaseAI();
  const model = getGenerativeModel(
    getAI(getApp(), { backend: new GoogleAIBackend() }),
    {
      mode: InferenceMode.ONLY_IN_CLOUD,
      inCloudParams: {
        model: CLOUD_MODEL,
        ...(output === 'json' && { generationConfig: { responseMimeType: 'application/json' } })
      }
    },
    { timeout: TIMEOUT_MS }
  );
  const result = await model.generateContent(prompt);
  return result.response.text();
}
