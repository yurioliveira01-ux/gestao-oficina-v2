import { describe, expect, it } from 'vitest';
import { chamar, YURI } from './ajuda';

describe('fumaça', () => {
  it('sobe o Worker com o banco e reconhece o administrador inicial', async () => {
    const r = await chamar(YURI, 'GET', '/api/eu');
    expect(r.status).toBe(200);
    expect(r.corpo.usuario).toMatchObject({ email: YURI, perfil: 'administrador' });
  });
});
