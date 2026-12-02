// Excluir materiais do estoque (um ou vários): mostra o que a exclusão afeta e manda tudo para a Lixeira.
// Excluir não apaga o histórico, não muda orçamentos nem preços, e dá para restaurar depois.

import { useEffect, useMemo, useState } from 'react';
import type { Registro } from '../../../shared/tabelas';
import { dados } from '../../dados';
import { api } from '../../api';
import { mensagemDeErro } from '../../componentes/Formulario';
import { resumoDaExclusao, type UsoDoMaterial } from '../../../regras/exclusao';
import { qtd } from './dados';

const POR_CONSULTA = 90; // o servidor aceita até 90 materiais por consulta
const POR_GRAVACAO = 50; // e até 60 gravações por vez

export function ExclusaoDeMateriais({
  materiais,
  saldoDe,
  aoConcluir,
  aoCancelar,
}: {
  materiais: Registro[];
  saldoDe: (id: string) => number;
  aoConcluir: () => void;
  aoCancelar: () => void;
}) {
  const [uso, setUso] = useState<Record<string, UsoDoMaterial>>({});
  const [consultando, setConsultando] = useState(true);
  const [semUso, setSemUso] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const ids = useMemo(() => materiais.map((m) => m.id), [materiais]);

  useEffect(() => {
    let cancelado = false;
    (async () => {
      try {
        const total: Record<string, UsoDoMaterial> = {};
        for (let i = 0; i < ids.length; i += POR_CONSULTA) {
          const r = await api<{ uso: Record<string, UsoDoMaterial> }>('POST', '/api/estoque/uso', { ids: ids.slice(i, i + POR_CONSULTA) });
          Object.assign(total, r.uso);
        }
        if (!cancelado) setUso(total);
      } catch {
        if (!cancelado) setSemUso(true); // não deu para consultar: ainda dá para excluir, só sem o detalhe
      } finally {
        if (!cancelado) setConsultando(false);
      }
    })();
    return () => {
      cancelado = true;
    };
  }, [ids]);

  const resumo = useMemo(
    () => resumoDaExclusao(materiais.map((m) => ({ id: m.id, nome: String(m.nome ?? ''), unidade: String(m.unidade ?? ''), saldo: saldoDe(m.id) })), uso),
    [materiais, uso, saldoDe],
  );

  async function excluir() {
    setOcupado(true);
    setErro(null);
    let feitos = 0;
    try {
      for (let i = 0; i < materiais.length; i += POR_GRAVACAO) {
        const pedaco = materiais.slice(i, i + POR_GRAVACAO);
        await dados.gravarJunto(pedaco.map((registro) => ({ acao: 'excluir' as const, tabela: 'materiais' as const, registro })));
        feitos += pedaco.length;
      }
      aoConcluir();
    } catch (e) {
      setErro(`${mensagemDeErro(e)}${feitos ? ` ${feitos} de ${materiais.length} já foram para a Lixeira.` : ''}`);
      setOcupado(false);
    }
  }

  const n = resumo.total;
  const rotulo = n === 1 ? 'material' : 'materiais';
  return (
    <div className="cartao exclusao-de-materiais" role="alertdialog" aria-label="Confirmar exclusão">
      <h2>
        Excluir {n} {rotulo} do estoque?
      </h2>
      <ul className="fino" style={{ margin: '0 0 8px', paddingLeft: 18 }}>
        {resumo.nomes.map((nome, i) => (
          <li key={i}>{nome}</li>
        ))}
        {resumo.alemDosNomes > 0 && <li>…e mais {resumo.alemDosNomes}</li>}
      </ul>
      {consultando ? (
        <p className="fino">Conferindo onde {n === 1 ? 'ele é usado' : 'eles são usados'}…</p>
      ) : (
        <ul className="avisos-da-exclusao">
          {resumo.comSaldo.length > 0 && (
            <li>
              <strong>{resumo.comSaldo.length}</strong> {resumo.comSaldo.length === 1 ? 'tem' : 'têm'} saldo em estoque (
              {Object.entries(resumo.saldoPorUnidade)
                .map(([un, v]) => qtd(v, un))
                .join(', ')}
              ). O saldo deixa de aparecer no estoque.
            </li>
          )}
          {resumo.comMovimentos > 0 && (
            <li>
              <strong>{resumo.comMovimentos}</strong> {resumo.comMovimentos === 1 ? 'tem' : 'têm'} entradas e saídas registradas: elas ficam guardadas.
            </li>
          )}
          {resumo.usadosEmOrcamentos > 0 && (
            <li>
              <strong>{resumo.usadosEmOrcamentos}</strong> {resumo.usadosEmOrcamentos === 1 ? 'foi usado' : 'foram usados'} em orçamentos. Os orçamentos e os preços <strong>não mudam</strong>, mas o item fica sem material ligado.
            </li>
          )}
          {resumo.usadosNasListasDeCompra > 0 && (
            <li>
              <strong>{resumo.usadosNasListasDeCompra}</strong> {resumo.usadosNasListasDeCompra === 1 ? 'aparece' : 'aparecem'} em ajustes manuais da lista de compras.
            </li>
          )}
          {semUso && <li>Não foi possível conferir onde {n === 1 ? 'ele é usado' : 'eles são usados'}. Mesmo assim, dá para excluir.</li>}
          {!semUso && resumo.semNenhumUso === n && resumo.comSaldo.length === 0 && <li>Sem saldo, sem movimentações e sem uso em orçamentos.</li>}
          <li>Vai para a <strong>Lixeira</strong>: dá para restaurar depois.</li>
        </ul>
      )}
      {erro && <p className="erro" role="alert">{erro}</p>}
      <div className="acoes" style={{ justifyContent: 'flex-start' }}>
        <button className="perigo" disabled={ocupado || consultando} onClick={() => void excluir()}>
          {ocupado ? 'Excluindo…' : `Excluir ${n} ${rotulo}`}
        </button>
        <button className="secundario" disabled={ocupado} onClick={aoCancelar}>
          Cancelar
        </button>
      </div>
    </div>
  );
}
