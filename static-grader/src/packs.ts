import { useEffect, useState } from 'react';
import type { Pack, PackIndex } from './core/pack';

const json = async <T,>(url: string): Promise<T> => {
  const r = await fetch(url, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.json() as Promise<T>;
};

/** รายการงาน + ชุดโจทย์ทั้งหมด (ไฟล์เล็ก โหลดครั้งเดียว) และ config.json (ไม่บังคับ) */
export function useLibrary() {
  const [lib, setLib] = useState<{ index: PackIndex; packs: Pack[]; queueUrl: string } | null>(null);
  const [error, setError] = useState('');
  const load = () => {
    setError('');
    (async () => {
      const index = await json<PackIndex>('packs/index.json');
      const packs = await Promise.all(index.packs.map(p => json<Pack>(p.file)));
      const cfg = await json<{ queueUrl?: string }>('config.json').catch(() => ({} as { queueUrl?: string }));
      setLib({ index, packs, queueUrl: (cfg.queueUrl ?? '').trim() });
    })().catch(e => setError(e instanceof Error ? e.message : String(e)));
  };
  useEffect(load, []);
  return { lib, error, reload: load };
}
