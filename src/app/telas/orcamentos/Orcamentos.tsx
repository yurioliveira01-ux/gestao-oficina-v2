import { useSyncExternalStore } from 'react';
import { Carteira } from './Carteira';
import { EditorOrcamento } from './Editor';

const assinar = (f: () => void) => {
  window.addEventListener('hashchange', f);
  return () => window.removeEventListener('hashchange', f);
};

export function Orcamentos() {
  const hash = useSyncExternalStore(assinar, () => location.hash);
  const id = new URLSearchParams(hash.split('?')[1] ?? '').get('id');
  return id ? <EditorOrcamento key={id} id={id} /> : <Carteira />;
}
