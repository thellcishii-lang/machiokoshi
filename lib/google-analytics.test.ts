// lib/google-analytics.test.ts
import { describe, expect, it } from 'vitest';
import {
  normalizeGaMeasurementId,
  parseGaMeasurementId,
} from './google-analytics';

describe('normalizeGaMeasurementId', () => {
  it('G- 形式を受け付け、小文字は大文字に正規化する', () => {
    expect(normalizeGaMeasurementId('G-ABC123XYZ0')).toBe('G-ABC123XYZ0');
    expect(normalizeGaMeasurementId(' g-abc123xyz0 ')).toBe('G-ABC123XYZ0');
  });

  it('未指定・空は null（計測しない）', () => {
    expect(normalizeGaMeasurementId(undefined)).toBeNull();
    expect(normalizeGaMeasurementId(null)).toBeNull();
    expect(normalizeGaMeasurementId('  ')).toBeNull();
  });

  it('形式が違うものはエラー', () => {
    expect(() => normalizeGaMeasurementId('UA-123456-1')).toThrow();
    expect(() => normalizeGaMeasurementId('G-')).toThrow();
    expect(() => normalizeGaMeasurementId('G-ABC DEF')).toThrow();
    expect(() => normalizeGaMeasurementId(123)).toThrow();
  });
});

describe('parseGaMeasurementId', () => {
  it('正しい形式だけ通し、それ以外は null に倒す', () => {
    expect(parseGaMeasurementId('G-ABC123XYZ0')).toBe('G-ABC123XYZ0');
    expect(parseGaMeasurementId('g-abc123xyz0')).toBe('G-ABC123XYZ0');
    expect(parseGaMeasurementId('not-an-id')).toBeNull();
    expect(parseGaMeasurementId(null)).toBeNull();
    expect(parseGaMeasurementId(undefined)).toBeNull();
    expect(parseGaMeasurementId(42)).toBeNull();
  });
});
