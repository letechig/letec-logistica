const SCORE_CONFIG = Object.freeze({
  version: 'v1',
  executionWeight: 40,
  punctualityWeight: 25,
  recordsWeight: 20,
  qualityWeight: 15,
  punctualityToleranceMinutes: 15,
  minimumEligibleServices: 5,
  eligibilityScore: 85
});

function text(value) {
  return String(value ?? '').trim();
}

function normalized(value) {
  return text(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function number(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function round(value, decimals = 2) {
  const multiplier = 10 ** decimals;
  return Math.round((number(value) + Number.EPSILON) * multiplier) / multiplier;
}

function parseArray(value) {
  if (Array.isArray(value)) return value.map(item => text(item)).filter(Boolean);
  if (value === null || value === undefined || value === '') return [];
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) return parsed.map(item => text(item)).filter(Boolean);
    } catch (error) {}
  }
  return [];
}

function serviceDate(service = {}) {
  return text(service.date || service.data || service.dt);
}

function serviceTechnicianIds(service = {}) {
  return [...new Set(parseArray(service.tecnicos_ids || service.tecnicosIds || service.technicians_ids))];
}

function isCancelledOrRescheduled(service = {}) {
  const status = normalized(service.status || service.st);
  const execution = normalized(service.exec_status);
  return ['cancelado', 'reagendado'].includes(status) || ['cancelado', 'reagendado'].includes(execution);
}

function isCompleted(service = {}) {
  const status = normalized(service.status || service.st);
  const execution = normalized(service.exec_status);
  return ['executado', 'finalizado', 'concluido'].includes(status)
    || ['finalizado', 'concluido'].includes(execution);
}

function hasPortalRecord(service = {}) {
  const source = normalized(service.completion_source);
  const checklist = service.checklist_servico;
  const hasChecklist = !!checklist && typeof checklist === 'object' && !Array.isArray(checklist);
  return isCompleted(service) && source === 'portal_tecnico' && hasChecklist;
}

function parseArrival(value) {
  const raw = text(value);
  if (!raw) return null;
  const hasZone = /(?:z|[+-]\d{2}:?\d{2})$/i.test(raw);
  const parsed = new Date(hasZone ? raw : `${raw}-03:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function scheduledInstant(service = {}) {
  const date = serviceDate(service);
  const time = text(service.horario || service.hr).slice(0, 5);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  const parsed = new Date(`${date}T${time}:00-03:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function isOnTime(service = {}, toleranceMinutes = SCORE_CONFIG.punctualityToleranceMinutes) {
  const arrival = parseArrival(service.chegada_hora);
  const scheduled = scheduledInstant(service);
  if (!arrival || !scheduled) return false;
  return arrival.getTime() <= scheduled.getTime() + (toleranceMinutes * 60 * 1000);
}

function periodBounds(period) {
  const value = text(period);
  if (!/^\d{4}-\d{2}$/.test(value)) throw new Error('Periodo deve usar YYYY-MM');
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  if (month < 1 || month > 12) throw new Error('Periodo deve usar YYYY-MM');
  const next = new Date(Date.UTC(year, month, 1));
  const end = new Date(next.getTime() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return { period: value, start: `${value}-01`, end };
}

function isInPeriod(date, period) {
  return serviceDate({ date }).startsWith(period);
}

function eventMatchesTechnician(event = {}, technicianId) {
  return text(event.technician_id) === text(technicianId);
}

function hasOpenSeriousIssue(technicianId, services, events, period) {
  const problemEvent = (events || []).some(event => {
    if (!isInPeriod(event.date || event.created_at, period)) return false;
    if (!eventMatchesTechnician(event, technicianId)) return false;
    return normalized(event.tipo) === 'problema' && normalized(event.status) !== 'resolvido';
  });
  if (problemEvent) return true;

  return (services || []).some(service => {
    if (!isInPeriod(serviceDate(service), period)) return false;
    if (!serviceTechnicianIds(service).includes(text(technicianId))) return false;
    return normalized(service.exec_status) === 'problema';
  });
}

function qualityByTechnician(rows = []) {
  return new Map((rows || []).map(row => [text(row.technician_id), row]));
}

function buildTechnicianPerformance({ period, technicians = [], services = [], events = [], previousResults = [], config = SCORE_CONFIG } = {}) {
  const bounds = periodBounds(period);
  const previousByTechnician = qualityByTechnician(previousResults);
  const activeTechnicians = (technicians || []).filter(technician => technician?.ativo !== false);

  return activeTechnicians.map(technician => {
    const technicianId = text(technician.id);
    const eligibleServices = (services || []).filter(service => {
      if (!isInPeriod(serviceDate(service), bounds.period)) return false;
      if (isCancelledOrRescheduled(service)) return false;
      return serviceTechnicianIds(service).includes(technicianId);
    });
    const evidence = eligibleServices.map(service => {
      const memberIds = serviceTechnicianIds(service);
      const share = memberIds.length ? 1 / memberIds.length : 0;
      const completed = isCompleted(service);
      const onTime = isOnTime(service, config.punctualityToleranceMinutes);
      const recorded = hasPortalRecord(service);
      return {
        service_id: service.id,
        date: serviceDate(service),
        cliente: text(service.cliente || service.client_name_snapshot || service.cl),
        horario: text(service.horario || service.hr),
        team_size: memberIds.length,
        credit: round(share, 4),
        completed,
        on_time: onTime,
        portal_record: recorded,
        completion_source: text(service.completion_source) || null,
        arrival_at: service.chegada_hora || null
      };
    });

    const eligibleCredit = evidence.reduce((sum, item) => sum + item.credit, 0);
    const completedCredit = evidence.filter(item => item.completed).reduce((sum, item) => sum + item.credit, 0);
    const onTimeCredit = evidence.filter(item => item.on_time).reduce((sum, item) => sum + item.credit, 0);
    const recordedCredit = evidence.filter(item => item.portal_record).reduce((sum, item) => sum + item.credit, 0);
    const scoreFor = (credit, weight) => eligibleCredit ? round((credit / eligibleCredit) * weight) : 0;
    const executionScore = scoreFor(completedCredit, config.executionWeight);
    const punctualityScore = scoreFor(onTimeCredit, config.punctualityWeight);
    const recordsScore = scoreFor(recordedCredit, config.recordsWeight);
    const automaticScore = round(executionScore + punctualityScore + recordsScore);
    const previous = previousByTechnician.get(technicianId);
    const qualityScore = previous?.quality_score === null || previous?.quality_score === undefined || previous?.quality_score === ''
      ? null
      : number(previous.quality_score, 0);
    const qualityComment = text(previous?.quality_comment) || null;
    const finalScore = qualityScore === null ? automaticScore : round(automaticScore + qualityScore);
    const hasOpenIssue = hasOpenSeriousIssue(technicianId, services, events, bounds.period);
    const ineligibleReasons = [];
    if (evidence.length < config.minimumEligibleServices) ineligibleReasons.push('minimo_de_5_os_nao_atingido');
    if (qualityScore === null) ineligibleReasons.push('qualidade_pendente');
    if (finalScore < config.eligibilityScore) ineligibleReasons.push('pontuacao_abaixo_de_85');
    if (hasOpenIssue) ineligibleReasons.push('pendencia_operacional_grave');

    return {
      technician_id: technicianId,
      technician_name: text(technician.nome) || 'Técnico',
      eligible_service_count: evidence.length,
      eligible_credit: round(eligibleCredit, 4),
      completed_credit: round(completedCredit, 4),
      on_time_credit: round(onTimeCredit, 4),
      recorded_credit: round(recordedCredit, 4),
      execution_score: executionScore,
      punctuality_score: punctualityScore,
      records_score: recordsScore,
      quality_score: qualityScore,
      quality_comment: qualityComment,
      automatic_score: automaticScore,
      final_score: finalScore,
      has_open_serious_issue: hasOpenIssue,
      eligible: ineligibleReasons.length === 0,
      ineligible_reasons: ineligibleReasons,
      formula_version: config.version,
      metrics: {
        weights: {
          execution: config.executionWeight,
          punctuality: config.punctualityWeight,
          records: config.recordsWeight,
          quality: config.qualityWeight
        },
        punctuality_tolerance_minutes: config.punctualityToleranceMinutes,
        minimum_eligible_services: config.minimumEligibleServices,
        eligibility_score: config.eligibilityScore
      },
      evidence
    };
  }).sort((left, right) => right.final_score - left.final_score || right.automatic_score - left.automatic_score || left.technician_name.localeCompare(right.technician_name, 'pt-BR'));
}

module.exports = {
  SCORE_CONFIG,
  buildTechnicianPerformance,
  hasPortalRecord,
  isCompleted,
  isOnTime,
  periodBounds,
  serviceTechnicianIds
};
