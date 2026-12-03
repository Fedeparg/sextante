import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { ENV_VARIABLE_NAMES } from './env.js';

/** Variable names in `.env.example`, set (`KEY=`) or documented as commented out (`# KEY=`). */
function documentedVariables(): string[] {
  const example = readFileSync(resolve(import.meta.dirname, '../../.env.example'), 'utf8');
  return [...example.matchAll(/^#?\s*([A-Z][A-Z0-9_]*)=/gm)].map(([, name]) => name ?? '');
}

describe('.env.example', () => {
  it('documents exactly the variables of the env schema', () => {
    expect(new Set(documentedVariables())).toEqual(new Set(ENV_VARIABLE_NAMES));
  });
});
