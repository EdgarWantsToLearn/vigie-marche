export const watchStorage = 'vigie-marche-watch-v1';

export function watchSnapshot(storage, now = new Date()) {
  const watches = JSON.parse(storage.getItem(watchStorage) ?? '[]');
  if (!Array.isArray(watches)) throw new TypeError('Format du suivi local invalide.');
  return {
    schema_version: 1,
    source: 'vigie-marche-mon-suivi',
    exported_at: now.toISOString(),
    records: { watches },
  };
}
