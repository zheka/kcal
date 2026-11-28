import { describe, expect, it } from 'vitest';
import { canonicalJson, compareCodeUnits, normalizedJson } from './canonical';

describe('normalizedJson', () => {
  it('is the same for the same state in another key order', () => {
    const a = { id: 'f', label: { per_100: { kcal: 1, fat_g: 2 }, is_base_in_ml: false } };
    const b = { label: { is_base_in_ml: false, per_100: { fat_g: 2, kcal: 1 } }, id: 'f' };
    expect(normalizedJson(a)).toBe(normalizedJson(b));
    expect(normalizedJson(a)).toBe(
      '{"id":"f","label":{"is_base_in_ml":false,"per_100":{"fat_g":2,"kcal":1}}}',
    );
  });

  it('leaves out undefined fields: undefined is not given', () => {
    expect(normalizedJson({ id: 'm', deleted_at: undefined })).toBe(normalizedJson({ id: 'm' }));
    expect(normalizedJson({ a: { b: undefined } })).toBe('{"a":{}}');
  });

  it('keeps the order of lists', () => {
    expect(normalizedJson([2, 1])).not.toBe(normalizedJson([1, 2]));
  });

  it('tells apart values that differ', () => {
    expect(normalizedJson({ a: 1 })).not.toBe(normalizedJson({ a: 2 }));
    expect(normalizedJson({ a: 1 })).not.toBe(normalizedJson({ a: 1, b: 0 }));
    expect(normalizedJson({ deleted_at: 5 })).not.toBe(normalizedJson({}));
  });

  it('writes -0 as 0', () => {
    expect(normalizedJson({ a: -0 })).toBe(normalizedJson({ a: 0 }));
  });
});

describe('canonicalJson', () => {
  it('sorts keys by code unit, indents by 2 and ends with a newline', () => {
    expect(canonicalJson({ b: 1, B: 2, a: [{ z: 1, y: undefined }] })).toBe(
      '{\n  "B": 2,\n  "a": [\n    {\n      "z": 1\n    }\n  ],\n  "b": 1\n}\n',
    );
  });
});

describe('compareCodeUnits', () => {
  it('orders by code unit, not by locale', () => {
    expect(['b', 'a', 'B', 'ä'].sort(compareCodeUnits)).toEqual(['B', 'a', 'b', 'ä']);
    expect(compareCodeUnits('x', 'x')).toBe(0);
  });
});
