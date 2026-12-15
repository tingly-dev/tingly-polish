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

type TriggerField = 'triggerTranslateT1' | 'triggerTranslateT2' | 'triggerPolish';

// Order in which the content script checks triggers; the first match wins
const TRIGGER_ORDER: Array<{ field: TriggerField; name: string }> = [
  { field: 'triggerTranslateT1', name: 'Translate 1' },
  { field: 'triggerTranslateT2', name: 'Translate 2' },
  { field: 'triggerPolish', name: 'Polish' },
];

/**
 * Find triggers that can never fire because an earlier-checked trigger
 * always matches first (it equals, or is a suffix of, the later pattern).
 * Empty patterns are disabled and never conflict.
 */
export function findTriggerConflicts(
  config: Pick<Config, TriggerField>
): Partial<Record<TriggerField, string>> {
  const conflicts: Partial<Record<TriggerField, string>> = {};

  TRIGGER_ORDER.forEach(({ field }, index) => {
    const pattern = config[field];
    if (!pattern) return;

    const shadowedBy = TRIGGER_ORDER.slice(0, index).find(
      earlier => config[earlier.field] && pattern.endsWith(config[earlier.field])
    );
    if (shadowedBy) {
      conflicts[field] = `Never fires: ${shadowedBy.name} uses the same (or an overlapping) pattern and is checked first`;
    }
  });

  return conflicts;
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}
