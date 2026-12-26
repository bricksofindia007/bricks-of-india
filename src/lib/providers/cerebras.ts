import type { Provider, ProviderCallInput, ProviderCallResult } from './types';
import { guardAiCall, recordAiCall } from '../spend-guard-pilot';
import { countPaidCall } from '../paid-calls';

const CEREBRAS_MODEL   = 'gpt-oss-120b'; // proven free-tier model; llama-3.3-70b is not available on free tier
const CEREBRAS_API_URL = 'https://api.cerebras.ai/v1/chat/completions';

export class CerebrasProvider implements Provider {
  readonly name = 'cerebras';

  constructor(private readonly apiKey: string) {}

  async call({ systemPrompt, userPrompt }: ProviderCallInput): Promise<ProviderCallResult> {
    // Pilot (flag off = no check, no count): refuse once today's Cerebras limit is reached.
    const guard = await guardAiCall('cerebras');
    if (!guard.allowed) throw new Error(`Cerebras not called: ${guard.reason}`);
    const body = JSON.stringify({
      model: CEREBRAS_MODEL,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user',   content: userPrompt   },
      ],
      max_tokens:  8192,  // reasoning model burns tokens on chain-of-thought before content; 2000 truncates
      temperature: 0.7,
    });

    const attempt = () => (countPaidCall(), fetch(CEREBRAS_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.apiKey}` },
      body,
      signal: AbortSignal.timeout(60_000),
    }));
    let res = await attempt();

    // Single 429 retry
    if (res.status === 429) {
      await new Promise(r => setTimeout(r, 5000));
      res = await attempt();
    }

    if (!res.ok) {
      const text       = await res.text().catch(() => '');
      const err        = new Error(`Cerebras ${res.status}: ${text.slice(0, 200)}`);
      (err as any).retryable  = res.status === 429 || res.status >= 500;
      (err as any).statusCode = res.status;
      throw err;
    }

    const json = await res.json() as {
      choices?: { message?: { content?: string } }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const text = json.choices?.[0]?.message?.content;
    if (!text) throw new Error('Cerebras: empty response content');
    await recordAiCall('cerebras', CEREBRAS_MODEL, json.usage?.prompt_tokens ?? 0, json.usage?.completion_tokens ?? 0);
    return { text, inputTokens: json.usage?.prompt_tokens, outputTokens: json.usage?.completion_tokens };
  }
}
