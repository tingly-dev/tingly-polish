import { describe, it, expect, vi, afterEach } from 'vitest';
import { OpenAIAdapter, normalizeBaseUrl } from '../../../src/infrastructure/llm/LLMClients';
import { DEFAULT_CONFIG } from '../../../src/domain/types';
import type { Config } from '../../../src/domain/types';

function stubFetch() {
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
    new Response(
      JSON.stringify({
        id: 'x',
        object: 'chat.completion',
        created: 0,
        model: 'm',
        choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: 'OK' } }],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    )
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function lastRequest(fetchMock: ReturnType<typeof stubFetch>) {
  const [url, init] = fetchMock.mock.calls.at(-1)!;
  const headers = new Headers(init?.headers);
  return { url: String(url), headers, body: JSON.parse(String(init?.body)) };
}

const config = (overrides: Partial<Config>): Config => ({
  ...DEFAULT_CONFIG,
  baseUrl: 'http://localhost:18191/v1',
  model: 'local-model',
  ...overrides,
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('OpenAIAdapter request shape', () => {
  it('sends no Authorization header and no reasoning_effort by default', async () => {
    const fetchMock = stubFetch();
    await new OpenAIAdapter(config({ apiKey: '' })).testConnection();

    const { url, headers, body } = lastRequest(fetchMock);
    expect(url).toBe('http://localhost:18191/v1/chat/completions');
    expect(headers.has('authorization')).toBe(false);
    expect(body).not.toHaveProperty('reasoning_effort');
    expect(body.model).toBe('local-model');
  });

  it('sends the API key as a bearer token when set', async () => {
    const fetchMock = stubFetch();
    await new OpenAIAdapter(config({ apiKey: 'sk-test' })).testConnection();
    expect(lastRequest(fetchMock).headers.get('authorization')).toBe('Bearer sk-test');
  });

  it('sends reasoning_effort: none only when disableReasoning is on', async () => {
    const fetchMock = stubFetch();
    await new OpenAIAdapter(config({ disableReasoning: true })).testConnection();
    expect(lastRequest(fetchMock).body.reasoning_effort).toBe('none');
  });

  it('omits the system message when the system prompt is empty', async () => {
    const fetchMock = stubFetch();
    await new OpenAIAdapter(config({ systemPrompt: '' })).translate('hi', 'Chinese');
    const { body } = lastRequest(fetchMock);
    expect(body.messages.map((m: { role: string }) => m.role)).toEqual(['user']);
  });
});

describe('normalizeBaseUrl', () => {
  it('accepts a pasted full chat/completions URL and trailing slashes', () => {
    expect(normalizeBaseUrl('http://localhost:18191/v1/chat/completions')).toBe('http://localhost:18191/v1');
    expect(normalizeBaseUrl('http://localhost:18191/v1/')).toBe('http://localhost:18191/v1');
  });

  it('falls back to the default base URL when empty', () => {
    expect(normalizeBaseUrl('  ')).toBe(DEFAULT_CONFIG.baseUrl);
  });
});
