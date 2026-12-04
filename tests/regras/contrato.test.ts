// Contrato de compra: textos montados a partir do sistema e preenchimento do modelo .docx da oficina.
// Todos os dados deste arquivo são inventados.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { camposDoContrato, dataPorExtenso, enderecoCompleto, qualificacaoDoContratante, referenciaDoEmail, valorPorExtenso, valorTotalEscrito } from '../../src/regras/contrato';
import { preencherModelo } from '../../src/regras/contrato-docx';

describe('valor por extenso', () => {
  it.each([
    [8300, 'oito mil e trezentos reais'],
    [1, 'um real'],
    [0.5, 'cinquenta centavos'],
    [0, 'zero real'],
    [2, 'dois reais'],
    [101, 'cento e um reais'],
    [100, 'cem reais'],
    [1000, 'mil reais'],
    [1100, 'mil e cem reais'],
    [2350, 'dois mil trezentos e cinquenta reais'],
    [12345.67, 'doze mil trezentos e quarenta e cinco reais e sessenta e sete centavos'],
    [21000, 'vinte e um mil reais'],
    [100000, 'cem mil reais'],
    [1000000, 'um milhão de reais'],
    [2500000, 'dois milhões e quinhentos mil reais'],
    [1.01, 'um real e um centavo'],
    [45890.1, 'quarenta e cinco mil oitocentos e noventa reais e dez centavos'],
  ])('%s → %s', (n, esperado) => expect(valorPorExtenso(n)).toBe(esperado));

  it('o valor total vem em número e por extenso', () => {
    expect(valorTotalEscrito(8300)).toBe('R$ 8.300,00 (oito mil e trezentos reais)');
    expect(valorTotalEscrito(12345.67)).toBe('R$ 12.345,67 (doze mil trezentos e quarenta e cinco reais e sessenta e sete centavos)');
  });
});

describe('textos do contrato', () => {
  it('data por extenso', () => {
    expect(dataPorExtenso('2026-12-04')).toBe('4 de dezembro de 2026');
    expect(dataPorExtenso('2026-03-21')).toBe('21 de março de 2026');
    expect(dataPorExtenso('')).toBe('');
  });

  it('endereço completo do cliente, sem pedaços vazios', () => {
    expect(enderecoCompleto({ rua: 'Rua das Palmeiras', numero: '10', complemento: 'ap 5', bairro: 'Jardim Alegre', cidade: 'Campinas', estado: 'SP', cep: '12900000' })).toBe(
      'Rua das Palmeiras, nº 10, ap 5 – Jardim Alegre – Campinas/SP – CEP 12900-000',
    );
    expect(enderecoCompleto({ rua: 'Rua A', cidade: 'Jundiaí' })).toBe('Rua A – Jundiaí');
    expect(enderecoCompleto({})).toBe('');
  });

  it('qualificação do contratante: usa só o que está preenchido', () => {
    const completo = qualificacaoDoContratante({ estadoCivil: 'casada', nacionalidade: 'brasileira', profissao: 'professora', cpf: '111.444.777-35', rg: '12.345.678-9', endereco: 'Rua A, nº 1', telefone: '(11) 90000-0000' });
    expect(completo).toBe(', casada, brasileira, professora, inscrito(a) no CPF sob o nº 111.444.777-35, com cédula de identidade RG nº 12.345.678-9, residente e domiciliado(a) na Rua A, nº 1, responsável pelo número de telefone (11) 90000-0000, doravante denominado(a) CONTRATANTE.');
    expect(qualificacaoDoContratante({ cpf: '111.444.777-35' })).toBe(', inscrito(a) no CPF sob o nº 111.444.777-35, doravante denominado(a) CONTRATANTE.');
  });

  it('referência do e-mail com o projeto: duas, uma ou nenhuma data', () => {
    expect(referenciaDoEmail('6 de outubro de 2026', '21 de outubro de 2026')).toBe(' na data de 6 de outubro de 2026, e atualizações feitas no mesmo em até a data de 21 de outubro de 2026');
    expect(referenciaDoEmail('6 de outubro de 2026', '')).toBe(' na data de 6 de outubro de 2026');
    expect(referenciaDoEmail('', '')).toBe('');
  });
});

const modelo = () => new Uint8Array(readFileSync('src/contrato/modelo-contrato.docx'));
const entrada = {
  contratanteNome: 'Maria da Silva',
  estadoCivil: 'solteira',
  nacionalidade: 'brasileira',
  profissao: 'arquiteta',
  cpf: '111.444.777-35',
  rg: '12.345.678-9',
  endereco: 'Rua das Flores, nº 10 – Centro – Atibaia/SP',
  telefone: '(11) 98888-7777',
  numeroProjeto: '812',
  valorTotal: 15250.5,
  formaPagamento: 'Entrada · R$ 7.625,25 + Na entrega · R$ 7.625,25',
  prazoEntrega: '60 dias úteis',
  enderecoInstalacao: 'Rua das Flores, nº 10 – Centro – Atibaia/SP',
  emailEm: '1 de novembro de 2026',
  emailAte: '',
  itens: ['Cozinha planejada em MDF', 'Closet do casal & suíte <maior>'],
  local: 'Bragança Paulista/SP',
  data: '2026-12-04',
};

describe('preenchimento do modelo .docx', () => {
  const docx = preencherModelo(modelo(), camposDoContrato(entrada), entrada.itens);
  const xml = strFromU8(unzipSync(docx)['word/document.xml']!);
  const texto = xml.replace(/<w:br\/>/g, '\n').replace(/<\/w:p>/g, '\n').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

  it('troca todos os campos pelos dados do sistema', () => {
    expect(texto).toContain('CONTRATANTE: Maria da Silva, solteira, brasileira, arquiteta, inscrito(a) no CPF sob o nº 111.444.777-35');
    expect(texto).toContain('Projeto nº 812, aprovado pelo(a) CONTRATANTE');
    expect(texto).toContain('2.1. O valor total da presente compra e venda é de R$ 15.250,50 (quinze mil duzentos e cinquenta reais e cinquenta centavos) que será pago da seguinte forma: Entrada · R$ 7.625,25 + Na entrega · R$ 7.625,25');
    expect(texto).toContain('3.1. O prazo para produção e entrega dos móveis será de 60 dias úteis, contados a partir da liberação da obra');
    expect(texto).toContain('4.1. A CONTRATADA se compromete a realizar a instalação dos móveis no endereço indicado pelo(a) CONTRATANTE, Rua das Flores, nº 10 – Centro – Atibaia/SP');
    expect(texto).toContain('especificações na data de 1 de novembro de 2026 para o endereço eletrônico');
    expect(texto).toContain('NO valor de R$ 15.250,50 (quinze mil duzentos e cinquenta reais e cinquenta centavos)');
    expect(texto).toContain('Bragança Paulista/SP, 4 de dezembro de 2026.');
    expect(texto).toContain('Nome: Maria da Silva\nCPF: 111.444.777-35');
  });

  it('cada item vira uma linha da lista, com caracteres especiais protegidos', () => {
    expect(texto).toContain('Cozinha planejada em MDF');
    expect(texto).toContain('Closet do casal & suíte <maior>');
    expect(xml).toContain('Closet do casal &amp; suíte &lt;maior&gt;');
    expect((xml.match(/Cozinha planejada em MDF/g) ?? []).length).toBe(1);
  });

  it('não sobra campo sem preencher, texto em vermelho nem item do contrato de exemplo', () => {
    expect(xml).not.toMatch(/\{\{|\}\}/);
    expect(xml).not.toContain('EE0000');
    for (const k of ['scrivaninha', 'frapê']) expect(texto).not.toContain(k);
  });

  it('mantém as cláusulas fixas e o papel timbrado do modelo', () => {
    expect(texto).toContain('CLÁUSULA PRIMEIRA – DO OBJETO');
    expect(texto).toContain('38.368.695/0001-31');
    expect(texto).toContain('CLÁUSULA DÉCIMA – DO FORO DE ELEIÇÃO');
    const arquivos = Object.keys(unzipSync(docx));
    expect(arquivos).toContain('word/header1.xml');
    expect(arquivos.filter((a) => a.startsWith('word/media/')).length).toBe(3);
  });
});
