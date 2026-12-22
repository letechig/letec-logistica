const test = require('node:test');
const assert = require('node:assert/strict');

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'https://example.supabase.co';
process.env.SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || 'anon';

const app = require('../server');

function makeState() {
  return {
    customers: [
      { id: 1, nome: 'Alpha Cliente', nome_normalizado: 'ALPHA CLIENTE', telefone: '5511999999999', ativo: true, endereco: 'Rua A' }
    ],
    services: [],
    customer_addresses: [
      { id: 'addr-1', customer_id: 1, ativo: true, is_primary: true, cep: '01001000', rua: 'Rua A', numero: '99', bairro: 'Centro', cidade: 'Sao Paulo', uf: 'SP', endereco: 'Rua A, 99 - Centro - Sao Paulo / SP', endereco_completo: 'Rua A, 99 - Centro - Sao Paulo / SP' }
    ],
    customer_contacts: [],
    technicians: [],
    technician_events: [],
    customer_aliases: [],
    activity_logs: []
  };
}

function makeBuilder(state, table) {
  const builder = {
    _op: 'select',
    _payload: null,
    _filters: [],
    _in: [],
    _limit: null,
    select() { return builder; },
    order() { return builder; },
    limit(n) { builder._limit = n; return builder; },
    eq(key, value) { builder._filters.push({ key, value }); return builder; },
    in(key, values) { builder._in.push({ key, values: values.map(String) }); return builder; },
    insert(payload) {
      builder._op = 'insert';
      builder._pendingInsert = Array.isArray(payload) ? payload : [payload];
      return builder;
    },
    then(resolve) { return builder._execute().then(resolve); },
    async _execute() {
      if (builder._op === 'insert') {
        const inserted = builder._pendingInsert.map((row, index) => ({ id: row.id || state[table].length + index + 1, ...row }));
        state[table].push(...inserted);
        return { data: inserted, error: null };
      }
      let rows = [...state[table]];
      for (const filter of builder._filters) rows = rows.filter(row => String(row[filter.key]) === String(filter.value));
      for (const filter of builder._in) rows = rows.filter(row => filter.values.includes(String(row[filter.key])));
      if (builder._limit != null) rows = rows.slice(0, builder._limit);
      return { data: rows, error: null };
    }
  };
  return builder;
}

function makeDb(state) {
  return {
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

test('POST /api/services usa cliente e unidade cadastrados como snapshots canonicos', async () => {
  await withServer(async (baseUrl, state) => {
    const response = await fetch(`${baseUrl}/api/services`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: 103,
        date: '2026-05-13',
        cliente_id: 1,
        customer_address_id: 'addr-1',
        cliente: 'Nome adulterado',
        endereco: 'Endereco adulterado'
      })
    });

    assert.equal(response.status, 201);
    const payload = await response.json();
    assert.equal(payload.cliente_id, 1);
    assert.equal(payload.customer_address_id, 'addr-1');
    assert.equal(payload.cliente, 'Alpha Cliente');
    assert.equal(payload.endereco, 'Rua A, 99 - Centro - Sao Paulo / SP');
    assert.equal(payload.client_name_snapshot, 'Alpha Cliente');
    assert.equal(payload.address_snapshot, 'Rua A, 99 - Centro - Sao Paulo / SP');
  });
});

test('POST /api/services rejeita nome solto e nao cria cliente nem OS', async () => {
  await withServer(async (baseUrl, state) => {
    const beforeCustomers = state.customers.length;
    const response = await fetch(`${baseUrl}/api/services`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: 104,
        date: '2026-05-13',
        cliente: 'Cliente Livre Agenda',
        endereco: 'Endereco informado pelo operador'
      })
    });

    assert.equal(response.status, 422);
    const payload = await response.json();
    assert.equal(payload.code, 'service_customer_required');
    assert.equal(state.customers.length, beforeCustomers);
    assert.equal(state.services.some(service => service.id === 104), false);
  });
});

test('GET /api/services inclui telefone do contato ativo do cliente', async () => {
  await withServer(async (baseUrl, state) => {
    state.customers[0].telefone = null;
    state.services.push({
      id: 105,
      date: '2026-05-13',
      cliente_id: 1,
      cliente: 'Alpha Cliente'
    });
    state.customer_contacts.push({
      id: 'contact-1',
      customer_id: 1,
      whatsapp: '(11) 98888-7777',
      ativo: true
    });

    const response = await fetch(`${baseUrl}/api/services`);

    assert.equal(response.status, 200);
    const [service] = await response.json();
    assert.equal(service.telefone_cliente, '5511988887777');
  });
});

test('GET historico da unidade filtra vinculo explicito e prioriza finalizacao confirmada do mesmo servico', async () => {
  await withServer(async (baseUrl, state) => {
    state.customer_addresses.push({
      id: 'addr-2',
      customer_id: 1,
      ativo: true,
      is_primary: false,
      endereco: 'Rua B, 10'
    });
    state.technicians.push(
      { id: 'tec-1', nome: 'Joao', ativo: true },
      { id: 'tec-2', nome: 'Maria', ativo: true }
    );
    state.services.push(
      {
        id: 201,
        cliente_id: 1,
        customer_address_id: 'addr-1',
        date: new Date().toISOString().slice(0, 10),
        status: 'executado',
        exec_status: 'finalizado',
        tiposervico: 'Desinsetizacao',
        tecnicos_ids: ['tec-2']
      },
      {
        id: 202,
        cliente_id: 1,
        customer_address_id: 'addr-1',
        date: new Date().toISOString().slice(0, 10),
        status: 'executado',
        exec_status: 'finalizado',
        tiposervico: 'Desinsetizacao',
        tecnicos_ids: ['tec-2']
      },
      {
        id: 203,
        cliente_id: 1,
        customer_address_id: 'addr-2',
        date: new Date().toISOString().slice(0, 10),
        status: 'executado',
        exec_status: 'finalizado',
        tiposervico: 'Desinsetizacao',
        tecnicos_ids: ['tec-2']
      },
      {
        id: 204,
        cliente_id: 1,
        customer_address_id: 'addr-1',
        date: new Date().toISOString().slice(0, 10),
        status: 'cancelado',
        exec_status: 'cancelado',
        tiposervico: 'Desinsetizacao',
        tecnicos_ids: ['tec-2']
      }
    );
    state.technician_events.push(
      { id: 1, service_id: 201, tipo: 'finalizacao', technician_id: 'tec-1', tecnico: 'Joao' },
      { id: 2, service_id: 203, tipo: 'finalizacao', technician_id: 'tec-2', tecnico: 'Maria' }
    );

    const response = await fetch(
      `${baseUrl}/api/customers/1/addresses/addr-1/service-history?tipo=Desinsetizacao`
    );

    assert.equal(response.status, 200);
    const payload = await response.json();
    assert.deepEqual(payload.services.map(service => service.id), [201, 202, 204]);
    assert.equal(payload.services[0].history_technicians[0].source, 'confirmed');
    assert.equal(payload.services[1].history_technicians[0].source, 'assigned');
    assert.equal(payload.suggestion.technician_id, 'tec-1');
    assert.equal(payload.suggestion.source, 'confirmed');
    assert.equal(payload.suggestion.same_service_type, true);
  });
});

test('GET historico da unidade usa equipe atribuida como evidencia secundaria e valida pertencimento', async () => {
  await withServer(async (baseUrl, state) => {
    state.technicians.push({ id: 'tec-1', nome: 'Joao', ativo: true });
    state.services.push({
      id: 301,
      cliente_id: 1,
      customer_address_id: 'addr-1',
      date: new Date().toISOString().slice(0, 10),
      status: 'executado',
      exec_status: 'finalizado',
      tiposervico: 'Desratizacao',
      tecnicos_ids: ['tec-1']
    }, {
      id: 302,
      cliente_id: 1,
      customer_address_id: 'addr-1',
      date: new Date().toISOString().slice(0, 10),
      status: 'problema',
      exec_status: 'problema',
      tiposervico: 'Desinsetizacao',
      tecnicos_ids: ['tec-1']
    });

    const response = await fetch(
      `${baseUrl}/api/customers/1/addresses/addr-1/service-history?tipo=Desinsetizacao`
    );
    const payload = await response.json();
    assert.equal(response.status, 200);
    assert.equal(payload.suggestion.technician_id, 'tec-1');
    assert.equal(payload.suggestion.source, 'assigned');
    assert.equal(payload.suggestion.same_service_type, false);

    const mismatch = await fetch(`${baseUrl}/api/customers/2/addresses/addr-1/service-history`);
    assert.equal(mismatch.status, 404);
  });
});
