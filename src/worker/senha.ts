// Senhas do login próprio: nunca guardadas em texto, só um "embaralhado" (hash) com sal.
// PBKDF2-SHA256 do próprio navegador/Node (WebCrypto). O número de voltas fica dentro do hash,
// então dá para aumentá-lo no futuro sem invalidar as senhas já gravadas.

const VOLTAS_PADRAO = 600_000;
const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const doB64 = (texto: string) => Uint8Array.from(atob(texto), (c) => c.charCodeAt(0));

async function derivar(senha: string, sal: Uint8Array, voltas: number): Promise<Uint8Array> {
  const chave = await crypto.subtle.importKey('raw', new TextEncoder().encode(senha.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: sal as BufferSource, iterations: voltas }, chave, 256);
  return new Uint8Array(bits);
}

export async function gerarHash(senha: string, voltas = VOLTAS_PADRAO): Promise<string> {
  const sal = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2-sha256$${voltas}$${b64(sal)}$${b64(await derivar(senha, sal, voltas))}`;
}

/** Comparação em tempo constante. */
function iguais(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a[i]! ^ b[i]!;
  return r === 0;
}

export async function conferirSenha(senha: string, hash: string): Promise<boolean> {
  const [alg, voltas, sal, esperado] = hash.split('$');
  if (alg !== 'pbkdf2-sha256' || !voltas || !sal || !esperado) return false;
  return iguais(await derivar(senha, doB64(sal), Number(voltas)), doB64(esperado));
}

export const voltasDoAmbiente = (valor: string | undefined) => {
  const n = Number(valor);
  return Number.isInteger(n) && n >= 1000 ? n : VOLTAS_PADRAO;
};

/** Regras mínimas de senha: 10 caracteres ou mais, não só números. */
export function problemaNaSenha(senha: string): string | null {
  if (senha.length < 10) return 'A senha precisa ter pelo menos 10 caracteres.';
  if (senha.length > 200) return 'A senha é grande demais.';
  if (/^\d+$/.test(senha)) return 'A senha não pode ser só números.';
  return null;
}

/** Senha provisória legível (sem letras que se confundem), para o administrador passar à pessoa. */
export function gerarSenhaProvisoria(): string {
  const letras = 'abcdefghjkmnpqrstuvwxyzACDEFGHJKLMNPQRTUVWXY23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(14));
  const texto = Array.from(bytes, (b) => letras[b % letras.length]).join('');
  return `${texto.slice(0, 4)}-${texto.slice(4, 9)}-${texto.slice(9, 14)}`;
}

export async function sha256(texto: string): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto)));
  return Array.from(h, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function novoCodigoDeSessao(): string {
  return b64(crypto.getRandomValues(new Uint8Array(32))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
