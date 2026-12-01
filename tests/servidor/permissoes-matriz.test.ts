// Varredura da matriz de permissões: para cada tabela e perfil, o servidor faz o que PERMISSOES diz.
// Gerado a partir da própria matriz, então tabela ou perfil novo entra sozinho na conferência.
import { beforeAll, describe, expect, it } from 'vitest';
import { chamar, prepararEquipe, YURI, TAINA, MATHEUS } from './ajuda';
import { PERMISSOES, camposGravaveis, camposVisiveis } from '../../src/shared/permissoes';
import { NOMES_TABELAS } from '../../src/shared/tabelas';
import type { Perfil } from '../../src/shared/opcoes';

const PESSOA: Record<Perfil, string> = { administrador: YURI, vendas: TAINA, almoxarifado: MATHEUS };

beforeAll(prepararEquipe);

describe.each(Object.keys(PESSOA) as Perfil[])('perfil %s', (perfil) => {
  it.each([...NOMES_TABELAS])('%s: leitura e gravação seguem a matriz', async (tabela) => {
    const regra = PERMISSOES[tabela][perfil];
    const lista = await chamar(PESSOA[perfil], 'GET', `/api/t/${tabela}`);
    if (regra.ler === 'nada') {
      expect(lista.status).toBe(403);
    } else {
      expect(lista.status).toBe(200);
      const visiveis = new Set(camposVisiveis(perfil, tabela));
      for (const r of lista.corpo.registros) for (const campo of Object.keys(r)) expect(visiveis.has(campo), `${tabela}.${campo}`).toBe(true);
    }
    if (camposGravaveis(perfil, tabela).length === 0) {
      const criar = await chamar(PESSOA[perfil], 'POST', `/api/t/${tabela}`, { dados: {} });
      expect(criar.status, JSON.stringify(criar.corpo)).toBe(403);
    }
  });
});
