import React, { useMemo, useState } from 'react';
import { BarChart3, Download, ExternalLink, Printer } from 'lucide-react';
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

export default function AnalyticsView({ classes, syllabus, schoolInfo, selectedClassId, onSelectClassId }) {
  const [component, setComponent] = useState('PJ');
  const activeClass = classes.find((c) => c.id === selectedClassId) || classes[0] || null;

  const stats = useMemo(() => {
    if (!activeClass) return null;
    const topics = syllabus[activeClass.form]?.[component] || [];
    const students = activeClass.students || [];
    const compRecs = activeClass.records?.[component] || {};

    const tpCounts = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
    let totalEntries = 0;
    let totalMastered = 0; // TP 3 - 6

    const studentRows = students.map((st, idx) => {
      const skey = getStudentKey(st, idx);
      const stRec = compRecs[skey] || {};
      const values = [];
      topics.forEach((tp) => {
        const v = stRec[tp.id]?.tp;
        if (v >= 1 && v <= 6) {
          values.push(Number(v));
          tpCounts[v] += 1;
          totalEntries += 1;
          if (v >= 3) totalMastered += 1;
        }
      });
      const avg = values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : null;
      return {
        ...st,
        filledTopics: values.length,
        totalTopics: topics.length,
        overallTp: avg,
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

  return (
    <div>
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">
              <BarChart3 size={18} /> Analisis & Rumusan PBD Kelas
            </h2>
            <p className="card-desc">
              Semakan taburan Tahap Penguasaan (TP 1–6) dan TP Keseluruhan murid.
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
            <div className="stat-label">Bilangan Topik ({component})</div>
            <div className="stat-val">{stats.topics.length}</div>
          </div>
          <div className="stat-box">
            <div className="stat-label">Kadar Pengisian</div>
            <div className="stat-val">{stats.completionPct}%</div>
          </div>
          <div className="stat-box">
            <div className="stat-label">Penguasaan (TP 3–6)</div>
            <div className="stat-val" style={{ color: 'var(--success)' }}>
              {stats.masteryPct}%
            </div>
          </div>
        </div>

        {/* Carta Taburan TP Keseluruhan */}
        <h3 style={{ fontSize: '0.9rem', margin: '14px 0 10px' }}>Taburan TP Keseluruhan Murid</h3>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {[1, 2, 3, 4, 5, 6].map((n) => {
            const count = stats.overallDistribution[n];
            const pct = activeClass.students.length ? Math.round((count / activeClass.students.length) * 100) : 0;
            return (
              <div key={n} style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: '0.82rem' }}>
                <span style={{ width: 46, fontWeight: 700 }}>TP {n}</span>
                <div className="tp-bar-track">
                  <div
                    className="tp-bar-fill"
                    style={{ width: `${pct}%`, background: TP_BAR_COLORS[n] }}
                  />
                </div>
                <span style={{ width: 78, textAlign: 'right', color: 'var(--text-secondary)' }}>
                  {count} ({pct}%)
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Jadual TP Keseluruhan Murid */}
      <div className="card">
        <h3 className="card-title" style={{ marginBottom: 10 }}>
          Senarai TP Keseluruhan — {activeClass.className} ({component})
        </h3>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Bil</th>
                <th>Nama Murid</th>
                <th>No. KP</th>
                <th>Jantina</th>
                <th>Topik Diisi</th>
                <th>Cadangan TP Keseluruhan</th>
              </tr>
            </thead>
            <tbody>
              {stats.studentRows.map((r, i) => (
                <tr key={r.ic || i}>
                  <td>{r.bil || i + 1}</td>
                  <td style={{ fontWeight: 600 }}>{r.name}</td>
                  <td className="mono">{r.ic || '-'}</td>
                  <td>{r.gender || '-'}</td>
                  <td>
                    {r.filledTopics} / {r.totalTopics}
                  </td>
                  <td>
                    {r.overallTp ? (
                      <span className="badge badge-success">TP {r.overallTp}</span>
                    ) : (
                      <span className="badge badge-neutral">Belum diisi</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
