import { describe, it, expect } from 'vitest';
import { offToFood } from './off';
import { validBarcode } from './barcode';

describe('barcodes and Open Food Facts', () => {
  it('checks EAN/UPC check digits', () => {
    expect(validBarcode('3017620422003')).toBe(true);
    expect(validBarcode('3017620422004')).toBe(false);
    expect(validBarcode('96385074')).toBe(true);
    expect(validBarcode('12345')).toBe(false);
  });
  it('maps a product per 100 g; carbs are taken as net (EU labels)', () => {
    const f = offToFood('3017620422003', { product_name: 'Nutella', brands: 'Ferrero, X', serving_size: '15 g', serving_quantity: 15,
      nutriments: { 'energy-kcal_100g': 539, proteins_100g: 6.3, carbohydrates_100g: 57.5, fat_100g: 30.9, fiber_100g: 0, salt_100g: 0.107 } })!;
    expect([f.name, f.brand, f.kcal, f.net_carbs, f.salt, f.source, f.barcode]).toEqual(['Nutella', 'Ferrero', 539, 57.5, 0.11, 'off', '3017620422003']);
    expect(f.servings).toEqual([{ name: '1 serving', grams: 15 }]);
    expect(f.sugar).toBeNull();
  });
  it('uses kJ when kcal is missing, converts alcohol % vol to grams', () => {
    const f = offToFood('1', { product_name: 'Beer', nutriments: { energy_100g: 180, alcohol_100g: 5 } })!;
    expect(f.kcal).toBe(43);
    expect(f.alcohol_g).toBe(3.9);
  });
  it('rejects a product without a name or energy', () => {
    expect(offToFood('1', { product_name: 'X', nutriments: {} })).toBeNull();
    expect(offToFood('1', { nutriments: { 'energy-kcal_100g': 100 } })).toBeNull();
  });
});
