// Descritivo do projeto no contrato: um texto por ambiente, montado a partir dos itens do orçamento.
// Os nomes de materiais são os do catálogo da oficina; não há dados de clientes aqui.
import { describe, expect, it } from 'vitest';
import { corDoMdf, descreverAmbiente, descritivoDoProjeto, type ItemDoDescritivo } from '../../src/regras/descritivo';

const mdf = (nome: string): ItemDoDescritivo => ({ tipo: 'Materiais', nome, categoria: 'mdf' });
const ferragem = (nome: string): ItemDoDescritivo => ({ tipo: 'Materiais', nome, categoria: 'ferragens' });
const puxador = (nome: string): ItemDoDescritivo => ({ tipo: 'Materiais', nome, categoria: 'puxadores' });
const fita = (nome: string): ItemDoDescritivo => ({ tipo: 'Materiais', nome, categoria: 'fita_de_borda' });

const FIM = 'conforme imagens anexadas ao contrato.';

describe('cor do MDF', () => {
  it.each([
    ['Branco TX 15mm CH15MM001', 'Branco TX'],
    ['Frape Matt 15mm CH15MM047', 'Frape Matt'],
    ['MDF Cumaru Trend 18 mm 2.750 x 1.850 mm 2 Faces Arauco', 'Cumaru Trend'],
    ['OFFWHITE Suave Sense 15mm CH15MM089', 'Offwhite Suave Sense'],
    ['MDF Frapê Matt 18 mm 2.750 x 1.850 mm 2 Faces Arauco', 'Frapê Matt'],
  ])('%s → %s', (nome, cor) => expect(corDoMdf(nome)?.cor).toBe(cor));

  it('lê a espessura, para separar a estrutura (15/18 mm) do fundo (6 mm)', () => {
    expect(corDoMdf('Branco TX 06mm CH06MM001')?.espessura).toBe(6);
    expect(corDoMdf('Frape Matt 15mm CH15MM047')?.espessura).toBe(15);
  });
});

describe('descritivo de um ambiente', () => {
  it('interno sempre branco, o resto na cor definida, e termina com "conforme imagens anexadas ao contrato"', () => {
    const texto = descreverAmbiente('Cozinha', [
      mdf('Branco TX 15mm CH15MM001'),
      mdf('Branco TX 06mm CH06MM001'),
      mdf('Frape Matt 15mm CH15MM047'),
      fita('Frape Matt 22mm (REHAU) (P9) FT22MM080'),
      puxador('Puxador Liveri IL950-128 Escovado COD:2510 (G13)'),
      ferragem('Dobradiça Reta C/A'),
      ferragem('Corrediça C/Amortecedor 45 (450mm)'),
      ferragem('Corrediça C/Amortecedor 35 (350mm)'),
      ferragem('Cabideiro Tubo Redondo Cromado'),
      ferragem('Suporte Para Cabideiro Grande Cromado'),
      { tipo: 'Materiais', nome: 'Fita de Led Branco Quente 3000k 5M', categoria: 'led' },
    ]);
    expect(texto).toBe(
      `Cozinha: interno na cor Branco e demais partes na cor Frape Matt; puxador: Liveri IL950-128 Escovado; dobradiça: Reta com amortecedor; corrediça: com amortecedor; demais acessórios: Cabideiro Tubo Redondo Cromado, Suporte Para Cabideiro Grande Cromado e Fita de Led Branco Quente 3000k; ${FIM}`,
    );
  });

  it('só branco: interno e demais partes brancos', () => {
    expect(descreverAmbiente('Closet', [mdf('Branco TX 15mm CH15MM001'), mdf('Branco TX 06mm CH06MM001')])).toBe(`Closet: interno e demais partes na cor Branco; ${FIM}`);
  });

  it('mais de uma cor: lista todas', () => {
    expect(descreverAmbiente('Sala', [mdf('Cumaru Trend 15mm CH15MM043'), mdf('Frape Matt 15mm CH15MM047'), mdf('Cumaru Trend 15mm CH15MM043')])).toBe(
      `Sala: interno na cor Branco e demais partes nas cores Cumaru Trend e Frape Matt; ${FIM}`,
    );
  });

  it('sem MDF no orçamento: o interno é branco e o resto fica com cor a definir', () => {
    expect(descreverAmbiente('Banheiro', [ferragem('Dobradiça Reta C/A')])).toBe(`Banheiro: interno na cor Branco e demais partes com cor a definir; dobradiça: Reta com amortecedor; ${FIM}`);
  });

  it('mais de um puxador ou tipo: plural e "e" antes do último', () => {
    const texto = descreverAmbiente('Quarto', [mdf('Beige Matt 15mm CH15MM013'), puxador('Puxador Cava'), puxador('Puxador Liveri IL950-192 Dourado Fosco COD:21691 (G4)'), ferragem('Dobradiça Reta C/A'), ferragem('Dobradiça Curva C/A')]);
    expect(texto).toContain('puxadores: Cava e Liveri IL950-192 Dourado Fosco;');
    expect(texto).toContain('dobradiças: Reta com amortecedor e Curva com amortecedor;');
  });

  it('puxador sem a palavra "puxador" no nome (cava, gola) também entra', () => {
    expect(descreverAmbiente('A', [{ tipo: 'Materiais', nome: 'Cava Vertical', categoria: 'outros' }, { tipo: 'Materiais', nome: 'puxador gola' }])).toContain('puxadores: Cava Vertical e gola;');
  });

  it('ignora fita de borda, mão de obra, despesas, linhas genéricas e insumos', () => {
    const texto = descreverAmbiente('A', [
      fita('Cumaru Trend 22mm (REHAU) (P3) FT22MM073'),
      { tipo: 'Mão de obra', nome: 'Montagem' },
      { tipo: 'Despesas', nome: 'Frete' },
      { tipo: 'Materiais', nome: 'Materiais' },
      { tipo: 'Materiais', nome: 'Cola de contato', categoria: 'outros', materialTipo: 'cola_adesivo' },
      { tipo: 'Materiais', nome: 'Parafuso 4x40', materialTipo: 'insumos' },
    ]);
    expect(texto).toBe(`A: interno na cor Branco e demais partes com cor a definir; ${FIM}`);
  });

  it('item de material sem cadastro (nome livre começando com MDF) também conta como cor', () => {
    expect(descreverAmbiente('A', [{ tipo: 'Materiais', nome: 'MDF Verde Jade Matt 15 mm 2.750 x 1.850 mm 2 Faces Arauco' }])).toContain('demais partes na cor Verde Jade Matt');
  });
});

describe('MDF sem cor identificável', () => {
  it('item chamado só "MDF" deixa a cor a definir', () => {
    expect(descreverAmbiente('A', [mdf('MDF')])).toBe(`A: interno na cor Branco e demais partes com cor a definir; ${FIM}`);
  });
});

describe('descritivo do projeto', () => {
  const ambientes = [
    { id: 'a1', nome: 'Cozinha' },
    { id: 'a2', nome: 'Closet' },
  ];
  it('descreve todos os ambientes, na ordem, cada um com os próprios itens', () => {
    const itens = [
      { ...mdf('Frape Matt 15mm CH15MM047'), ambienteId: 'a1' },
      { ...mdf('Cumaru Trend 15mm CH15MM043'), ambienteId: 'a2' },
      { ...ferragem('Cabideiro Tubo Redondo Cromado'), ambienteId: 'a2' },
    ];
    const r = descritivoDoProjeto(ambientes, itens, 'Projeto X');
    expect(r).toHaveLength(2);
    expect(r[0]).toBe(`Cozinha: interno na cor Branco e demais partes na cor Frape Matt; ${FIM}`);
    expect(r[1]).toBe(`Closet: interno na cor Branco e demais partes na cor Cumaru Trend; demais acessórios: Cabideiro Tubo Redondo Cromado; ${FIM}`);
  });

  it('orçamento sem ambientes: descreve o projeto inteiro com o nome do projeto', () => {
    const r = descritivoDoProjeto([], [mdf('Beige Matt 15mm CH15MM013')], 'Painel da sala');
    expect(r).toEqual([`Painel da sala: interno na cor Branco e demais partes na cor Beige Matt; ${FIM}`]);
  });
});
