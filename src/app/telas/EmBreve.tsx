import { TELAS, type IdTela } from '../../shared/permissoes';

export const ETAPAS: Record<number, { nome: string; conteudo: string }> = {
  1: { nome: 'Fundação', conteudo: 'Banco de dados, login, perfis, histórico, tempo real, lixeira, Usuários e Configurações.' },
  2: { nome: 'Clientes e briefings', conteudo: 'Cadastro com CEP, Kanban por etapa, briefings, anotações, anexos e detalhamentos.' },
  3: { nome: 'Orçamentos', conteudo: 'Ambientes, itens, cinco modos de precificação, pagamento composto, PDF da proposta e aprovação.' },
  4: { nome: 'Produção e agenda', conteudo: 'Cartões por etapa, ficha do projeto, agenda das equipes e despesas extras.' },
  5: { nome: 'Estoque', conteudo: 'Materiais, catálogo, entrada e saída rápida no celular e a lista "aguardando custo".' },
  6: { nome: 'Financeiro, pós-venda e painel', conteudo: 'Fluxo de caixa, lucro real por projeto, relatórios de equipe, NPS e indicadores.' },
  7: { nome: 'Migração e virada', conteudo: 'Importação do backup do v84, conferência dos totais e apresentação para a equipe.' },
};

export function EmBreve({ id }: { id: IdTela }) {
  const tela = TELAS.find((t) => t.id === id)!;
  const etapa = ETAPAS[tela.etapa]!;
  return (
    <section className="pagina">
      <h1>{tela.nome}</h1>
      <div className="cartao vazio">
        <p className="destaque">Esta tela chega na etapa {tela.etapa}: {etapa.nome}.</p>
        <p>{etapa.conteudo}</p>
        <p className="fino">Até lá, continue usando o v84 para esta parte.</p>
      </div>
    </section>
  );
}
