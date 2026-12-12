/**
 * Renders the Go-template subset used in descriptor field values:
 * `{{.A.B}}` is replaced by the value at that path, missing paths render as
 * an empty string, and everything else is copied as is.
 */
export function renderTemplate(template: string, view: Readonly<Record<string, unknown>>): string {
  return template.replace(/\{\{\s*\.([A-Za-z0-9_.]+)\s*\}\}/gu, (_match, path: string) => {
    let current: unknown = view;
    for (const segment of path.split('.')) {
      if (typeof current !== 'object' || current === null) return '';
      current = (current as Record<string, unknown>)[segment];
    }
    if (current === undefined || current === null) return '';
    return typeof current === 'object' ? JSON.stringify(current) : String(current);
  });
}
