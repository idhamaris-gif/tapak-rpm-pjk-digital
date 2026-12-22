import React, { useEffect, useState } from 'react';
import { BarChart3, ClipboardList, RefreshCw, ShieldCheck } from 'lucide-react';
import AdminPanel from './components/AdminPanel';
import AnalyticsView from './components/AnalyticsView';
import TeacherAssessView from './components/TeacherAssessView';
import { DEFAULT_SCHOOL_INFO, DEFAULT_SYLLABUS } from './data/defaultSyllabus';
import {
  callGasApi,
  getInitialClassParam,
  getInitialGasUrl,
  loadLocalState,
  saveGasUrl,
  saveLocalState,
} from './services/api';

export default function App() {
  const initialLocal = loadLocalState();
  const [gasUrl, setGasUrl] = useState(() => getInitialGasUrl());
  const [schoolInfo, setSchoolInfo] = useState(initialLocal.config);
  const [syllabus, setSyllabus] = useState(initialLocal.syllabus);
  const [classes, setClasses] = useState(initialLocal.classes);
  const [masterSheetUrl, setMasterSheetUrl] = useState(initialLocal.masterSheetUrl || '');
  const [rootFolderUrl, setRootFolderUrl] = useState(initialLocal.rootFolderUrl || '');

  const [mode, setMode] = useState('teacher'); // 'teacher' | 'analytics' | 'admin'
  const [selectedClassId, setSelectedClassId] = useState(() => {
    const paramCls = getInitialClassParam();
    if (paramCls) return paramCls;
    return initialLocal.classes[0]?.id || '';
  });
  const [unlockedPins, setUnlockedPins] = useState({});
  const [adminPinSession, setAdminPinSession] = useState('');
  const [isConnected, setIsConnected] = useState(false);
  const [isLoadingRemote, setIsLoadingRemote] = useState(false);
  const [isSavingRecords, setIsSavingRecords] = useState(false);
  const [syncError, setSyncError] = useState('');

  useEffect(() => {
    saveLocalState({
      config: schoolInfo,
      syllabus,
      classes,
      masterSheetUrl,
      rootFolderUrl,
    });
  }, [schoolInfo, syllabus, classes, masterSheetUrl, rootFolderUrl]);

  const bootstrapFromGas = async (targetUrl = gasUrl, adminPin = adminPinSession) => {
    if (!targetUrl) {
      setIsConnected(false);
      return;
    }
    setIsLoadingRemote(true);
    setSyncError('');
    try {
      const res = await callGasApi(targetUrl, { action: 'bootstrap', adminPin: adminPin || '' });
      if (res.config) {
        setSchoolInfo((prev) => ({ ...prev, ...res.config }));
      }
      if (res.syllabus) {
        setSyllabus(res.syllabus);
      }
      if (Array.isArray(res.classes)) {
        setClasses(res.classes);
        if (res.classes.length > 0 && !res.classes.some((c) => c.id === selectedClassId)) {
          setSelectedClassId(res.classes[0].id);
        }
      }
      if (res.masterSheetUrl) setMasterSheetUrl(res.masterSheetUrl);
      if (res.rootFolderUrl) setRootFolderUrl(res.rootFolderUrl);
      setIsConnected(true);
    } catch (err) {
      setIsConnected(false);
      setSyncError(err.message || 'Tidak dapat menghubungi Google Apps Script.');
    } finally {
      setIsLoadingRemote(false);
    }
  };

  useEffect(() => {
    if (gasUrl) {
      bootstrapFromGas(gasUrl, '');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSaveGasUrl = (nextUrl) => {
    const clean = saveGasUrl(nextUrl);
    setGasUrl(clean);
    if (!clean) setIsConnected(false);
    return clean;
  };

  const handleAdminUnlock = (pin, bootstrapPayload) => {
    setAdminPinSession(pin);
    if (bootstrapPayload) {
      if (bootstrapPayload.config) setSchoolInfo((prev) => ({ ...prev, ...bootstrapPayload.config }));
      if (bootstrapPayload.syllabus) setSyllabus(bootstrapPayload.syllabus);
      if (Array.isArray(bootstrapPayload.classes)) setClasses(bootstrapPayload.classes);
      if (bootstrapPayload.masterSheetUrl) setMasterSheetUrl(bootstrapPayload.masterSheetUrl);
      if (bootstrapPayload.rootFolderUrl) setRootFolderUrl(bootstrapPayload.rootFolderUrl);
      setIsConnected(true);
    }
  };

  const handleSaveConfigAndSyllabus = async (nextCfg, nextSyl, newAdminPin, pinToUse, localOnly = false) => {
    const mergedCfg = { ...DEFAULT_SCHOOL_INFO, ...nextCfg };
    if (newAdminPin && newAdminPin.trim().length >= 4) {
      mergedCfg.adminPin = newAdminPin.trim();
    }
    setSchoolInfo(mergedCfg);
    setSyllabus(nextSyl || structuredClone(DEFAULT_SYLLABUS));

    if (!localOnly && gasUrl && isConnected) {
      await callGasApi(gasUrl, {
        action: 'saveConfig',
        adminPin: pinToUse,
        config: mergedCfg,
        newAdminPin: newAdminPin || '',
        syllabus: nextSyl,
      });
      if (newAdminPin && newAdminPin.trim().length >= 4) {
        setAdminPinSession(newAdminPin.trim());
      }
    } else if (!localOnly && newAdminPin && newAdminPin.trim().length >= 4) {
      setAdminPinSession(newAdminPin.trim());
    }
  };

  const handleSaveClasses = async (nextClasses, pinToUse) => {
    setClasses(nextClasses);
    if (nextClasses.length > 0 && !nextClasses.some((c) => c.id === selectedClassId)) {
      setSelectedClassId(nextClasses[0].id);
    }
    if (gasUrl && isConnected) {
      await callGasApi(gasUrl, {
        action: 'saveAllClasses',
        adminPin: pinToUse,
        classes: nextClasses,
      });
    }
  };

  const handleUpdateClassSheetMeta = (results) => {
    if (!Array.isArray(results) || results.length === 0) return;
    setClasses((prev) =>
      prev.map((cls) => {
        const hit = results.find((r) => r.classId === cls.id);
        if (!hit) return cls;
        return {
          ...cls,
          sheetId: hit.sheetId,
          sheetUrl: hit.sheetUrl,
          lastGeneratedAt: hit.lastGeneratedAt,
        };
      })
    );
  };

  const handleSaveRecords = async (classId, component, updates, teacherPin, updatedBy) => {
    setIsSavingRecords(true);
    try {
      let apiRes = { ok: true, sheetSynced: false };
      if (gasUrl && isConnected) {
        apiRes = await callGasApi(gasUrl, {
          action: 'saveRecords',
          classId,
          component,
          updates,
          teacherPin: teacherPin || adminPinSession || '',
          updatedBy,
        });
      }

      setClasses((prev) =>
        prev.map((cls) => {
          if (cls.id !== classId) return cls;
          const nextRecs = {
            PJ: { ...(cls.records?.PJ || {}) },
            PK: { ...(cls.records?.PK || {}) },
          };
          const compMap = { ...(nextRecs[component] || {}) };
          updates.forEach((u) => {
            const stMap = { ...(compMap[u.studentKey] || {}) };
            stMap[u.topicId] = {
              tp: u.tp,
              methods: u.methods,
              updatedAt: apiRes.updatedAt || new Date().toISOString(),
              updatedBy,
            };
            compMap[u.studentKey] = stMap;
          });
          nextRecs[component] = compMap;
          return { ...cls, records: nextRecs };
        })
      );

      return apiRes;
    } finally {
      setIsSavingRecords(false);
    }
  };

  return (
    <div className="app-shell">
      <header className="top-header">
        <div className="top-header-inner">
          <div className="brand-block">
            <div className="brand-badge">
              <ClipboardList size={20} />
            </div>
            <div style={{ minWidth: 0 }}>
              <h1 className="brand-title">RPM PJK Digital (T1–T5)</h1>
              <p className="brand-subtitle">
                {schoolInfo.schoolName} • Sesi {schoolInfo.year}
              </p>
            </div>
          </div>

          <div className="header-actions">
            <div className="status-pill" title={isConnected ? 'Disambung ke Google Sheets' : 'Mod Demo Tempatan'}>
              <span className={`status-dot ${isConnected ? 'connected' : 'demo'}`} />
              <span className="status-pill-text">
                {isConnected ? 'Google Sheet Aktif' : 'Mod Demo'}
              </span>
            </div>
            {gasUrl && (
              <button
                type="button"
                className="btn btn-header"
                disabled={isLoadingRemote}
                onClick={() => bootstrapFromGas(gasUrl, adminPinSession)}
                title="Muat semula data daripada Google Sheets"
              >
                <RefreshCw size={15} />
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="main-container">
        {syncError && (
          <div className="alert alert-warning">
            <span>Sambungan Google Sheet terganggu: {syncError}</span>
          </div>
        )}

        <nav className="mode-tabs" aria-label="Menu Utama">
          <button
            type="button"
            id="nav-teacher"
            className={`mode-tab ${mode === 'teacher' ? 'active' : ''}`}
            onClick={() => setMode('teacher')}
          >
            <ClipboardList size={17} /> Isi Rekod (Guru)
          </button>
          <button
            type="button"
            id="nav-analytics"
            className={`mode-tab ${mode === 'analytics' ? 'active' : ''}`}
            onClick={() => setMode('analytics')}
          >
            <BarChart3 size={17} /> Analisis Kelas
          </button>
          <button
            type="button"
            id="nav-admin"
            className={`mode-tab ${mode === 'admin' ? 'active' : ''}`}
            onClick={() => setMode('admin')}
          >
            <ShieldCheck size={17} /> Admin Panitia
          </button>
        </nav>

        {mode === 'teacher' && (
          <TeacherAssessView
            classes={classes}
            syllabus={syllabus}
            schoolInfo={schoolInfo}
            selectedClassId={selectedClassId}
            onSelectClassId={setSelectedClassId}
            unlockedPins={unlockedPins}
            onUnlockClass={(cid, pin) => setUnlockedPins((prev) => ({ ...prev, [cid]: pin }))}
            onSaveRecords={handleSaveRecords}
            isConnected={isConnected}
            isSaving={isSavingRecords}
          />
        )}

        {mode === 'analytics' && (
          <AnalyticsView
            classes={classes}
            syllabus={syllabus}
            schoolInfo={schoolInfo}
            selectedClassId={selectedClassId}
            onSelectClassId={setSelectedClassId}
          />
        )}

        {mode === 'admin' && (
          <AdminPanel
            gasUrl={gasUrl}
            onSaveGasUrl={handleSaveGasUrl}
            schoolInfo={schoolInfo}
            syllabus={syllabus}
            classes={classes}
            masterSheetUrl={masterSheetUrl}
            rootFolderUrl={rootFolderUrl}
            isConnected={isConnected}
            adminPinSession={adminPinSession}
            onAdminUnlock={handleAdminUnlock}
            onSaveConfigAndSyllabus={handleSaveConfigAndSyllabus}
            onSaveClasses={handleSaveClasses}
            onBootstrapFromGas={bootstrapFromGas}
            onUpdateClassSheetMeta={handleUpdateClassSheetMeta}
          />
        )}
      </main>
    </div>
  );
}
