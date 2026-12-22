const test = require('node:test');
const assert = require('node:assert/strict');

const { buildTechnicianPerformance } = require('../src/services/technicianPerformanceService');

const technicians = [
  { id: 't1', nome: 'Ana', ativo: true },
  { id: 't2', nome: 'Bruno', ativo: true }
];

function portalService(id, techniciansIds, time = '08:00', arrival = '2026-11-05T11:10:00.000Z') {
  return {
    id,
    date: '2026-11-05',
    horario: time,
    tecnicos_ids: techniciansIds,
    status: 'executado',
    exec_status: 'finalizado',
    completion_source: 'portal_tecnico',
    chegada_hora: arrival,
    checklist_servico: { resultado: 'ok', itens: [] }
  };
}

test('pontuação divide crédito de OS em equipe e soma os pesos fixos', () => {
  const results = buildTechnicianPerformance({
    period: '2026-11',
    technicians,
    services: [
      portalService(1, ['t1', 't2']),
      portalService(2, ['t1']),
      portalService(3, ['t1']),
      portalService(4, ['t1']),
      portalService(5, ['t1'])
    ],
    previousResults: [{ technician_id: 't1', quality_score: 15 }]
  });
  const ana = results.find(item => item.technician_id === 't1');
  const bruno = results.find(item => item.technician_id === 't2');

  assert.equal(ana.eligible_service_count, 5);
  assert.equal(ana.eligible_credit, 4.5);
  assert.equal(ana.completed_credit, 4.5);
  assert.equal(ana.execution_score, 40);
  assert.equal(ana.punctuality_score, 25);
  assert.equal(ana.records_score, 20);
  assert.equal(ana.final_score, 100);
  assert.equal(ana.eligible, true);
  assert.equal(bruno.eligible_credit, 0.5);
  assert.equal(bruno.final_score, 85);
  assert.equal(bruno.eligible, false);
  assert.ok(bruno.ineligible_reasons.includes('minimo_de_5_os_nao_atingido'));
});

test('atraso e falta de chegada não pontuam pontualidade, mas não removem execução', () => {
  const results = buildTechnicianPerformance({
    period: '2026-11',
    technicians: [technicians[0]],
    services: [
      portalService(1, ['t1'], '08:00', '2026-11-05T11:16:00.000Z'),
      { ...portalService(2, ['t1']), chegada_hora: null }
    ],
    previousResults: [{ technician_id: 't1', quality_score: 15 }]
  });
  const ana = results[0];
  assert.equal(ana.execution_score, 40);
  assert.equal(ana.punctuality_score, 0);
  assert.equal(ana.records_score, 20);
  assert.equal(ana.final_score, 75);
});

test('finalização manual vale execução, mas não vale registro pelo portal', () => {
  const results = buildTechnicianPerformance({
    period: '2026-11',
    technicians: [technicians[0]],
    services: [{
      id: 1,
      date: '2026-11-05',
      horario: '08:00',
      tecnicos_ids: ['t1'],
      status: 'executado',
      exec_status: 'finalizado',
      completion_source: 'admin_manual',
      chegada_hora: '2026-11-05T11:00:00.000Z'
    }],
    previousResults: [{ technician_id: 't1', quality_score: 15 }]
  });
  assert.equal(results[0].execution_score, 40);
  assert.equal(results[0].records_score, 0);
});

test('problema aberto bloqueia premiação e eventos antigos sem technician_id não bloqueiam', () => {
  const services = Array.from({ length: 5 }, (_, index) => portalService(index + 1, ['t1']));
  const results = buildTechnicianPerformance({
    period: '2026-11',
    technicians: [technicians[0]],
    services,
    events: [
      { date: '2026-11-07', technician_id: 't1', tipo: 'problema', status: 'pendente' },
      { date: '2026-11-07', tecnico: 'Ana', tipo: 'problema', status: 'pendente' }
    ],
    previousResults: [{ technician_id: 't1', quality_score: 15 }]
  });
  assert.equal(results[0].has_open_serious_issue, true);
  assert.equal(results[0].eligible, false);
  assert.ok(results[0].ineligible_reasons.includes('pendencia_operacional_grave'));
});
