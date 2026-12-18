/**
 * Site base helper.
 *
 * The docs deploy as a GitHub Pages project under `/FerrisDocs/`, so every
 * root-relative internal link needs the base in development and production.
 * External, protocol-relative and fragment links pass through untouched.
 */
const base = import.meta.env.BASE_URL.replace(/\/+$/, '');

export function withBase(path: string): string {
  if (!path.startsWith('/') || path.startsWith('//')) {
    return path;
  }
  if (
    base === '' ||
    path === base ||
    path.startsWith(`${base}/`) ||
    path.startsWith(`${base}?`) ||
    path.startsWith(`${base}#`)
  ) {
    return path;
  }
  return `${base}${path}`;
}
