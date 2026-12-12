// Formatos trocados entre o app e o servidor.

import type { Perfil } from './opcoes';
import type { NomeTabela, Registro } from './tabelas';
import type { ListaDeCompras } from '../regras/compras';

export type Acao = 'criar' | 'alterar' | 'excluir' | 'restaurar' | 'apagar';

export interface UsuarioAtual {
  id: string;
  email: string;
  nome: string;
  perfil: Perfil;
}

export interface RespostaEu {
  usuario: UsuarioAtual;
  modo: 'producao' | 'vps' | 'dev' | 'teste';
  /** O grupo de login do Access acompanha a tela Usuários sozinho (precisa do segredo CF_API_TOKEN). */
  sincroniaAccess: boolean;
  /** Login próprio (VPS): a tela mostra sair/trocar senha em vez do Access. */
  loginProprio?: boolean;
  /** Senha provisória: a pessoa precisa trocar antes de usar o sistema. */
  trocarSenha?: boolean;
}

export interface RespostaLista {
  /** Número da última mudança já refletida nesta lista. */
  ate: number;
  registros: Registro[];
}

export interface RespostaGravacao {
  registro: Registro | null;
  seq: number;
}

/** Um campo que mudou desde a versão que estava na tela de quem tentou gravar. */
export interface CampoAlterado {
  campo: string;
  valor: unknown;
  por: string;
  em: string;
}

export interface RespostaErro {
  erro: string;
  mensagem: string;
}

export interface RespostaConflito extends RespostaErro {
  erro: 'conflito';
  /** O registro como está agora no banco (já filtrado para o perfil). */
  atual: Registro | null;
  /** Campo a campo: o que mudou, quem mudou e quando. */
  alterados: CampoAlterado[];
}

/**
 * Aviso de mudança enviado pelo tempo real e pela recuperação ao reconectar.
 * Quando o perfil não pode ver a tabela, vem só o `seq` (para o aparelho saber que não perdeu nada).
 */
export interface AvisoMudanca {
  seq: number;
  tabela?: NomeTabela;
  id?: string;
  acao?: Acao;
  versao?: number;
  /** Registro filtrado para o perfil; null = remover da tela (excluído ou fora do que o perfil vê). */
  registro?: Registro | null;
}

export interface RespostaMudancas {
  ate: number;
  mudancas: AvisoMudanca[];
  /** Mudanças demais desde a última conexão: o aparelho deve recarregar as listas. */
  recarregar?: boolean;
}

export type MensagemTempoReal =
  | { tipo: 'ola'; seq: number }
  | ({ tipo: 'mudanca' } & AvisoMudanca)
  | { tipo: 'sessao_encerrada'; motivo: string }
  | { tipo: 'recarregar'; tabelas: string[]; ate: number };

export interface ItemLixeira {
  tabela: NomeTabela;
  rotuloTabela: string;
  titulo: string;
  excluido_em: string;
  excluido_por: string;
  registro: Registro;
}

export interface EntradaHistorico {
  seq: number;
  tabela: NomeTabela;
  rotuloTabela: string;
  registro_id: string;
  titulo: string;
  acao: Acao;
  versao: number | null;
  usuario_id: string;
  usuario_nome: string;
  em: string;
  campos: string[];
  antes: Record<string, unknown> | null;
  depois: Record<string, unknown> | null;
}

/** Lista de compras: calculada na hora (nunca guardada). O almoxarifado recebe `custoEstimado` sempre nulo. */
export type RespostaCompras = ListaDeCompras & { geradoEm: string; iaDisponivel: boolean };
