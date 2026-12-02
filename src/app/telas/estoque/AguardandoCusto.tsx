// Aguardando custo: entradas lançadas sem valor (normalmente pelo almoxarifado), com a foto da nota,
// para a administração preencher o custo unitário (ou o total do item).

import { useState } from 'react';
import { maisRecentes } from '../../ordem';
import type { Registro } from '../../../shared/tabelas';
import { dados, useConexao } from '../../dados';
import { mensagemDeErro } from '../../componentes/Formulario';
import { data as dataBr, reais } from '../../formato';
import { qtd, useEstoque, type Estoque } from './dados';
import { enviarFotoDaNota, numeroDe } from './EntradaSaida';

function CartaoEntrada({ m, estoque }: { m: Registro; estoque: Estoque }) {
  const conexao = useConexao();
  const material = estoque.material(m.material_id);
  const quantidade = Number(m.quantidade);
  const [unitario, setUnitario] = useState('');
  const [total, setTotal] = useState('');
  const [atualizarCadastro, setAtualizarCadastro] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const custo = unitario.trim() ? numeroDe(unitario) : total.trim() ? Math.round((numeroDe(total) / quantidade) * 10000) / 10000 : NaN;
  return (
    <div className="cartao entrada-sem-custo">
      <div className="entrada-sem-custo-topo">
        <div>
          <h3>{(material?.nome as string) ?? 'Material'}</h3>
          <p className="fino">
            {[`${qtd(quantidade, material?.unidade)}`, dataBr(m.data), m.fornecedor, m.nota_numero ? `NF ${m.nota_numero}` : '', m.motivo].filter(Boolean).join(' · ')}
          </p>
          {material && typeof material.custo_unitario === 'number' && (
            <p className="fino">
              Custo atual no cadastro: {reais(material.custo_unitario)} / {material.unidade as string}
              {' '}
              <button className="link" type="button" onClick={() => (setUnitario(String(material.custo_unitario).replace('.', ',')), setTotal(''))}>
                usar este
              </button>
            </p>
          )}
        </div>
        {m.nota_foto ? (
          <a className="miniatura-nota" href={`/api/movimentacoes/${m.id}/nota`} target="_blank" rel="noreferrer" title="Abrir a foto da nota">
            {String(m.nota_foto).endsWith('.pdf') ? <span>PDF da nota</span> : <img src={`/api/movimentacoes/${m.id}/nota`} alt="Foto da nota" loading="lazy" />}
          </a>
        ) : (
          <label className="miniatura-nota vazia">
            Sem foto
            <input
              type="file"
              accept="image/*,application/pdf"
              hidden
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                setErro(null);
                try {
                  await enviarFotoDaNota(m, f);
                } catch (err) {
                  setErro(mensagemDeErro(err));
                }
              }}
            />
            <span className="link">enviar</span>
          </label>
        )}
      </div>
      <form
        className="grade-campos"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!(custo >= 0)) return setErro('Informe o custo unitário ou o total do item.');
          setErro(null);
          setEnviando(true);
          try {
            // Lançamento e cadastro juntos: se um falha, nenhum muda (antes, a entrada saía da lista e o erro do cadastro sumia).
            await dados.gravarJunto([
              { acao: 'alterar', tabela: 'movimentacoes', registro: m, dados: { custo_unitario: custo } },
              ...(atualizarCadastro && material && material.custo_unitario !== custo ? [{ acao: 'alterar' as const, tabela: 'materiais' as const, registro: material, dados: { custo_unitario: custo } }] : []),
            ]);
          } catch (err) {
            setErro(mensagemDeErro(err));
          }
          setEnviando(false);
        }}
      >
        <label className="campo">
          <span className="campo-rotulo">Custo unitário (R$)</span>
          <input inputMode="decimal" value={unitario} onChange={(e) => (setUnitario(e.target.value), setTotal(''))} />
        </label>
        <label className="campo">
          <span className="campo-rotulo">ou total do item na nota (R$)</span>
          <input inputMode="decimal" value={total} onChange={(e) => (setTotal(e.target.value), setUnitario(''))} />
          {total.trim() && Number.isFinite(custo) && (
            <span className="campo-ajuda">
              = {reais(custo)} por {material?.unidade as string}
            </span>
          )}
        </label>
        <label className="campo campo-marcar">
          <input type="checkbox" checked={atualizarCadastro} onChange={(e) => setAtualizarCadastro(e.target.checked)} />
          <span>Atualizar também o custo do material no cadastro</span>
        </label>
        <div className="acoes">
          <button className="primario" disabled={enviando || conexao !== 'conectado'}>
            {enviando ? 'Salvando…' : 'Salvar custo'}
          </button>
        </div>
      </form>
      {erro && <p className="erro">{erro}</p>}
    </div>
  );
}

export function AguardandoCusto() {
  const estoque = useEstoque();
  const pendentes = estoque.movimentacoes.lista
    .filter((m) => m.sentido === 'entrada' && !m.retorno && !m.ajuste && (m.custo_unitario === null || m.custo_unitario === undefined))
    .sort(maisRecentes);
  return (
    <section className="pagina">
      <h1>Aguardando custo</h1>
      <p className="lead">Entradas lançadas sem valor. Confira a foto da nota e preencha o custo. Ao salvar, a entrada sai desta lista.</p>
      {!estoque.carregado ? (
        <p className="fino">Carregando…</p>
      ) : pendentes.length ? (
        <>
          <p className="fino">{pendentes.length} entrada(s) aguardando custo, das mais antigas para as mais novas.</p>
          {pendentes.map((m) => (
            <CartaoEntrada key={m.id} m={m} estoque={estoque} />
          ))}
        </>
      ) : (
        <div className="cartao">
          <p>Nenhuma entrada aguardando custo.</p>
        </div>
      )}
    </section>
  );
}
