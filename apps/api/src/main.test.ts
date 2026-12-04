import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

describe('main.ts', () => {
  // ESM evaluates imports in order, and Nest's decorators write metadata through
  // reflect-metadata as soon as each class is defined.
  it("imports 'reflect-metadata' before anything else", () => {
    const source = readFileSync(resolve(import.meta.dirname, 'main.ts'), 'utf8');
    const firstImport = /^import\s+(?:[^'"]*\s+from\s+)?['"]([^'"]+)['"]/m.exec(source)?.[1];
    expect(firstImport).toBe('reflect-metadata');
  });
});
