import { beforeEach, describe, expect, it } from 'vitest';
import { SELF, env } from 'cloudflare:test';
import { chamar, prepararEquipe, YURI, TAINA, MATHEUS } from './ajuda';

beforeEach(prepararEquipe);

async function enviar(email: string, briefing: string, categoria: string, nome: string, conteudo: string | Uint8Array) {
  const corpo = typeof conteudo === 'string' ? new TextEncoder().encode(conteudo) : conteudo;
  const r = await SELF.fetch(`https://oficina.test/api/briefings/${briefing}/anexos/${categoria}`, {
    method: 'POST',
    headers: { 'X-Dev-Email': email, 'X-Nome-Arquivo': encodeURIComponent(nome), 'Content-Type': 'application/octet-stream', 'Content-Length': String(corpo.byteLength) },
    body: corpo,
  });
  return { status: r.status, corpo: await r.json<any>() };
}

async function novoBriefing() {
  return (await chamar(TAINA, 'POST', '/api/t/briefings', { dados: { nome_projeto: 'Cozinha Ana' } })).corpo.registro.id as string;
}

describe('anexos', () => {
  it('envia, lista e baixa um arquivo do briefing', async () => {
    const b = await novoBriefing();
    const r = await enviar(TAINA, b, 'briefing', 'Planta baixa.pdf', '%PDF-1.4 conteúdo');
    expect(r.status).toBe(201);
    expect(r.corpo.registro).toMatchObject({ nome_arquivo: 'Planta baixa.pdf', categoria: 'briefing', briefing_id: b, tamanho: new TextEncoder().encode('%PDF-1.4 conteúdo').byteLength });
    const baixado = await SELF.fetch(`https://oficina.test/api/anexos/${r.corpo.registro.id}/arquivo`, { headers: { 'X-Dev-Email': YURI } });
    expect(baixado.status).toBe(200);
    expect(baixado.headers.get('Content-Disposition')).toContain("UTF-8''Planta%20baixa.pdf");
    expect(await baixado.text()).toBe('%PDF-1.4 conteúdo');
    const aberto = await SELF.fetch(`https://oficina.test/api/anexos/${r.corpo.registro.id}/arquivo?abrir=1`, { headers: { 'X-Dev-Email': YURI } });
    expect(aberto.headers.get('Content-Type')).toBe('application/pdf');
  });

  it('recusa tipo não permitido, arquivo vazio e detalhamento em SKP', async () => {
    const b = await novoBriefing();
    expect((await enviar(TAINA, b, 'briefing', 'virus.exe', 'x')).status).toBe(422);
    expect((await enviar(TAINA, b, 'briefing', 'vazio.pdf', '')).status).toBe(400);
    expect((await enviar(TAINA, b, 'detalhamento', 'projeto.skp', 'x')).status).toBe(422);
    expect((await enviar(TAINA, b, 'briefing', 'projeto.skp', 'x')).status).toBe(201);
    expect((await enviar(TAINA, b, 'detalhamento', 'corte.promob', 'x')).status).toBe(201);
  });

  it('almoxarifado não envia e não baixa detalhamentos', async () => {
    const b = await novoBriefing();
    expect((await enviar(MATHEUS, b, 'briefing', 'foto.jpg', 'x')).status).toBe(403);
    const det = await enviar(TAINA, b, 'detalhamento', 'executivo.pdf', 'x');
    const bri = await enviar(TAINA, b, 'briefing', 'foto.jpg', 'y');
    const baixar = (id: string) => SELF.fetch(`https://oficina.test/api/anexos/${id}/arquivo`, { headers: { 'X-Dev-Email': MATHEUS } });
    expect((await baixar(det.corpo.registro.id)).status).toBe(404);
    expect((await baixar(bri.corpo.registro.id)).status).toBe(200);
  });

  it('apagar de vez remove o arquivo do armazenamento', async () => {
    const b = await novoBriefing();
    const r = (await enviar(TAINA, b, 'briefing', 'foto.png', 'png')).corpo.registro;
    const chave = (await env.DB.prepare('SELECT chave_armazenamento AS c FROM anexos WHERE id = ?').bind(r.id).first<{ c: string }>())!.c;
    expect(await env.ARQUIVOS.head(chave)).not.toBeNull();
    await chamar(TAINA, 'POST', `/api/t/anexos/${r.id}/excluir`, { versao: 1 });
    expect(await env.ARQUIVOS.head(chave)).not.toBeNull(); // na lixeira o arquivo continua
    await chamar(YURI, 'POST', `/api/t/anexos/${r.id}/apagar`, { versao: 2 });
    // A remoção do arquivo roda depois da resposta: espera até ela acontecer (no máximo ~2 s).
    for (let i = 0; i < 100 && (await env.ARQUIVOS.head(chave)) !== null; i++) await new Promise((ok) => setTimeout(ok, 20));
    expect(await env.ARQUIVOS.head(chave)).toBeNull();
  });
});
