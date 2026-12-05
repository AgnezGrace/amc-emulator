// Cartridge-owned schemas may omit optional fields written only by newer engines.
type Field = (value: unknown) => boolean;
export const integer = (min = 0, max = Number.MAX_SAFE_INTEGER): Field =>
  v => typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= max;
export const finite: Field = v => typeof v === 'number' && Number.isFinite(v);
export const bool: Field = v => typeof v === 'boolean';
export const oneOf = (...values: unknown[]): Field => v => values.includes(v);
export const list = (field: Field, max: number, min = 0): Field =>
  v => Array.isArray(v) && v.length >= min && v.length <= max && v.every(field);

export function fields(required: Record<string, Field>, optional: Record<string, Field> = {}): Field {
  const validators = new Map(Object.entries({ ...required, ...optional }));
  return v => {
    if (v === null || typeof v !== 'object' || Array.isArray(v)) return false;
    return Object.keys(required).every(k => Object.hasOwn(v, k)) &&
      Object.entries(v).every(([key, value]) => validators.get(key)?.(value) === true);
  };
}
