// Partes do lançamento do financeiro que a lista genérica não cobre: cheque (número, emissor e fornecedor)
// e o imposto, que só é descontado se a pessoa pedir.
import { CampoEditavel } from '../../componentes/Formulario';
import { reais } from '../../formato';

export const CAMPOS_LANCAMENTO = ['descricao', 'tipo', 'categoria', 'forma', 'valor_bruto', 'taxa_valor', 'valor', 'vencimento', 'situacao', 'data_liquidacao', 'orcamento_id'];

const CAMPOS_CHEQUE = ['cheque_numero', 'cheque_emissor', 'cheque_fornecedor'];

/** `impostoDoOrcamento`: percentual de imposto do orçamento ligado (para o botão de descontar). */
export function ExtrasDoLancamento({
  valor,
  mudar,
  impostoDoOrcamento,
  desativado,
}: {
  valor: (c: string) => unknown;
  mudar: (c: string, v: unknown) => void;
  impostoDoOrcamento?: number;
  desativado?: boolean;
}) {
  const pct = typeof valor('imposto_percentual') === 'number' ? (valor('imposto_percentual') as number) : null;
  const bruto = typeof valor('valor_bruto') === 'number' ? (valor('valor_bruto') as number) : typeof valor('valor') === 'number' ? (valor('valor') as number) : null;
  return (
    <>
      {valor('forma') === 'cheque' && (
        <>
          <h3>Cheque</h3>
          <div className="grade-campos">
            {CAMPOS_CHEQUE.map((c) => (
              <CampoEditavel key={c} tabela="lancamentos" nome={c} valor={valor(c)} aoMudar={(v) => mudar(c, v)} desativado={desativado} />
            ))}
          </div>
        </>
      )}
      <h3>Imposto</h3>
      <p className="fino">
        O valor lançado já desconta a taxa da maquininha ou do boleto. O imposto <strong>não</strong> é descontado sozinho: use o botão só nas operações em que você paga imposto.
      </p>
      <div className="grade-campos">
        <CampoEditavel tabela="lancamentos" nome="imposto_percentual" valor={valor('imposto_percentual')} aoMudar={(v) => mudar('imposto_percentual', v)} desativado={desativado} />
      </div>
      {!desativado && (
        <div className="acoes" style={{ justifyContent: 'flex-start' }}>
          {impostoDoOrcamento !== undefined && pct !== impostoDoOrcamento && (
            <button type="button" className="secundario" onClick={() => mudar('imposto_percentual', impostoDoOrcamento)}>
              Descontar imposto do orçamento ({impostoDoOrcamento.toLocaleString('pt-BR')}%)
            </button>
          )}
          {pct !== null && (
            <button type="button" className="secundario" onClick={() => mudar('imposto_percentual', null)}>
              Não descontar imposto
            </button>
          )}
        </div>
      )}
      {pct !== null && bruto !== null && (
        <p className="fino">
          Imposto de {pct.toLocaleString('pt-BR')}% sobre {reais(bruto)} = {reais(Math.round(bruto * pct) / 100)} (aparece no valor depois de salvar).
        </p>
      )}
    </>
  );
}
