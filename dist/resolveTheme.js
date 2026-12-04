"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.resolveTheme = void 0;
const resolveTheme = (defaults, overrides) => {
    const definedColors = {};
    for (const key of Object.keys(overrides ?? {})) {
        const value = overrides?.[key];
        if (value !== undefined)
            definedColors[key] = value;
    }
    return { ...defaults, ...definedColors };
};
exports.resolveTheme = resolveTheme;
