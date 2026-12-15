import type { ILLMClient } from '../../domain/types.js';
import type { Config } from '../../domain/types.js';
import { DEFAULT_CONFIG } from '../../domain/types.js';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { generateText, streamText } from 'ai';
import type { ModelMessage } from 'ai';

const CONNECTION_TEST_TIMEOUT_MS = 30_000;

// Provider name; also the providerOptions key read by @ai-sdk/openai-compatible
const PROVIDER_NAME = 'tingly';

/**
 * Result of a connection test against the configured LLM endpoint
 */
export interface ConnectionTestResult {
  model: string;
  reply: string;
  latencyMs: number;
}

/**
 * Fill {placeholders} in a prompt template.
 * - Replaces every occurrence (not only the first one)
 * - Uses a replacer function so `$&`, `$1`... in user text are kept verbatim
 * - Falls back to the default template when the template is empty
 * - Appends the text when the template has no {text} placeholder, so input is never lost
 */
export function renderPrompt(
  template: string | undefined,
  fallback: string,
  variables: Record<string, string>
): string {
  const source = template && template.trim() ? template : fallback;
  const rendered = source.replace(/\{(\w+)\}/g, (match, key: string) =>
    Object.prototype.hasOwnProperty.call(variables, key) ? variables[key] : match
  );
  if (!source.includes('{text}') && variables.text !== undefined) {
    return `${rendered}\n\n${variables.text}`;
  }
  return rendered;
}

/**
 * Build chat messages; the system message is optional and omitted when empty
 */
export function buildMessages(systemPrompt: string | undefined, userPrompt: string): ModelMessage[] {
  const messages: ModelMessage[] = [];
  if (systemPrompt && systemPrompt.trim()) {
    messages.push({ role: 'system', content: systemPrompt });
  }
  messages.push({ role: 'user', content: userPrompt });
  return messages;
}

/**
 * Normalize a user-entered base URL: the SDK appends /chat/completions itself,
 * so accept a pasted full endpoint URL and trailing slashes.
 */
export function normalizeBaseUrl(baseUrl: string | undefined): string {
  const trimmed = baseUrl?.trim() || DEFAULT_CONFIG.baseUrl;
  return trimmed.replace(/\/+$/, '').replace(/\/chat\/completions$/, '');
}

/**
 * Turn SDK / network errors into a short, user-facing message
 */
export function describeError(error: unknown): string {
  if (error instanceof Error) {
    if (error.name === 'TimeoutError' || error.name === 'AbortError') {
      return 'Request timed out';
    }
    const status = (error as { statusCode?: number }).statusCode;
    if (status === 401 || status === 403) {
      return `Authentication failed (${status}): check your API key`;
    }
    if (status === 404) {
      return 'Not found (404): check the base URL and model name';
    }
    if (error.message === 'Failed to fetch') {
      return 'Network error: cannot reach the base URL';
    }
    return status ? `${error.message} (${status})` : error.message;
  }
  return 'Unknown error';
}

/**
 * OpenAI-compatible LLM client adapter built on the ai-sdk
 * (`ai` + `@ai-sdk/openai-compatible`), which targets third-party
 * OpenAI-compatible servers: no Authorization header without an API key and
 * no OpenAI-only request parameters unless explicitly requested.
 */
export class OpenAIAdapter implements ILLMClient {
  private config: Config;

  constructor(config: Config) {
    this.config = config;
  }

  updateConfig(config: Config): void {
    this.config = config;
  }

  isAvailable(): boolean {
    return !!this.config.model?.trim();
  }

  getModel(): string {
    return this.config.model;
  }

  private createModel() {
    const model = this.config.model?.trim();
    if (!model) {
      throw new Error('Model is not configured');
    }
    const provider = createOpenAICompatible({
      name: PROVIDER_NAME,
      baseURL: normalizeBaseUrl(this.config.baseUrl),
      apiKey: this.config.apiKey?.trim() || undefined,
      includeUsage: true,
    });
    return provider.chatModel(model);
  }

  /**
   * Opt-in: send reasoning_effort: 'none' to disable thinking on reasoning models.
   * Off by default because many compatible servers reject unknown parameters.
   */
  private get providerOptions() {
    return this.config.disableReasoning
      ? { [PROVIDER_NAME]: { reasoningEffort: 'none' } }
      : undefined;
  }

  private buildTranslatePrompt(text: string, targetLanguage: string): string {
    return renderPrompt(this.config.userPromptTranslate, DEFAULT_CONFIG.userPromptTranslate, {
      text,
      targetLanguage,
    });
  }

  private buildPolishPrompt(text: string): string {
    return renderPrompt(this.config.userPromptPolish, DEFAULT_CONFIG.userPromptPolish, { text });
  }

  private async generate(userPrompt: string, label: string): Promise<string> {
    console.log(`Tingly Polish: ${label} API request`, {
      systemPromptLength: this.config.systemPrompt?.length ?? 0,
      userPromptLength: userPrompt.length,
      model: this.config.model,
      baseUrl: this.config.baseUrl,
    });

    const result = await generateText({
      model: this.createModel(),
      messages: buildMessages(this.config.systemPrompt, userPrompt),
      providerOptions: this.providerOptions,
      onFinish: ({ text, usage, finishReason }) => {
        console.log(`Tingly Polish: ${label} finished`, {
          textLength: text?.length ?? 0,
          usage,
          finishReason,
        });
      },
    });
    return result.text;
  }

  private async *generateStream(userPrompt: string, label: string): AsyncIterable<string> {
    console.log(`Tingly Polish: ${label} stream API request`, {
      systemPromptLength: this.config.systemPrompt?.length ?? 0,
      userPromptLength: userPrompt.length,
      model: this.config.model,
      baseUrl: this.config.baseUrl,
    });

    let streamError: unknown;
    const result = streamText({
      model: this.createModel(),
      messages: buildMessages(this.config.systemPrompt, userPrompt),
      providerOptions: this.providerOptions,
      // streamText reports request errors via onError instead of throwing;
      // capture them so callers get a real error instead of an empty result.
      onError: ({ error }) => {
        streamError = error;
      },
      onFinish: ({ text, usage, finishReason }) => {
        console.log(`Tingly Polish: ${label} stream finished`, {
          textLength: text?.length ?? 0,
          usage,
          finishReason,
        });
      },
    });

    for await (const chunk of result.textStream) {
      yield chunk;
    }
    if (streamError) {
      throw streamError;
    }
  }

  async translate(text: string, targetLanguage: string): Promise<string> {
    try {
      return await this.generate(this.buildTranslatePrompt(text, targetLanguage), 'Translation');
    } catch (error) {
      throw new Error(`Translation failed: ${describeError(error)}`);
    }
  }

  async polish(text: string): Promise<string> {
    try {
      return await this.generate(this.buildPolishPrompt(text), 'Polish');
    } catch (error) {
      throw new Error(`Polish failed: ${describeError(error)}`);
    }
  }

  async *translateStream(text: string, targetLanguage: string): AsyncIterable<string> {
    try {
      yield* this.generateStream(this.buildTranslatePrompt(text, targetLanguage), 'Translation');
    } catch (error) {
      throw new Error(`Translation streaming failed: ${describeError(error)}`);
    }
  }

  async *polishStream(text: string): AsyncIterable<string> {
    try {
      yield* this.generateStream(this.buildPolishPrompt(text), 'Polish');
    } catch (error) {
      console.error('Tingly Polish: Stream error:', error);
      throw new Error(`Polish streaming failed: ${describeError(error)}`);
    }
  }

  /**
   * Send a tiny request to verify base URL, API key and model.
   */
  async testConnection(): Promise<ConnectionTestResult> {
    const start = Date.now();
    try {
      const result = await generateText({
        model: this.createModel(),
        messages: [{ role: 'user', content: 'Reply with "OK" only.' }],
        maxOutputTokens: 16,
        maxRetries: 0,
        abortSignal: AbortSignal.timeout(CONNECTION_TEST_TIMEOUT_MS),
        providerOptions: this.providerOptions,
      });
      return {
        model: this.config.model.trim(),
        reply: result.text.trim(),
        latencyMs: Date.now() - start,
      };
    } catch (error) {
      throw new Error(describeError(error));
    }
  }
}

/**
 * Mock LLM client for development and testing
 * Returns simulated responses without making API calls
 */
export class MockLLMClient implements ILLMClient {
  // Config is accepted for interface parity with OpenAIAdapter; mock output doesn't depend on it
  constructor(_config?: Config) {}

  updateConfig(_config: Config): void {}

  isAvailable(): boolean {
    return true; // Mock is always available
  }

  getModel(): string {
    return 'mock-model';
  }

  async translate(text: string, targetLanguage: string): Promise<string> {
    // Simulate API delay
    await this.delay(500 + Math.random() * 500);

    const translations: Record<string, Record<string, string>> = {
      'hello': {
        'Chinese': '你好',
        'Japanese': 'こんにちは',
        'Korean': '안녕하세요',
        'Spanish': 'Hola',
        'French': 'Bonjour',
        'German': 'Hallo',
        'English': 'Hello',
      },
      'world': {
        'Chinese': '世界',
        'Japanese': '世界',
        'Korean': '세계',
        'Spanish': 'mundo',
        'French': 'monde',
        'German': 'Welt',
        'English': 'World',
      },
    };

    const lowerText = text.toLowerCase().trim();

    // Check for exact match
    if (translations[lowerText]?.[targetLanguage]) {
      return translations[lowerText][targetLanguage];
    }

    // Generic mock translation
    const prefixes: Record<string, string> = {
      'Chinese': '【译】',
      'Japanese': '【訳】',
      'Korean': '【역】',
      'Spanish': '【Trad】',
      'French': '【Trad】',
      'German': '【Übers】',
      'English': '【Trans】',
    };

    const prefix = prefixes[targetLanguage] || '【Trans】';
    return `${prefix} ${text} (${targetLanguage})`;
  }

  async polish(text: string): Promise<string> {
    // Simulate API delay
    await this.delay(600 + Math.random() * 600);

    // Mock polish improvements
    const improvements: Record<string, string> = {
      'i am good': 'I am doing well, thank you.',
      'hello world': 'Hello, World!',
      'thanks': 'Thank you very much for your assistance.',
      'ok': 'Certainly, that sounds good.',
      'please help': 'I would greatly appreciate your assistance with this matter.',
    };

    const lowerText = text.toLowerCase().trim();

    if (improvements[lowerText]) {
      return improvements[lowerText];
    }

    // Generic mock polish
    const polished = text
      .split(' ')
      .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
      .join(' ');

    return polished === text
      ? `${text} (polished)`
      : polished;
  }

  async *translateStream(text: string, targetLanguage: string): AsyncIterable<string> {
    // Simulate streaming with chunks
    const result = await this.translate(text, targetLanguage);
    const chunkSize = 5;

    for (let i = 0; i < result.length; i += chunkSize) {
      await this.delay(50);
      yield result.substring(i, i + chunkSize);
    }
  }

  async *polishStream(text: string): AsyncIterable<string> {
    // Simulate streaming with chunks
    const result = await this.polish(text);
    const chunkSize = 5;

    for (let i = 0; i < result.length; i += chunkSize) {
      await this.delay(50);
      yield result.substring(i, i + chunkSize);
    }
  }

  private delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

/**
 * LLM Client Factory
 * Creates appropriate client based on configuration
 */
export class LLMClientFactory {
  static create(config: Config): ILLMClient {
    // Only use the mock when explicitly enabled. An empty API key is valid
    // (local / keyless OpenAI-compatible servers), so it must not silently
    // fall back to fake results.
    if (config.useMock) {
      return new MockLLMClient(config);
    }

    return new OpenAIAdapter(config);
  }

  static createMock(): MockLLMClient {
    return new MockLLMClient();
  }

  static createOpenAI(config: Config): OpenAIAdapter {
    return new OpenAIAdapter(config);
  }
}
