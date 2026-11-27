// Quem está usando o app (disponível para todas as telas).
import { createContext, useContext } from 'react';
import type { UsuarioAtual } from '../shared/api';
import type { NomeTabela } from '../shared/tabelas';
import { camposGravaveis, podeLer } from '../shared/permissoes';

export const SessaoContexto = createContext<UsuarioAtual | null>(null);

export function useUsuario(): UsuarioAtual {
  const u = useContext(SessaoContexto);
  if (!u) throw new Error('useUsuario fora da sessão');
  return u;
}

/** O que o perfil pode fazer numa tabela (a mesma regra do servidor). */
export function usePode(tabela: NomeTabela) {
  const u = useUsuario();
  return { ler: podeLer(u.perfil, tabela), gravar: camposGravaveis(u.perfil, tabela).length > 0, admin: u.perfil === 'administrador' };
}
