const test = require('node:test');
const assert = require('node:assert/strict');

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'https://example.supabase.co';
process.env.SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || 'anon';
process.env.TECHNICIAN_LOGIN_RATE_LIMIT_MAX = process.env.TECHNICIAN_LOGIN_RATE_LIMIT_MAX || '100';

const app = require('../server');

function makeState() {
  return {
    technicians: [
      { id: 't1', nome: 'Ana', telefone: '5511999999999', whatsapp: '5511999999999', ativo: true, portal_login_enabled: false },
      { id: 't2', nome: 'Bruno', telefone: '5511888888888', whatsapp: '5511888888888', ativo: true, portal_login_enabled: false }
    ],
    technician_sessions: [],
    app_users: [
      { id: 1, auth_user_id: 'admin-1', email: 'admin@letec.test', role: 'admin', active: true },
      { id: 2, auth_user_id: 'operator-1', email: 'operador@letec.test', role: 'operador', active: true }
    ],
    services: [
      { id: 10, date: '2026-06-17', cliente: 'Cliente Ana', tecnicos_ids: ['t1'], exec_status: 'agendado' },
      { id: 11, date: '2026-06-17', cliente: 'Cliente Bruno', tecnicos_ids: ['t2'], exec_status: 'agendado' },
      { id: 12, date: '2026-06-17', cliente: 'Equipe Ana Bruno', tecnicos_ids: ['t1', 't2'], exec_status: 'agendado' }
    ],
    technician_events: [],
    technician_performance_cycles: [],
    technician_performance_results: [],
    technician_performance_audits: [],
    activity_logs: []
  };
}

function parseOrExpression(expr) {
  return String(expr || '').split(',').map(part => {
    const match = part.match(/^([^.]+)\.(eq|ilike)\.(.*)$/);
    return match ? { key: match[1], op: match[2], value: match[3].replace(/^%|%$/g, '') } : null;
  }).filter(Boolean);
}

function makeBuilder(state, table) {
  const builder = {
    _op: 'select',
    _payload: null,
    _filters: [],
    _or: null,
    _limit: null,
    select() { return builder; },
    order() { return builder; },
    limit(n) { builder._limit = n; return builder; },
    eq(key, value) { builder._filters.push({ key, value }); return builder; },
    ilike(key, value) { builder._filters.push({ key, value, ilike: true }); return builder; },
    or(expr) { builder._or = parseOrExpression(expr); return builder; },
    insert(payload) {
      builder._op = 'insert';
      const rows = Array.isArray(payload) ? payload : [payload];
      builder._inserted = rows.map((row, index) => ({ id: row.id || state[table].length + index + 1, created_at: row.created_at || new Date().toISOString(), ...row }));
      state[table].push(...builder._inserted);
      return builder;
    },
    update(payload) { builder._op = 'update'; builder._payload = payload; return builder; },
    delete() { builder._op = 'delete'; return builder; },
    then(resolve, reject) { return builder._execute().then(resolve, reject); },
    async _execute() {
      if (builder._op === 'insert') return { data: builder._inserted, error: null };
      const rows = builder._rows();
      if (builder._op === 'update') {
        rows.forEach(row => Object.assign(row, builder._payload));
        return { data: rows, error: null };
      }
      if (builder._op === 'delete') {
        state[table] = state[table].filter(row => !rows.includes(row));
        return { data: rows, error: null };
      }
      return { data: builder._limit != null ? rows.slice(0, builder._limit) : rows, error: null };
    },
    _rows() {
      let rows = [...(state[table] || [])];
      for (const filter of builder._filters) {
        rows = rows.filter(row => {
          const actual = String(row[filter.key] ?? '');
          if (filter.ilike) return actual.toLowerCase().includes(String(filter.value).replace(/%/g, '').toLowerCase());
          return actual === String(filter.value);
        });
      }
      if (builder._or?.length) {
        rows = rows.filter(row => builder._or.some(term => {
          const actual = String(row[term.key] ?? '');
          if (term.op === 'ilike') return actual.toLowerCase().includes(term.value.toLowerCase());
          return actual === term.value;
        }));
      }
      return rows;
    }
  };
  return builder;
}

function makeDb(state) {
  return {
    auth: {
      async getUser(token) {
        if (token === 'admin-token') return { data: { user: { id: 'admin-1', email: 'admin@letec.test' } }, error: null };
        if (token === 'operator-token') return { data: { user: { id: 'operator-1', email: 'operador@letec.test' } }, error: null };
        return { data: { user: null }, error: new Error('invalid token') };
      }
    },
    from(table) {
      assert.ok(state[table], `unexpected table ${table}`);
      return makeBuilder(state, table);
    }
  };
}

async function withServer(fn) {
  const state = makeState();
  app.locals.supabase = makeDb(state);
  const server = app.listen(0);
  try {
    const { port } = server.address();
    return await fn(`http://127.0.0.1:${port}`, state);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

async function generatePin(baseUrl, technicianId = 't1') {
  const response = await fetch(`${baseUrl}/api/technicians/${technicianId}/portal-pin`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
    body: JSON.stringify({})
  });
  assert.equal(response.status, 200);
  return response.json();
}

async function login(baseUrl, technicianId, pin) {
  const response = await fetch(`${baseUrl}/api/technician-auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ technician_id: technicianId, pin })
  });
  assert.equal(response.status, 201);
  return response.json();
}

test('login tecnico com PIN gerado cria sessao e nao expoe hash', async () => {
  await withServer(async (baseUrl, state) => {
    const generated = await generatePin(baseUrl);
    assert.match(generated.pin, /^\d{6}$/);
    assert.equal(typeof state.technicians[0].portal_pin_hash, 'string');
    assert.equal(generated.technician.portal_pin_hash, undefined);

    const payload = await login(baseUrl, 't1', generated.pin);
    assert.ok(payload.token.startsWith('tech_'));
    assert.equal(payload.technician.id, 't1');
    assert.equal(payload.technician.portal_pin_hash, undefined);
    assert.equal(state.technician_sessions.length, 1);
  });
});

test('login tecnico usa telefone sem listar nomes e aplica bloqueio progressivo', async () => {
  await withServer(async (baseUrl, state) => {
    const generated = await generatePin(baseUrl);
    const loginByPhone = await fetch(`${baseUrl}/api/technician-auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: '5511999999999', pin: generated.pin })
    });
    assert.equal(loginByPhone.status, 201);

    await fetch(`${baseUrl}/api/technician-auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${(await loginByPhone.json()).token}` }
    });
    const wrongPin = generated.pin === '000000' ? '000001' : '000000';
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const failed = await fetch(`${baseUrl}/api/technician-auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: '5511999999999', pin: wrongPin })
      });
      assert.equal(failed.status, 401);
    }
    assert.equal(state.technicians[0].portal_failed_attempts, 3);
    assert.ok(state.technicians[0].portal_locked_until);
    const locked = await fetch(`${baseUrl}/api/technician-auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: '5511999999999', pin: generated.pin })
    });
    assert.equal(locked.status, 429);
  });
});

test('tecnico troca o proprio PIN e sessao antiga deixa de valer', async () => {
  await withServer(async (baseUrl, state) => {
    const generated = await generatePin(baseUrl, 't1');
    const auth = await login(baseUrl, 't1', generated.pin);
    const response = await fetch(`${baseUrl}/api/technician-auth/change-pin`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${auth.token}`
      },
      body: JSON.stringify({ current_pin: generated.pin, new_pin: '123789', confirm_pin: '123789' })
    });
    assert.equal(response.status, 200);
    assert.equal(state.technician_sessions.every(session => session.revoked_at), true);

    const oldSession = await fetch(`${baseUrl}/api/technician-auth/me`, {
      headers: { Authorization: `Bearer ${auth.token}` }
    });
    assert.equal(oldSession.status, 401);

    const oldPinLogin = await fetch(`${baseUrl}/api/technician-auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ technician_id: 't1', pin: generated.pin })
    });
    assert.equal(oldPinLogin.status, 401);

    const newAuth = await login(baseUrl, 't1', '123789');
    assert.equal(newAuth.technician.id, 't1');
  });
});

test('portal tecnico exige sessao e filtra agenda por tecnico logado', async () => {
  await withServer(async (baseUrl) => {
    const noSession = await fetch(`${baseUrl}/api/services?date=2026-06-17`, {
      headers: { 'X-Portal-Client': 'technician-portal' }
    });
    assert.equal(noSession.status, 401);

    const generated = await generatePin(baseUrl, 't1');
    const auth = await login(baseUrl, 't1', generated.pin);
    const response = await fetch(`${baseUrl}/api/services?date=2026-06-17`, {
      headers: {
        'X-Portal-Client': 'technician-portal',
        Authorization: `Bearer ${auth.token}`
      }
    });
    assert.equal(response.status, 200);
    const rows = await response.json();
    assert.deepEqual(rows.map(row => row.id).sort(), [10, 12]);

    const customerHistory = await fetch(
      `${baseUrl}/api/customers/1/addresses/addr-1/service-history`,
      {
        headers: {
          'X-Portal-Client': 'technician-portal',
          Authorization: `Bearer ${auth.token}`
        }
      }
    );
    assert.equal(customerHistory.status, 403);
  });
});

test('tecnico nao altera servico de outro tecnico, mas altera equipe compartilhada', async () => {
  await withServer(async (baseUrl, state) => {
    const generated = await generatePin(baseUrl, 't1');
    const auth = await login(baseUrl, 't1', generated.pin);
    const headers = {
      'Content-Type': 'application/json',
      'X-Portal-Client': 'technician-portal',
      Authorization: `Bearer ${auth.token}`
    };

    const forbidden = await fetch(`${baseUrl}/api/services/11`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ exec_status: 'em_deslocamento' })
    });
    assert.equal(forbidden.status, 403);

    const allowed = await fetch(`${baseUrl}/api/services/12`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ exec_status: 'em_deslocamento' })
    });
    assert.equal(allowed.status, 200);
    assert.equal(state.services.find(service => service.id === 12).exec_status, 'em_deslocamento');

    const finished = await fetch(`${baseUrl}/api/services/12`, {
      method: 'PUT', headers,
      body: JSON.stringify({ status:'executado', exec_status:'finalizado', fim_hora:'2026-06-17T15:00:00.000Z' })
    });
    assert.equal(finished.status, 200);
    const finishedPayload = await finished.json();
    assert.equal(finishedPayload.completion_source, 'portal_tecnico');
    assert.ok(finishedPayload.status_changed_at);
  });
});

test('ciclo de premiação exige qualidade, aprovação admin e protege a visão do técnico', async () => {
  await withServer(async (baseUrl, state) => {
    state.services = [
      ...Array.from({ length: 5 }, (_, index) => ({
        id: 100 + index,
        date: '2026-11-05',
        horario: '08:00',
        tecnicos_ids: ['t1'],
        status: 'executado',
        exec_status: 'finalizado',
        completion_source: 'portal_tecnico',
        chegada_hora: '2026-11-05T11:10:00.000Z',
        checklist_servico: { resultado: 'ok' }
      })),
      ...Array.from({ length: 5 }, (_, index) => ({
        id: 200 + index,
        date: '2026-11-06',
        horario: '08:00',
        tecnicos_ids: ['t2'],
        status: 'executado',
        exec_status: 'finalizado',
        completion_source: 'portal_tecnico',
        chegada_hora: '2026-11-06T11:10:00.000Z',
        checklist_servico: { resultado: 'ok' }
      }))
    ];
    const adminHeaders = { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' };
    const refresh = await fetch(`${baseUrl}/api/technician-performance/cycles/2026-11/refresh`, { method: 'POST', headers: adminHeaders });
    assert.equal(refresh.status, 200);
    const preview = await refresh.json();
    assert.equal(preview.cycle.mode, 'pilot');
    assert.equal(preview.results.length, 2);

    const firstQuality = await fetch(`${baseUrl}/api/technician-performance/cycles/2026-11/results/t1/quality`, {
      method: 'PUT', headers: adminHeaders, body: JSON.stringify({ quality_score: 14 })
    });
    assert.equal(firstQuality.status, 400);

    for (const technicianId of ['t1', 't2']) {
      const quality = await fetch(`${baseUrl}/api/technician-performance/cycles/2026-11/results/${technicianId}/quality`, {
        method: 'PUT', headers: adminHeaders, body: JSON.stringify({ quality_score: 15 })
      });
      assert.equal(quality.status, 200);
    }
    const submitted = await fetch(`${baseUrl}/api/technician-performance/cycles/2026-11/submit`, { method: 'POST', headers: adminHeaders });
    assert.equal(submitted.status, 200);
    assert.equal((await submitted.json()).cycle.status, 'em_revisao');

    const operatorApproval = await fetch(`${baseUrl}/api/technician-performance/cycles/2026-11/approve`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer operator-token' }, body: JSON.stringify({ reason: 'Revisado' })
    });
    assert.equal(operatorApproval.status, 403);

    const generated = await generatePin(baseUrl, 't1');
    const technicianAuth = await login(baseUrl, 't1', generated.pin);
    const beforeApproval = await fetch(`${baseUrl}/api/technician-performance?period=2026-11`, {
      headers: { 'X-Portal-Client': 'technician-portal', Authorization: `Bearer ${technicianAuth.token}` }
    });
    assert.equal(beforeApproval.status, 200);
    assert.equal((await beforeApproval.json()).results.length, 1);

    const approved = await fetch(`${baseUrl}/api/technician-performance/cycles/2026-11/approve`, {
      method: 'POST', headers: adminHeaders, body: JSON.stringify({ reason: 'Aprovado após conferência' })
    });
    assert.equal(approved.status, 200);
    assert.equal((await approved.json()).cycle.status, 'aprovado');
    assert.ok(state.technician_performance_audits.some(item => item.action === 'cycle_approved'));

    const reopened = await fetch(`${baseUrl}/api/technician-performance/cycles/2026-11/reopen`, {
      method: 'POST', headers: adminHeaders, body: JSON.stringify({ reason: 'Contestação registrada' })
    });
    assert.equal(reopened.status, 200);
    assert.equal((await reopened.json()).cycle.status, 'reaberto');
  });
});
