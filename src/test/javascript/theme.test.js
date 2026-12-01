const fs = require('fs');
const path = require('path');
const { loadApp, requireApp, readIndexHtml, APP_PATH } = require('./setup/loadApp');

const THEME_KEY = 'ops-dashboard-theme';
const CSS_PATH = path.resolve(path.dirname(APP_PATH), 'style.css');

const COLOUR_LITERAL = /#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/;

function theme(document) {
  return document.documentElement.getAttribute('data-theme');
}

function toggle(document) {
  return document.getElementById('theme-toggle');
}

/** The inline script in <head> that sets the theme before first paint. */
function headScript() {
  const head = readIndexHtml().match(/<head>([\s\S]*?)<\/head>/)[1];
  const match = head.match(/<script>([\s\S]*?)<\/script>/);
  if (!match) {
    throw new Error('No inline <script> in <head> of index.html');
  }
  return match[1];
}

/** Run the head script against a stub storage; returns the data-theme it set. */
function runHeadScript(storage) {
  document.documentElement.removeAttribute('data-theme');
  // eslint-disable-next-line no-new-func
  new Function('document', 'localStorage', headScript())(document, storage);
  return theme(document);
}

function readCss() {
  return fs.readFileSync(CSS_PATH, 'utf8');
}

/** The body of the first CSS block whose selector list contains `selector`. */
function cssBlock(css, selector) {
  const re = /([^{}]+)\{([^{}]*)\}/g;
  const source = css.replace(/\/\*[\s\S]*?\*\//g, '');
  let match;
  while ((match = re.exec(source)) !== null) {
    const selectors = match[1].split(',').map((s) => s.trim());
    if (selectors.includes(selector)) {
      return match[2];
    }
  }
  return null;
}

function variableNames(block) {
  return (block.match(/--[\w-]+(?=\s*:)/g) || []).sort();
}

beforeEach(() => {
  localStorage.clear();
  jest.restoreAllMocks();
});

describe('AC-4: dark by default', () => {
  test('with nothing stored the dashboard opens dark, and the button offers light', async () => {
    const { document } = await loadApp();
    expect(theme(document)).toBe('dark');
    expect(toggle(document).textContent).toBe('Light theme');
  });

  test('ignores the OS colour-scheme setting', async () => {
    window.matchMedia = jest.fn(() => ({ matches: false, media: '(prefers-color-scheme: dark)', addEventListener() {}, removeEventListener() {} }));
    try {
      const { document } = await loadApp();
      expect(theme(document)).toBe('dark');
      expect(window.matchMedia).not.toHaveBeenCalled();
    } finally {
      delete window.matchMedia;
    }
  });

  test('resolveTheme falls back to dark for nothing, empty or unknown values', () => {
    const { resolveTheme } = requireApp();
    expect(resolveTheme(null)).toBe('dark');
    expect(resolveTheme(undefined)).toBe('dark');
    expect(resolveTheme('')).toBe('dark');
    expect(resolveTheme('purple')).toBe('dark');
    expect(resolveTheme('dark')).toBe('dark');
    expect(resolveTheme('light')).toBe('light');
  });
});

describe('AC-1: the toggle', () => {
  test('clicking switches dark to light and back', async () => {
    const { document } = await loadApp();
    toggle(document).click();
    expect(theme(document)).toBe('light');
    toggle(document).click();
    expect(theme(document)).toBe('dark');
  });

  test('the label names the theme you get next', async () => {
    const { document } = await loadApp();
    const button = toggle(document);
    expect(button.textContent).toBe('Light theme');
    button.click();
    expect(button.textContent).toBe('Dark theme');
  });

  test('is a plain button, not a pressed/unpressed toggle (the label already says what it does)', async () => {
    // A changing label plus aria-pressed reads as "Light theme, pressed" while dark is on.
    const { document } = await loadApp();
    const button = toggle(document);
    expect(button.hasAttribute('aria-pressed')).toBe(false);
    button.click();
    expect(button.hasAttribute('aria-pressed')).toBe(false);
    expect(readIndexHtml()).not.toMatch(/id="theme-toggle"[^>]*aria-pressed/);
  });

  test('the toggle is a plain button in the header, not a form submit', async () => {
    const { document } = await loadApp();
    const button = toggle(document);
    expect(button.tagName).toBe('BUTTON');
    expect(button.getAttribute('type')).toBe('button');
    expect(document.getElementById('app-header').contains(button)).toBe(true);
  });
});

describe('AC-3: the choice is saved and restored', () => {
  test('a click saves the new theme in localStorage', async () => {
    const { document } = await loadApp();
    toggle(document).click();
    expect(localStorage.getItem(THEME_KEY)).toBe('light');
    toggle(document).click();
    expect(localStorage.getItem(THEME_KEY)).toBe('dark');
  });

  test('a stored light theme is restored on load', async () => {
    localStorage.setItem(THEME_KEY, 'light');
    const { document } = await loadApp();
    expect(theme(document)).toBe('light');
    expect(toggle(document).textContent).toBe('Dark theme');
  });

  test('when localStorage throws, it opens dark and the toggle still works', async () => {
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    const { document } = await loadApp();
    expect(theme(document)).toBe('dark');
    toggle(document).click();
    expect(theme(document)).toBe('light');
  });
});

describe('the inline head script (no flash on load)', () => {
  const storageWith = (value) => ({ getItem: () => value });

  test('sets dark when nothing, or something unknown, is stored', () => {
    expect(runHeadScript(storageWith(null))).toBe('dark');
    expect(runHeadScript(storageWith('purple'))).toBe('dark');
  });

  test('restores a stored light or dark theme', () => {
    expect(runHeadScript(storageWith('light'))).toBe('light');
    expect(runHeadScript(storageWith('dark'))).toBe('dark');
  });

  test('sets dark when localStorage throws', () => {
    expect(runHeadScript({ getItem() { throw new Error('blocked'); } })).toBe('dark');
  });

  test('agrees with resolveTheme in app.js', () => {
    const { resolveTheme } = requireApp();
    for (const value of [null, '', 'purple', 'light', 'dark']) {
      expect(runHeadScript(storageWith(value))).toBe(resolveTheme(value));
    }
  });

  test('uses the same storage key as app.js', () => {
    expect(headScript()).toContain(`'${THEME_KEY}'`);
    expect(fs.readFileSync(APP_PATH, 'utf8')).toContain(`'${THEME_KEY}'`);
  });

  test('<html> carries data-theme="dark" as the no-JavaScript fallback', () => {
    expect(readIndexHtml()).toMatch(/<html[^>]*\sdata-theme="dark"/);
  });
});

describe('AC-2: CSS variables, no colours in JavaScript', () => {
  test('app.js and the head script contain no colour literals', () => {
    expect(fs.readFileSync(APP_PATH, 'utf8')).not.toMatch(COLOUR_LITERAL);
    expect(headScript()).not.toMatch(COLOUR_LITERAL);
  });

  test('the dark theme defines every variable the light theme does', () => {
    const css = readCss();
    const light = cssBlock(css, '[data-theme="light"]');
    const dark = cssBlock(css, '[data-theme="dark"]');
    expect(light).not.toBeNull();
    expect(dark).not.toBeNull();
    expect(variableNames(light).length).toBeGreaterThan(0);
    expect(variableNames(dark)).toEqual(variableNames(light));
  });

  test('the light theme is also the :root default', () => {
    expect(cssBlock(readCss(), ':root')).toBe(cssBlock(readCss(), '[data-theme="light"]'));
  });

  test.each([
    '.chart-svg .bar',
    '.chart-svg .bar.warn',
    '.chart-svg .bar-label',
    '.chart-svg .bar-value'
  ])('chart rule %s takes its fill from a variable', (selector) => {
    const block = cssBlock(readCss(), selector);
    expect(block).not.toBeNull();
    expect(block).toMatch(/fill:\s*var\(--[\w-]+\)/);
  });

  test('outside the theme blocks, style.css has no raw colour values', () => {
    const css = readCss().replace(/\/\*[\s\S]*?\*\//g, '');
    const re = /([^{}]+)\{([^{}]*)\}/g;
    const offenders = [];
    let match;
    while ((match = re.exec(css)) !== null) {
      const selector = match[1].trim();
      if (selector.includes('[data-theme=')) {
        continue;
      }
      match[2].split(';').forEach((decl) => {
        const value = decl.split(':').slice(1).join(':');
        if (COLOUR_LITERAL.test(value)) {
          offenders.push(`${selector} { ${decl.trim()} }`);
        }
      });
    }
    expect(offenders).toEqual([]);
  });
});
