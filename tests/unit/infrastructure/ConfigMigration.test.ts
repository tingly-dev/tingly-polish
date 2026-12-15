import { describe, it, expect } from 'vitest';
import { normalizeStoredConfig } from '../../../src/infrastructure/storage/ChromeStorageAdapter';
import { DEFAULT_CONFIG } from '../../../src/domain/types';

describe('normalizeStoredConfig', () => {
  it('fills missing fields with defaults', () => {
    const config = normalizeStoredConfig({ apiKey: 'k' });
    expect(config).toEqual({ ...DEFAULT_CONFIG, apiKey: 'k' });
  });

  it('keeps empty triggers (disabled) instead of resetting them', () => {
    const config = normalizeStoredConfig({
      triggerTranslateT1: '',
      triggerTranslateT2: '',
      triggerPolish: '',
      triggerTranslate: '   ',
    });
    expect(config.triggerTranslateT1).toBe('');
    expect(config.triggerTranslateT2).toBe('');
    expect(config.triggerPolish).toBe('');
  });

  it('migrates legacy single-translation fields when T1 is missing', () => {
    const config = normalizeStoredConfig({ targetLanguage: 'Japanese', triggerTranslate: ';;' });
    expect(config.targetLanguageT1).toBe('Japanese');
    expect(config.triggerTranslateT1).toBe(';;');
  });

  it('keeps an empty site mapping list', () => {
    expect(normalizeStoredConfig({ siteMappings: [] }).siteMappings).toEqual([]);
  });

  it('restores default site mappings when the field is missing', () => {
    expect(normalizeStoredConfig({}).siteMappings).toEqual(DEFAULT_CONFIG.siteMappings);
  });

  it('falls back to default languages when blank', () => {
    const config = normalizeStoredConfig({ targetLanguageT1: '', targetLanguageT2: '' });
    expect(config.targetLanguageT1).toBe(DEFAULT_CONFIG.targetLanguageT1);
    expect(config.targetLanguageT2).toBe(DEFAULT_CONFIG.targetLanguageT2);
  });
});
