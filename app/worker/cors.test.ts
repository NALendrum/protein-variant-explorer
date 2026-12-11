import { describe, expect, it } from 'vitest';
import { ALLOWED_ORIGINS, corsHeaders, isAllowedOrigin } from './cors';

describe('isAllowedOrigin', () => {
  it('allows the deployed site', () => {
    expect(isAllowedOrigin('https://protein-variant-explorer.nic-lendrum.workers.dev')).toBe(true);
  });

  it('allows local development', () => {
    expect(isAllowedOrigin('http://localhost:5173')).toBe(true);
    expect(isAllowedOrigin('http://127.0.0.1:5173')).toBe(true);
  });

  it('refuses another site trying to spend the quota', () => {
    expect(isAllowedOrigin('https://evil.example')).toBe(false);
  });

  it('refuses a look-alike that merely contains an allowed origin', () => {
    expect(isAllowedOrigin('https://protein-variant-explorer.nic-lendrum.workers.dev.evil.example')).toBe(false);
    expect(isAllowedOrigin('https://evil.example/?x=http://localhost:5173')).toBe(false);
  });

  it('refuses a subdomain that was never listed', () => {
    expect(isAllowedOrigin('https://staging.protein-variant-explorer.nic-lendrum.workers.dev')).toBe(false);
  });

  it('refuses the same host over plain http', () => {
    expect(isAllowedOrigin('http://protein-variant-explorer.nic-lendrum.workers.dev')).toBe(false);
  });

  it('refuses a missing or malformed origin', () => {
    expect(isAllowedOrigin(null)).toBe(false);
    expect(isAllowedOrigin('')).toBe(false);
    expect(isAllowedOrigin('null')).toBe(false);
    expect(isAllowedOrigin('not a url')).toBe(false);
  });

  it('never allows a wildcard', () => {
    expect(ALLOWED_ORIGINS).not.toContain('*');
    expect(isAllowedOrigin('*')).toBe(false);
  });
});

describe('corsHeaders', () => {
  it('echoes an allowed origin rather than answering with a wildcard', () => {
    const h = corsHeaders('http://localhost:5173');
    expect(h['Access-Control-Allow-Origin']).toBe('http://localhost:5173');
    expect(h['Access-Control-Allow-Origin']).not.toBe('*');
  });

  it('varies on Origin, so a cache cannot serve one site another site answer', () => {
    expect(corsHeaders('http://localhost:5173').Vary).toBe('Origin');
  });

  it('grants nothing at all to a disallowed origin', () => {
    expect(corsHeaders('https://evil.example')['Access-Control-Allow-Origin']).toBeUndefined();
  });
});
