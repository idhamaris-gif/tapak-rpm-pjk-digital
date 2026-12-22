import React, { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  CheckCircle2,
  ClipboardList,
  Download,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  WifiOff,
  X,
} from 'lucide-react';
import AdminPanel from './components/AdminPanel';
import AnalyticsView from './components/AnalyticsView';
import TeacherAssessView from './components/TeacherAssessView';
import { DEFAULT_SCHOOL_INFO, DEFAULT_SYLLABUS } from './data/defaultSyllabus';
import {
  callGasApi,
  getInitialClassParam,
  getInitialGasUrl,
  loadLocalState,
  loadPendingQueue,
  saveGasUrl,
  saveLocalState,
  savePendingQueue,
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
  const [isOnline, setIsOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));
  const [pendingQueue, setPendingQueue] = useState(() => loadPendingQueue());
  const [isLoadingRemote, setIsLoadingRemote] = useState(false);
  const [isSavingRecords, setIsSavingRecords] = useState(false);
  const [syncError, setSyncError] = useState('');

  // PWA Install Prompt & Floating Toast
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [dismissPwaBanner, setDismissPwaBanner] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);
  const [toast, setToast] = useState(null);
  const [burstKey, setBurstKey] = useState(0);

  const showToast = useCallback((message, type = 'info') => {
    setToast({ message, type, id: Date.now() });
    if (type === 'success') {
      setBurstKey(Date.now());
    }
  }, []);

  useEffect(() => {
    if (!burstKey) return;
    const t = setTimeout(() => setBurstKey(0), 1150);
    return () => clearTimeout(t);
  }, [burstKey]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    const mq = window.matchMedia?.('(display-mode: standalone)');
    if (mq?.matches || window.navigator.standalone === true) {
      setIsStandalone(true);
    }

    const onBeforeInstall = (e) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };
    const onAppInstalled = () => {
      setDeferredPrompt(null);
      setIsStandalone(true);
      showToast('Aplikasi RPM PJK berjaya dipasang di peranti!', 'success');
    };
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [showToast]);

  useEffect(() => {
    saveLocalState({
      config: schoolInfo,
      syllabus,
      classes,
      masterSheetUrl,
      rootFolderUrl,
    });
  }, [schoolInfo, syllabus, classes, masterSheetUrl, rootFolderUrl]);

  useEffect(() => {
    savePendingQueue(pendingQueue);
  }, [pendingQueue]);

  const flushOfflineQueue = useCallback(
    async (targetUrl = gasUrl) => {
      if (!targetUrl || !navigator.onLine || pendingQueue.length === 0) return;
      const remaining = [];
      let syncedCount = 0;
      for (const item of pendingQueue) {
        try {
          await callGasApi(targetUrl, item);
          syncedCount += item.updates?.length || 1;
        } catch {
          remaining.push(item);
        }
      }
      setPendingQueue(remaining);
      if (syncedCount > 0) {
        showToast(`${syncedCount} rekod luar talian berjaya disegerakkan ke Google Sheet!`, 'success');
      }
    },
    [gasUrl, pendingQueue, showToast]
  );

  useEffect(() => {
    if (isOnline && isConnected && pendingQueue.length > 0) {
      flushOfflineQueue();
    }
  }, [isOnline, isConnected, pendingQueue.length, flushOfflineQueue]);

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
    if (gasUrl && isOnline) {
      bootstrapFromGas(gasUrl, '');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleInstallPwa = async () => {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setDeferredPrompt(null);
      }
    } else {
      showToast('Di iPhone/iPad: tekan butang Kongsi (Share) → "Add to Home Screen".', 'info');
    }
  };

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
      const payload = {
        action: 'saveRecords',
        classId,
        component,
        updates,
        teacherPin: teacherPin || adminPinSession || '',
        updatedBy,
      };

      let apiRes = { ok: true, sheetSynced: false, queuedOffline: false };
      if (gasUrl) {
        if (!isOnline) {
          setPendingQueue((prev) => [...prev, payload]);
          apiRes.queuedOffline = true;
        } else {
          try {
            apiRes = await callGasApi(gasUrl, payload);
          } catch (err) {
            // If network dropped while trying to save, queue safely instead of losing data
            if (!navigator.onLine || String(err.message).toLowerCase().includes('fetch')) {
              setPendingQueue((prev) => [...prev, payload]);
              apiRes.queuedOffline = true;
            } else {
              throw err;
            }
          }
        }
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
              assessedDate: u.assessedDate || '',
              note: u.note || '',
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

  const isIos =
    typeof navigator !== 'undefined' && /iphone|ipad|ipod/i.test(navigator.userAgent);

  const confettiColors = ['#38bdf8', '#10b981', '#fbbf24', '#fb7185', '#a78bfa', '#34d399'];

  return (
    <div className="app-shell">
      {burstKey > 0 && (
        <div className="confetti-layer" key={burstKey} aria-hidden="true">
          {Array.from({ length: 18 }).map((_, i) => {
            const angle = (i / 18) * Math.PI * 2;
            const dist = 55 + (i % 3) * 28;
            const tx = Math.round(Math.cos(angle) * dist);
            const ty = Math.round(Math.sin(angle) * dist * 0.7 - 10);
            const rot = (i * 57) % 360;
            return (
              <span
                key={i}
                className="confetti-piece"
                style={{
                  background: confettiColors[i % confettiColors.length],
                  '--tx': `${tx}px`,
                  '--ty': `${ty}px`,
                  '--rot': `${rot}deg`,
                }}
              />
            );
          })}
        </div>
      )}

      {toast && (
        <div className={`toast-float ${toast.type}`} role="status">
          <CheckCircle2 size={16} />
          <span>{toast.message}</span>
        </div>
      )}

      <header className="top-header">
        <div className="top-header-inner">
          <div className="brand-block">
            <div className="brand-badge">
              <img src="./icon-192.png" alt="Logo RPM PJK" />
            </div>
            <div style={{ minWidth: 0 }}>
              <h1 className="brand-title">RPM PJK Digital</h1>
              <p className="brand-subtitle">
                {schoolInfo.schoolName} • {schoolInfo.year}
              </p>
            </div>
          </div>

          <div className="header-actions">
            {!isStandalone && (deferredPrompt || isIos) && (
              <button
                type="button"
                id="btn-install-pwa"
                className="btn btn-header"
                onClick={handleInstallPwa}
                title="Pasang aplikasi PWA di telefon"
              >
                <Download size={14} /> Pasang App
              </button>
            )}

            <div
              className="status-pill"
              title={
                !isOnline
                  ? 'Tiada sambungan internet (Mod Luar Talian)'
                  : isConnected
                  ? 'Disambung ke Google Sheets'
                  : 'Mod Demo Tempatan'
              }
            >
              <span
                className={`status-dot ${
                  !isOnline ? 'offline' : isConnected ? 'connected' : 'demo'
                }`}
              />
              <span className="status-pill-text">
                {!isOnline ? 'Luar Talian' : isConnected ? 'Sheet Aktif' : 'Mod Demo'}
              </span>
            </div>

            {gasUrl && isOnline && (
              <button
                type="button"
                className="btn btn-header"
                disabled={isLoadingRemote}
                onClick={() => bootstrapFromGas(gasUrl, adminPinSession)}
                title="Muat semula data daripada Google Sheets"
              >
                <RefreshCw size={14} />
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="main-container">
        {!isOnline && (
          <div className="alert alert-warning">
            <WifiOff size={17} />
            <span>
              <strong>Mod Luar Talian (Padang / Tiada Internet):</strong> Anda masih boleh menilai murid seperti biasa. Rekod akan disimpan di telefon dan disegerakkan automatik apabila internet pulih.
            </span>
          </div>
        )}

        {pendingQueue.length > 0 && isOnline && gasUrl && (
          <div className="pwa-banner">
            <div className="pwa-banner-info">
              <RefreshCw size={18} color="var(--brand-primary)" />
              <div>
                <div className="pwa-banner-title">
                  {pendingQueue.length} rekod luar talian sedia disegerakkan
                </div>
                <div className="pwa-banner-sub">
                  Tekan butang di sebelah untuk hantar ke Google Sheet sekarang.
                </div>
              </div>
            </div>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => flushOfflineQueue()}>
              Segerak Sekarang
            </button>
          </div>
        )}

        {!isStandalone && !dismissPwaBanner && deferredPrompt && (
          <div className="pwa-banner">
            <div className="pwa-banner-info">
              <Smartphone size={20} color="var(--brand-primary)" />
              <div>
                <div className="pwa-banner-title">Pasang sebagai Aplikasi Telefon (PWA)</div>
                <div className="pwa-banner-sub">
                  Buka lebih pantas dari skrin utama & boleh digunakan di padang tanpa internet.
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button type="button" className="btn btn-primary btn-sm" onClick={handleInstallPwa}>
                Pasang
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setDismissPwaBanner(true)}
                aria-label="Tutup"
              >
                <X size={14} />
              </button>
            </div>
          </div>
        )}

        {syncError && isOnline && (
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
            <ClipboardList size={18} />
            <span>Isi Rekod</span>
          </button>
          <button
            type="button"
            id="nav-analytics"
            className={`mode-tab tab-analytics ${mode === 'analytics' ? 'active' : ''}`}
            onClick={() => setMode('analytics')}
          >
            <BarChart3 size={18} />
            <span>Analisis</span>
          </button>
          <button
            type="button"
            id="nav-admin"
            className={`mode-tab tab-admin ${mode === 'admin' ? 'active' : ''}`}
            onClick={() => setMode('admin')}
          >
            <ShieldCheck size={18} />
            <span>Admin</span>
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
            onNotify={showToast}
            isConnected={isConnected}
            isOnline={isOnline}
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
