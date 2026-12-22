import React, { useMemo, useState } from 'react';
import { BarChart3, Download, ExternalLink, Printer } from 'lucide-react';
import { TP_DESCRIPTIONS } from '../data/defaultSyllabus';
import { getStudentKey } from '../services/api';
import { exportClassWorkbookXlsx } from '../utils/excelHelper';

const TP_BAR_COLORS = {
  1: '#ef4444',
  2: '#f97316',
  3: '#f59e0b',
  4: '#3b82f6',
  5: '#10b981',
  6: '#047857',
};

function MasteryGauge({ percent, label }) {
  const r = 34;
  const circ = 2 * Math.PI * r;
  const offset = circ - (Math.max(0, Math.min(100, percent)) / 100) * circ;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
      <svg width="84" height="84" viewBox="0 0 84 84" aria-hidden="true">
        <defs>
          <linearGradient id="gaugeGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#0ea5e9" />
            <stop offset="50%" stopColor="#10b981" />
            <stop offset="100%" stopColor="#059669" />
          </linearGradient>
        </defs>
        <circle cx="42" cy="42" r={r} fill="none" stroke="#e5ecea" strokeWidth="8" />
        <circle
          cx="42"
          cy="42"
          r={r}
          fill="none"
          stroke="url(#gaugeGrad)"
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={circ}
          strokeDashoffset={offset}
          transform="rotate(-90 42 42)"
        />
        <text
          x="42"
          y="46"
          textAnchor="middle"
          fontSize="16"
          fontWeight="800"
          fill="#0f242b"
        >
          {percent}%
        </text>
      </svg>
      <div>
        <div style={{ fontSize: '0.82rem', fontWeight: 800 }}>{label}</div>
        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Tahap Minimum TP 3–6</div>
      </div>
    </div>
  );
}

export default function AnalyticsView({ classes, syllabus, schoolInfo, selectedClassId, onSelectClassId }) {
  const [component, setComponent] = useState('PJ');
  const [tpFilter, setTpFilter] = useState('ALL');
  const activeClass = classes.find((c) => c.id === selectedClassId) || classes[0] || null;

  const stats = useMemo(() => {
    if (!activeClass) return null;
    const topics = syllabus[activeClass.form]?.[component] || [];
    const students = activeClass.students || [];
    const compRecs = activeClass.records?.[component] || {};

    const tpCounts = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
    let totalEntries = 0;
    let totalMastered = 0;

    const topicSummaries = topics.map((tp) => {
      let count = 0;
      let sum = 0;
      students.forEach((st, idx) => {
        const skey = getStudentKey(st, idx);
        const v = compRecs[skey]?.[tp.id]?.tp;
        if (v >= 1 && v <= 6) {
          count += 1;
          sum += Number(v);
        }
      });
      return {
        ...tp,
        assessedCount: count,
        pct: students.length ? Math.round((count / students.length) * 100) : 0,
        avgTp: count ? (sum / count).toFixed(1) : '-',
      };
    });

    const studentRows = students.map((st, idx) => {
      const skey = getStudentKey(st, idx);
      const stRec = compRecs[skey] || {};
      const values = [];
      let latestDate = '';
      const notesList = [];
      topics.forEach((tp) => {
        const entry = stRec[tp.id];
        const v = entry?.tp;
        if (v >= 1 && v <= 6) {
          values.push(Number(v));
          tpCounts[v] += 1;
          totalEntries += 1;
          if (v >= 3) totalMastered += 1;
        }
        if (entry?.assessedDate && entry.assessedDate > latestDate) {
          latestDate = entry.assessedDate;
        }
        if (entry?.note && String(entry.note).trim()) {
          notesList.push(`${tp.name}: ${String(entry.note).trim()}`);
        }
      });
      const avg = values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : null;
      return {
        ...st,
        filledTopics: values.length,
        totalTopics: topics.length,
        overallTp: avg,
        latestDate,
        notesSummary: notesList.join(' | '),
      };
    });

    const overallDistribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
    studentRows.forEach((r) => {
      if (r.overallTp) overallDistribution[r.overallTp] += 1;
    });

    const maxPossible = students.length * topics.length;
    const completionPct = maxPossible ? Math.round((totalEntries / maxPossible) * 100) : 0;
    const masteryPct = totalEntries ? Math.round((totalMastered / totalEntries) * 100) : 0;

    return {
      topics,
      topicSummaries,
      studentRows,
      tpCounts,
      overallDistribution,
      totalEntries,
      maxPossible,
      completionPct,
      masteryPct,
    };
  }, [activeClass, syllabus, component]);

  if (!activeClass || !stats) {
    return (
      <div className="card">
        <p className="card-desc">Tiada data kelas untuk dianalisis.</p>
      </div>
    );
  }

  const visibleStudents = stats.studentRows.filter((r) => {
    if (tpFilter === 'ALL') return true;
    if (tpFilter === 'REMEDIAL') return r.overallTp && r.overallTp <= 2;
    if (tpFilter === 'MASTERED') return r.overallTp && r.overallTp >= 3;
    if (tpFilter === 'EMPTY') return !r.overallTp;
    return true;
  });

  return (
    <div>
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">
              <BarChart3 size={18} /> Analisis & Rumusan PBD Kelas
            </h2>
            <p className="card-desc">
              {activeClass.className} ({syllabus[activeClass.form]?.label}) — {activeClass.teacherName || 'Guru PJK'}
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <select
              className="select"
              style={{ width: 'auto', minHeight: 36 }}
              value={activeClass.id}
              onChange={(e) => onSelectClassId(e.target.value)}
            >
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.className} ({syllabus[c.form]?.label})
                </option>
              ))}
            </select>
            <select
              className="select"
              style={{ width: 'auto', minHeight: 36 }}
              value={component}
              onChange={(e) => setComponent(e.target.value)}
            >
              <option value="PJ">Pendidikan Jasmani (PJ)</option>
              <option value="PK">Pendidikan Kesihatan (PK)</option>
            </select>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => exportClassWorkbookXlsx(activeClass, syllabus, schoolInfo)}
            >
              <Download size={14} /> Excel (.xlsx)
            </button>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => window.print()}>
              <Printer size={14} /> Cetak
            </button>
            {activeClass.sheetUrl && (
              <a href={activeClass.sheetUrl} target="_blank" rel="noreferrer" className="btn btn-primary btn-sm">
                <ExternalLink size={14} /> Buka Sheet
              </a>
            )}
          </div>
        </div>

        <div className="stat-grid">
          <div className="stat-box">
            <div className="stat-label">Bilangan Murid</div>
            <div className="stat-val">{activeClass.students.length}</div>
          </div>
          <div className="stat-box">
            <div className="stat-label">Topik ({component})</div>
            <div className="stat-val">{stats.topics.length}</div>
          </div>
          <div className="stat-box">
            <div className="stat-label">Kadar Pengisian</div>
            <div className="stat-val">{stats.completionPct}%</div>
          </div>
          <div className="stat-box stat-gauge" style={{ display: 'flex', alignItems: 'center' }}>
            <MasteryGauge percent={stats.masteryPct} label="Penguasaan Kelas" />
          </div>
        </div>

        <div className="grid-2">
          <div>
            <h3 style={{ fontSize: '0.9rem', margin: '10px 0' }}>Taburan TP Keseluruhan Murid</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {[1, 2, 3, 4, 5, 6].map((n) => {
                const count = stats.overallDistribution[n];
                const pct = activeClass.students.length ? Math.round((count / activeClass.students.length) * 100) : 0;
                return (
                  <div key={n} style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: '0.8rem' }}>
                    <span style={{ width: 42, fontWeight: 800 }}>TP {n}</span>
                    <div className="tp-bar-track">
                      <div className="tp-bar-fill" style={{ width: `${pct}%`, background: TP_BAR_COLORS[n] }} />
                    </div>
                    <span style={{ width: 70, textAlign: 'right', color: 'var(--text-secondary)' }}>
                      {count} ({pct}%)
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div>
            <h3 style={{ fontSize: '0.9rem', margin: '10px 0' }}>Ringkasan Topik ({component})</h3>
            <div style={{ maxHeight: 200, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
              {stats.topicSummaries.map((tp) => (
                <div
                  key={tp.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    padding: '6px 10px',
                    borderRadius: 8,
                    background: 'var(--bg-elevated)',
                    border: '1px solid var(--border-color)',
                    fontSize: '0.78rem',
                  }}
                >
                  <span style={{ fontWeight: 700 }}>{tp.name}</span>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <span style={{ color: 'var(--text-muted)' }}>
                      {tp.assessedCount}/{activeClass.students.length}
                    </span>
                    <span className="badge badge-neutral">Purata: {tp.avgTp}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Jadual TP Keseluruhan Murid */}
      <div className="card">
        <div className="card-header">
          <h3 className="card-title">
            Senarai TP Keseluruhan — {activeClass.className} ({component})
          </h3>
          <div className="filter-pills">
            <button type="button" className={`filter-pill ${tpFilter === 'ALL' ? 'active' : ''}`} onClick={() => setTpFilter('ALL')}>
              Semua
            </button>
            <button type="button" className={`filter-pill ${tpFilter === 'MASTERED' ? 'active' : ''}`} onClick={() => setTpFilter('MASTERED')}>
              Menguasai (TP 3–6)
            </button>
            <button type="button" className={`filter-pill ${tpFilter === 'REMEDIAL' ? 'active' : ''}`} onClick={() => setTpFilter('REMEDIAL')}>
              Intervensi (TP 1–2)
            </button>
            <button type="button" className={`filter-pill ${tpFilter === 'EMPTY' ? 'active' : ''}`} onClick={() => setTpFilter('EMPTY')}>
              Belum Diisi
            </button>
          </div>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Bil</th>
                <th>Nama Murid</th>
                <th>No. KP</th>
                <th>Jantina</th>
                <th>Topik Diisi</th>
                <th>Tarikh Terkini</th>
                <th>Cadangan TP Keseluruhan</th>
                <th>Catatan</th>
              </tr>
            </thead>
            <tbody>
              {visibleStudents.map((r, i) => (
                <tr key={r.ic || i}>
                  <td>{r.bil || i + 1}</td>
                  <td style={{ fontWeight: 700 }}>{r.name}</td>
                  <td className="mono">{r.ic || '-'}</td>
                  <td>{r.gender || '-'}</td>
                  <td>
                    {r.filledTopics} / {r.totalTopics}
                  </td>
                  <td className="mono">{r.latestDate || '-'}</td>
                  <td>
                    {r.overallTp ? (
                      <span className={`badge badge-tp-${r.overallTp}`}>
                        {r.overallTp === 6 ? '★ ' : ''}TP {r.overallTp} • {TP_DESCRIPTIONS[r.overallTp]}
                      </span>
                    ) : (
                      <span className="badge badge-neutral">Belum diisi</span>
                    )}
                  </td>
                  <td style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', maxWidth: 220 }}>
                    {r.notesSummary || '-'}
                  </td>
                </tr>
              ))}
              {visibleStudents.length === 0 && (
                <tr>
                  <td colSpan={8} style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 20 }}>
                    Tiada rekod murid untuk penapis ini.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
