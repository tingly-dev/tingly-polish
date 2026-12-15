import { triggerDetector } from '../domain/services/TriggerDetector.js';
import type { InputElementInfo, SiteMapping } from '../domain/types.js';
import { matchesUrlPattern, STORAGE_KEYS } from '../domain/types.js';
import { TextSelectionHandler } from './TextSelectionHandler.js';

type TriggerConfig = {
  triggerTranslateT1: string;
  triggerTranslateT2: string;
  triggerPolish: string;
  targetLanguageT1: string;
  targetLanguageT2: string;
  siteMappings: SiteMapping[];
};

/**
 * Handles input element monitoring and text replacement.
 * Standard inputs/textareas are monitored everywhere; elements matched by
 * enabled site mappings for the current URL (e.g. contenteditable editors)
 * are monitored in addition.
 */
export class InputHandler {
  private monitoredElements: WeakSet<Element> = new WeakSet();
  private config: TriggerConfig = {
    triggerTranslateT1: '   ',
    triggerTranslateT2: '',
    triggerPolish: '',
    targetLanguageT1: 'English',
    targetLanguageT2: 'Chinese',
    siteMappings: [],
  };
  private selectors: string[] = [...InputHandler.SELECTORS];

  /** Standard input selectors, monitored on every site */
  private static readonly SELECTORS = [
    'input[type="text"]',
    'input[type="search"]',
    'input:not([type])',
    'textarea',
  ];

  constructor() {
    this.observePage();
    this.setupConfigListener();
    this.loadConfig();
  }

  private async loadConfig(): Promise<void> {
    try {
      const response = await chrome.runtime.sendMessage({
        type: 'GET_CONFIG',
        payload: {},
      });

      if (response?.data) {
        this.applyConfig(response.data);
      }
    } catch {
      // Use defaults if config not available
    }
  }

  private applyConfig(config: Partial<TriggerConfig>): void {
    this.config = {
      triggerTranslateT1: config.triggerTranslateT1 ?? '',
      triggerTranslateT2: config.triggerTranslateT2 ?? '',
      triggerPolish: config.triggerPolish ?? '',
      targetLanguageT1: config.targetLanguageT1 || 'English',
      targetLanguageT2: config.targetLanguageT2 || 'Chinese',
      siteMappings: Array.isArray(config.siteMappings) ? config.siteMappings : [],
    };
    this.rescan();
  }

  private setupConfigListener(): void {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName === 'local' && changes[STORAGE_KEYS.CONFIG]) {
        const newConfig = changes[STORAGE_KEYS.CONFIG].newValue;
        if (newConfig) {
          this.applyConfig(newConfig);
        }
      }
    });
  }

  /**
   * Recompute selectors for the current URL and monitor matching elements.
   * Call after config changes or SPA navigation.
   */
  rescan(): void {
    const mapped = this.config.siteMappings
      .filter(m => m.enabled && matchesUrlPattern(window.location.href, m.urlPattern))
      .flatMap(m => m.inputSelectors);
    // Drop invalid selectors individually so one bad entry can't disable the rest
    this.selectors = Array.from(new Set([...InputHandler.SELECTORS, ...mapped])).filter(selector => {
      try {
        document.createDocumentFragment().querySelector(selector);
        return true;
      } catch {
        console.warn('Tingly Polish: Ignoring invalid selector', selector);
        return false;
      }
    });
    this.monitorWithin(document);
  }

  /**
   * Observe page for new input elements
   */
  private observePage(): void {
    this.monitorWithin(document);

    const observer = new MutationObserver(mutations => {
      for (const mutation of mutations) {
        for (const node of mutation.addedNodes) {
          if (node instanceof HTMLElement) {
            if (node.matches(this.selectors.join(', '))) {
              this.monitorElement(node);
            }
            // Inputs are often added inside a wrapper (modals, comment boxes)
            this.monitorWithin(node);
          }
        }
      }
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
    });
  }

  /**
   * Monitor all matching input elements inside a root
   */
  private monitorWithin(root: ParentNode): void {
    root.querySelectorAll(this.selectors.join(', ')).forEach(element => this.monitorElement(element));
  }

  /**
   * Monitor a single element for input
   */
  private monitorElement(element: Element): void {
    if (this.monitoredElements.has(element) || !(element instanceof HTMLElement)) {
      return;
    }

    this.monitoredElements.add(element);

    element.addEventListener('input', (e) => {
      this.handleInput(e as InputEvent, element);
    });

    element.addEventListener('paste', () => {
      setTimeout(() => {
        const info = this.getElementInfo(element);
        if (info) {
          this.checkForTrigger(info);
        }
      }, 0);
    });
  }

  /**
   * Handle input event
   */
  private handleInput(event: InputEvent, monitored: HTMLElement): void {
    const target = event.target;
    if (!(target instanceof HTMLElement)) {
      return;
    }

    // For a mapped wrapper, use the editable element the user is typing in
    const editable = this.isEditable(monitored) ? monitored : target;
    const info = this.getElementInfo(editable);
    if (!info) {
      return;
    }

    this.checkForTrigger(info);
  }

  private isEditable(element: HTMLElement): boolean {
    return (
      element instanceof HTMLInputElement ||
      element instanceof HTMLTextAreaElement ||
      element.isContentEditable
    );
  }

  /**
   * Check if trigger pattern is detected
   */
  private checkForTrigger(info: InputElementInfo): void {
    triggerDetector.debounce(info.element, async () => {
      await this.processTrigger(info);
    });
  }

  /**
   * Process trigger detection
   */
  private async processTrigger(info: InputElementInfo): Promise<void> {
    const { value } = info;

    // Check for translate T1 trigger (skip if pattern is empty/disabled)
    if (this.config.triggerTranslateT1) {
      const translateT1Result = triggerDetector.detect(
        value,
        this.config.triggerTranslateT1,
        'translate'
      );

      if (translateT1Result.detected && translateT1Result.remainingText !== undefined) {
        await this.handleTrigger('translate-t1', translateT1Result.remainingText, info, this.config.targetLanguageT1);
        return;
      }
    }

    // Check for translate T2 trigger (skip if pattern is empty/disabled)
    if (this.config.triggerTranslateT2) {
      const translateT2Result = triggerDetector.detect(
        value,
        this.config.triggerTranslateT2,
        'translate'
      );

      if (translateT2Result.detected && translateT2Result.remainingText !== undefined) {
        await this.handleTrigger('translate-t2', translateT2Result.remainingText, info, this.config.targetLanguageT2);
        return;
      }
    }

    // Check for polish trigger (skip if pattern is empty/disabled)
    if (this.config.triggerPolish) {
      const polishResult = triggerDetector.detect(
        value,
        this.config.triggerPolish,
        'polish'
      );

      if (polishResult.detected && polishResult.remainingText !== undefined) {
        await this.handleTrigger('polish', polishResult.remainingText, info);
      }
    }
  }

  /**
   * Handle detected trigger
   */
  private async handleTrigger(
    type: 'translate-t1' | 'translate-t2' | 'polish',
    text: string,
    info: InputElementInfo,
    targetLanguage?: string
  ): Promise<void> {
    if (!text.trim()) {
      return;
    }

    try {
      this.showLoadingIndicator(info.element);

      const handler = TextSelectionHandler.getInstance();

      const onReplace = (result: string) => {
        this.replaceText(info.element, result);
      };

      const onCleanup = () => {
        this.hideLoadingIndicator();
      };

      await handler.processTextWithCallback(type === 'polish' ? 'polish' : 'translate', text, onReplace, onCleanup, targetLanguage);
    } catch (error) {
      console.error('Tingly Polish: Failed to process text', error);
      this.hideLoadingIndicator();
    }
  }

  /**
   * Replace text in element
   */
  private replaceText(element: HTMLElement, text: string): void {
    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
      const start = element.selectionStart ?? 0;
      element.value = text;
      element.selectionStart = element.selectionEnd = start;
      element.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }

    if (element.isContentEditable) {
      // Select all content and insert through the editing pipeline so rich
      // editors (Trix, Gmail, ...) update their internal model and undo stack
      element.focus();
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(element);
      selection?.removeAllRanges();
      selection?.addRange(range);
      if (!document.execCommand('insertText', false, text)) {
        element.textContent = text;
        element.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }
  }

  /**
   * Get element info for inputs, textareas and contenteditable elements
   */
  private getElementInfo(element: Element): InputElementInfo | null {
    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
      return {
        element,
        type: element instanceof HTMLTextAreaElement ? 'textarea' : 'input',
        value: element.value,
        selectionStart: element.selectionStart ?? undefined,
        selectionEnd: element.selectionEnd ?? undefined,
      };
    }
    if (element instanceof HTMLElement && element.isContentEditable) {
      return {
        element,
        type: 'contenteditable',
        // Browsers insert &nbsp; for consecutive spaces and may add a trailing
        // newline; normalize so space-based triggers can be detected
        value: element.innerText.replace(/\u00A0/g, ' ').replace(/\n+$/, ''),
      };
    }
    return null;
  }

  /**
   * Show loading indicator near the input element
   */
  private showLoadingIndicator(element: HTMLElement): void {
    this.hideLoadingIndicator();

    const rect = element.getBoundingClientRect();
    const scrollX = window.scrollX || window.pageXOffset;
    const scrollY = window.scrollY || window.pageYOffset;

    const indicator = document.createElement('div');
    indicator.id = 'tingly-polish-loading';
    indicator.innerHTML = `
      <div class="tingly-loading-indicator">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="animation: tingly-spin 1s linear infinite;">
          <circle cx="12" cy="12" r="10" stroke-opacity="0.25"/>
          <path d="M12 2a10 10 0 0 1 10 10" stroke-opacity="1"/>
        </svg>
        <span>Processing</span>
      </div>
    `;

    const left = rect.left + scrollX;
    const top = rect.bottom + scrollY + 8;

    indicator.style.cssText = `
      position: absolute;
      left: ${left}px;
      top: ${top}px;
      display: flex;
      align-items: center;
      gap: 8px;
      background: #ffffff;
      border: 1px solid rgba(148, 163, 184, 0.3);
      color: #475569;
      padding: 8px 16px;
      border-radius: 8px;
      z-index: 999999;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      font-size: 13px;
      box-shadow: 0 4px 20px rgba(0, 0, 0, 0.12), 0 0 0 1px rgba(59, 130, 246, 0.1);
      pointer-events: none;
    `;

    this.ensureStyles();
    document.body.appendChild(indicator);
  }

  private ensureStyles(): void {
    if (document.getElementById('tingly-polish-styles')) {
      return;
    }

    const style = document.createElement('style');
    style.id = 'tingly-polish-styles';
    style.textContent = `
      @keyframes tingly-spin {
        from { transform: rotate(0deg); }
        to { transform: rotate(360deg); }
      }
      .tingly-loading-indicator {
        display: inline-flex;
        align-items: center;
        gap: 8px;
      }
    `;
    document.head.appendChild(style);
  }

  /**
   * Hide loading indicator
   */
  private hideLoadingIndicator(): void {
    const existing = document.getElementById('tingly-polish-loading');
    if (existing) {
      existing.remove();
    }
  }
}

// Initialize when DOM is ready
let inputHandler: InputHandler | null = null;

function initializeHandlers() {
  // Clean up existing instances
  TextSelectionHandler.destroy();

  // Initialize selection handler first
  TextSelectionHandler.getInstance();

  // The input handler is created once (it registers page-wide observers and
  // listeners); on SPA navigation only re-evaluate URL-specific selectors
  if (inputHandler) {
    inputHandler.rescan();
  } else {
    inputHandler = new InputHandler();
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initializeHandlers);
} else {
  initializeHandlers();
}

// Re-initialize on page navigation (for SPAs)
let lastUrl = window.location.href;
let navigationDebounce: number | null = null;

new MutationObserver(() => {
  const currentUrl = window.location.href;
  if (currentUrl !== lastUrl) {
    lastUrl = currentUrl;
    if (navigationDebounce) {
      clearTimeout(navigationDebounce);
    }
    navigationDebounce = window.setTimeout(() => {
      initializeHandlers();
    }, 100);
  }
}).observe(document.body, { childList: true, subtree: true });

// Handle messages from popup/background
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === 'PING') {
    sendResponse({ success: true });
    return true;
  }

  if (message.type === 'GET_SELECTED_TEXT') {
    const selection = window.getSelection();
    const selectedText = selection?.toString()?.trim();
    sendResponse({ data: { selectedText: selectedText || '' } });
    return true;
  }

  if (message.type === 'PROCESS_TEXT') {
    const { text, action } = message.payload;
    const handler = TextSelectionHandler.getInstance();

    if (action === 'translate' || action === 'polish') {
      handler.processText(action, text);
    }

    sendResponse({ success: true });
    return true;
  }

  return false;
});

export default InputHandler;
