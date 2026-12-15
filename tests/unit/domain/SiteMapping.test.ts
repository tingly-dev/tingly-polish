import { describe, it, expect } from 'vitest';
import {
  matchesUrlPattern,
  validateUrlPattern,
  getInputSelectorsForUrl,
  DEFAULT_SITE_MAPPINGS,
} from '../../../src/domain/types';

describe('matchesUrlPattern', () => {
  it('matches exact domains', () => {
    expect(matchesUrlPattern('https://mail.google.com/mail/u/0', 'mail.google.com')).toBe(true);
    expect(matchesUrlPattern('https://google.com/', 'mail.google.com')).toBe(false);
  });

  it('matches subdomain wildcards, including the bare domain', () => {
    expect(matchesUrlPattern('https://3.basecamp.com/x', '*.basecamp.com')).toBe(true);
    expect(matchesUrlPattern('https://basecamp.com/', '*.basecamp.com')).toBe(true);
    expect(matchesUrlPattern('https://evilbasecamp.com/', '*.basecamp.com')).toBe(false);
  });

  it('matches path patterns against the pathname', () => {
    expect(matchesUrlPattern('https://github.com/org/repo', 'github.com/org/*')).toBe(true);
    expect(matchesUrlPattern('https://github.com/other/repo', 'github.com/org/*')).toBe(false);
    expect(matchesUrlPattern('https://github.com/anything', 'github.com/*')).toBe(true);
  });

  it('ignores the scheme in the pattern', () => {
    expect(matchesUrlPattern('https://github.com/org/repo', 'https://github.com/*')).toBe(true);
  });

  it('matches ports when the pattern specifies one', () => {
    expect(matchesUrlPattern('http://localhost:3000/app', 'localhost:3000')).toBe(true);
    expect(matchesUrlPattern('http://localhost:4000/app', 'localhost:3000')).toBe(false);
    expect(matchesUrlPattern('http://localhost:4000/app', 'localhost')).toBe(true);
  });

  it('treats regex characters literally', () => {
    expect(matchesUrlPattern('https://exampleXcom/', 'example.com')).toBe(false);
    expect(matchesUrlPattern('https://a.com/p+q', 'a.com/p+q')).toBe(true);
  });

  it('returns false for invalid URLs', () => {
    expect(matchesUrlPattern('not a url', 'example.com')).toBe(false);
  });
});

describe('validateUrlPattern', () => {
  it('accepts common patterns', () => {
    for (const p of ['*.basecamp.com', 'github.com/org/*', 'https://x.com/*', 'localhost:3000']) {
      expect(validateUrlPattern(p)).toBeNull();
    }
  });

  it('rejects empty, spaced or malformed patterns', () => {
    expect(validateUrlPattern('')).not.toBeNull();
    expect(validateUrlPattern('foo bar.com')).not.toBeNull();
    expect(validateUrlPattern('/path/only')).not.toBeNull();
    expect(validateUrlPattern('exa$mple.com')).not.toBeNull();
  });
});

describe('getInputSelectorsForUrl', () => {
  it('adds selectors from enabled matching mappings', () => {
    const selectors = getInputSelectorsForUrl('https://3.basecamp.com/', DEFAULT_SITE_MAPPINGS);
    expect(selectors).toContain('textarea.input--title');
  });

  it('ignores disabled mappings', () => {
    const selectors = getInputSelectorsForUrl('https://mail.google.com/', DEFAULT_SITE_MAPPINGS);
    expect(selectors).not.toContain('[role="textbox"]');
  });
});
