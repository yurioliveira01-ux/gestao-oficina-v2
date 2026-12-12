// Define (ou troca) a senha de um usuário direto no banco da VPS. Serve para o primeiro administrador
// e para recuperar o acesso se todos esquecerem a senha. Uso (na VPS):
//   DADOS=/var/lib/oficina node dist/vps/senha-cli.mjs voce@empresa.com
// A senha é digitada no terminal (não aparece na tela nem fica gravada em histórico).
// Se o e-mail não existir e a tabela de usuários estiver vazia, cria o administrador.

import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { join, resolve } from 'node:path';
import { BancoLocal } from './d1';
import { aplicarMigracoes } from './migracoes';
import { gerarHash, problemaNaSenha, voltasDoAmbiente } from '../worker/senha';

const email = (process.argv[2] ?? '').trim().toLowerCase();
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error('Uso: senha-cli <e-mail>');
  process.exit(1);
}

// Uma única leitura do terminal para as duas perguntas (a senha digitada não aparece na tela).
let escondendo = false;
const saida = new Writable({ write(trecho, _c, cb) { if (!escondendo) process.stdout.write(trecho); cb(); } });
const rl = createInterface({ input: process.stdin, output: saida, terminal: Boolean(process.stdin.isTTY) });
const linhas: string[] = [];
let esperando: ((l: string) => void) | null = null;
rl.on('line', (l) => (esperando ? esperando(l) : linhas.push(l)));
function perguntarEscondido(pergunta: string): Promise<string> {
  process.stdout.write(pergunta);
  escondendo = true;
  return new Promise((ok) => {
    const entregar = (l: string) => { escondendo = false; process.stdout.write('\n'); esperando = null; ok(l); };
    if (linhas.length) entregar(linhas.shift()!);
    else esperando = entregar;
  });
}

const dados = resolve(process.env.DADOS ?? './dados');
const banco = new BancoLocal(join(dados, 'oficina.sqlite'));
aplicarMigracoes(banco.banco, resolve(process.env.MIGRACOES ?? './migrations'));

const senha = await perguntarEscondido('Nova senha (mínimo 10 caracteres): ');
const confirmacao = await perguntarEscondido('Repita a senha: ');
rl.close();
if (senha !== confirmacao) { console.error('As senhas não são iguais.'); process.exit(1); }
const problema = problemaNaSenha(senha);
if (problema) { console.error(problema); process.exit(1); }

let usuario = (await banco.prepare('SELECT id FROM usuarios WHERE email = ? COLLATE NOCASE AND excluido_em IS NULL').bind(email).first<{ id: string }>());
if (!usuario) {
  const existe = await banco.prepare('SELECT 1 AS x FROM usuarios LIMIT 1').first();
  if (existe) { console.error('Este e-mail não está cadastrado. Peça a um administrador para cadastrar na tela Usuários.'); process.exit(1); }
  const id = crypto.randomUUID();
  const agora = new Date().toISOString();
  const nome = email.split('@')[0]!;
  await banco.batch([
    banco.prepare("INSERT INTO usuarios (id, versao, criado_em, criado_por, alterado_em, alterado_por, email, nome, perfil, ativo) VALUES (?, 1, ?, 'sistema', ?, 'sistema', ?, ?, 'administrador', 1)").bind(id, agora, agora, email, nome),
    banco.prepare("INSERT INTO historico (tabela, registro_id, acao, versao, usuario_id, usuario_nome, em, campos, antes, depois) VALUES ('usuarios', ?, 'criar', 1, 'sistema', 'Sistema', ?, ?, NULL, ?)").bind(id, agora, '["email","nome","perfil","ativo"]', JSON.stringify({ id, email, nome, perfil: 'administrador', ativo: true })),
  ]);
  usuario = { id };
  console.log(`Administrador ${email} criado.`);
}
const hash = await gerarHash(senha, voltasDoAmbiente(process.env.SENHA_VOLTAS));
await banco.batch([
  banco.prepare(`INSERT INTO credenciais (usuario_id, senha_hash, definida_em, trocar_senha, falhas, bloqueado_ate) VALUES (?, ?, ?, 0, 0, NULL)
    ON CONFLICT(usuario_id) DO UPDATE SET senha_hash = excluded.senha_hash, definida_em = excluded.definida_em, trocar_senha = 0, falhas = 0, bloqueado_ate = NULL`).bind(usuario.id, hash, new Date().toISOString()),
  banco.prepare('DELETE FROM sessoes WHERE usuario_id = ?').bind(usuario.id),
]);
banco.fechar();
console.log(`Senha de ${email} definida.`);
