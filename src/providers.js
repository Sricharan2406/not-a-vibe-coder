// How to reach each AI. A request is { instructions, prompt, schema, effort, maxTokens }.

export const PROVIDERS = {
  // Groq's free plan allows about 8,000 tokens a minute, so requests are kept small.
  groq: { keyName: 'GROQ_API_KEY', model: 'openai/gpt-oss-120b', maxChars: 14_000 },
  anthropic: { keyName: 'ANTHROPIC_API_KEY', model: 'claude-haiku-5-5', maxChars: 60_000 },
};
const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const TIMEOUT_MS = 60_000;
// Models that support asking the API to retry on another model if one declines.
const HAS_FALLBACK = /^claude-(opus-5|sonnet-5-5|fable-5-[12])/;

export function defaultProvider(env = process.env) {
  if (env.CARD_PROVIDER) return env.CARD_PROVIDER;
  return env.GROQ_API_KEY ? 'groq' : 'anthropic';
}

export async function askGroq({ instructions, prompt, schema, effort, maxTokens }, { model, apiKey, fetchImpl = fetch }) {
  if (!apiKey) throw new Error('No Groq key is set.');
  const response = await fetchImpl(GROQ_URL, {
    method: 'POST',
    headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    body: JSON.stringify({
      model: model || PROVIDERS.groq.model,
      // Groq advises against system prompts for its reasoning models.
      messages: [{ role: 'user', content: `${instructions}\n\n${prompt}` }],
      max_completion_tokens: maxTokens,
      reasoning_effort: effort,
      include_reasoning: false,
      response_format: { type: 'json_schema', json_schema: { name: 'reply', strict: true, schema } },
    }),
  });
  if (!response.ok) {
    // The body is left out on purpose: it can repeat the code that was sent.
    const retryAfter = Number(response.headers?.get('retry-after')) || null;
    throw Object.assign(new Error(`Groq request failed (${response.status}).`), { status: response.status, retryAfter });
  }
  const data = await response.json();
  const choice = data.choices?.[0];
  if (choice?.finish_reason === 'length') throw new Error('The reply was cut off before the lesson was complete.');
  const usage = data.usage ? { input_tokens: data.usage.prompt_tokens, output_tokens: data.usage.completion_tokens } : null;
  return { text: choice?.message?.content ?? '', usage };
}

export async function askClaude({ instructions, prompt, schema, effort }, { model, client }) {
  if (!client) {
    // Loaded only when needed, so the VS Code extension can ship without it.
    const { default: Anthropic } = await import('@anthropic-ai/sdk');
    // The key is read from the environment; it is never stored in this code.
    client = new Anthropic({ timeout: TIMEOUT_MS, maxRetries: 1 });
  }
  const name = model || PROVIDERS.anthropic.model;
  const request = {
    model: name,
    max_tokens: 8000,
    system: instructions,
    messages: [{ role: 'user', content: prompt }],
    output_config: { effort, format: { type: 'json_schema', schema } },
  };
  const response = HAS_FALLBACK.test(name)
    ? await client.beta.messages.create({ ...request, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' })
    : await client.messages.create(request);

  if (response.stop_reason === 'refusal') throw new Error('The model declined to make a lesson for these changes.');
  if (response.stop_reason === 'max_tokens') throw new Error('The reply was cut off before the lesson was complete.');
  const text = response.content.filter((block) => block.type === 'text').map((block) => block.text).join('');
  return { text, usage: response.usage };
}
