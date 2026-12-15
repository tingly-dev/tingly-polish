import type { Config } from '../types.js';

export type ConfigErrors = Partial<Record<keyof Config, string>>;

/**
 * Validate user-editable config fields.
 * Optional by design: apiKey (keyless/local servers) and systemPrompt.
 */
export function validateConfig(config: Partial<Config>): ConfigErrors {
  const errors: ConfigErrors = {};

  if ('baseUrl' in config) {
    const baseUrl = config.baseUrl?.trim() ?? '';
    if (!baseUrl) {
      errors.baseUrl = 'Base URL is required';
    } else if (!isHttpUrl(baseUrl)) {
      errors.baseUrl = 'Must be a valid http(s) URL, e.g. https://api.openai.com/v1';
    }
  }

  if ('model' in config && !config.model?.trim()) {
    errors.model = 'Model is required';
  }

  if ('userPromptTranslate' in config && !config.userPromptTranslate?.trim()) {
    errors.userPromptTranslate = 'Translation prompt cannot be empty';
  }

  if ('userPromptPolish' in config && !config.userPromptPolish?.trim()) {
    errors.userPromptPolish = 'Polish prompt cannot be empty';
  }

  return errors;
}

export function hasErrors(errors: ConfigErrors): boolean {
  return Object.keys(errors).length > 0;
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}
