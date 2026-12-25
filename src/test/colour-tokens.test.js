import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** @param {string} dir @returns {string[]} */
const cssFiles = dir => readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory()
  ? cssFiles(join(dir, entry.name)) : entry.name.endsWith('.css') ? [join(dir, entry.name)] : []);
const css = cssFiles('src').map(file => readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')).join('\n');

describe('colour tokens', () => {
  it('uses only tokens that exist', () => {
    const defined = new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map(match => match[1]));
    // Set per element from the component, not in a stylesheet.
    defined.add('--badge-accent');
    const unknown = [...css.matchAll(/var\((--[\w-]+)\)/g)].map(match => match[1]).filter(name => !defined.has(name));
    expect([...new Set(unknown)]).toEqual([]);
  });

  it('keeps new colours in the tokens, not in the rules', () => {
    const rules = css.replace(/--[\w-]+\s*:[^;]+;/g, '');
    const colours = new Set((rules.match(/#[0-9a-f]{3,8}\b/gi) || []).map(value => value.toLowerCase()));
    // Lower this when colours move to src/styles/design-tokens.css; do not raise it.
    expect(colours.size).toBeLessThanOrEqual(40);
  });
});
