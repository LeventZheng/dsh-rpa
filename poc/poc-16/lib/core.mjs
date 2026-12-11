// PROTOTYPE — POC-16 minimal pure core for unit tests (#4). Not production code.
import path from 'node:path';

export const MAX_PATH = 260;

/** Editing validation of a workflow display name (ADR-0004: display name loose, path identity uuid). */
export function validateWorkflowName(name) {
  if (typeof name !== 'string') return { ok: false, code: 'name.type' };
  const raw = name.trim();
  if (raw.length === 0) return { ok: false, code: 'name.empty' };
  const bad = [...raw].filter((c) => c.charCodeAt(0) < 0x20 || /[<>:"/\\|?*]/.test(c));
  if (bad.length) return { ok: false, code: 'name.illegal', chars: bad };
  if (/[. ]$/.test(raw)) return { ok: false, code: 'name.trailing' };
  if (raw.length > 100) return { ok: false, code: 'name.length', max: 100 };
  return { ok: true, name: raw };
}

/** File identity is always the uuid; the display name never reaches the filesystem. */
export function workflowFilePath(dir, id) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    throw new Error('id must be uuid');
  }
  return path.join(dir, `${id}.json`);
}

/** POC-02/16 default: Documents\\DSH RPA Workflows, overridable wholesale. */
export function resolveWorkflowsDir({ documents, workflowsDir }) {
  if (typeof workflowsDir === 'string' && workflowsDir.trim()) return path.resolve(workflowsDir);
  if (!documents) throw new Error('documents known folder unavailable');
  return path.join(documents, 'DSH RPA Workflows');
}

export function windowTitleMatches(title, target) {
  if (!target) return { ok: false, code: 'target.empty' };
  if (!title) return { ok: false, code: 'title.empty' };
  return { ok: title.includes(target), code: title.includes(target) ? 'match' : 'mismatch' };
}

export const SCHEMA_VERSION = 1;

export function validateWorkflowDoc(doc) {
  if (!doc || typeof doc !== 'object') return { ok: false, code: 'doc.type' };
  if (typeof doc.schemaVersion !== 'number') return { ok: false, code: 'schemaVersion.missing' };
  if (doc.schemaVersion > SCHEMA_VERSION) return { ok: false, code: 'schema-too-new', schemaVersion: doc.schemaVersion, supported: SCHEMA_VERSION };
  if (doc.schemaVersion < 1) return { ok: false, code: 'schema-unsupported', schemaVersion: doc.schemaVersion };
  const problems = [];
  const str = (v, f, max) => (typeof v === 'string' && v.length <= max) || problems.push(f);
  str(doc.id, 'id', 64);
  str(doc.title, 'title', 200);
  str(doc.recordedAt, 'recordedAt', 40);
  if (!Array.isArray(doc.events)) problems.push('events');
  if (!Array.isArray(doc.actions)) problems.push('actions');
  if (!doc.owner || typeof doc.owner.user !== 'string') problems.push('owner');
  if (!doc.source || typeof doc.source.recordingEngine !== 'string') problems.push('source');
  if (!Number.isFinite(doc.durationMs)) problems.push('durationMs');
  if (typeof doc.target === 'object' && doc.target !== null) {
    if (!Number.isInteger(doc.target.confidence)) problems.push('target.confidence');
    if (typeof doc.target.require === 'boolean' && doc.target.strictWithoutMatch !== undefined
      && doc.target.require === true && doc.target.strictWithoutMatch === true) {
      problems.push('target.conflict');
    }
  }
  return problems.length ? { ok: false, code: 'schema-invalid', problems } : { ok: true, doc };
}

/** Status machine (ADR-0005). Only these edges exist; everything else is rejected. */
export const STATUS_EDGES = {
  draft: ['preparing', 'deleted'],
  preparing: ['recording', 'failed', 'deleted'],
  recording: ['review', 'interrupted', 'failed', 'deleted'],
  interrupted: ['review', 'deleted'],
  review: ['playing', 'draft', 'deleted'],
  playing: ['review', 'failed', 'deleted'],
  failed: ['review', 'deleted'],
  deleted: [],
};

export function nextStatus(from, to) {
  const allowed = STATUS_EDGES[from] ?? [];
  return allowed.includes(to) ? { ok: true, status: to } : { ok: false, code: 'transition', from, to, allowed };
}
