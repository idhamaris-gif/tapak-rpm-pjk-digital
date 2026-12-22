import * as XLSX from 'xlsx';
import { getStudentKey } from '../services/api';

/**
 * Baca fail Excel/CSV (cth. eksport idMe / APDM) dan kesan baris tajuk secara pintar.
 */
export async function parseSpreadsheetFile(file) {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array', raw: false });
  const sheetNames = wb.SheetNames || [];
  const sheets = {};
  sheetNames.forEach((name) => {
    const ws = wb.Sheets[name];
    const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
    sheets[name] = rows;
  });
  return { sheetNames, sheets };
}

/**
 * Kesan indeks baris pengepala (header) dan cadangkan pemetaan lajur untuk idMe / APDM / Guru Data.
 */
export function detectHeaderAndMapping(rows) {
  if (!Array.isArray(rows) || rows.length === 0) {
    return { headerRowIndex: 0, headers: [], mapping: { name: -1, ic: -1, gender: -1, className: -1, form: -1 } };
  }

  let bestRowIdx = 0;
  let bestScore = -1;
  const maxScan = Math.min(rows.length, 20);

  for (let r = 0; r < maxScan; r++) {
    const row = rows[r] || [];
    let score = 0;
    row.forEach((cell) => {
      const txt = String(cell || '').trim().toUpperCase();
      if (!txt) return;
      if (txt.includes('NAMA') && !txt.includes('SEKOLAH') && !txt.includes('GURU')) score += 3;
      if (txt.includes('KP') || txt.includes('PENGENALAN') || txt.includes('MYKID') || txt === 'IC') score += 3;
      if (txt.includes('JANTINA') || txt === 'L/P' || txt === 'GENDER') score += 2;
      if (txt.includes('KELAS') || txt.includes('TINGKATAN') || txt.includes('TAHUN')) score += 2;
      if (txt === 'BIL' || txt === 'NO') score += 1;
    });
    if (score > bestScore) {
      bestScore = score;
      bestRowIdx = r;
    }
  }

  const headerRow = (rows[bestRowIdx] || []).map((c, idx) => String(c || `Lajur ${idx + 1}`).trim());
  const mapping = { name: -1, ic: -1, gender: -1, className: -1, form: -1 };

  headerRow.forEach((h, idx) => {
    const u = h.toUpperCase();
    if (mapping.name === -1 && (u === 'NAMA' || u.includes('NAMA MURID') || u.includes('NAMA PELAJAR') || (u.includes('NAMA') && !u.includes('KELAS') && !u.includes('SEKOLAH')))) {
      mapping.name = idx;
    }
    if (mapping.ic === -1 && (u.includes('PENGENALAN') || u.includes('NO. KP') || u.includes('NO KP') || u.includes('MYKID') || u === 'KP' || u === 'IC')) {
      mapping.ic = idx;
    }
    if (mapping.gender === -1 && (u.includes('JANTINA') || u === 'L/P' || u === 'SEX' || u === 'GENDER')) {
      mapping.gender = idx;
    }
    if (mapping.className === -1 && (u === 'KELAS' || u.includes('NAMA KELAS') || u === 'CLASS')) {
      mapping.className = idx;
    }
    if (mapping.form === -1 && (u.includes('TINGKATAN') || u === 'TING' || u === 'FORM' || u === 'TAHUN' || u.includes('DARJAH'))) {
      mapping.form = idx;
    }
  });

  return { headerRowIndex: bestRowIdx, headers: headerRow, mapping };
}

export function normalizeGender(val) {
  const s = String(val || '').trim().toUpperCase();
  if (!s) return '';
  if (s === 'L' || s.startsWith('LELAKI') || s === 'M' || s === 'MALE') return 'L';
  if (s === 'P' || s.startsWith('PEREMPUAN') || s === 'F' || s === 'FEMALE') return 'P';
  return s.slice(0, 1);
}

export function normalizeIc(val) {
  const raw = String(val || '').replace(/[^0-9A-Za-z]/g, '').trim();
  if (/^\d{11}$/.test(raw)) return '0' + raw;
  return raw;
}

export function normalizeFormCode(formRaw, classNameRaw) {
  const src = `${String(formRaw || '')} ${String(classNameRaw || '')}`.toUpperCase();
  const m = src.match(/\b(T|TINGKATAN|TING)?\s*([1-5])\b/);
  if (m) return `T${m[2]}`;
  const startDigit = String(classNameRaw || '').trim().match(/^([1-5])\s*[A-Za-z]/);
  if (startDigit) return `T${startDigit[1]}`;
  return '';
}

/**
 * Ekstrak senarai murid mengikut kelas daripada baris jadual dan pemetaan lajur.
 */
export function extractStudentsFromRows(rows, headerRowIndex, mapping, fallbackForm = 'T1', fallbackClass = '') {
  const grouped = {};
  for (let r = headerRowIndex + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    const name = mapping.name >= 0 ? String(row[mapping.name] || '').trim() : '';
    if (!name || name.toUpperCase() === 'NAMA' || name.toUpperCase().startsWith('JUMLAH')) continue;

    const ic = mapping.ic >= 0 ? normalizeIc(row[mapping.ic]) : '';
    const gender = mapping.gender >= 0 ? normalizeGender(row[mapping.gender]) : '';
    const rawClass = mapping.className >= 0 ? String(row[mapping.className] || '').trim() : '';
    const rawForm = mapping.form >= 0 ? String(row[mapping.form] || '').trim() : '';

    const className = (rawClass || fallbackClass || 'KELAS BAHARU').toUpperCase();
    const form = normalizeFormCode(rawForm, className) || fallbackForm || 'T1';
    const key = `${form}::${className}`;

    if (!grouped[key]) {
      grouped[key] = { form, className, students: [] };
    }
    grouped[key].students.push({
      bil: grouped[key].students.length + 1,
      name: name.toUpperCase(),
      ic,
      gender,
    });
  }
  return Object.values(grouped);
}

/**
 * Muat turun fail Excel (.xlsx) Borang Transit PBD rasmi (PJ & PK) sebagai sandaran/cetakan.
 */
export function exportClassWorkbookXlsx(cls, syllabus, schoolInfo) {
  const wb = XLSX.utils.book_new();
  const formSpec = syllabus[cls.form] || { PJ: [], PK: [] };
  const formNum = String(cls.form || '').replace('T', '');

  ['PJ', 'PK'].forEach((comp) => {
    const topics = formSpec[comp] || [];
    const aoa = [];
    aoa.push([`BORANG TRANSIT PBD PJK TINGKATAN ${formNum} ${schoolInfo.year || '2026'}`]);
    aoa.push([]);
    aoa.push([schoolInfo.schoolName || '']);
    aoa.push([schoolInfo.addressLine1 || '']);
    aoa.push([schoolInfo.addressLine2 || '']);
    aoa.push([]);
    aoa.push(['GURU:', cls.teacherName || '-', '', `KELAS: ${cls.className}`, `MATA PELAJARAN: ${schoolInfo.subjectName || 'Pendidikan Jasmani Dan Kesihatan'}`]);
    aoa.push([]);

    const rowComp = ['BIL', 'NAMA', 'NO KAD PENGENALAN', 'JANTINA', comp === 'PJ' ? 'KOMPONEN PENDIDIKAN JASMANI' : 'KOMPONEN PENDIDIKAN KESIHATAN'];
    const rowCat = ['', '', '', ''];
    const rowGrp = ['', '', '', ''];
    const rowTopic = ['', '', '', ''];
    const rowSub = ['', '', '', ''];

    topics.forEach((t) => {
      rowCat.push(t.category || '', '', '');
      rowGrp.push(t.group || '', '', '');
      rowTopic.push(t.name, '', '');
      rowSub.push('TP', 'KAEDAH', 'TARIKH');
    });
    rowComp.push(...Array(Math.max(0, topics.length * 3 - 1)).fill(''), 'TP KESELURUHAN', 'CATATAN');
    rowCat.push('', '');
    rowGrp.push('', '');
    rowTopic.push('', '');
    rowSub.push('', '');

    aoa.push(rowComp, rowCat, rowGrp, rowTopic, rowSub);

    const students = cls.students || [];
    const compRecs = (cls.records && cls.records[comp]) || {};
    students.forEach((st, idx) => {
      const skey = getStudentKey(st, idx);
      const stRec = compRecs[skey] || {};
      const row = [idx + 1, st.name, st.ic || '', st.gender || ''];
      const tpNums = [];
      const notesList = [];
      topics.forEach((t) => {
        const rec = stRec[t.id];
        if (rec) {
          if (rec.tp) tpNums.push(Number(rec.tp));
          if (rec.note && String(rec.note).trim()) {
            notesList.push(`${t.name}: ${String(rec.note).trim()}`);
          }
          row.push(
            rec.tp ? Number(rec.tp) : '',
            Array.isArray(rec.methods) ? rec.methods.join(',') : (rec.methods || ''),
            rec.assessedDate || ''
          );
        } else {
          row.push('', '', '');
        }
      });
      const avgTp = tpNums.length ? Math.round(tpNums.reduce((a, b) => a + b, 0) / tpNums.length) : '';
      row.push(avgTp, notesList.join(' | '));
      aoa.push(row);
    });

    aoa.push([]);
    aoa.push(['', 'KAEDAH PENTAKSIRAN: L = LISAN | B = BERTULIS | P = PEMERHATIAN']);

    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = [
      { wch: 5 },
      { wch: 32 },
      { wch: 16 },
      { wch: 9 },
      ...topics.flatMap(() => [{ wch: 6 }, { wch: 9 }, { wch: 12 }]),
      { wch: 14 },
      { wch: 28 },
    ];
    XLSX.utils.book_append_sheet(wb, ws, comp);
  });

  const safeName = `RPM_PJK_${cls.className.replace(/[^A-Za-z0-9_-]/g, '_')}_${schoolInfo.year || '2026'}.xlsx`;
  XLSX.writeFile(wb, safeName);
}
