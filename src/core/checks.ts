/** Type guards for validating saved records field by field. */
export const isBool = (v: unknown): v is boolean => typeof v === 'boolean';

export const isOneOf =
  <T extends string>(xs: readonly T[]) =>
  (v: unknown): v is T =>
    typeof v === 'string' && (xs as readonly string[]).includes(v);
