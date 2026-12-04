// Contrato de compra: os textos que entram no modelo da oficina (src/contrato/modelo-contrato.docx).
// Só os trechos que mudam de um cliente para outro; as cláusulas fixas ficam no próprio modelo.

const UNIDADES = ['', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez', 'onze', 'doze', 'treze', 'catorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove'];
const DEZENAS = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
const CENTENAS = ['', 'cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos', 'seiscentos', 'setecentos', 'oitocentos', 'novecentos'];

/** 1 a 999 por extenso. */
function ate999(n: number): string {
  if (n === 100) return 'cem';
  const c = Math.floor(n / 100);
  const resto = n % 100;
  const partes: string[] = [];
  if (c) partes.push(CENTENAS[c]!);
  if (resto) partes.push(resto < 20 ? UNIDADES[resto]! : DEZENAS[Math.floor(resto / 10)]! + (resto % 10 ? ' e ' + UNIDADES[resto % 10] : ''));
  return partes.join(' e ');
}

/** Junta duas partes de um número: "e" quando a segunda é menor que cem ou centena exata ("mil e trezentos"), senão só espaço. */
const juntar = (alto: string, resto: number, baixo: string) => (resto === 0 ? alto : alto + (resto < 100 || resto % 100 === 0 ? ' e ' : ' ') + baixo);

/** Inteiro de 1 a 999.999.999 por extenso. */
function inteiroPorExtenso(n: number): string {
  const milhoes = Math.floor(n / 1_000_000);
  const resto = n % 1_000_000;
  const milhares = Math.floor(resto / 1000);
  const centenas = resto % 1000;
  let texto = '';
  if (milhares) texto = milhares === 1 ? 'mil' : ate999(milhares) + ' mil';
  if (centenas) texto = texto ? juntar(texto, centenas, ate999(centenas)) : ate999(centenas);
  if (milhoes) {
    const m = milhoes === 1 ? 'um milhão' : ate999(milhoes) + ' milhões';
    texto = texto ? juntar(m, resto, texto) : m;
  }
  return texto;
}

/** Valor em reais por extenso, como em contrato: "oito mil e trezentos reais". */
export function valorPorExtenso(valor: number): string {
  const centavosTotal = Math.round(Math.abs(valor) * 100);
  const reais = Math.floor(centavosTotal / 100);
  const centavos = centavosTotal % 100;
  const partes: string[] = [];
  if (reais || !centavos) {
    if (reais === 0) partes.push('zero real');
    else partes.push(inteiroPorExtenso(reais) + (reais === 1 ? ' real' : reais % 1_000_000 === 0 ? ' de reais' : ' reais'));
  }
  if (centavos) partes.push(inteiroPorExtenso(centavos) + (centavos === 1 ? ' centavo' : ' centavos'));
  return partes.join(' e ');
}

const decimais = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** "R$ 8.300,00 (oito mil e trezentos reais)". */
export const valorTotalEscrito = (valor: number) => `R$ ${decimais.format(valor)} (${valorPorExtenso(valor)})`;

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

/** "2026-12-04" → "4 de dezembro de 2026" (vazio se a data não for válida). */
export function dataPorExtenso(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? '');
  if (!m) return '';
  const mes = Number(m[2]);
  if (mes < 1 || mes > 12) return '';
  return `${Number(m[3])} de ${MESES[mes - 1]} de ${m[1]}`;
}

const texto = (v: unknown) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');

/** Endereço em uma linha, só com o que estiver preenchido: "Rua A, nº 10, ap 5 – Bairro – Cidade/SP – CEP 12900-000". */
export function enderecoCompleto(c: Record<string, unknown>): string {
  const rua = [texto(c.rua), texto(c.numero) ? `nº ${texto(c.numero)}` : '', texto(c.complemento)].filter(Boolean).join(', ');
  const cidade = [texto(c.cidade), texto(c.estado)].filter(Boolean).join('/');
  const digitos = texto(c.cep).replace(/\D/g, '');
  const cep = digitos.length === 8 ? `CEP ${digitos.slice(0, 5)}-${digitos.slice(5)}` : texto(c.cep) ? `CEP ${texto(c.cep)}` : '';
  return [rua, texto(c.bairro), cidade, cep].filter(Boolean).join(' – ');
}

export interface Contratante {
  estadoCivil?: string;
  nacionalidade?: string;
  profissao?: string;
  cpf?: string;
  rg?: string;
  endereco?: string;
  telefone?: string;
}

/** O que vem depois do nome do contratante, sem deixar buracos quando falta algum dado. */
export function qualificacaoDoContratante(c: Contratante): string {
  const partes = [texto(c.estadoCivil), texto(c.nacionalidade), texto(c.profissao)].filter(Boolean);
  if (texto(c.cpf)) partes.push(`inscrito(a) no CPF sob o nº ${texto(c.cpf)}`);
  if (texto(c.rg)) partes.push(`com cédula de identidade RG nº ${texto(c.rg)}`);
  if (texto(c.endereco)) partes.push(`residente e domiciliado(a) na ${texto(c.endereco)}`);
  if (texto(c.telefone)) partes.push(`responsável pelo número de telefone ${texto(c.telefone)}`);
  partes.push('doravante denominado(a) CONTRATANTE.');
  return ', ' + partes.join(', ');
}

/** Trecho da cláusula 9.1 sobre o e-mail com o projeto (duas, uma ou nenhuma data). */
export function referenciaDoEmail(emailEm: string, emailAte: string): string {
  const em = texto(emailEm);
  const ate = texto(emailAte);
  if (em && ate) return ` na data de ${em}, e atualizações feitas no mesmo em até a data de ${ate}`;
  if (em) return ` na data de ${em}`;
  if (ate) return ` com atualizações feitas no mesmo em até a data de ${ate}`;
  return '';
}

export interface EntradaContrato extends Contratante {
  contratanteNome: string;
  numeroProjeto: string;
  valorTotal: number;
  formaPagamento: string;
  prazoEntrega: string;
  enderecoInstalacao: string;
  emailEm: string;
  emailAte: string;
  itens: string[];
  local: string;
  data: string; // AAAA-MM-DD
}

/** Campos do modelo (os {{nome}} do .docx) a partir do que a pessoa conferiu na tela. */
export function camposDoContrato(e: EntradaContrato): Record<string, string> {
  return {
    contratante_nome: texto(e.contratanteNome),
    contratante_qualificacao: qualificacaoDoContratante(e),
    contratante_cpf: texto(e.cpf),
    numero_projeto: texto(e.numeroProjeto),
    valor_total: valorTotalEscrito(e.valorTotal),
    forma_pagamento: texto(e.formaPagamento),
    prazo_entrega: texto(e.prazoEntrega),
    endereco_instalacao: texto(e.enderecoInstalacao),
    referencia_email: referenciaDoEmail(e.emailEm, e.emailAte),
    local_data: [texto(e.local), dataPorExtenso(e.data)].filter(Boolean).join(', '),
  };
}
