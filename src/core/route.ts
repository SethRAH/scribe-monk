/** Hash routes: `#/<type>` picks a tool; anything else is the first (default) tool. */
export const routeHash = (type: string): string => `#/${type}`;

export function routeFor(hash: string, types: readonly string[]): string {
  const m = /^#\/([\w-]+)$/.exec(hash);
  const t = m?.[1];
  if (t !== undefined && types.includes(t)) return t;
  const first = types[0];
  if (first === undefined) throw new Error('no tools');
  return first;
}
