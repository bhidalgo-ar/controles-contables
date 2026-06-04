// db.js — IndexedDB local vía Dexie
//
// Dexie se carga como global desde el <script> del index.html (CDN unpkg).
// Acá lo envolvemos en una API tipada de uso interno para el resto de la app.
//
// Tablas:
//   sessions       — una corrida del control para un cliente / período
//                    status: 'draft' (en edición) | 'final' (cerrada, cruzable temporalmente)
//   rows           — filas por sesión: input crudo + resultado calculado por compute()
//   columnMappings — mapeo Excel → campos del control, recordado por fingerprint del header
//                    para que el usuario no tenga que mapear de nuevo si sube el mismo formato

/* global Dexie */

export const db = new Dexie('ControlesContables');

db.version(1).stores({
  sessions:       '++id, [clientName+controlKey+period], status, createdAt',
  rows:           '++id, sessionId, [sessionId+employeeId]',
  columnMappings: '++id, [controlKey+sourceFingerprint]',
});

// ── Sesiones ──────────────────────────────────────────────────────────────────

export async function createSession({ clientName, controlKey, period }) {
  const now = new Date().toISOString();
  return db.sessions.add({
    clientName,
    controlKey,
    period,
    status: 'draft',
    createdAt: now,
    finalizedAt: null,
  });
}

export async function getSession(id) {
  return db.sessions.get(id);
}

export async function finalizeSession(id) {
  return db.sessions.update(id, {
    status: 'final',
    finalizedAt: new Date().toISOString(),
  });
}

export async function deleteSession(id) {
  await db.rows.where('sessionId').equals(id).delete();
  return db.sessions.delete(id);
}

export async function listSessions({ clientName, controlKey } = {}) {
  let query = db.sessions.toCollection();
  if (clientName && controlKey) {
    query = db.sessions
      .where('[clientName+controlKey+period]')
      .between([clientName, controlKey, ''], [clientName, controlKey, '￿']);
  }
  return query.reverse().sortBy('createdAt');
}

/**
 * Devuelve la sesión final más reciente con período anterior al dado.
 * Sirve para el cruce temporal (provision_ant calculada vs reportada).
 */
export async function getPreviousFinalSession({ clientName, controlKey, period }) {
  const candidates = await db.sessions
    .where('[clientName+controlKey+period]')
    .between([clientName, controlKey, ''], [clientName, controlKey, period], true, false)
    .toArray();
  const finales = candidates.filter(s => s.status === 'final');
  if (finales.length === 0) return null;
  finales.sort((a, b) => b.period.localeCompare(a.period));
  return finales[0];
}

// ── Filas ─────────────────────────────────────────────────────────────────────

export async function addRow(sessionId, employeeId, input, result) {
  return db.rows.add({ sessionId, employeeId, input, result });
}

export async function addRowsBulk(sessionId, rowsArray) {
  const now = Date.now();
  const docs = rowsArray.map(r => ({
    sessionId,
    employeeId: r.employeeId,
    input: r.input,
    result: r.result,
    insertedAt: now,
  }));
  return db.rows.bulkAdd(docs);
}

export async function getRows(sessionId) {
  return db.rows.where('sessionId').equals(sessionId).toArray();
}

export async function getRowByEmployee(sessionId, employeeId) {
  return db.rows.where('[sessionId+employeeId]').equals([sessionId, employeeId]).first();
}

// ── Mapeos de columnas ────────────────────────────────────────────────────────

export async function saveMapping({ controlKey, sourceFingerprint, fieldMappings }) {
  const existing = await getMapping(controlKey, sourceFingerprint);
  if (existing) {
    return db.columnMappings.update(existing.id, { fieldMappings });
  }
  return db.columnMappings.add({ controlKey, sourceFingerprint, fieldMappings });
}

export async function getMapping(controlKey, sourceFingerprint) {
  return db.columnMappings
    .where('[controlKey+sourceFingerprint]')
    .equals([controlKey, sourceFingerprint])
    .first();
}
