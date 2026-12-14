'use strict';
// Shared Gemini helpers: which key, which model, one request.
// The model is picked automatically from the models this key can use (newest stable "Flash"),
// so the software keeps working when Google retires an old model. AI_MODEL (env) or
// settings.ai.model overrides it.
const calc = require('./calc');

const BASE = process.env.GEMINI_BASE || 'https://generativelanguage.googleapis.com/v1beta'; // GEMINI_BASE only for local tests
const FALLBACK = 'gemini-2.5-flash';

function key() { return process.env.GEMINI_API_KEY || (calc.settings().ai || {}).geminiKey || ''; }

let cache = { key: '', at: 0, model: '' };
const ver = (name) => (name.match(/gemini-(\d+(?:\.\d+)?)/) || [])[1];
async function model() {
  const forced = process.env.AI_MODEL || (calc.settings().ai || {}).model;
  if (forced) return forced;
  const k = key(); if (!k) return FALLBACK;
  if (cache.key === k && cache.model && Date.now() - cache.at < 6 * 3600e3) return cache.model;
  try {
    const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 8000);
    const r = await fetch(`${BASE}/models?pageSize=200`, { signal: ac.signal, headers: { 'x-goog-api-key': k } }).finally(() => clearTimeout(t));
    const j = await r.json();
    const ok = (j.models || []).filter((m) => (m.supportedGenerationMethods || []).includes('generateContent')).map((m) => String(m.name || '').replace(/^models\//, ''));
    const pick = (re) => ok.filter((n) => re.test(n)).sort((a, b) => Number(ver(b)) - Number(ver(a)))[0];
    const m = pick(/^gemini-\d+(\.\d+)?-flash$/) || pick(/^gemini-\d+(\.\d+)?-flash-preview$/) || (ok.includes('gemini-flash-latest') ? 'gemini-flash-latest' : '') || pick(/^gemini-\d+(\.\d+)?-flash/) || FALLBACK;
    cache = { key: k, at: Date.now(), model: m };
    return m;
  } catch { return cache.model || FALLBACK; }
}

// One generateContent call. Throws with a readable message.
async function generate(body, { timeout = 30000, modelName } = {}) {
  const k = key(); if (!k) throw new Error('AI key দেওয়া নেই');
  const m = modelName || await model();
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), timeout);
  try {
    const r = await fetch(`${BASE}/models/${m}:generateContent`, { method: 'POST', signal: ac.signal, headers: { 'content-type': 'application/json', 'x-goog-api-key': k }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { if (r.status === 404) cache.at = 0; const e = new Error((j.error && j.error.message) || `Gemini ${r.status}`); e.status = r.status; throw e; }
    return { json: j, model: m };
  } finally { clearTimeout(t); }
}

module.exports = { key, model, generate, BASE };
