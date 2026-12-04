// Contrato de compra: na aprovação do orçamento, prepara com os dados do sistema, deixa corrigir e baixa o .docx preenchido.
// Uso: npm run dev (em outro terminal), bash scripts/dados-de-teste.sh e depois: node tests/navegador/contrato.cjs
// Todos os dados são inventados.
const { chromium } = require('playwright');
const { unzipSync, strFromU8 } = require('fflate');
const { readFileSync } = require('node:fs');
const B = 'http://localhost:5173';
const ok = (m) => console.log('OK  ', m);
const falha = (m) => { console.log('FALHA', m); process.exitCode = 1; };
const R = String(Date.now()).slice(-6);

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 1200 }, acceptDownloads: true });
  await ctx.addCookies([{ name: 'dev_email', value: 'yuri@oficina.test', url: B }]);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => { console.log('ERRO NA PÁGINA', e.message); process.exitCode = 1; });
  const api = async (metodo, caminho, corpo) => {
    const r = await p.evaluate(async ([m, c, b]) => {
      const x = await fetch(c, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
      return { status: x.status, corpo: await x.json() };
    }, [metodo, caminho, corpo]);
    if (r.status >= 400) throw new Error(`${metodo} ${caminho}: ${r.status} ${JSON.stringify(r.corpo)}`);
    return r.corpo;
  };
  await p.goto(B + '/#/');
  const cli = (await api('POST', '/api/t/clientes', { dados: { nome: `Maria Teste ${R}`, etapa: 'Fechado', documento: '111.444.777-35', estado_civil: 'solteira', nacionalidade: 'brasileira', profissao: 'arquiteta', telefone: '(11) 90000-0000', cep: '12900000', rua: 'Rua das Palmeiras', numero: '10', bairro: 'Jardim Alegre', cidade: 'Campinas', estado: 'SP' } })).registro;
  const o = (await api('POST', '/api/t/orcamentos', { dados: { cliente_id: cli.id, numero: R, nome_projeto: `Cozinha ${R}`, modo_precificacao: 'Multiplicador', multiplicador: 3, imposto: 0, pagamento_formato: 'antigo', situacao: 'Enviado', prazo_dias_uteis: 45 } })).registro;
  for (const [i, nome] of ['Cozinha', 'Closet'].entries()) {
    const a = (await api('POST', '/api/t/orcamento_ambientes', { dados: { orcamento_id: o.id, nome, ordem: i, aprovado: false } })).registro;
    await api('POST', '/api/t/orcamento_itens', { dados: { orcamento_id: o.id, ambiente_id: a.id, tipo: 'Materiais', nome: 'MDF', unidade: 'un', quantidade: 1, custo_unitario: 100, perda: 0, ordem: i + 1 } });
  }

  await p.goto(B + `/#/orcamentos?id=${o.id}&aba=aprovacao`);
  await p.getByRole('heading', { name: 'Contrato de compra' }).waitFor({ timeout: 8000 });
  await p.getByRole('button', { name: 'Preparar contrato' }).click();
  const v = async (rotulo) => p.getByLabel(rotulo, { exact: false }).first().inputValue();
  const esperado = {
    'Nome': `Maria Teste ${R}`, 'CPF': '111.444.777-35', 'Estado civil': 'solteira', 'Nacionalidade': 'brasileira', 'Profissão': 'arquiteta',
    'Endereço do contratante': 'Rua das Palmeiras, nº 10 – Jardim Alegre – Campinas/SP – CEP 12900-000', 'Número do projeto': R, 'Prazo de entrega': '45 dias úteis', 'Endereço da instalação': 'Rua das Palmeiras, nº 10 – Jardim Alegre – Campinas/SP – CEP 12900-000',
  };
  const cartao = p.locator('.cartao', { has: p.getByRole('heading', { name: 'Contrato de compra' }) });
  const erros = [];
  for (const [rotulo, valor] of Object.entries(esperado)) { const real = await cartao.locator('label').filter({ hasText: new RegExp('^' + rotulo) }).first().locator('input, textarea').first().inputValue().catch(() => '?'); if (real !== valor) erros.push(`${rotulo}: "${real}" ≠ "${valor}"`); }
  erros.length ? falha('campos pré-preenchidos: ' + erros.join(' | ')) : ok('o contrato abre já preenchido com cliente, endereço, projeto e prazo do sistema');
  const itens = await p.getByLabel(/Itens do projeto/).inputValue();
  itens.split('\n').length === 2 && itens.startsWith('Cozinha: interno na cor Branco') && itens.split('\n')[1].startsWith('Closet: ') && itens.split('\n').every((l) => l.endsWith('conforme imagens anexadas ao contrato.')) ? ok('os itens começam com o descritivo de cada ambiente, no padrão') : falha('itens: ' + JSON.stringify(itens));
  const valor = await p.getByLabel(/Valor total/).inputValue();
  /^\d+,\d{2}$/.test(valor) ? ok(`o valor total vem do orçamento (R$ ${valor})`) : falha('valor: ' + valor);
  (await p.getByText(/Faltam no cadastro: RG/).count()) ? ok('avisa que falta o RG no cadastro do cliente') : falha('sem aviso do RG');

  // Corrige um campo só para este contrato e baixa.
  await p.getByLabel('RG', { exact: true }).fill('12.345.678-9');
  await p.getByLabel(/Itens do projeto/).fill('Cozinha planejada em MDF branco\nCloset do casal com nichos');
  await p.getByLabel(/E-mail com o projeto enviado em/).fill('2026-10-06');
  const [download] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Baixar contrato (.docx)' }).click()]);
  if (process.env.SALVAR) await download.saveAs(process.env.SALVAR);
  const caminho = await download.path();
  /\.docx$/.test(download.suggestedFilename()) ? ok('baixou ' + download.suggestedFilename()) : falha('nome: ' + download.suggestedFilename());
  const xml = strFromU8(unzipSync(new Uint8Array(readFileSync(caminho)))['word/document.xml']);
  const t = xml.replace(/<w:br\/>/g, '\n').replace(/<\/w:p>/g, '\n').replace(/<[^>]+>/g, '');
  const confere = (nome, trecho) => (t.includes(trecho) ? ok(nome) : falha(`${nome}: não achei "${trecho}"`));
  confere('contratante com qualificação e RG corrigido', `CONTRATANTE: Maria Teste ${R}, solteira, brasileira, arquiteta, inscrito(a) no CPF sob o nº 111.444.777-35, com cédula de identidade RG nº 12.345.678-9`);
  confere('número do projeto', `Projeto nº ${R},`);
  confere('prazo na cláusula 3.1', '3.1. O prazo para produção e entrega dos móveis será de 45 dias úteis, contados a partir da liberação da obra');
  confere('endereço da instalação na cláusula 4.1', 'CONTRATANTE, Rua das Palmeiras, nº 10 – Jardim Alegre – Campinas/SP – CEP 12900-000');
  confere('itens na cláusula 9', 'Cozinha planejada em MDF branco');
  confere('segundo item', 'Closet do casal com nichos');
  confere('data do e-mail na 9.1', 'especificações na data de 6 de outubro de 2026 para o endereço eletrônico');
  confere('valor por extenso', 'reais)');
  confere('assinatura', `Nome: Maria Teste ${R}\nCPF: 111.444.777-35`);
  /\{\{|EE0000/.test(xml) ? falha('sobrou campo ou vermelho') : ok('nenhum campo ficou sem preencher e não há texto em vermelho');
  await p.screenshot({ path: process.env.CAPTURA ?? '/tmp/contrato-tela.png', fullPage: false });
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
