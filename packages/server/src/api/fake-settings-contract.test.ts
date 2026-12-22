import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { DEFAULT_SETTINGS } from '@autoregister/shared';
// @ts-expect-error -- plain .mjs e2e fixture with no type declarations (see the
// `e2e/**` block in eslint.config.mjs; there is no tsconfig project for it).
import { NUMERIC_BOUNDS, defaultSettings } from '../../../../e2e/fake-settings.mjs';
// @ts-expect-error -- same: a plain .mjs fixture with no type declarations.
import { powerStatus } from '../../../../e2e/fake-power.mjs';
import type { PowerStatusDto } from './server';
import { settingsSchema } from './server';

/**
 * The fake backend is a hand-maintained parallel copy of the settings contract.
 * Three separate features (#35's budget snapshot, #34's `/resume`, #36's
 * operation speed) shipped without updating it, and each time the only symptom
 * was an unrelated-looking e2e failure — because the fake happily served a
 * settings object the product could not produce, and the page then rejected its
 * own form.
 *
 * These tests derive the fake's obligations from the real `DEFAULT_SETTINGS` and
 * the real `settingsSchema`, so drift fails here — fast, named, and one file away
 * from the mistake — instead of in a Playwright timeout.
 */

/** A body as the Settings page sends it: the whole settings object, not a patch. */
function fullBody(): Record<string, unknown> {
  return { ...defaultSettings(), email: { host: 'h', port: 25, user: 'u', pass: 'p', to: 't' } };
}

/** Replace the settings page's whole-object payload with one field changed. */
function bodyWith(key: string, value: unknown): Record<string, unknown> {
  return { ...fullBody(), [key]: value };
}

function accepts(body: Record<string, unknown>): boolean {
  return settingsSchema.safeParse(body).success;
}

/**
 * The `min`/`max` a numeric field declares, or `undefined` for neither.
 *
 * Reads zod's public API only (`instanceof`, `unwrap()`, `minValue`/`maxValue`). An
 * earlier version walked `_def.typeName` and `_def.checks[].kind`; zod 4 renamed both,
 * so every bound silently came back as `undefined`.
 *
 * `.partial()` wraps every field in a `ZodOptional`, hence the unwrapping; the other
 * wrappers are covered so that adding e.g. a `.default()` cannot hide a bound.
 */
function numberBounds(schema: unknown): { min?: number; max?: number } {
  let current = schema;
  while (
    current instanceof z.ZodOptional ||
    current instanceof z.ZodNullable ||
    current instanceof z.ZodDefault ||
    current instanceof z.ZodReadonly ||
    current instanceof z.ZodCatch
  ) {
    current = current.unwrap();
  }
  if (!(current instanceof z.ZodNumber)) return {};
  // zod reports a missing bound as null or as ±Infinity.
  const finite = (n: number | null) => (n !== null && Number.isFinite(n) ? n : undefined);
  return { min: finite(current.minValue), max: finite(current.maxValue) };
}

const SHAPE: Record<string, unknown> = settingsSchema.shape;

/** Numeric settings the real schema pins to a lower bound, with that bound. */
function realMinimums(): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [key, schema] of Object.entries(SHAPE)) {
    const { min } = numberBounds(schema);
    if (min !== undefined) out[key] = min;
  }
  return out;
}

/** Numeric settings the real schema pins to an upper bound, with that bound. */
function realMaximums(): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [key, schema] of Object.entries(SHAPE)) {
    const { max } = numberBounds(schema);
    if (max !== undefined) out[key] = max;
  }
  return out;
}

describe('fake backend settings contract (e2e/fake-settings.mjs)', () => {
  it('exposes exactly the same settings keys as the real DEFAULT_SETTINGS', () => {
    expect(Object.keys(defaultSettings()).sort()).toEqual(Object.keys(DEFAULT_SETTINGS).sort());
  });

  it('exposes the same values, so the fake is not a different product', () => {
    const fake = defaultSettings();
    for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
      expect(fake[key as keyof typeof fake], `fake default for ${key}`).toEqual(value);
    }
  });

  it('the derivation itself works (guards against a vacuous contract test)', () => {
    // If `realMinimums()` / `realMaximums()` stop finding bounds (a zod upgrade, a new
    // wrapper around the fields), every bound assertion below would iterate an empty
    // object and pass without checking anything. Pin the known ones so that failure is
    // loud instead of silent.
    const minimums = realMinimums();
    expect(minimums.pollIntervalMinutes).toBe(1);
    expect(minimums.registerBudget).toBe(0);
    expect(minimums.opPauseMs).toBeGreaterThanOrEqual(250);
    expect(Object.keys(realMaximums()).sort()).toEqual(['opJitterMs', 'opPauseMs']);
  });

  it('every bounded field of the real schema is bounded by the fake too', () => {
    // The dangerous direction: a field the server bounds but the fake does not
    // know about. The fake would store an out-of-range value and serve it back,
    // so e2e assertions would measure a state the product cannot reach.
    for (const [key, min] of Object.entries(realMinimums())) {
      expect(NUMERIC_BOUNDS[key], `${key} missing from the fake's NUMERIC_BOUNDS`).toBeDefined();
      expect(NUMERIC_BOUNDS[key].min, `${key} lower bound`).toBe(min);
    }
    for (const [key, max] of Object.entries(realMaximums())) {
      expect(NUMERIC_BOUNDS[key], `${key} missing from the fake's NUMERIC_BOUNDS`).toBeDefined();
      expect(NUMERIC_BOUNDS[key].max, `${key} upper bound`).toBe(max);
    }
  });

  it('the fake claims no bound the real schema does not enforce', () => {
    // The mirror-image mistake, which is just as corrosive: a fake stricter than
    // the product rejects requests the real server accepts, so an e2e case can
    // fail against a server that works.
    for (const [key, bounds] of Object.entries(NUMERIC_BOUNDS) as [
      string,
      { min: number; max?: number },
    ][]) {
      expect(realMinimums()[key], `${key} is bounded in the fake but not the real schema`).toBe(
        bounds.min,
      );
      if (bounds.max !== undefined) {
        expect(realMaximums()[key], `${key} max in the fake but not the real schema`).toBe(
          bounds.max,
        );
      }
    }
  });

  it('the real schema accepts the fake defaults (the page can save what it was served)', () => {
    const result = settingsSchema.safeParse(fullBody());
    expect(result.success, JSON.stringify(result.error?.issues)).toBe(true);
  });

  it('the real schema rejects a body whose pacing fields were blanked to 0', () => {
    // The exact #36 regression: a fake that omits `opPauseMs` makes the page
    // render an empty input, coerce the blank to 0, and then refuse to submit.
    // This pins that 0 is genuinely invalid server-side, so the fix has to be a
    // fake that serves the real field — not a page that stops caring.
    expect(accepts(bodyWith('opPauseMs', 0))).toBe(false);
  });

  describe('every bound the fake enforces matches the real schema', () => {
    for (const [key, bounds] of Object.entries(NUMERIC_BOUNDS) as [
      string,
      { min: number; max?: number },
    ][]) {
      const { min, max } = bounds;
      it(`${key}: min ${min} accepted, ${min - 1} rejected`, () => {
        expect(accepts(bodyWith(key, min)), `${key} at min`).toBe(true);
        expect(accepts(bodyWith(key, min - 1)), `${key} below min`).toBe(false);
      });

      // Destructured into a local: TypeScript does not carry a narrowing of a
      // loop variable into the `it` callback, which would otherwise make
      // `max + 1` a "possibly undefined" error.
      if (max !== undefined) {
        it(`${key}: max ${max} accepted, ${max + 1} rejected`, () => {
          expect(accepts(bodyWith(key, max)), `${key} at max`).toBe(true);
          expect(accepts(bodyWith(key, max + 1)), `${key} above max`).toBe(false);
        });
      }
    }
  });
});

describe('fake backend power contract (e2e/fake-power.mjs)', () => {
  // The fake is plain JS; typing the call pins the shape at compile time, and
  // the key assertions below pin it at runtime too (a wrong *value* type would
  // otherwise sail through a key-only check).
  const status = powerStatus() as PowerStatusDto;

  it('reports exactly the keys the real PowerStatusDto carries', () => {
    // Derived from the real DTO rather than listed here: with an explicit list,
    // adding a field to the server's DTO would leave the fake silently behind.
    const realKeys = Object.keys({
      supported: false,
      enabled: false,
      active: false,
      powerSource: 'unknown',
      reason: 'disabled',
    } satisfies PowerStatusDto).sort();
    expect(Object.keys(status).sort()).toEqual(realKeys);
  });

  it('uses a reason the real KeepAwakeReason allows', () => {
    // `satisfies` above checks every reason at compile time, so this stays a
    // one-line runtime assertion rather than a second list to keep in sync.
    expect(status.reason).toBe('unsupported');
  });

  it('carries value types the Settings page can render', () => {
    expect(typeof status.supported).toBe('boolean');
    expect(typeof status.enabled).toBe('boolean');
    expect(typeof status.active).toBe('boolean');
    expect(['ac', 'battery', 'desktop', 'unknown']).toContain(status.powerSource);
  });

  it('does not claim a machine that cannot host the keeper is awake', () => {
    // `supported: false` must imply "nothing is being held". Letting the fake
    // report `active: true` on an unsupported platform is exactly the kind of
    // self-contradicting payload the real `toPowerDto()` cannot produce.
    expect(status.supported).toBe(false);
    expect(status.active).toBe(false);
  });

  it('is reachable: the fake backend registers GET /api/power', () => {
    // The keep-awake regression was not a wrong payload but a missing route —
    // the page fetched `/api/power`, got a 404, and the e2e run failed on
    // "unexpected browser errors" two files away from the cause. Reading the
    // source is crude, but it is the only check available without booting the
    // fake, and it fails loudly the moment the route is dropped again.
    const source = readFileSync(
      fileURLToPath(new URL('../../../../e2e/fake-server.mjs', import.meta.url)),
      'utf8',
    );
    expect(source).toMatch(/app\.get\(\s*'\/api\/power'/);
  });
});
