import { GoogleGenAI, type Schema } from '@google/genai';

export function isGeminiConfigured(): boolean {
  const key = (process.env.GEMINI_API_KEY ?? '').trim();
  if (!key) return false;
  if (key === 'MY_GEMINI_API_KEY' || key.startsWith('YOUR_')) return false;
  return true;
}

export function createGeminiClient(): GoogleGenAI | null {
  if (!isGeminiConfigured()) return null;
  return new GoogleGenAI({
    apiKey: (process.env.GEMINI_API_KEY ?? '').trim(),
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function withGeminiRetry<T>(fn: () => Promise<T>): Promise<T> {
  const delays = [0, 500, 1200];
  let lastErr: unknown;
  for (let i = 0; i < delays.length; i++) {
    if (delays[i]! > 0) await sleep(delays[i]!);
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (!/503|UNAVAILABLE|429|RESOURCE_EXHAUSTED|high demand/i.test(msg)) {
        throw err;
      }
    }
  }
  throw lastErr;
}

export async function generateGeminiJson<T>(params: {
  systemInstruction: string;
  prompt: string;
  schema: Schema;
}): Promise<{ data: T; tokensUsed: number; latencyMs: number }> {
  const ai = createGeminiClient();
  if (!ai) {
    throw new Error('GEMINI_API_KEY is not configured.');
  }

  return withGeminiRetry(async () => {
    const started = performance.now();
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: params.prompt,
      config: {
        systemInstruction: params.systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: params.schema,
      },
    });
    const latencyMs = Math.round(performance.now() - started);
    const tokensUsed = Number(response.usageMetadata?.totalTokenCount ?? 0);
    const raw = (response.text ?? '').trim();
    if (!raw) throw new Error('Gemini returned empty JSON output.');
    return {
      data: JSON.parse(raw) as T,
      tokensUsed,
      latencyMs,
    };
  });
}

export async function generateGeminiText(params: {
  systemInstruction: string;
  prompt: string;
}): Promise<{ text: string; tokensUsed: number; latencyMs: number }> {
  const ai = createGeminiClient();
  if (!ai) {
    throw new Error('GEMINI_API_KEY is not configured.');
  }

  return withGeminiRetry(async () => {
    const started = performance.now();
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: params.prompt,
      config: {
        systemInstruction: params.systemInstruction,
      },
    });
    const latencyMs = Math.round(performance.now() - started);
    const tokensUsed = Number(response.usageMetadata?.totalTokenCount ?? 0);
    return {
      text: (response.text ?? '').trim(),
      tokensUsed,
      latencyMs,
    };
  });
}

export async function analyzeImageWithGemini(params: {
  mimeType: string;
  base64Data: string;
  prompt: string;
  systemInstruction: string;
}): Promise<{ text: string; tokensUsed: number; latencyMs: number }> {
  const ai = createGeminiClient();
  if (!ai) {
    throw new Error('GEMINI_API_KEY is not configured.');
  }

  return withGeminiRetry(async () => {
    const started = performance.now();
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: params.mimeType,
              data: params.base64Data,
            },
          },
          { text: params.prompt },
        ],
      },
      config: {
        systemInstruction: params.systemInstruction,
      },
    });
    const latencyMs = Math.round(performance.now() - started);
    const tokensUsed = Number(response.usageMetadata?.totalTokenCount ?? 0);
    return {
      text: (response.text ?? '').trim(),
      tokensUsed,
      latencyMs,
    };
  });
}
