// Categoria do material (mdf, fita de borda, ferragens, puxadores, LED, outros): campo próprio, separado do
// "tipo" (que o cálculo de custos dos orçamentos usa). Aqui só se decide a categoria; preço nunca é tocado.
import { describe, expect, it } from 'vitest';
import { categoriaDoMaterial, CATEGORIAS_MATERIAL } from '../../src/regras/categorias';

const c = (nome: string, tipo: string | null = null, extra: { catalogo?: boolean } = {}) => categoriaDoMaterial({ nome, tipo, ...extra });

describe('categoria do material', () => {
  it('tem as cinco categorias pedidas mais "outros" para o que não é de nenhuma delas', () => {
    expect([...CATEGORIAS_MATERIAL]).toEqual(['mdf', 'fita_de_borda', 'ferragens', 'puxadores', 'led', 'outros']);
  });

  it('MDF e fita de borda seguem o tipo do cadastro (maiúscula e underline não importam); o catálogo é MDF', () => {
    expect(c('MDF Branco 18 mm', 'mdf')).toBe('mdf');
    expect(c('MDF Acácia Carmel Trend 15 mm', 'MDF', { catalogo: true })).toBe('mdf');
    expect(c('Fita de borda 22 mm branca', 'fita_de_borda')).toBe('fita_de_borda');
    expect(c('Fita de borda 22 mm branca', 'Fita de Borda')).toBe('fita_de_borda');
  });

  it('item de tipo MDF que na verdade é fita de borda vai para fita de borda, e o contrário também', () => {
    expect(c('Fita de Borda PVC 22 mm Preto', 'mdf')).toBe('fita_de_borda');
    expect(c('Chapa MDF Cru 15 mm', 'fita_de_borda')).toBe('mdf');
  });

  it('ferragens: pelo tipo', () => {
    expect(c('Dobradiça curva 35 mm', 'ferragens')).toBe('ferragens');
    expect(c('Corrediça telescópica 450', 'Ferragens')).toBe('ferragens');
  });

  it('puxadores: pela palavra "puxador" ou pelo código IL, mesmo em tipo ferragens', () => {
    expect(c('Puxador SIGNARE IL1850-128 Preto COD:26310', 'ferragens')).toBe('puxadores');
    expect(c('Perfil Belvi-IL612-050 AE', 'ferragens')).toBe('puxadores');
    expect(c('Puxador cava inox', 'puxadores')).toBe('puxadores');
    expect(c('Alça', 'puxadores')).toBe('puxadores');
    expect(c('puxador ponto 128', null)).toBe('puxadores');
  });

  it('ferramenta para puxador (fresa, gabarito, broca) não é puxador; "Pil 1234" não é código IL', () => {
    expect(c('Fresa Para Puxador Cavo 45 Graus', 'insumos')).toBe('outros');
    expect(c('Dobradiça Pil 1234', 'ferragens')).toBe('ferragens');
  });

  it('LED e acessórios de LED: pela palavra LED no nome, em qualquer tipo, e vence puxador e ferragens', () => {
    expect(c('Fita de Led Branco Quente 3000k 5M', 'insumos')).toBe('led');
    expect(c('Fonte de Led Chaveada 12v 20A', 'insumos')).toBe('led');
    expect(c('Kit Conectores Fita Led 12v/24 C/fio 8mm C/5', 'insumos')).toBe('led');
    expect(c('LED SENSOR DE PRESENÇA (REDONDO)', 'insumos')).toBe('led');
    expect(c('Perfil de alumínio para LED', 'ferragens')).toBe('led');
    expect(c('Puxador perfil LED IL330', 'ferragens')).toBe('led');
  });

  it('divisor de talheres, pivoltante, ímã de porta, fecho toque, mini cantoneira, passa fio e pino guia são ferragens, mesmo cadastrados como insumos', () => {
    for (const nome of ['Divisor De Talheres 445 x 485 - Branco', 'Pivoltante Para Porta (MARROM)', 'Ima de Porta Redondo', 'Ímã de porta', 'Fecho Toque Grande', 'Mini Cantoneira Preta', 'Passa Fio Branco Grande 60mm', 'Passa-fio preto', 'Pino Guia de Porta'])
      expect(c(nome, 'insumos'), nome).toBe('ferragens');
    expect(c('Pino Guia de Porta', null)).toBe('ferragens');
  });

  it('parecidos que não são desses sete continuam em "outros"', () => {
    for (const nome of ['Divisor Acrílico 1M', 'Pino de Pinador F40 AFIX', 'Fio 1,5mm Cabo Flexivel Rolo', 'Cavilha de Madeira'])
      expect(c(nome, 'insumos'), nome).toBe('outros');
  });

  it('o que não é de nenhuma das cinco fica em "outros", sem chute', () => {
    for (const nome of ['Cola Branca PVA', 'Broca 8mm Furadeira', 'Bucha Plastica 10mm', 'Thinner 18l', 'cava'])
      expect(c(nome, 'insumos'), nome).toBe('outros');
    expect(c('Qualquer coisa', null)).toBe('outros');
  });

  it('palavras que só contêm "led" (como "Ledo") não viram LED', () => {
    expect(c('Parafuso Ledo', 'insumos')).toBe('outros');
  });
});
