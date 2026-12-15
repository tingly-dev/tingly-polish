import { describe, it, expect } from 'vitest';
import { validateConfig, hasErrors } from '../../../src/domain/services/ConfigValidator';
import { DEFAULT_CONFIG } from '../../../src/domain/types';

describe('validateConfig', () => {
  it('accepts the default config', () => {
    expect(hasErrors(validateConfig(DEFAULT_CONFIG))).toBe(false);
  });

  it('allows empty API key and system prompt', () => {
    const errors = validateConfig({ ...DEFAULT_CONFIG, apiKey: '', systemPrompt: '' });
    expect(errors).toEqual({});
  });

  it('requires a valid http(s) base URL', () => {
    expect(validateConfig({ baseUrl: '' }).baseUrl).toBeDefined();
    expect(validateConfig({ baseUrl: 'api.openai.com' }).baseUrl).toBeDefined();
    expect(validateConfig({ baseUrl: 'ftp://example.com' }).baseUrl).toBeDefined();
    expect(validateConfig({ baseUrl: 'http://localhost:11434/v1' }).baseUrl).toBeUndefined();
  });

  it('requires a model', () => {
    expect(validateConfig({ model: '  ' }).model).toBeDefined();
  });

  it('requires non-empty user prompts', () => {
    const errors = validateConfig({ userPromptTranslate: '', userPromptPolish: ' ' });
    expect(errors.userPromptTranslate).toBeDefined();
    expect(errors.userPromptPolish).toBeDefined();
  });

  it('only validates the fields that are present', () => {
    expect(validateConfig({ model: 'gpt-4o-mini' })).toEqual({});
  });
});
