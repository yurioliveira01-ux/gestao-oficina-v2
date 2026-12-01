import type { IdTela } from '../shared/permissoes';

/** Telas já construídas (as outras mostram em qual etapa chegam). */
export const PRONTAS = new Set<IdTela>(['configuracoes', 'usuarios', 'historico', 'lixeira', 'clientes', 'briefings', 'detalhamentos', 'orcamentos', 'producao', 'agenda', 'estoque', 'entrada-saida', 'aguardando-custo', 'compras', 'painel', 'financeiro', 'posvenda', 'relatorios-equipe', 'importar']);
