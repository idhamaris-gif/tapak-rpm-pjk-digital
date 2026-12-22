import React, { useMemo, useState, useEffect } from 'react';
import {
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileSpreadsheet,
  Lock,
  Save,
  Search,
  Sparkles,
  Users,
} from 'lucide-react';
import { ASSESSMENT_METHODS, TP_DESCRIPTIONS } from '../data/defaultSyllabus';
import { getStudentKey } from '../services/api';
import { exportClassWorkbookXlsx } from '../utils/excelHelper';

function getInitials(name = '') {
  const words = String(name).trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'M';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

function getTodayIso() {
  try {
    return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kuala_Lumpur' });
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export default function TeacherAssessView({
  classes,
  syllabus,
  schoolInfo,
  selectedClassId,
  onSelectClassId,
  unlockedPins,
  onUnlockClass,
  onSaveRecords,
  onNotify,
  isConnected,
  isOnline,
  isSaving,
}) {
  const [formFilter, setFormFilter] = useState('ALL');
  const [component, setComponent] = useState('PJ');
  const [selectedTopicId, setSelectedTopicId] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'pending' | 'done'
  const [bulkTp, setBulkTp] = useState(4);
  const [bulkMethods, setBulkMethods] = useState(['P']);
  const [bulkDate, setBulkDate] = useState(() => getTodayIso());
  const [bulkNote, setBulkNote] = useState('');
  const [draftChanges, setDraftChanges] = useState({});
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState('');

  const filteredClasses = useMemo(() => {
    if (formFilter === 'ALL') return classes;
    return classes.filter((c) => c.form === formFilter);
  }, [classes, formFilter]);

  const activeClass = useMemo(() => {
    return classes.find((c) => c.id === selectedClassId) || filteredClasses[0] || null;
  }, [classes, filteredClasses, selectedClassId]);

  const formSpec = activeClass ? syllabus[activeClass.form] : null;
  const topics = useMemo(() => {
    if (!formSpec) return [];
    return formSpec[component] || [];
  }, [formSpec, component]);

  useEffect(() => {
    if (topics.length > 0 && !topics.some((t) => t.id === selectedTopicId)) {
      setSelectedTopicId(topics[0].id);
    } else if (topics.length === 0) {
      setSelectedTopicId('');
    }
  }, [topics, selectedTopicId]);

  useEffect(() => {
    setDraftChanges({});
    setPinInput('');
    setPinError('');
  }, [activeClass?.id, component]);

  const activeTopicIdx = Math.max(
    0,
    topics.findIndex((t) => t.id === selectedTopicId)
  );
  const activeTopic = topics[activeTopicIdx] || topics[0] || null;

  const needsPin = useMemo(() => {
    if (!activeClass) return false;
    const hasPin = Boolean(activeClass.hasPin || (activeClass.teacherPin && activeClass.teacherPin.trim()));
    if (!hasPin) return false;
    return !unlockedPins[activeClass.id];
  }, [activeClass, unlockedPins]);

  const students = activeClass?.students || [];

  const getRecordForStudent = (student, idx, topicId) => {
    const skey = getStudentKey(student, idx);
    const draftKey = `${skey}::${topicId}`;
    if (draftChanges[draftKey]) return draftChanges[draftKey];
    const saved = activeClass?.records?.[component]?.[skey]?.[topicId];
    return saved || { tp: null, methods: [], assessedDate: '', note: '' };
  };

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return students.filter((st, idx) => {
      if (q && !st.name.toLowerCase().includes(q) && !String(st.ic || '').toLowerCase().includes(q)) {
        return false;
      }
      if (activeTopic && statusFilter !== 'all') {
        const rec = getRecordForStudent(st, idx, activeTopic.id);
        const assessed = Boolean(rec && rec.tp);
        if (statusFilter === 'pending' && assessed) return false;
        if (statusFilter === 'done' && !assessed) return false;
      }
      return true;
    });
  }, [students, searchQuery, statusFilter, activeTopic, draftChanges, activeClass, component]);

  const updateStudentRecord = (student, idx, topicId, nextFields) => {
    const skey = getStudentKey(student, idx);
    const draftKey = `${skey}::${topicId}`;
    const cur = getRecordForStudent(student, idx, topicId);
    setDraftChanges((prev) => ({
      ...prev,
      [draftKey]: {
        studentKey: skey,
        bil: student.bil || idx + 1,
        name: student.name,
        ic: student.ic,
        topicId,
        tp: nextFields.tp !== undefined ? nextFields.tp : cur.tp,
        methods: nextFields.methods !== undefined ? nextFields.methods : (cur.methods || []),
        assessedDate: nextFields.assessedDate !== undefined ? nextFields.assessedDate : (cur.assessedDate || ''),
        note: nextFields.note !== undefined ? nextFields.note : (cur.note || ''),
      },
    }));
  };

  const handleTpTap = (student, idx, tpNum) => {
    if (!activeTopic) return;
    const cur = getRecordForStudent(student, idx, activeTopic.id);
    const nextTp = cur.tp === tpNum ? null : tpNum;
    const nextMethods = nextTp && (!cur.methods || cur.methods.length === 0) ? ['P'] : (cur.methods || []);
    const nextDate = nextTp ? (cur.assessedDate || bulkDate || getTodayIso()) : '';
    updateStudentRecord(student, idx, activeTopic.id, {
      tp: nextTp,
      methods: nextMethods,
      assessedDate: nextDate,
    });
  };

  const handleMethodToggle = (student, idx, methodCode) => {
    if (!activeTopic) return;
    const cur = getRecordForStudent(student, idx, activeTopic.id);
    const existing = Array.isArray(cur.methods) ? cur.methods : [];
    const nextMethods = existing.includes(methodCode)
      ? existing.filter((m) => m !== methodCode)
      : [...existing, methodCode];
    updateStudentRecord(student, idx, activeTopic.id, {
      methods: nextMethods,
      assessedDate: cur.assessedDate || (cur.tp ? bulkDate : ''),
    });
  };

  const handleDateChange = (student, idx, val) => {
    if (!activeTopic) return;
    updateStudentRecord(student, idx, activeTopic.id, { assessedDate: val });
  };

  const handleNoteChange = (student, idx, val) => {
    if (!activeTopic) return;
    const cur = getRecordForStudent(student, idx, activeTopic.id);
    updateStudentRecord(student, idx, activeTopic.id, {
      note: val,
      assessedDate: cur.assessedDate || (val.trim() ? bulkDate : ''),
    });
  };

  const handleBulkApply = (onlyEmpty = true) => {
    if (!activeTopic) return;
    const nextDrafts = { ...draftChanges };
    let changed = 0;
    students.forEach((st, idx) => {
      const cur = getRecordForStudent(st, idx, activeTopic.id);
      if (onlyEmpty && cur.tp) return;
      const skey = getStudentKey(st, idx);
      nextDrafts[`${skey}::${activeTopic.id}`] = {
        studentKey: skey,
        bil: st.bil || idx + 1,
        name: st.name,
        ic: st.ic,
        topicId: activeTopic.id,
        tp: bulkTp,
        methods: [...bulkMethods],
        assessedDate: bulkDate || getTodayIso(),
        note: bulkNote.trim() ? bulkNote.trim() : (cur.note || ''),
      };
      changed += 1;
    });
    setDraftChanges(nextDrafts);
    if (onNotify) {
      onNotify(
        changed > 0
          ? `TP ${bulkTp} (${bulkDate}) diterapkan pada ${changed} murid. Tekan "Simpan Rekod" untuk muktamadkan.`
          : 'Semua murid bagi topik ini sudah mempunyai TP.',
        'info'
      );
    }
  };

  const pendingCount = Object.keys(draftChanges).length;

  const handleCommitSave = async () => {
    if (!activeClass || pendingCount === 0) return;
    const updates = Object.values(draftChanges);
    try {
      const res = await onSaveRecords(
        activeClass.id,
        component,
        updates,
        unlockedPins[activeClass.id] || '',
        activeClass.teacherName || 'Guru'
      );
      setDraftChanges({});
      if (onNotify) {
        if (res?.queuedOffline) {
          onNotify(`${updates.length} rekod disimpan luar talian & akan disegerakkan bila ada internet.`, 'info');
        } else if (res?.sheetSynced) {
          onNotify(`${updates.length} rekod berjaya disimpan ke Google Sheet kelas!`, 'success');
        } else if (isConnected) {
          onNotify(`${updates.length} rekod disimpan ke Master DB.`, 'success');
        } else {
          onNotify(`${updates.length} rekod disimpan di peranti (Mod Demo).`, 'success');
        }
      }
    } catch (err) {
      if (onNotify) onNotify(err.message || 'Gagal menyimpan rekod.', 'danger');
    }
  };

  const handleUnlockSubmit = (e) => {
    e.preventDefault();
    if (!activeClass) return;
    const clean = pinInput.trim();
    if (!clean) {
      setPinError('Sila masukkan kod PIN guru atau PIN Admin.');
      return;
    }
    if (!isConnected && activeClass.teacherPin && clean !== activeClass.teacherPin && clean !== (schoolInfo.adminPin || '1234')) {
      setPinError('Kod PIN tidak sepadan.');
      return;
    }
    onUnlockClass(activeClass.id, clean);
    setPinError('');
  };

  const topicStats = useMemo(() => {
    const map = {};
    let totalFilled = 0;
    topics.forEach((t) => {
      let filled = 0;
      students.forEach((st, idx) => {
        const rec = getRecordForStudent(st, idx, t.id);
        if (rec && rec.tp) filled += 1;
      });
      map[t.id] = filled;
      totalFilled += filled;
    });
    const maxSlots = topics.length * students.length;
    const overallPct = maxSlots ? Math.round((totalFilled / maxSlots) * 100) : 0;
    return { map, overallPct };
  }, [topics, students, draftChanges, activeClass, component]);

  if (classes.length === 0) {
    return (
      <div className="card">
        <div className="alert alert-info" style={{ marginBottom: 0 }}>
          <Users size={20} />
          <div>
            <strong>Tiada kelas didaftarkan lagi.</strong> Buka tab <strong>Admin</strong> untuk menambah kelas atau mengimport fail Excel idMe / Google Sheet Guru Data.
          </div>
        </div>
      </div>
    );
  }

  const activeTopicFilled = activeTopic ? topicStats.map[activeTopic.id] || 0 : 0;

  return (
    <div>
      {/* Hero Kad Kelas & Kemajuan */}
      <div className="hero-class-card">
        <div className="grid-2" style={{ marginBottom: 12 }}>
          <div className="field">
            <label htmlFor="teacher-form-filter">Tingkatan</label>
            <select
              id="teacher-form-filter"
              className="select"
              value={formFilter}
              onChange={(e) => {
                const nextForm = e.target.value;
                setFormFilter(nextForm);
                const list = nextForm === 'ALL' ? classes : classes.filter((c) => c.form === nextForm);
                if (list.length > 0 && (!activeClass || (nextForm !== 'ALL' && activeClass.form !== nextForm))) {
                  onSelectClassId(list[0].id);
                }
              }}
            >
              <option value="ALL">Semua Tingkatan (T1 – T5)</option>
              {Object.keys(syllabus).map((fk) => (
                <option key={fk} value={fk}>
                  {syllabus[fk].label}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor="teacher-class-select">Kelas & Guru</label>
            <select
              id="teacher-class-select"
              className="select"
              value={activeClass?.id || ''}
              onChange={(e) => onSelectClassId(e.target.value)}
            >
              {filteredClasses.map((cls) => (
                <option key={cls.id} value={cls.id}>
                  {cls.className} ({syllabus[cls.form]?.label || cls.form}) — {cls.teacherName || 'Tiada Guru'}
                </option>
              ))}
            </select>
          </div>
        </div>

        {activeClass && (
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6, gap: 8, flexWrap: 'wrap' }}>
              <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <span className={`form-badge form-badge-${activeClass.form}`}>
                  {syllabus[activeClass.form]?.label || activeClass.form}
                </span>
                <strong>{activeClass.teacherName || 'Guru PJK'}</strong> &nbsp;•&nbsp; {students.length} murid
              </div>
              <span className="badge badge-success">
                Kemajuan {component}: {topicStats.overallPct}%
              </span>
            </div>
            <div className="progress-track" style={{ marginBottom: 12 }}>
              <div className="progress-fill" style={{ width: `${topicStats.overallPct}%` }} />
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {activeClass.sheetUrl && (
                <a href={activeClass.sheetUrl} target="_blank" rel="noreferrer" className="btn btn-outline btn-sm">
                  <ExternalLink size={14} /> Buka Google Sheet Kelas
                </a>
              )}
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => exportClassWorkbookXlsx(activeClass, syllabus, schoolInfo)}
              >
                <FileSpreadsheet size={14} /> Muat Turun Excel (.xlsx)
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Kawalan PIN Guru */}
      {needsPin ? (
        <div className="card" style={{ maxWidth: 440, margin: '20px auto' }}>
          <div className="card-header">
            <h2 className="card-title">
              <Lock size={18} /> Masukkan Kod PIN Guru
            </h2>
          </div>
          <p className="card-desc" style={{ marginBottom: 14 }}>
            Kelas <strong>{activeClass.className}</strong> ({activeClass.teacherName || 'Guru'}) dilindungi kod PIN.
            {!isConnected && activeClass.teacherPin && (
              <span> (PIN demo: <strong className="mono">{activeClass.teacherPin}</strong>)</span>
            )}
          </p>
          <form onSubmit={handleUnlockSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <input
              type="password"
              inputMode="numeric"
              className="input mono"
              placeholder="Contoh: 1111"
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value)}
            />
            {pinError && <div className="alert alert-danger" style={{ marginBottom: 0 }}>{pinError}</div>}
            <button type="submit" className="btn btn-primary">
              Buka Pengisian Kelas
            </button>
          </form>
        </div>
      ) : (
        <>
          {/* Penukar Komponen PJ / PK */}
          <div className="comp-switch">
            <button
              type="button"
              id="btn-comp-pj"
              className={`comp-btn comp-pj ${component === 'PJ' ? 'active' : ''}`}
              onClick={() => setComponent('PJ')}
            >
              <BookOpen size={16} /> Pendidikan Jasmani (PJ)
            </button>
            <button
              type="button"
              id="btn-comp-pk"
              className={`comp-btn comp-pk ${component === 'PK' ? 'active' : ''}`}
              onClick={() => setComponent('PK')}
            >
              <BookOpen size={16} /> Pendidikan Kesihatan (PK)
            </button>
          </div>

          {/* Pilihan Topik Silibus + Stepper Sebelum/Seterusnya */}
          <div className="card">
            <div className="card-header" style={{ marginBottom: 10 }}>
              <div>
                <h2 className="card-title">
                  {activeTopic ? activeTopic.name : `Topik ${component}`}
                </h2>
                <p className="card-desc">
                  {activeTopic?.category}
                  {activeTopic?.group ? ` • ${activeTopic.group}` : ''} &nbsp;•&nbsp;{' '}
                  <strong>{activeTopicFilled}/{students.length}</strong> murid dinilai
                </p>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={activeTopicIdx <= 0}
                  onClick={() => topics[activeTopicIdx - 1] && setSelectedTopicId(topics[activeTopicIdx - 1].id)}
                  title="Topik Sebelumnya"
                >
                  <ChevronLeft size={16} />
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={activeTopicIdx >= topics.length - 1}
                  onClick={() => topics[activeTopicIdx + 1] && setSelectedTopicId(topics[activeTopicIdx + 1].id)}
                  title="Topik Seterusnya"
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            </div>

            <div className="topic-scroller">
              {topics.map((tp) => {
                const count = topicStats.map[tp.id] || 0;
                const isDone = students.length > 0 && count === students.length;
                const isActive = activeTopic?.id === tp.id;
                const compClass = component === 'PJ' ? 'chip-pj' : 'chip-pk';
                return (
                  <button
                    key={tp.id}
                    type="button"
                    className={`topic-chip ${compClass} ${isActive ? 'active' : ''} ${isDone ? 'done' : ''}`}
                    onClick={() => setSelectedTopicId(tp.id)}
                  >
                    <span className="topic-chip-cat">
                      {tp.category}
                    </span>
                    <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                      <span>{tp.name}</span>
                      <span style={{ opacity: 0.85, fontSize: '0.73rem', display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                        {isDone && <Check size={12} />} {count}/{students.length}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Bar Isi Pukal, Tarikh, Carian & Penapis Status */}
          {activeTopic && (
            <div className="card">
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  gap: 8,
                  marginBottom: 12,
                }}
              >
                <Sparkles size={16} color="var(--brand-primary)" />
                <strong style={{ fontSize: '0.83rem' }}>Isi Pukal:</strong>
                <input
                  id="bulk-date-input"
                  type="date"
                  className="date-input-compact"
                  value={bulkDate}
                  onChange={(e) => setBulkDate(e.target.value)}
                  title="Tarikh pengisian pentaksiran"
                />
                <select
                  className="select"
                  style={{ width: 'auto', minHeight: 36, padding: '4px 10px', fontSize: '0.82rem' }}
                  value={bulkTp}
                  onChange={(e) => setBulkTp(Number(e.target.value))}
                >
                  {[1, 2, 3, 4, 5, 6].map((n) => (
                    <option key={n} value={n}>
                      TP {n} — {TP_DESCRIPTIONS[n]}
                    </option>
                  ))}
                </select>
                <div style={{ display: 'flex', gap: 4 }}>
                  {ASSESSMENT_METHODS.map((m) => (
                    <button
                      key={m.code}
                      type="button"
                      className={`btn btn-sm ${bulkMethods.includes(m.code) ? 'btn-primary' : 'btn-secondary'}`}
                      onClick={() =>
                        setBulkMethods((prev) =>
                          prev.includes(m.code) ? prev.filter((x) => x !== m.code) : [...prev, m.code]
                        )
                      }
                    >
                      {m.code}
                    </button>
                  ))}
                </div>
                <input
                  id="bulk-note-input"
                  type="text"
                  className="note-input-compact"
                  style={{ maxWidth: 200 }}
                  placeholder="Catatan pukal (pilihan)..."
                  value={bulkNote}
                  onChange={(e) => setBulkNote(e.target.value)}
                />
                <button type="button" className="btn btn-outline btn-sm" onClick={() => handleBulkApply(true)}>
                  Isi Murid Kosong
                </button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleBulkApply(false)}>
                  Isi Semua
                </button>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                <div className="filter-pills">
                  <button
                    type="button"
                    className={`filter-pill ${statusFilter === 'all' ? 'active' : ''}`}
                    onClick={() => setStatusFilter('all')}
                  >
                    Semua ({students.length})
                  </button>
                  <button
                    type="button"
                    className={`filter-pill ${statusFilter === 'pending' ? 'active' : ''}`}
                    onClick={() => setStatusFilter('pending')}
                  >
                    Belum Dinilai ({students.length - activeTopicFilled})
                  </button>
                  <button
                    type="button"
                    className={`filter-pill ${statusFilter === 'done' ? 'active' : ''}`}
                    onClick={() => setStatusFilter('done')}
                  >
                    Sudah Dinilai ({activeTopicFilled})
                  </button>
                </div>

                <div style={{ position: 'relative', minWidth: 200, flex: '1 1 200px', maxWidth: 320 }}>
                  <Search
                    size={15}
                    style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }}
                  />
                  <input
                    type="text"
                    className="input"
                    style={{ paddingLeft: 32, minHeight: 36, fontSize: '0.84rem' }}
                    placeholder="Cari nama / No. KP..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                </div>
              </div>
            </div>
          )}

          {/* Senarai Kad Murid */}
          {students.length === 0 ? (
            <div className="card">
              <div className="alert alert-warning" style={{ marginBottom: 0 }}>
                Kelas ini belum mempunyai senarai murid. Muat naik fail Excel idMe atau tarik dari Google Sheet Guru Data di tab <strong>Admin</strong>.
              </div>
            </div>
          ) : filteredStudents.length === 0 ? (
            <div className="card" style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 24 }}>
              Tiada murid sepadan dengan penapis semasa.
            </div>
          ) : (
            <div className="student-list">
              {filteredStudents.map((st) => {
                const origIdx = students.indexOf(st);
                const rec = activeTopic
                  ? getRecordForStudent(st, origIdx, activeTopic.id)
                  : { tp: null, methods: [], assessedDate: '', note: '' };
                const tpClass = rec.tp ? `assessed-tp-${rec.tp}` : '';
                return (
                  <div key={getStudentKey(st, origIdx)} className={`student-card ${tpClass}`}>
                    <div className="student-top">
                      <div className="student-meta">
                        <div className={`student-avatar ${st.gender || ''}`}>
                          {getInitials(st.name)}
                        </div>
                        <div>
                          <div className="student-name">
                            {st.bil || origIdx + 1}. {st.name}
                          </div>
                          <div className="student-sub">
                            {st.ic && <span className="mono">{st.ic}</span>}
                            {st.gender && (
                              <span className={`gender-pill gender-${st.gender}`}>
                                {st.gender === 'L' ? 'Lelaki' : st.gender === 'P' ? 'Perempuan' : st.gender}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                      {rec.tp ? (
                        <span className={`badge badge-tp-${rec.tp}`}>
                          {rec.tp === 6 ? '★ ' : ''}TP {rec.tp} • {TP_DESCRIPTIONS[rec.tp]}
                        </span>
                      ) : (
                        <span className="badge badge-neutral">Belum dinilai</span>
                      )}
                    </div>

                    <div className="tp-controls">
                      <div className="tp-grid" role="group" aria-label={`TP untuk ${st.name}`}>
                        {[1, 2, 3, 4, 5, 6].map((n) => (
                          <button
                            key={n}
                            type="button"
                            className={`tp-btn ${rec.tp === n ? `selected-${n}` : ''}`}
                            onClick={() => handleTpTap(st, origIdx, n)}
                            title={`TP ${n}: ${TP_DESCRIPTIONS[n]}`}
                          >
                            {n}
                          </button>
                        ))}
                      </div>

                      <div className="method-group" role="group" aria-label={`Kaedah untuk ${st.name}`}>
                        {ASSESSMENT_METHODS.map((m) => {
                          const active = Array.isArray(rec.methods) && rec.methods.includes(m.code);
                          return (
                            <button
                              key={m.code}
                              type="button"
                              className={`method-btn method-${m.code} ${active ? 'active' : ''}`}
                              onClick={() => handleMethodToggle(st, origIdx, m.code)}
                              title={m.label}
                            >
                              {m.code}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="student-extra-row">
                      <input
                        type="date"
                        className="date-input-compact"
                        aria-label={`Tarikh pengisian untuk ${st.name}`}
                        value={rec.assessedDate || ''}
                        onChange={(e) => handleDateChange(st, origIdx, e.target.value)}
                        title="Tarikh pengisian"
                      />
                      <input
                        type="text"
                        className="note-input-compact"
                        aria-label={`Catatan untuk ${st.name}`}
                        placeholder="Catatan (cth: Tidak hadir / Baik / Bimbingan)..."
                        value={rec.note || ''}
                        onChange={(e) => handleNoteChange(st, origIdx, e.target.value)}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Bar Simpan Terapung */}
          {pendingCount > 0 && (
            <div className="sticky-save-bar">
              <div className="sticky-save-inner">
                <div>
                  <strong style={{ fontSize: '0.88rem' }}>{pendingCount} perubahan belum disimpan</strong>
                  <div style={{ fontSize: '0.74rem', opacity: 0.8 }}>
                    {!isOnline
                      ? 'Luar talian — akan disegerakkan automatik'
                      : isConnected
                      ? 'Simpan terus ke Google Sheet kelas'
                      : 'Simpan setempat (Mod Demo)'}
                  </div>
                </div>
                <button
                  type="button"
                  id="btn-commit-save"
                  className="btn btn-success"
                  disabled={isSaving}
                  onClick={handleCommitSave}
                >
                  <Save size={16} />
                  {isSaving ? 'Menyimpan...' : 'Simpan Rekod'}
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
