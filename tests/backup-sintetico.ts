// Backup do v84 inventado (sem dados reais), com os casos que o importador precisa tratar.
export function backupSintetico() {
  return {
    format: 'oficina-v1',
    projects: [
      {
        id: 'proj-aprovado-0001', number: '#1', name: 'Cozinha', client: 'Ana Teste', clientId: 'cli-ana-0001', mode: 'Multiplicador', status: 'Aprovado',
        rooms: ['Cozinha'], team: 'W&D', approvedOn: '2026-10-01', createdAt: '2026-09-20T12:00:00.000Z',
        items: [
          { id: 'it-1', kind: 'Materiais', room: 'Cozinha', name: 'Dobradiça', unit: 'un', qty: 10, cost: 4.5, loss: 0, stockId: 'stk-dobradica-001' },
          { id: 'it-2', kind: 'Materiais', room: 'Cozinha', name: 'MDF', unit: 'chapa', qty: 4, cost: 300, loss: 10 },
        ],
        payment: { tax: 8, referral: 0, margin: 0, discount: 0, cardShare: 0, cardRate: 0, finance: 0, installments: 1, grace: 30, seller: 0, multiplier: 3, sellerName: 'Tainá' },
        actualFinances: { days: 4, groupedMaterialCosts: { mdfFita: 1200 } },
      },
      {
        id: 'proj-sem-cliente-01', number: '#2', name: 'Sala', client: 'Bruno Sem Cadastro', mode: 'Valor definido', fixedPrice: 15000, status: 'Enviado',
        items: [], rooms: null,
        payment: { tax: 6, referral: 5, margin: 0, discount: 0, cardShare: 0, cardRate: 0, finance: 0, installments: 1, grace: 30, composition: [
          { method: 'entrada', unit: 'percent', value: 50, rate: null, installments: 1, grace: 30 },
          { method: 'cartao', unit: 'balance', value: null, rate: 5.63, installments: 10, grace: 30 },
        ] },
      },
      { id: 'proj-na-lixeira-01', name: 'Excluído', client: 'Ana Teste', clientId: 'cli-ana-0001', items: [], payment: { tax: 8, referral: 0, margin: 10, discount: 0, cardShare: 0, cardRate: 0, finance: 0, installments: 1, grace: 30 }, deletedAt: '2026-11-01T10:00:00.000Z' },
    ],
    operations: {
      clients: [
        { id: 'cli-ana-0001', name: 'Ana Teste', stage: 'Fechado', phone: '11 90000-0000', address: 'Rua Um, 10', birthDate: '1990-02-30', notes: 'prefere WhatsApp' },
        { id: 'cli-carla-001', name: 'Carla', stage: 'Novo contato', deletedAt: '2026-10-10T00:00:00.000Z' },
      ],
      briefs: [{ id: 'brief-0000001', name: 'Cozinha Ana', client: 'cli-ana-0001', room: 'Cozinha', dimensions: '3x2', references: '', notes: 'branco', quote: '' }],
      jobs: [
        { id: 'job-aprovado-001', name: 'Cozinha Ana', stage: 'Planejamento e projeto', due: '2026-12-15', quote: 'proj-aprovado-0001', startedOn: '2026-10-05' },
        { id: 'job-concluido-01', name: 'Antigo', stage: 'Concluído', due: '2026-09-01', completedOn: '2026-09-03', completedDue: '2026-09-01', completedTeam: 'R', clientId: 'cli-ana-0001' },
      ],
      ledger: [{ id: 'led-000000001', name: 'Entrada Ana', type: 'Receita', amount: 5000, date: '2026-10-02', status: 'Liquidado', settledOn: '2026-10-02', quote: 'proj-aprovado-0001' }],
      stock: [
        { id: 'stk-dobradica-001', name: 'Dobradiça', category: 'ferragens', unit: 'Unidade', cost: 4.5, min: 20, supplier: 'Leo', description: '' },
        { id: 'stk-cola-0000001', name: 'Cola', category: 'cola_adesivo', unit: 'Unidade', cost: null, min: 1, supplier: '', description: '' },
      ],
      moves: [
        { id: 'mov-0000000001', stock: 'stk-dobradica-001', delta: 30, quote: '', reason: 'Saldo inicial · MarcenPro', date: '2026-09-01' },
        { id: 'mov-0000000002', stock: 'stk-dobradica-001', delta: -10, quote: 'proj-aprovado-0001', reason: 'Para projeto', date: '2026-10-06', team: 'W&D', job: 'job-aprovado-001', projectName: 'Cozinha Ana' },
        { id: 'mov-0000000003', stock: 'stk-cola-0000001', delta: 2, quote: '', reason: 'Compra', date: '2026-10-06' },
        { id: 'mov-0000000004', stock: 'stk-que-sumiu-01', delta: 5, quote: '', reason: 'x', date: '2026-10-06' },
      ],
      nps: [{ id: 'nps-000000001', name: 'Ana Teste', quote: 'proj-aprovado-0001', serviceType: 'Pesquisa de satisfação', score: 10, date: '2026-11-01' }],
      cut: [],
      settings: { company: 'Oficina Móveis Planejados', tax: 8, referral: 5, multiplier: 3, margin: 0, fixed: 25000, hours: 352, teamMonthlyCosts: { '2026-11': { 'W&D': 9000, 'AF&F': 8500, Fantasma: 1 } } },
    },
  };
}
