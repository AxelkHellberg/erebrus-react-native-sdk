import type { Theme } from './types/theme';

export const resolveTheme = <T extends Partial<Theme>>(
  defaults: T,
  overrides?: Partial<Theme>,
): T & Partial<Theme> => {
  const definedColors: Partial<Theme> = {};
  for (const key of Object.keys(overrides ?? {}) as (keyof Theme)[]) {
    const value = overrides?.[key];
    if (value !== undefined) definedColors[key] = value;
  }
  return { ...defaults, ...definedColors };
};
