import type { NextFunction, Request, Response } from 'express';
import { describe, expect, it } from 'vitest';

import { sameOriginGuard } from './same-origin.middleware.js';

const APP_ORIGIN = 'https://sextante.example.test';
const guard = sameOriginGuard({ allowedOrigin: APP_ORIGIN, exemptPaths: ['/mcp'] });

/** Runs the guard over a fake request and reports whether it passed or what it answered. */
function run(method: string, headers: Record<string, string>, path = '/positions') {
  let passed = false;
  let status: number | undefined;
  const next: NextFunction = () => {
    passed = true;
  };
  const res = {
    status(code: number) {
      status = code;
      return { json: () => undefined };
    },
  };
  guard({ method, path, headers } as unknown as Request, res as unknown as Response, next);
  return { passed, status };
}

describe('sameOriginGuard', () => {
  it.each(['GET', 'HEAD', 'OPTIONS'])('lets safe method %s through even cross-site', (method) => {
    expect(run(method, { 'sec-fetch-site': 'cross-site', origin: 'https://evil.example' }).passed).toBe(true);
  });

  it.each(['same-origin', 'none'])('accepts a mutation with Sec-Fetch-Site: %s', (site) => {
    expect(run('POST', { 'sec-fetch-site': site }).passed).toBe(true);
  });

  it.each(['cross-site', 'same-site'])('rejects a mutation with Sec-Fetch-Site: %s (403)', (site) => {
    expect(run('POST', { 'sec-fetch-site': site, origin: APP_ORIGIN })).toEqual({ passed: false, status: 403 });
  });

  it('trusts Sec-Fetch-Site over a matching Origin (a sibling subdomain cannot pass as us)', () => {
    expect(run('DELETE', { 'sec-fetch-site': 'same-site', origin: APP_ORIGIN }).passed).toBe(false);
  });

  it('without Sec-Fetch-Site, falls back to an exact Origin match', () => {
    expect(run('PATCH', { origin: APP_ORIGIN }).passed).toBe(true);
    expect(run('PATCH', { origin: 'https://sub.sextante.example.test' })).toEqual({ passed: false, status: 403 });
    expect(run('PATCH', { origin: 'http://sextante.example.test' }).passed).toBe(false);
    expect(run('PATCH', { origin: 'null' }).passed).toBe(false);
  });

  it('lets a request with no browser metadata through (curl, server-side fetches, mail providers)', () => {
    expect(run('POST', {}).passed).toBe(true);
  });

  it('skips exempt paths', () => {
    expect(run('POST', { 'sec-fetch-site': 'cross-site' }, '/mcp').passed).toBe(true);
  });
});
