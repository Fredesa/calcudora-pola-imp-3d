import { describe, expect, it } from 'vitest';
import { buildPriceTiers } from './pricingTiers';

describe('niveles de precio híbridos', () => {
  it('calcula rápido, estándar y premium con redondeo a miles', () => {
    const tiers = buildPriceTiers(25_000, 2);
    expect(tiers[1].unitRounded).toBe(25_000);
    expect(tiers[1].lotRounded).toBe(50_000);
    expect(tiers[0].unitRounded).toBe(20_000);
    expect(tiers[2].unitRounded).toBe(38_000);
  });
});