// Conversão entre o formato da API e o formato do banco, e validação de cada campo.

import { TABELAS, type Campo, type NomeTabela, type Registro } from '../shared/tabelas';

export class ErroApi extends Error {
  constructor(
    readonly status: 400 | 401 | 403 | 404 | 409 | 410 | 413 | 415 | 422 | 429 | 500 | 503,
    readonly codigo: string,
    mensagem: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(mensagem);
  }
}

const DATA = /^\d{4}-\d{2}-\d{2}$/;
const LIMITE_TEXTO = 20_000;

export function dataValida(valor: string): boolean {
  if (!DATA.test(valor)) return false;
  const data = new Date(valor + 'T00:00:00Z');
  return Number.isFinite(data.getTime()) && data.toISOString().slice(0, 10) === valor;
}

/** Valida um valor vindo da API e devolve como ele vai para o banco. */
export function paraBanco(nome: string, campo: Campo, valor: unknown): string | number | null {
  const erro = (motivo: string) => new ErroApi(422, 'campo_invalido', `${campo.rotulo}: ${motivo}`, { campo: nome });
  if (valor === undefined || valor === null || valor === '') {
    if (campo.obrigatorio) throw erro('preencha este campo.');
    return null;
  }
  let convertido: string | number;
  switch (campo.tipo) {
    case 'texto': {
      if (typeof valor !== 'string' && typeof valor !== 'number') throw erro('texto inválido.');
      convertido = String(valor);
      if (convertido.length > (campo.limite ?? LIMITE_TEXTO)) throw erro('texto longo demais.');
      if (campo.obrigatorio && !convertido.trim()) throw erro('preencha este campo.');
      break;
    }
    case 'inteiro':
    case 'decimal': {
      const numero = typeof valor === 'string' ? Number(valor.replace(',', '.')) : valor;
      if (typeof numero !== 'number' || !Number.isFinite(numero)) throw erro('informe um número.');
      if (campo.tipo === 'inteiro' && !Number.isInteger(numero)) throw erro('informe um número inteiro.');
      if (campo.min !== undefined && numero < campo.min) throw erro(`o mínimo é ${campo.min}.`);
      if (campo.max !== undefined && numero > campo.max) throw erro(`o máximo é ${campo.max}.`);
      convertido = numero;
      break;
    }
    case 'booleano': {
      if (valor === true || valor === 1 || valor === '1') convertido = 1;
      else if (valor === false || valor === 0 || valor === '0') convertido = 0;
      else throw erro('use sim ou não.');
      break;
    }
    case 'data': {
      if (typeof valor !== 'string' || !dataValida(valor)) throw erro('data inválida (use AAAA-MM-DD).');
      convertido = valor;
      break;
    }
    case 'datahora': {
      if (typeof valor !== 'string' || !Number.isFinite(Date.parse(valor))) throw erro('data e hora inválidas.');
      convertido = new Date(valor).toISOString();
      break;
    }
    case 'json': {
      try {
        convertido = JSON.stringify(valor);
      } catch {
        throw erro('valor inválido.');
      }
      if (convertido.length > (campo.limite ?? LIMITE_TEXTO)) throw erro('conteúdo longo demais.');
      break;
    }
  }
  if (campo.opcoes && !campo.opcoes.includes(convertido)) throw erro('opção inválida.');
  return convertido;
}

/** Converte uma linha do banco para o formato da API (booleanos e JSON). */
export function deBanco(tabela: NomeTabela, linha: Record<string, unknown>): Registro {
  const campos: Record<string, Campo> = TABELAS[tabela].campos;
  const saida: Record<string, unknown> = { ...linha };
  for (const [nome, campo] of Object.entries(campos)) {
    const valor = saida[nome];
    if (valor === null || valor === undefined) continue;
    if (campo.tipo === 'booleano') saida[nome] = valor === 1 || valor === true;
    else if (campo.tipo === 'json' && typeof valor === 'string') {
      try {
        saida[nome] = JSON.parse(valor);
      } catch {
        saida[nome] = null;
      }
    }
  }
  return saida as Registro;
}

/** Igualdade de valores no formato da API (para saber se um campo mudou). */
export function iguais(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || a === undefined || b === undefined) return (a ?? null) === (b ?? null);
  if (typeof a === 'object' || typeof b === 'object') return JSON.stringify(a) === JSON.stringify(b);
  return false;
}

/** Traduz erros do banco (restrições) para mensagens claras. */
export function erroDoBanco(e: unknown): ErroApi | null {
  const texto = e instanceof Error ? e.message : String(e);
  if (texto.includes('UNIQUE constraint failed: usuarios.email'))
    return new ErroApi(409, 'duplicado', 'Já existe um usuário com este e-mail (veja também a Lixeira).');
  if (texto.includes('UNIQUE constraint failed: custos_mensais_equipe'))
    return new ErroApi(409, 'duplicado', 'Já existe um custo desta equipe para este mês.');
  if (texto.includes('UNIQUE constraint failed: orcamentos.numero'))
    return new ErroApi(409, 'numero_repetido', 'Este número de orçamento já está em uso. Tente de novo (o próximo número livre é usado automaticamente).', { campo: 'numero' });
  if (texto.includes('UNIQUE constraint failed: equipes.nome'))
    return new ErroApi(409, 'duplicado', 'Já existe uma equipe com este nome.');
  if (texto.includes('UNIQUE constraint failed') && texto.includes('.id'))
    return new ErroApi(409, 'ja_existe', 'Já existe um registro com este código.');
  if (texto.includes('UNIQUE constraint failed')) return new ErroApi(409, 'duplicado', 'Este registro já existe.');
  if (texto.includes('FOREIGN KEY constraint failed'))
    return new ErroApi(409, 'ligacao', 'Há registros ligados que impedem esta operação (ou o registro ligado não existe).');
  if (texto.includes('CHECK constraint failed')) return new ErroApi(422, 'valor_invalido', 'Um dos valores está fora do permitido.');
  if (texto.includes('NOT NULL constraint failed')) return new ErroApi(422, 'campo_obrigatorio', 'Falta preencher um campo obrigatório.');
  return null;
}
