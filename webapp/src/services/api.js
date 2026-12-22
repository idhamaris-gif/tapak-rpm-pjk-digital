import { DEFAULT_SCHOOL_INFO, DEFAULT_SYLLABUS, SAMPLE_DEMO_CLASSES } from '../data/defaultSyllabus';

const STORAGE_STATE_KEY = 'rpm_pjk_local_state_v1';
const STORAGE_GAS_URL_KEY = 'rpm_pjk_gas_url_v1';
const STORAGE_QUEUE_KEY = 'rpm_pjk_offline_queue_v1';

export const DEFAULT_GAS_URL =
  'https://script.google.com/macros/s/AKfycbzXetIbYr3v1552Ky1dUgy-iVIxg7oFnM5iwUsj4ixQUxPxk3_JbU5h_hzR_icH4EMXaQ/exec';

export function getInitialGasUrl() {
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    const apiParam = params.get('api');
    if (apiParam && apiParam.startsWith('https://script.google.com/')) {
      localStorage.setItem(STORAGE_GAS_URL_KEY, apiParam.trim());
      return apiParam.trim();
    }
    return localStorage.getItem(STORAGE_GAS_URL_KEY) || DEFAULT_GAS_URL;
  }
  return DEFAULT_GAS_URL;
}

export function saveGasUrl(url) {
  const clean = String(url || '').trim();
  if (clean) {
    localStorage.setItem(STORAGE_GAS_URL_KEY, clean);
  } else {
    localStorage.removeItem(STORAGE_GAS_URL_KEY);
  }
  return clean;
}

export function getInitialClassParam() {
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    return params.get('kelas') || '';
  }
  return '';
}

export function loadLocalState() {
  try {
    const raw = localStorage.getItem(STORAGE_STATE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        config: { ...DEFAULT_SCHOOL_INFO, ...(parsed.config || {}) },
        syllabus: parsed.syllabus || structuredClone(DEFAULT_SYLLABUS),
        classes: Array.isArray(parsed.classes) ? parsed.classes : structuredClone(SAMPLE_DEMO_CLASSES),
        masterSheetUrl: parsed.masterSheetUrl || '',
        rootFolderUrl: parsed.rootFolderUrl || '',
      };
    }
  } catch (_) {}
  return {
    config: { ...DEFAULT_SCHOOL_INFO },
    syllabus: structuredClone(DEFAULT_SYLLABUS),
    classes: structuredClone(SAMPLE_DEMO_CLASSES),
    masterSheetUrl: '',
    rootFolderUrl: '',
  };
}

export function saveLocalState(state) {
  try {
    localStorage.setItem(STORAGE_STATE_KEY, JSON.stringify(state));
  } catch (_) {}
}

export function loadPendingQueue() {
  try {
    const raw = localStorage.getItem(STORAGE_QUEUE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (_) {
    return [];
  }
}

export function savePendingQueue(queue) {
  try {
    localStorage.setItem(STORAGE_QUEUE_KEY, JSON.stringify(queue));
  } catch (_) {}
}

export async function callGasApi(gasUrl, payload) {
  if (!gasUrl) {
    throw new Error('URL Google Apps Script belum ditetapkan.');
  }
  const res = await fetch(gasUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'text/plain;charset=utf-8',
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(`Ralat pelayan (${res.status}). Pastikan Web App Apps Script ditetapkan sebagai "Anyone".`);
  }
  const data = await res.json();
  if (!data.ok) {
    throw new Error(data.error || 'Permintaan Google Apps Script gagal.');
  }
  return data;
}

export function getStudentKey(student, idx) {
  const ic = String(student?.ic || '').trim();
  if (ic) return ic;
  return `BIL_${student?.bil || idx + 1}`;
}

export function buildTeacherShareUrl(gasUrl, classId = '') {
  if (typeof window === 'undefined') return '';
  const url = new URL(window.location.href);
  url.search = '';
  if (gasUrl) url.searchParams.set('api', gasUrl);
  if (classId) url.searchParams.set('kelas', classId);
  return url.toString();
}
