import type { Theme } from './types/theme';
export declare const resolveTheme: <T extends Partial<Theme>>(defaults: T, overrides?: Partial<Theme>) => T & Partial<Theme>;
