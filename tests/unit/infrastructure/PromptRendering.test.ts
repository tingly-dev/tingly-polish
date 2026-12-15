import { describe, it, expect } from 'vitest';
import {
  renderPrompt,
  buildMessages,
  describeError,
  LLMClientFactory,
  MockLLMClient,
  OpenAIAdapter,
} from '../../../src/infrastructure/llm/LLMClients';
import { DEFAULT_CONFIG } from '../../../src/domain/types';

describe('renderPrompt', () => {
  it('replaces all placeholder occurrences', () => {
    const result = renderPrompt('{text} | {text} -> {targetLanguage}', '', {
      text: 'hi',
      targetLanguage: 'Chinese',
    });
    expect(result).toBe('hi | hi -> Chinese');
  });

  it('keeps $ replacement patterns in user text verbatim', () => {
    const result = renderPrompt('Polish: {text}', '', { text: 'costs $& and $1' });
    expect(result).toBe('Polish: costs $& and $1');
  });

  it('falls back to the default template when empty', () => {
    const result = renderPrompt('   ', 'Default: {text}', { text: 'abc' });
    expect(result).toBe('Default: abc');
  });

  it('appends the text when the template has no {text} placeholder', () => {
    const result = renderPrompt('Translate to {targetLanguage}', '', {
      text: 'hello',
      targetLanguage: 'French',
    });
    expect(result).toBe('Translate to French\n\nhello');
  });

  it('leaves unknown placeholders untouched', () => {
    expect(renderPrompt('{text} {unknown}', '', { text: 'x' })).toBe('x {unknown}');
  });
});

describe('buildMessages', () => {
  it('includes the system message when provided', () => {
    expect(buildMessages('sys', 'user')).toEqual([
      { role: 'system', content: 'sys' },
      { role: 'user', content: 'user' },
    ]);
  });

  it('omits the system message when empty or whitespace', () => {
    expect(buildMessages('', 'user')).toEqual([{ role: 'user', content: 'user' }]);
    expect(buildMessages('  \n', 'user')).toEqual([{ role: 'user', content: 'user' }]);
    expect(buildMessages(undefined, 'user')).toEqual([{ role: 'user', content: 'user' }]);
  });
});

describe('describeError', () => {
  it('maps auth failures', () => {
    const error = Object.assign(new Error('Unauthorized'), { statusCode: 401 });
    expect(describeError(error)).toContain('check your API key');
  });

  it('maps network failures', () => {
    expect(describeError(new TypeError('Failed to fetch'))).toContain('cannot reach');
  });

  it('maps timeouts', () => {
    const error = new Error('timed out');
    error.name = 'TimeoutError';
    expect(describeError(error)).toBe('Request timed out');
  });
});

describe('LLMClientFactory', () => {
  it('uses the mock only when explicitly enabled', () => {
    expect(LLMClientFactory.create({ ...DEFAULT_CONFIG, useMock: true })).toBeInstanceOf(MockLLMClient);
  });

  it('uses the real client with an empty API key when mock is disabled', () => {
    const client = LLMClientFactory.create({ ...DEFAULT_CONFIG, apiKey: '', useMock: false });
    expect(client).toBeInstanceOf(OpenAIAdapter);
    expect(client.isAvailable()).toBe(true);
  });

  it('reports unavailable when model is empty', () => {
    const client = LLMClientFactory.create({ ...DEFAULT_CONFIG, model: ' ', useMock: false });
    expect(client.isAvailable()).toBe(false);
  });
});
