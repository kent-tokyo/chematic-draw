// The web build of the name table is ESM; the table itself is tested through
// the Node build in nameLookup.test.ts.
export default async function init(): Promise<void> {}
export function lookup_name(): string {
  return '[]';
}
