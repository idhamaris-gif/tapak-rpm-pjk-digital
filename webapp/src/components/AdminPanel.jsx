import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookMarked,
  CheckCircle2,
  ClipboardCopy,
  Database,
  ExternalLink,
  FileSpreadsheet,
  FolderPlus,
  Link2,
  Lock,
  Plus,
  RefreshCw,
  Save,
  Settings,
  Share2,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import { DEFAULT_SYLLABUS } from '../data/defaultSyllabus';
import gasBackendCode from '../../../gas-backend/Code.gs?raw';
import { buildTeacherShareUrl, callGasApi, getStudentKey } from '../services/api';
import {
  detectHeaderAndMapping,
  extractStudentsFromRows,
  parseSpreadsheetFile,
} from '../utils/excelHelper';

export default function AdminPanel({
  gasUrl,
  onSaveGasUrl,
  schoolInfo,
  syllabus,
  classes,
  masterSheetUrl,
  rootFolderUrl,
  isConnected,
  adminPinSession,
  onAdminUnlock,
  onSaveConfigAndSyllabus,
  onSaveClasses,
  onBootstrapFromGas,
  onUpdateClassSheetMeta,
}) {
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState('');
  const [subtab, setSubtab] = useState('classes');
  const [busyMsg, setBusyMsg] = useState('');
  const [feedback, setFeedback] = useState(null);

  // Class modal / editor state
  const [editingClass, setEditingClass] = useState(null);
  const [studentTextModal, setStudentTextModal] = useState(null);

  // Syllabus editor state
  const [sylForm, setSylForm] = useState('T1');
  const [sylComp, setSylComp] = useState('PJ');
  const [newTopic, setNewTopic] = useState({ category: 'KEMAHIRAN', group: '', name: '' });

  // Config & Connection state
  const [cfgDraft, setCfgDraft] = useState({ ...schoolInfo });
  const [newAdminPin, setNewAdminPin] = useState('');
  const [gasUrlDraft, setGasUrlDraft] = useState(gasUrl);
  const [showGasCode, setShowGasCode] = useState(false);

  // Import state
  const [importMode, setImportMode] = useState('excel');
  const [importSheets, setImportSheets] = useState({});
  const [importSheetNames, setImportSheetNames] = useState([]);
  const [activeImportSheet, setActiveImportSheet] = useState('');
  const [importRows, setImportRows] = useState([]);
  const [mapping, setMapping] = useState({ name: -1, ic: -1, gender: -1, className: -1, form: -1 });
  const [headerRowIdx, setHeaderRowIdx] = useState(0);
  const [fallbackForm, setFallbackForm] = useState('T1');
  const [fallbackClass, setFallbackClass] = useState('');
  const [guruDataUrl, setGuruDataUrl] = useState('');
  const [guruDataTabs, setGuruDataTabs] = useState([]);
  const [selectedGuruTab, setSelectedGuruTab] = useState('');

  const isUnlocked = Boolean(adminPinSession);

  const handleUnlock = async (e) => {
    e.preventDefault();
    const clean = pinInput.trim();
    if (!clean) {
      setPinError('Sila masukkan PIN Admin.');
      return;
    }
    if (isConnected) {
      try {
        setBusyMsg('Mengesahkan PIN Admin...');
        const res = await callGasApi(gasUrl, { action: 'bootstrap', adminPin: clean });
        if (!res.isAdmin) {
          setPinError('PIN Admin tidak sah pada pelayan Google Sheets.');
          setBusyMsg('');
          return;
        }
        onAdminUnlock(clean, res);
        setPinError('');
      } catch (err) {
        setPinError(err.message);
      } finally {
        setBusyMsg('');
      }
    } else {
      if (clean !== (schoolInfo.adminPin || '1234')) {
        setPinError('PIN Admin salah. (PIN lalai demo ialah 1234)');
        return;
      }
      onAdminUnlock(clean, null);
      setPinError('');
    }
  };

  /* -------------------- CLASS MANAGEMENT & CARA B GENERATOR -------------------- */
  const handleAddClass = () => {
    setEditingClass({
      id: `cls-${Date.now()}`,
      form: 'T1',
      className: '',
      teacherName: '',
      teacherPin: '',
      sheetId: '',
      sheetUrl: '',
      lastGeneratedAt: '',
      students: [],
      records: { PJ: {}, PK: {} },
      isNew: true,
    });
  };

  const handleSaveClassModal = async (e) => {
    e.preventDefault();
    if (!editingClass.className.trim()) return;
    const cleanClass = {
      ...editingClass,
      className: editingClass.className.trim().toUpperCase(),
      teacherName: editingClass.teacherName.trim(),
      teacherPin: editingClass.teacherPin.trim(),
      hasPin: Boolean(editingClass.teacherPin.trim()),
    };
    delete cleanClass.isNew;

    const exists = classes.some((c) => c.id === cleanClass.id);
    const nextClasses = exists
      ? classes.map((c) => (c.id === cleanClass.id ? cleanClass : c))
      : [...classes, cleanClass];

    try {
      setBusyMsg('Menyimpan maklumat kelas...');
      await onSaveClasses(nextClasses, adminPinSession);
      setEditingClass(null);
      setFeedback({ type: 'success', text: `Kelas ${cleanClass.className} berjaya disimpan.` });
    } catch (err) {
      setFeedback({ type: 'danger', text: err.message });
    } finally {
      setBusyMsg('');
    }
  };

  const handleDeleteClass = async (cls) => {
    if (!window.confirm(`Padam kelas ${cls.className} daripada senarai aplikasi?`)) return;
    const next = classes.filter((c) => c.id !== cls.id);
    try {
      setBusyMsg('Memadam kelas...');
      await onSaveClasses(next, adminPinSession);
      setFeedback({ type: 'success', text: `Kelas ${cls.className} dipadam.` });
    } catch (err) {
      setFeedback({ type: 'danger', text: err.message });
    } finally {
      setBusyMsg('');
    }
  };

  const handleSaveBulkStudents = async () => {
    if (!studentTextModal) return;
    const lines = studentTextModal.text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const parsed = lines.map((line, i) => {
      const parts = line.split(/[\t,|;]+/).map((p) => p.trim());
      return {
        bil: i + 1,
        name: (parts[0] || '').toUpperCase(),
        ic: (parts[1] || '').replace(/[^0-9A-Za-z]/g, ''),
        gender: (parts[2] || '').toUpperCase().slice(0, 1),
      };
    });
    const nextClasses = classes.map((c) =>
      c.id === studentTextModal.classId ? { ...c, students: parsed } : c
    );
    try {
      setBusyMsg('Menyimpan senarai murid...');
      await onSaveClasses(nextClasses, adminPinSession);
      setStudentTextModal(null);
      setFeedback({ type: 'success', text: `${parsed.length} murid berjaya dikemas kini.` });
    } catch (err) {
      setFeedback({ type: 'danger', text: err.message });
    } finally {
      setBusyMsg('');
    }
  };

  const handleGenerateOneSheet = async (cls) => {
    if (!isConnected) {
      setFeedback({
        type: 'warning',
        text: 'Sambungkan URL Google Apps Script di tab "Tetapan & Sambungan" dahulu untuk menjana fail Google Sheet sebenar di Google Drive.',
      });
      return;
    }
    try {
      setBusyMsg(`Menjana Google Sheet untuk ${cls.className}...`);
      await onSaveClasses(classes, adminPinSession);
      const res = await callGasApi(gasUrl, {
        action: 'generateClassSheet',
        adminPin: adminPinSession,
        classData: cls,
        syllabus,
      });
      onUpdateClassSheetMeta([res.result]);
      setFeedback({
        type: 'success',
        text: `Fail Google Sheet ${cls.className} berjaya dijana dalam folder ${syllabus[cls.form]?.label}!`,
      });
    } catch (err) {
      setFeedback({ type: 'danger', text: err.message });
    } finally {
      setBusyMsg('');
    }
  };

  const handleGenerateAllSheets = async () => {
    if (!isConnected) {
      setFeedback({
        type: 'warning',
        text: 'Sambungkan URL Google Apps Script di tab "Tetapan & Sambungan" dahulu untuk menjana semua fail Google Sheet di Google Drive.',
      });
      return;
    }
    if (classes.length === 0) return;
    try {
      setBusyMsg(`Menjana ${classes.length} fail Google Sheet secara automatik...`);
      await onSaveClasses(classes, adminPinSession);
      const res = await callGasApi(gasUrl, {
        action: 'generateAllClassSheets',
        adminPin: adminPinSession,
        classes,
        syllabus,
      });
      onUpdateClassSheetMeta(res.results || []);
      setFeedback({
        type: 'success',
        text: `${(res.results || []).length} tapak fail Google Sheet berjaya dijana mengikut folder Tingkatan!`,
      });
    } catch (err) {
      setFeedback({ type: 'danger', text: err.message });
    } finally {
      setBusyMsg('');
    }
  };

  /* -------------------- IMPORT IDME / GURU DATA -------------------- */
  const loadRowsForPreview = (rows) => {
    setImportRows(rows);
    const det = detectHeaderAndMapping(rows);
    setHeaderRowIdx(det.headerRowIndex);
    setMapping(det.mapping);
  };

  const handleExcelUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setBusyMsg('Membaca fail Excel/CSV...');
      const parsed = await parseSpreadsheetFile(file);
      setImportSheets(parsed.sheets);
      setImportSheetNames(parsed.sheetNames);
      const first = parsed.sheetNames[0] || '';
      setActiveImportSheet(first);
      loadRowsForPreview(parsed.sheets[first] || []);
      setFeedback({ type: 'info', text: `Fail "${file.name}" dimuatkan. Semak pemetaan lajur di bawah sebelum import.` });
    } catch (err) {
      setFeedback({ type: 'danger', text: `Gagal membaca fail: ${err.message}` });
    } finally {
      setBusyMsg('');
    }
  };

  const handleInspectGuruSheet = async () => {
    if (!isConnected) {
      setFeedback({ type: 'warning', text: 'Sambungkan Google Apps Script dahulu untuk membaca Google Sheet Guru Data.' });
      return;
    }
    try {
      setBusyMsg('Membaca tab Google Sheet Guru Data...');
      const res = await callGasApi(gasUrl, {
        action: 'inspectGuruDataSheet',
        adminPin: adminPinSession,
        sheetUrlOrId: guruDataUrl,
        sheetName: selectedGuruTab,
      });
      setGuruDataTabs(res.sheetNames || []);
      setSelectedGuruTab(res.activeSheet || '');
      loadRowsForPreview(res.previewRows || []);
      setFeedback({ type: 'info', text: `Berjaya membaca "${res.title}" (${res.totalRows} baris). Klik "Import Semua Baris" setelah semak lajur.` });
    } catch (err) {
      setFeedback({ type: 'danger', text: err.message });
    } finally {
      setBusyMsg('');
    }
  };

  const previewGroups = useMemo(() => {
    if (importRows.length === 0 || mapping.name < 0) return [];
    return extractStudentsFromRows(importRows, headerRowIdx, mapping, fallbackForm, fallbackClass);
  }, [importRows, headerRowIdx, mapping, fallbackForm, fallbackClass]);

  const handleCommitImport = async () => {
    try {
      let sourceRows = importRows;
      if (importMode === 'gsheet') {
        setBusyMsg('Mengambil semua baris daripada Google Sheet Guru Data...');
        const fullRes = await callGasApi(gasUrl, {
          action: 'importGuruDataSheet',
          adminPin: adminPinSession,
          sheetUrlOrId: guruDataUrl,
          sheetName: selectedGuruTab,
        });
        sourceRows = fullRes.rows || [];
      }

      const groups = extractStudentsFromRows(sourceRows, headerRowIdx, mapping, fallbackForm, fallbackClass);
      if (groups.length === 0) {
        setFeedback({ type: 'warning', text: 'Tiada murid dijumpai. Pastikan lajur "Nama" dipadankan dengan betul.' });
        return;
      }

      const updated = [...classes];
      groups.forEach((grp) => {
        const idx = updated.findIndex(
          (c) => c.className.toUpperCase() === grp.className.toUpperCase() && c.form === grp.form
        );
        if (idx >= 0) {
          updated[idx] = { ...updated[idx], students: grp.students };
        } else {
          updated.push({
            id: `cls-${grp.form.toLowerCase()}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            form: grp.form,
            className: grp.className,
            teacherName: '',
            teacherPin: '',
            sheetId: '',
            sheetUrl: '',
            lastGeneratedAt: '',
            students: grp.students,
            records: { PJ: {}, PK: {} },
          });
        }
      });

      setBusyMsg('Menyimpan senarai murid import...');
      await onSaveClasses(updated, adminPinSession);
      const totalImported = groups.reduce((acc, g) => acc + g.students.length, 0);
      setFeedback({
        type: 'success',
        text: `Berjaya mengimport ${totalImported} murid ke dalam ${groups.length} kelas!`,
      });
    } catch (err) {
      setFeedback({ type: 'danger', text: err.message });
    } finally {
      setBusyMsg('');
    }
  };

  /* -------------------- SYLLABUS EDITOR -------------------- */
  const currentSylTopics = syllabus[sylForm]?.[sylComp] || [];

  const updateTopicsForForm = (nextTopics) => {
    const nextSyl = {
      ...syllabus,
      [sylForm]: {
        ...syllabus[sylForm],
        [sylComp]: nextTopics,
      },
    };
    return nextSyl;
  };

  const persistSyllabus = async (nextSyl, msg) => {
    try {
      setBusyMsg('Menyimpan silibus...');
      await onSaveConfigAndSyllabus(cfgDraft, nextSyl, newAdminPin, adminPinSession);
      setFeedback({ type: 'success', text: msg });
    } catch (err) {
      setFeedback({ type: 'danger', text: err.message });
    } finally {
      setBusyMsg('');
    }
  };

  const handleAddTopic = async (e) => {
    e.preventDefault();
    if (!newTopic.name.trim()) return;
    const item = {
      id: `${sylForm.toLowerCase()}-${sylComp.toLowerCase()}-${Date.now()}`,
      category: newTopic.category.trim().toUpperCase() || (sylComp === 'PJ' ? 'KEMAHIRAN' : 'PEERS'),
      group: newTopic.group.trim(),
      name: newTopic.name.trim(),
    };
    const nextSyl = updateTopicsForForm([...currentSylTopics, item]);
    setNewTopic({ ...newTopic, name: '' });
    await persistSyllabus(nextSyl, `Topik "${item.name}" ditambah ke ${syllabus[sylForm].label} (${sylComp}).`);
  };

  const handleMoveTopic = async (idx, dir) => {
    const target = idx + dir;
    if (target < 0 || target >= currentSylTopics.length) return;
    const arr = [...currentSylTopics];
    const [moved] = arr.splice(idx, 1);
    arr.splice(target, 0, moved);
    await persistSyllabus(updateTopicsForForm(arr), 'Susunan topik dikemas kini.');
  };

  const handleEditTopicField = (idx, field, val) => {
    const arr = currentSylTopics.map((t, i) => (i === idx ? { ...t, [field]: val } : t));
    onSaveConfigAndSyllabus(cfgDraft, updateTopicsForForm(arr), '', adminPinSession, true);
  };

  const handleDeleteTopic = async (idx) => {
    const t = currentSylTopics[idx];
    if (!window.confirm(`Padam topik "${t.name}"?`)) return;
    const arr = currentSylTopics.filter((_, i) => i !== idx);
    await persistSyllabus(updateTopicsForForm(arr), `Topik "${t.name}" dipadam.`);
  };

  const handleResetFormSyllabus = async () => {
    if (!window.confirm(`Set semula silibus ${syllabus[sylForm].label} kepada templat asal?`)) return;
    const nextSyl = {
      ...syllabus,
      [sylForm]: structuredClone(DEFAULT_SYLLABUS[sylForm]),
    };
    await persistSyllabus(nextSyl, `Silibus ${syllabus[sylForm].label} ditetapkan semula.`);
  };

  /* -------------------- CONFIG & GAS CONNECTION -------------------- */
  const handleSaveSettingsAndTest = async (e) => {
    e.preventDefault();
    try {
      const savedUrl = onSaveGasUrl(gasUrlDraft);
      if (savedUrl) {
        setBusyMsg('Menguji sambungan Google Apps Script & menyimpan tetapan...');
        await callGasApi(savedUrl, { action: 'ping' });
        await onSaveConfigAndSyllabus(cfgDraft, syllabus, newAdminPin, adminPinSession);
        await onBootstrapFromGas(savedUrl, adminPinSession);
        setNewAdminPin('');
        setFeedback({ type: 'success', text: 'Sambungan Google Sheets aktif & semua tetapan disimpan!' });
      } else {
        await onSaveConfigAndSyllabus(cfgDraft, syllabus, newAdminPin, adminPinSession);
        setNewAdminPin('');
        setFeedback({ type: 'success', text: 'Tetapan sekolah disimpan secara setempat (Mod Demo).' });
      }
    } catch (err) {
      setFeedback({ type: 'danger', text: err.message });
    } finally {
      setBusyMsg('');
    }
  };

  const copyText = async (txt, label) => {
    try {
      await navigator.clipboard.writeText(txt);
      setFeedback({ type: 'success', text: `${label} berjaya disalin!` });
    } catch {
      setFeedback({ type: 'warning', text: 'Sila salin teks secara manual.' });
    }
  };

  /* -------------------- LOCK SCREEN -------------------- */
  if (!isUnlocked) {
    return (
      <div className="card" style={{ maxWidth: 460, margin: '24px auto' }}>
        <div className="card-header">
          <h2 className="card-title">
            <Lock size={19} /> Panel Admin Ketua Panitia
          </h2>
        </div>
        <p className="card-desc" style={{ marginBottom: 14 }}>
          Masukkan kod PIN Admin untuk mengurus silibus (T1–T5), import senarai murid idMe/Guru Data, dan menjana fail Google Sheet kelas.
          {!isConnected && (
            <span> (PIN lalai mod demo: <strong className="mono">1234</strong>)</span>
          )}
        </p>
        <form onSubmit={handleUnlock} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <input
            id="admin-pin-input"
            type="password"
            inputMode="numeric"
            className="input mono"
            placeholder="Masukkan PIN Admin"
            value={pinInput}
            onChange={(e) => setPinInput(e.target.value)}
          />
          {pinError && <div className="alert alert-danger" style={{ marginBottom: 0 }}>{pinError}</div>}
          <button type="submit" id="btn-admin-unlock" className="btn btn-primary" disabled={Boolean(busyMsg)}>
            {busyMsg || 'Buka Panel Admin'}
          </button>
        </form>
      </div>
    );
  }

  const headerCandidates = importRows[headerRowIdx] || [];

  return (
    <div>
      {busyMsg && (
        <div className="alert alert-info">
          <RefreshCw size={16} />
          <span>{busyMsg}</span>
        </div>
      )}

      {feedback && (
        <div className={`alert alert-${feedback.type}`}>
          <CheckCircle2 size={16} />
          <span>{feedback.text}</span>
        </div>
      )}

      <div className="card" style={{ padding: '12px 16px' }}>
        <div className="subtabs">
          <button
            type="button"
            className={`subtab ${subtab === 'classes' ? 'active' : ''}`}
            onClick={() => setSubtab('classes')}
          >
            <FolderPlus size={15} /> Kelas & Penjana Sheet
          </button>
          <button
            type="button"
            className={`subtab ${subtab === 'import' ? 'active' : ''}`}
            onClick={() => setSubtab('import')}
          >
            <Upload size={15} /> Import Murid (idMe / Guru Data)
          </button>
          <button
            type="button"
            className={`subtab ${subtab === 'syllabus' ? 'active' : ''}`}
            onClick={() => setSubtab('syllabus')}
          >
            <BookMarked size={15} /> Editor Silibus (T1–T5)
          </button>
          <button
            type="button"
            className={`subtab ${subtab === 'settings' ? 'active' : ''}`}
            onClick={() => setSubtab('settings')}
          >
            <Settings size={15} /> Sekolah & Sambungan Sheet
          </button>
          <button
            type="button"
            className={`subtab ${subtab === 'monitor' ? 'active' : ''}`}
            onClick={() => setSubtab('monitor')}
          >
            <Users size={15} /> Status Panitia
          </button>
        </div>

        {/* =================== SUBTAB 1: KELAS & PENJANA SHEET =================== */}
        {subtab === 'classes' && (
          <div>
            <div className="card-header">
              <div>
                <h2 className="card-title">Senarai Kelas & Penjana Tapak Automatik (Cara B)</h2>
                <p className="card-desc">
                  Setiap kelas dijana sebagai <strong>1 fail Google Sheet berasingan</strong> (dengan 2 tab: PJ & PK) di dalam folder Tingkatan masing-masing.
                </p>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" id="btn-add-class" className="btn btn-outline btn-sm" onClick={handleAddClass}>
                  <Plus size={15} /> Tambah Kelas
                </button>
                <button
                  type="button"
                  id="btn-generate-all"
                  className="btn btn-primary btn-sm"
                  disabled={Boolean(busyMsg) || classes.length === 0}
                  onClick={handleGenerateAllSheets}
                >
                  <FileSpreadsheet size={15} /> Jana Semua Tapak Sheet
                </button>
              </div>
            </div>

            {!isConnected && (
              <div className="alert alert-warning">
                <Link2 size={16} />
                <div>
                  Anda berada dalam <strong>Mod Demo</strong>. Untuk menjana fail Google Sheet sebenar di Google Drive, pasangkan URL Google Apps Script di tab{' '}
                  <button
                    type="button"
                    style={{ background: 'none', border: 'none', color: 'inherit', fontWeight: 800, textDecoration: 'underline', cursor: 'pointer', padding: 0 }}
                    onClick={() => setSubtab('settings')}
                  >
                    Sekolah & Sambungan Sheet
                  </button>.
                </div>
              </div>
            )}

            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Tingkatan</th>
                    <th>Nama Kelas</th>
                    <th>Guru Subjek</th>
                    <th>PIN Guru</th>
                    <th>Bil. Murid</th>
                    <th>Google Sheet Kelas</th>
                    <th>Tindakan</th>
                  </tr>
                </thead>
                <tbody>
                  {classes.map((cls) => (
                    <tr key={cls.id}>
                      <td><span className={`form-badge form-badge-${cls.form}`}>{cls.form}</span></td>
                      <td style={{ fontWeight: 700 }}>{cls.className}</td>
                      <td>{cls.teacherName || <span style={{ color: 'var(--text-muted)' }}>Belum ditetapkan</span>}</td>
                      <td className="mono">{cls.teacherPin || (cls.hasPin ? '••••' : '-')}</td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() =>
                            setStudentTextModal({
                              classId: cls.id,
                              className: cls.className,
                              text: (cls.students || [])
                                .map((s) => `${s.name}\t${s.ic || ''}\t${s.gender || ''}`)
                                .join('\n'),
                            })
                          }
                        >
                          {cls.students?.length || 0} murid (Edit)
                        </button>
                      </td>
                      <td>
                        {cls.sheetUrl ? (
                          <a href={cls.sheetUrl} target="_blank" rel="noreferrer" className="btn btn-outline btn-sm">
                            <ExternalLink size={13} /> Buka Sheet
                          </a>
                        ) : (
                          <span className="badge badge-neutral">Belum dijana</span>
                        )}
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() => handleGenerateOneSheet(cls)}
                          >
                            Jana Sheet
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            title="Salin pautan khas kelas untuk guru"
                            onClick={() => copyText(buildTeacherShareUrl(gasUrl, cls.id), `Pautan ${cls.className}`)}
                          >
                            <Share2 size={13} />
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => setEditingClass({ ...cls })}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            onClick={() => handleDeleteClass(cls)}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {classes.length === 0 && (
                    <tr>
                      <td colSpan={7} style={{ textAlign: 'center', padding: 24, color: 'var(--text-muted)' }}>
                        Tiada kelas lagi. Klik "Tambah Kelas" atau import terus daripada Excel idMe.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* =================== SUBTAB 2: IMPORT MURID =================== */}
        {subtab === 'import' && (
          <div>
            <div className="card-header">
              <div>
                <h2 className="card-title">Import Senarai Murid Automatik</h2>
                <p className="card-desc">
                  Tarik senarai murid terus daripada fail Excel/CSV <strong>idMe / APDM</strong> atau daripada <strong>Google Sheet Guru Data</strong> sekolah.
                </p>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className={`btn btn-sm ${importMode === 'excel' ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => setImportMode('excel')}
                >
                  <FileSpreadsheet size={14} /> Muat Naik Excel / CSV idMe
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${importMode === 'gsheet' ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => setImportMode('gsheet')}
                >
                  <Database size={14} /> Google Sheet Guru Data
                </button>
              </div>
            </div>

            {importMode === 'excel' ? (
              <div className="card" style={{ background: 'var(--bg-canvas)' }}>
                <div className="grid-2">
                  <div className="field">
                    <label htmlFor="excel-upload-input">Pilih Fail Excel (.xlsx / .xls / .csv) daripada idMe</label>
                    <input
                      id="excel-upload-input"
                      type="file"
                      accept=".xlsx,.xls,.csv"
                      className="input"
                      onChange={handleExcelUpload}
                    />
                  </div>
                  {importSheetNames.length > 0 && (
                    <div className="field">
                      <label>Pilih Tab Helaian</label>
                      <select
                        className="select"
                        value={activeImportSheet}
                        onChange={(e) => {
                          setActiveImportSheet(e.target.value);
                          loadRowsForPreview(importSheets[e.target.value] || []);
                        }}
                      >
                        {importSheetNames.map((n) => (
                          <option key={n} value={n}>{n}</option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="card" style={{ background: 'var(--bg-canvas)' }}>
                <div className="grid-2">
                  <div className="field">
                    <label>Pautan / ID Google Sheet Guru Data</label>
                    <input
                      type="text"
                      className="input"
                      placeholder="https://docs.google.com/spreadsheets/d/..."
                      value={guruDataUrl}
                      onChange={(e) => setGuruDataUrl(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label>Tab Sumber (Pilihan)</label>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <select
                        className="select"
                        value={selectedGuruTab}
                        onChange={(e) => setSelectedGuruTab(e.target.value)}
                      >
                        {guruDataTabs.length === 0 ? (
                          <option value="">-- Klik Semak Tab --</option>
                        ) : (
                          guruDataTabs.map((t) => <option key={t} value={t}>{t}</option>)
                        )}
                      </select>
                      <button type="button" className="btn btn-primary" onClick={handleInspectGuruSheet}>
                        Semak Tab
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {importRows.length > 0 && (
              <div className="card">
                <h3 className="card-title" style={{ marginBottom: 10 }}>Padanan Lajur Pintar</h3>
                <div className="grid-3" style={{ marginBottom: 12 }}>
                  <div className="field">
                    <label>Baris Tajuk (Header Row)</label>
                    <select
                      className="select"
                      value={headerRowIdx}
                      onChange={(e) => setHeaderRowIdx(Number(e.target.value))}
                    >
                      {importRows.slice(0, 15).map((r, i) => (
                        <option key={i} value={i}>
                          Baris {i + 1}: {r.filter(Boolean).slice(0, 4).join(' | ')}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label>Lajur NAMA *</label>
                    <select
                      className="select"
                      value={mapping.name}
                      onChange={(e) => setMapping({ ...mapping, name: Number(e.target.value) })}
                    >
                      <option value={-1}>-- Pilih Lajur --</option>
                      {headerCandidates.map((h, i) => (
                        <option key={i} value={i}>{h || `Lajur ${i + 1}`}</option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label>Lajur NO. KP</label>
                    <select
                      className="select"
                      value={mapping.ic}
                      onChange={(e) => setMapping({ ...mapping, ic: Number(e.target.value) })}
                    >
                      <option value={-1}>-- Tiada --</option>
                      {headerCandidates.map((h, i) => (
                        <option key={i} value={i}>{h || `Lajur ${i + 1}`}</option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label>Lajur JANTINA</label>
                    <select
                      className="select"
                      value={mapping.gender}
                      onChange={(e) => setMapping({ ...mapping, gender: Number(e.target.value) })}
                    >
                      <option value={-1}>-- Tiada --</option>
                      {headerCandidates.map((h, i) => (
                        <option key={i} value={i}>{h || `Lajur ${i + 1}`}</option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label>Lajur NAMA KELAS</label>
                    <select
                      className="select"
                      value={mapping.className}
                      onChange={(e) => setMapping({ ...mapping, className: Number(e.target.value) })}
                    >
                      <option value={-1}>-- Guna Nama Kelas Manual --</option>
                      {headerCandidates.map((h, i) => (
                        <option key={i} value={i}>{h || `Lajur ${i + 1}`}</option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label>Lajur TINGKATAN</label>
                    <select
                      className="select"
                      value={mapping.form}
                      onChange={(e) => setMapping({ ...mapping, form: Number(e.target.value) })}
                    >
                      <option value={-1}>-- Kesan Automatik / Manual --</option>
                      {headerCandidates.map((h, i) => (
                        <option key={i} value={i}>{h || `Lajur ${i + 1}`}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {mapping.className < 0 && (
                  <div className="grid-2" style={{ marginBottom: 12 }}>
                    <div className="field">
                      <label>Tingkatan Sasaran (jika tiada dalam fail)</label>
                      <select className="select" value={fallbackForm} onChange={(e) => setFallbackForm(e.target.value)}>
                        {Object.keys(syllabus).map((fk) => (
                          <option key={fk} value={fk}>{syllabus[fk].label}</option>
                        ))}
                      </select>
                    </div>
                    <div className="field">
                      <label>Nama Kelas Sasaran</label>
                      <input
                        type="text"
                        className="input"
                        placeholder="Contoh: 1 BESTARI"
                        value={fallbackClass}
                        onChange={(e) => setFallbackClass(e.target.value)}
                      />
                    </div>
                  </div>
                )}

                {previewGroups.length > 0 && (
                  <div>
                    <div className="alert alert-success">
                      <CheckCircle2 size={16} />
                      <span>
                        Pratonton mengesan <strong>{previewGroups.reduce((a, g) => a + g.students.length, 0)} murid</strong> merangkumi{' '}
                        <strong>{previewGroups.length} kelas</strong>: {previewGroups.map((g) => `${g.className} (${g.students.length})`).join(', ')}.
                      </span>
                    </div>
                    <button type="button" className="btn btn-success" onClick={handleCommitImport}>
                      <Upload size={16} /> Import & Kemas Kini Kelas Sekarang
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* =================== SUBTAB 3: EDITOR SILIBUS (T1-T5) =================== */}
        {subtab === 'syllabus' && (
          <div>
            <div className="card-header">
              <div>
                <h2 className="card-title">Editor Silibus PJK (Tingkatan 1 – 5)</h2>
                <p className="card-desc">
                  Sunting, tambah, atau susun semula topik PJ & PK bagi mana-mana tingkatan.
                </p>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <select
                  id="syllabus-form-select"
                  className="select"
                  style={{ width: 'auto', minHeight: 38 }}
                  value={sylForm}
                  onChange={(e) => setSylForm(e.target.value)}
                >
                  {Object.keys(syllabus).map((fk) => (
                    <option key={fk} value={fk}>{syllabus[fk].label}</option>
                  ))}
                </select>
                <select
                  id="syllabus-comp-select"
                  className="select"
                  style={{ width: 'auto', minHeight: 38 }}
                  value={sylComp}
                  onChange={(e) => {
                    const c = e.target.value;
                    setSylComp(c);
                    setNewTopic({
                      category: c === 'PJ' ? 'KEMAHIRAN' : 'PEERS',
                      group: '',
                      name: '',
                    });
                  }}
                >
                  <option value="PJ">Pendidikan Jasmani (PJ)</option>
                  <option value="PK">Pendidikan Kesihatan (PK)</option>
                </select>
                <button type="button" className="btn btn-secondary btn-sm" onClick={handleResetFormSyllabus}>
                  Set Semula Asal
                </button>
              </div>
            </div>

            {sylForm === 'T1' && (
              <div className="alert alert-info">
                <BookMarked size={17} />
                <span>
                  <strong>Khusus Tingkatan 1 (Buku Teks Baharu Tahun Hadapan):</strong> Cikgu boleh ubah nama topik, tambah unit baharu, atau padam topik lama di sini. Semua perubahan akan terus diguna pakai dalam borang telefon guru dan penjana Google Sheet!
                </span>
              </div>
            )}

            {/* Borang Tambah Topik Baharu */}
            <form onSubmit={handleAddTopic} className="grid-4" style={{ marginBottom: 14, alignItems: 'end' }}>
              <div className="field">
                <label>Kategori Utama</label>
                <input
                  type="text"
                  className="input"
                  placeholder={sylComp === 'PJ' ? 'KEMAHIRAN / KECERGASAN' : 'PEERS / PEMAKANAN'}
                  value={newTopic.category}
                  onChange={(e) => setNewTopic({ ...newTopic, category: e.target.value })}
                />
              </div>
              <div className="field">
                <label>Sub-Kumpulan (Pilihan)</label>
                <input
                  type="text"
                  className="input"
                  placeholder="cth: Olahraga / Rekreasi"
                  value={newTopic.group}
                  onChange={(e) => setNewTopic({ ...newTopic, group: e.target.value })}
                />
              </div>
              <div className="field">
                <label>Nama Topik Baharu *</label>
                <input
                  id="new-topic-name"
                  type="text"
                  className="input"
                  placeholder="cth: Gimnastik Artistik"
                  value={newTopic.name}
                  onChange={(e) => setNewTopic({ ...newTopic, name: e.target.value })}
                />
              </div>
              <button type="submit" id="btn-add-topic" className="btn btn-primary" style={{ minHeight: 42 }}>
                <Plus size={16} /> Tambah Topik
              </button>
            </form>

            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th style={{ width: 50 }}>Bil</th>
                    <th>Kategori</th>
                    <th>Sub-Kumpulan</th>
                    <th>Nama Topik</th>
                    <th style={{ width: 140 }}>Susunan & Padam</th>
                  </tr>
                </thead>
                <tbody>
                  {currentSylTopics.map((tp, idx) => (
                    <tr key={tp.id}>
                      <td>{idx + 1}</td>
                      <td>
                        <input
                          type="text"
                          className="input"
                          style={{ minHeight: 34, padding: '4px 8px', fontSize: '0.8rem' }}
                          value={tp.category}
                          onChange={(e) => handleEditTopicField(idx, 'category', e.target.value)}
                        />
                      </td>
                      <td>
                        <input
                          type="text"
                          className="input"
                          style={{ minHeight: 34, padding: '4px 8px', fontSize: '0.8rem' }}
                          value={tp.group || ''}
                          onChange={(e) => handleEditTopicField(idx, 'group', e.target.value)}
                        />
                      </td>
                      <td>
                        <input
                          type="text"
                          className="input"
                          style={{ minHeight: 34, padding: '4px 8px', fontSize: '0.82rem', fontWeight: 600 }}
                          value={tp.name}
                          onChange={(e) => handleEditTopicField(idx, 'name', e.target.value)}
                        />
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 4 }}>
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleMoveTopic(idx, -1)}>
                            <ArrowUp size={13} />
                          </button>
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleMoveTopic(idx, 1)}>
                            <ArrowDown size={13} />
                          </button>
                          <button type="button" className="btn btn-danger btn-sm" onClick={() => handleDeleteTopic(idx)}>
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div style={{ marginTop: 12, display: 'flex', justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-success"
                onClick={() => persistSyllabus(syllabus, `Semua suntingan silibus ${syllabus[sylForm].label} disimpan!`)}
              >
                <Save size={16} /> Simpan Perubahan Silibus
              </button>
            </div>
          </div>
        )}

        {/* =================== SUBTAB 4: TETAPAN & SAMBUNGAN GOOGLE SHEETS =================== */}
        {subtab === 'settings' && (
          <div>
            <form onSubmit={handleSaveSettingsAndTest}>
              <h2 className="card-title" style={{ marginBottom: 12 }}>Maklumat Sekolah & Sesi</h2>
              <div className="grid-2" style={{ marginBottom: 14 }}>
                <div className="field">
                  <label>Nama Sekolah</label>
                  <input
                    type="text"
                    className="input"
                    value={cfgDraft.schoolName}
                    onChange={(e) => setCfgDraft({ ...cfgDraft, schoolName: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label>Tahun Sesi</label>
                  <input
                    type="text"
                    className="input"
                    value={cfgDraft.year}
                    onChange={(e) => setCfgDraft({ ...cfgDraft, year: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label>Alamat Baris 1</label>
                  <input
                    type="text"
                    className="input"
                    value={cfgDraft.addressLine1}
                    onChange={(e) => setCfgDraft({ ...cfgDraft, addressLine1: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label>Alamat Baris 2 (Negeri)</label>
                  <input
                    type="text"
                    className="input"
                    value={cfgDraft.addressLine2}
                    onChange={(e) => setCfgDraft({ ...cfgDraft, addressLine2: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label>Nama Folder Induk Google Drive</label>
                  <input
                    type="text"
                    className="input"
                    value={cfgDraft.rootFolderName}
                    onChange={(e) => setCfgDraft({ ...cfgDraft, rootFolderName: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label>Tukar PIN Admin Baharu (Biarkan kosong jika kekal)</label>
                  <input
                    type="password"
                    inputMode="numeric"
                    className="input mono"
                    placeholder="Sekurang-kurangnya 4 aksara"
                    value={newAdminPin}
                    onChange={(e) => setNewAdminPin(e.target.value)}
                  />
                </div>
              </div>

              <hr style={{ border: 'none', borderTop: '1px solid var(--border-color)', margin: '18px 0' }} />

              <h2 className="card-title" style={{ marginBottom: 8 }}>Sambungan Backend Google Apps Script (Drive & Sheets)</h2>
              <p className="card-desc" style={{ marginBottom: 12 }}>
                Tampal URL Web App Google Apps Script (<span className="mono">/exec</span>) di bawah untuk membolehkan penyimpanan terus ke Google Sheets dan penjanaan fail Cara B secara automatik.
              </p>

              <div className="field" style={{ marginBottom: 12 }}>
                <label htmlFor="gas-url-input">Web App URL Google Apps Script</label>
                <input
                  id="gas-url-input"
                  type="url"
                  className="input mono"
                  placeholder="https://script.google.com/macros/s/.../exec"
                  value={gasUrlDraft}
                  onChange={(e) => setGasUrlDraft(e.target.value)}
                />
              </div>

              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
                <button type="submit" className="btn btn-primary" disabled={Boolean(busyMsg)}>
                  <Save size={16} /> Simpan Tetapan & Uji Sambungan
                </button>
                {gasUrlDraft && (
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => copyText(buildTeacherShareUrl(gasUrlDraft), 'Pautan Guru')}
                  >
                    <Share2 size={15} /> Salin Pautan Kongsi Guru (Auto-Sambung)
                  </button>
                )}
                {masterSheetUrl && (
                  <a href={masterSheetUrl} target="_blank" rel="noreferrer" className="btn btn-secondary">
                    <ExternalLink size={15} /> Buka Master DB Sheet
                  </a>
                )}
                {rootFolderUrl && (
                  <a href={rootFolderUrl} target="_blank" rel="noreferrer" className="btn btn-secondary">
                    <ExternalLink size={15} /> Buka Folder Drive Panitia
                  </a>
                )}
              </div>
            </form>

            {/* Panduan Pasang Code.gs */}
            <div className="card" style={{ background: 'var(--bg-canvas)', marginBottom: 0 }}>
              <div className="card-header" style={{ marginBottom: 8 }}>
                <div>
                  <h3 className="card-title" style={{ fontSize: '0.92rem' }}>
                    Panduan Pasang Google Apps Script (Sekali Sahaja — 3 Minit)
                  </h3>
                  <p className="card-desc">
                    1. Buka <a href="https://script.google.com" target="_blank" rel="noreferrer">script.google.com</a> → <strong>New Project</strong>.{' '}
                    2. Salin & tampal kod di bawah ke dalam <code>Code.gs</code>.{' '}
                    3. Klik <strong>Deploy → New deployment → Web app</strong> (Execute as: <strong>Me</strong>, Who has access: <strong>Anyone</strong>).{' '}
                    4. Tampal URL <code>/exec</code> di atas.
                  </p>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => copyText(gasBackendCode, 'Kod Google Apps Script (Code.gs)')}
                  >
                    <ClipboardCopy size={14} /> Salin Kod Code.gs
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setShowGasCode((v) => !v)}
                  >
                    {showGasCode ? 'Tutup Kod' : 'Lihat Kod'}
                  </button>
                </div>
              </div>
              {showGasCode && <pre className="code-box mono">{gasBackendCode}</pre>}
            </div>
          </div>
        )}

        {/* =================== SUBTAB 5: PEMANTAUAN PANITIA =================== */}
        {subtab === 'monitor' && (
          <div>
            <div className="card-header">
              <div>
                <h2 className="card-title">Status Pengisian & Tapak Panitia PJK</h2>
                <p className="card-desc">Gambaran keseluruhan kemajuan pengisian TP bagi setiap kelas dari Tingkatan 1 hingga 5.</p>
              </div>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Tingkatan</th>
                    <th>Kelas</th>
                    <th>Guru</th>
                    <th>Murid</th>
                    <th>Kemajuan PJ</th>
                    <th>Kemajuan PK</th>
                    <th>Status Fail Sheet</th>
                  </tr>
                </thead>
                <tbody>
                  {classes.map((cls) => {
                    const pjTopics = syllabus[cls.form]?.PJ || [];
                    const pkTopics = syllabus[cls.form]?.PK || [];
                    const stuCount = cls.students?.length || 0;
                    const calcPct = (comp, topics) => {
                      if (!stuCount || !topics.length) return 0;
                      let filled = 0;
                      cls.students.forEach((st, idx) => {
                        const sk = getStudentKey(st, idx);
                        topics.forEach((t) => {
                          if (cls.records?.[comp]?.[sk]?.[t.id]?.tp) filled += 1;
                        });
                      });
                      return Math.round((filled / (stuCount * topics.length)) * 100);
                    };
                    const pjPct = calcPct('PJ', pjTopics);
                    const pkPct = calcPct('PK', pkTopics);
                    return (
                      <tr key={cls.id}>
                        <td><span className={`form-badge form-badge-${cls.form}`}>{cls.form}</span></td>
                        <td style={{ fontWeight: 700 }}>{cls.className}</td>
                        <td>{cls.teacherName || '-'}</td>
                        <td>{stuCount}</td>
                        <td><strong>{pjPct}%</strong></td>
                        <td><strong>{pkPct}%</strong></td>
                        <td>
                          {cls.sheetUrl ? (
                            <a href={cls.sheetUrl} target="_blank" rel="noreferrer" className="badge badge-success" style={{ textDecoration: 'none' }}>
                              Dijana ({cls.lastGeneratedAt || 'Aktif'})
                            </a>
                          ) : (
                            <span className="badge badge-warning">Belum dijana</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Modal Tambah / Edit Kelas */}
      {editingClass && (
        <div className="modal-backdrop">
          <div className="modal-box">
            <h3 className="card-title" style={{ marginBottom: 14 }}>
              {editingClass.isNew ? 'Tambah Kelas Baharu' : `Edit Kelas ${editingClass.className}`}
            </h3>
            <form onSubmit={handleSaveClassModal} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="field">
                <label>Tingkatan</label>
                <select
                  className="select"
                  value={editingClass.form}
                  onChange={(e) => setEditingClass({ ...editingClass, form: e.target.value })}
                >
                  {Object.keys(syllabus).map((fk) => (
                    <option key={fk} value={fk}>{syllabus[fk].label}</option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Nama Kelas *</label>
                <input
                  type="text"
                  className="input"
                  placeholder="cth: 5 BESTARI"
                  required
                  value={editingClass.className}
                  onChange={(e) => setEditingClass({ ...editingClass, className: e.target.value })}
                />
              </div>
              <div className="field">
                <label>Nama Guru Subjek (PJ & PK)</label>
                <input
                  type="text"
                  className="input"
                  placeholder="cth: Cikgu Idham"
                  value={editingClass.teacherName}
                  onChange={(e) => setEditingClass({ ...editingClass, teacherName: e.target.value })}
                />
              </div>
              <div className="field">
                <label>Kod PIN Guru (Pilihan — kosongkan jika tanpa PIN)</label>
                <input
                  type="text"
                  inputMode="numeric"
                  className="input mono"
                  placeholder="cth: 1234"
                  value={editingClass.teacherPin}
                  onChange={(e) => setEditingClass({ ...editingClass, teacherPin: e.target.value })}
                />
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
                <button type="button" className="btn btn-secondary" onClick={() => setEditingClass(null)}>
                  Batal
                </button>
                <button type="submit" className="btn btn-primary">
                  Simpan Kelas
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Tampal / Edit Senarai Murid Secara Cepat */}
      {studentTextModal && (
        <div className="modal-backdrop">
          <div className="modal-box" style={{ maxWidth: 560 }}>
            <h3 className="card-title" style={{ marginBottom: 6 }}>
              Senarai Murid — {studentTextModal.className}
            </h3>
            <p className="card-desc" style={{ marginBottom: 10 }}>
              Tampal daripada Excel atau tulis satu murid setiap baris mengikut format: <span className="mono">NAMA [Tab/Koma] NO.KP [Tab/Koma] L/P</span>
            </p>
            <textarea
              className="textarea mono"
              rows={10}
              value={studentTextModal.text}
              onChange={(e) => setStudentTextModal({ ...studentTextModal, text: e.target.value })}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
              <button type="button" className="btn btn-secondary" onClick={() => setStudentTextModal(null)}>
                Batal
              </button>
              <button type="button" className="btn btn-primary" onClick={handleSaveBulkStudents}>
                Simpan Senarai Murid
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
