/**
 * TAPAK RPM DIGITAL PJK (TINGKATAN 1 - 5)
 * Enjin Automasi Google Sheets & Google Drive (Cara B: 1 Fail per Kelas/Guru)
 *
 * Cara Pasang:
 * 1. Buka https://script.google.com -> New Project -> Namakan "API RPM PJK Panitia"
 * 2. Gantikan semua kod dalam Code.gs dengan fail ini dan simpan (Ctrl+S).
 * 3. Klik Deploy -> New deployment -> Web app:
 *    - Execute as: Me (akaun Ketua Panitia)
 *    - Who has access: Anyone
 * 4. Salin Web App URL (/exec) dan tampal ke dalam Panel Admin -> Sambungan Google Sheets.
 */

const PROP_MASTER_ID = 'RPM_PJK_MASTER_DB_ID';
const PROP_ROOT_FOLDER_ID = 'RPM_PJK_ROOT_FOLDER_ID';

const DEFAULT_MASTER_SHEET_ID = '1mCm4qwwixVK9Ns4rqnXqpwHnDg4gutaEZDU25FRg05o';
const DEFAULT_ROOT_FOLDER_ID = '1HMzX2hxsu_bg0kFljipe5D_X3J5fl9MF';

const DEFAULT_CONFIG = {
  schoolName: 'SEKOLAH MENENGAH KEBANGSAAN BAGAN TERAP',
  addressLine1: '45300 SUNGAI BESAR',
  addressLine2: 'SELANGOR',
  subjectName: 'Pendidikan Jasmani Dan Kesihatan',
  year: '2026',
  rootFolderName: 'TAPAK RPM PJK',
  adminPin: '1234',
};

function doGet(e) {
  try {
    const action = (e && e.parameter && e.parameter.action) || 'ping';
    if (action === 'ping') {
      const db = getOrCreateMasterDb_();
      return jsonResponse_({
        ok: true,
        message: 'Sambungan API Google Sheets RPM PJK aktif.',
        masterSheetUrl: db.getUrl(),
        masterSheetId: db.getId(),
        rootFolderUrl: getOrCreateRootFolder_().getUrl(),
      });
    }
    if (action === 'bootstrap') {
      return jsonResponse_(handleBootstrap_());
    }
    return jsonResponse_({ ok: false, error: 'Tindakan GET tidak dikenali: ' + action });
  } catch (err) {
    return jsonResponse_({ ok: false, error: err.message || String(err) });
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    const raw = (e && e.postData && e.postData.contents) || '{}';
    const payload = JSON.parse(raw);
    const action = payload.action || '';

    switch (action) {
      case 'ping': {
        const db = getOrCreateMasterDb_();
        return jsonResponse_({
          ok: true,
          message: 'Sambungan berjaya.',
          masterSheetUrl: db.getUrl(),
          masterSheetId: db.getId(),
          rootFolderUrl: getOrCreateRootFolder_().getUrl(),
        });
      }

      case 'bootstrap':
        return jsonResponse_(handleBootstrap_(payload));

      case 'saveConfig':
        assertAdminPin_(payload.adminPin);
        return jsonResponse_(handleSaveConfig_(payload));

      case 'saveAllClasses':
        assertAdminPin_(payload.adminPin);
        return jsonResponse_(handleSaveAllClasses_(payload));

      case 'inspectGuruDataSheet':
        assertAdminPin_(payload.adminPin);
        return jsonResponse_(handleInspectGuruDataSheet_(payload));

      case 'importGuruDataSheet':
        assertAdminPin_(payload.adminPin);
        return jsonResponse_(handleImportGuruDataSheet_(payload));

      case 'generateClassSheet':
        assertAdminPin_(payload.adminPin);
        return jsonResponse_(handleGenerateClassSheet_(payload));

      case 'generateAllClassSheets':
        assertAdminPin_(payload.adminPin);
        return jsonResponse_(handleGenerateAllClassSheets_(payload));

      case 'saveRecords':
        return jsonResponse_(handleSaveRecords_(payload));

      default:
        return jsonResponse_({ ok: false, error: 'Tindakan POST tidak dikenali: ' + action });
    }
  } catch (err) {
    return jsonResponse_({ ok: false, error: err.message || String(err) });
  } finally {
    lock.releaseLock();
  }
}

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/* ======================== MASTER DB & DRIVE ======================== */

function getOrCreateRootFolder_(customName) {
  const props = PropertiesService.getScriptProperties();
  const savedId = props.getProperty(PROP_ROOT_FOLDER_ID) || DEFAULT_ROOT_FOLDER_ID;
  if (savedId) {
    try {
      const f = DriveApp.getFolderById(savedId);
      if (!f.isTrashed()) {
        props.setProperty(PROP_ROOT_FOLDER_ID, f.getId());
        return f;
      }
    } catch (_) {}
  }
  const folderName = customName || DEFAULT_CONFIG.rootFolderName;
  const it = DriveApp.getFoldersByName(folderName);
  const folder = it.hasNext() ? it.next() : DriveApp.createFolder(folderName);
  props.setProperty(PROP_ROOT_FOLDER_ID, folder.getId());
  return folder;
}

function getOrCreateSubFolder_(parentFolder, name) {
  const it = parentFolder.getFoldersByName(name);
  return it.hasNext() ? it.next() : parentFolder.createFolder(name);
}

function getOrCreateMasterDb_() {
  const props = PropertiesService.getScriptProperties();
  const savedId = props.getProperty(PROP_MASTER_ID) || DEFAULT_MASTER_SHEET_ID;
  if (savedId) {
    try {
      const ss = SpreadsheetApp.openById(savedId);
      ensureMasterTabs_(ss);
      props.setProperty(PROP_MASTER_ID, ss.getId());
      return ss;
    } catch (_) {}
  }
  const rootFolder = getOrCreateRootFolder_();
  const ss = SpreadsheetApp.create('RPM_PJK_MASTER_DB');
  const file = DriveApp.getFileById(ss.getId());
  file.moveTo(rootFolder);
  props.setProperty(PROP_MASTER_ID, ss.getId());
  ensureMasterTabs_(ss);
  return ss;
}

function ensureMasterTabs_(ss) {
  const required = {
    Config: ['key', 'value'],
    Kelas: ['id', 'form', 'className', 'teacherName', 'teacherPin', 'sheetId', 'sheetUrl', 'lastGeneratedAt'],
    Murid: ['classId', 'bil', 'name', 'ic', 'gender'],
    Rekod: ['classId', 'component', 'studentKey', 'topicId', 'tp', 'methods', 'updatedAt', 'updatedBy', 'assessedDate', 'note'],
  };

  Object.keys(required).forEach((tabName) => {
    let sh = ss.getSheetByName(tabName);
    if (!sh) {
      sh = ss.insertSheet(tabName);
      sh.getRange(1, 1, 1, required[tabName].length).setValues([required[tabName]]).setFontWeight('bold');
      sh.setFrozenRows(1);
    } else if (sh.getLastRow() === 0) {
      sh.getRange(1, 1, 1, required[tabName].length).setValues([required[tabName]]).setFontWeight('bold');
      sh.setFrozenRows(1);
    } else if (tabName === 'Rekod' && sh.getLastColumn() < required.Rekod.length) {
      sh.getRange(1, 1, 1, required.Rekod.length).setValues([required.Rekod]).setFontWeight('bold');
    }
  });

  const defaultSheet = ss.getSheetByName('Sheet1');
  if (defaultSheet && ss.getSheets().length > 1) {
    ss.deleteSheet(defaultSheet);
  }
}

function readConfigMap_(ss) {
  const sh = ss.getSheetByName('Config');
  const rows = sh.getDataRange().getValues();
  const map = Object.assign({}, DEFAULT_CONFIG);
  for (let i = 1; i < rows.length; i++) {
    const k = String(rows[i][0] || '').trim();
    const v = rows[i][1];
    if (k) map[k] = v === undefined || v === null ? '' : String(v);
  }
  return map;
}

function writeConfigMap_(ss, updates) {
  const existing = readConfigMap_(ss);
  const merged = Object.assign({}, existing, updates);
  const sh = ss.getSheetByName('Config');
  sh.clearContents();
  const rows = [['key', 'value']];
  Object.keys(merged).forEach((k) => {
    rows.push([k, merged[k]]);
  });
  sh.getRange(1, 1, rows.length, 2).setValues(rows);
  sh.getRange(1, 1, 1, 2).setFontWeight('bold');
}

function assertAdminPin_(providedPin) {
  const ss = getOrCreateMasterDb_();
  const cfg = readConfigMap_(ss);
  const expected = String(cfg.adminPin || DEFAULT_CONFIG.adminPin);
  if (String(providedPin || '') !== expected) {
    throw new Error('PIN Admin tidak sah.');
  }
}

/* ======================== BOOTSTRAP & SAVE ======================== */

function handleBootstrap_(payload) {
  const ss = getOrCreateMasterDb_();
  const cfg = readConfigMap_(ss);
  const syllabus = cfg.syllabusJson ? JSON.parse(cfg.syllabusJson) : null;
  const isAdmin = payload && payload.adminPin && String(payload.adminPin) === String(cfg.adminPin || DEFAULT_CONFIG.adminPin);

  const kelasRows = ss.getSheetByName('Kelas').getDataRange().getValues();
  const muridRows = ss.getSheetByName('Murid').getDataRange().getValues();
  const rekodRows = ss.getSheetByName('Rekod').getDataRange().getDisplayValues();

  const studentsByClass = {};
  for (let i = 1; i < muridRows.length; i++) {
    const [classId, bil, name, ic, gender] = muridRows[i];
    if (!classId || !name) continue;
    if (!studentsByClass[classId]) studentsByClass[classId] = [];
    studentsByClass[classId].push({
      bil: Number(bil) || studentsByClass[classId].length + 1,
      name: String(name),
      ic: String(ic || ''),
      gender: String(gender || ''),
    });
  }

  const recordsByClass = {};
  for (let i = 1; i < rekodRows.length; i++) {
    const [classId, component, studentKey, topicId, tp, methods, updatedAt, updatedBy, assessedDate, note] = rekodRows[i];
    if (!classId || !component || !studentKey || !topicId) continue;
    if (!recordsByClass[classId]) recordsByClass[classId] = { PJ: {}, PK: {} };
    if (!recordsByClass[classId][component]) recordsByClass[classId][component] = {};
    if (!recordsByClass[classId][component][studentKey]) recordsByClass[classId][component][studentKey] = {};
    recordsByClass[classId][component][studentKey][topicId] = {
      tp: tp ? Number(tp) : null,
      methods: methods ? String(methods).split(',').filter(Boolean) : [],
      updatedAt: String(updatedAt || ''),
      updatedBy: String(updatedBy || ''),
      assessedDate: String(assessedDate || ''),
      note: String(note || ''),
    };
  }

  const classes = [];
  for (let i = 1; i < kelasRows.length; i++) {
    const [id, form, className, teacherName, teacherPin, sheetId, sheetUrl, lastGeneratedAt] = kelasRows[i];
    if (!id) continue;
    classes.push({
      id: String(id),
      form: String(form || 'T1'),
      className: String(className || ''),
      teacherName: String(teacherName || ''),
      teacherPin: isAdmin ? String(teacherPin || '') : '',
      hasPin: Boolean(String(teacherPin || '').trim()),
      sheetId: String(sheetId || ''),
      sheetUrl: String(sheetUrl || ''),
      lastGeneratedAt: String(lastGeneratedAt || ''),
      students: (studentsByClass[id] || []).sort((a, b) => a.bil - b.bil),
      records: recordsByClass[id] || { PJ: {}, PK: {} },
    });
  }

  const safeConfig = Object.assign({}, cfg);
  delete safeConfig.syllabusJson;
  delete safeConfig.adminPin;

  return {
    ok: true,
    isAdmin: Boolean(isAdmin),
    config: safeConfig,
    syllabus: syllabus,
    classes: classes,
    masterSheetUrl: ss.getUrl(),
    rootFolderUrl: getOrCreateRootFolder_(cfg.rootFolderName).getUrl(),
  };
}

function handleSaveConfig_(payload) {
  const ss = getOrCreateMasterDb_();
  const updates = {};
  const allowed = ['schoolName', 'addressLine1', 'addressLine2', 'subjectName', 'year', 'rootFolderName'];
  allowed.forEach((k) => {
    if (payload.config && payload.config[k] !== undefined) {
      updates[k] = String(payload.config[k]);
    }
  });
  if (payload.newAdminPin && String(payload.newAdminPin).trim().length >= 4) {
    updates.adminPin = String(payload.newAdminPin).trim();
  }
  if (payload.syllabus) {
    updates.syllabusJson = JSON.stringify(payload.syllabus);
  }
  writeConfigMap_(ss, updates);
  return { ok: true, message: 'Tetapan dan silibus berjaya disimpan.' };
}

function handleSaveAllClasses_(payload) {
  const ss = getOrCreateMasterDb_();
  const classes = Array.isArray(payload.classes) ? payload.classes : [];

  const kelasSh = ss.getSheetByName('Kelas');
  kelasSh.clearContents();
  const kelasOut = [['id', 'form', 'className', 'teacherName', 'teacherPin', 'sheetId', 'sheetUrl', 'lastGeneratedAt']];

  const muridSh = ss.getSheetByName('Murid');
  muridSh.clearContents();
  const muridOut = [['classId', 'bil', 'name', 'ic', 'gender']];

  classes.forEach((cls) => {
    kelasOut.push([
      cls.id,
      cls.form,
      cls.className,
      cls.teacherName || '',
      cls.teacherPin || '',
      cls.sheetId || '',
      cls.sheetUrl || '',
      cls.lastGeneratedAt || '',
    ]);
    (cls.students || []).forEach((st, idx) => {
      muridOut.push([
        cls.id,
        idx + 1,
        st.name || '',
        st.ic ? "'" + String(st.ic).replace(/^'/, '') : '',
        st.gender || '',
      ]);
    });
  });

  kelasSh.getRange(1, 1, kelasOut.length, 8).setValues(kelasOut);
  kelasSh.getRange(1, 1, 1, 8).setFontWeight('bold');
  muridSh.getRange(1, 1, muridOut.length, 5).setValues(muridOut);
  muridSh.getRange(1, 1, 1, 5).setFontWeight('bold');

  return { ok: true, message: 'Senarai kelas dan murid berjaya disegerakkan.' };
}

/* ======================== IMPORT GURU DATA SHEET ======================== */

function extractSpreadsheetId_(urlOrId) {
  const s = String(urlOrId || '').trim();
  const m = s.match(/\/d\/([a-zA-Z0-9-_]+)/);
  return m ? m[1] : s;
}

function handleInspectGuruDataSheet_(payload) {
  const id = extractSpreadsheetId_(payload.sheetUrlOrId);
  if (!id) throw new Error('Sila masukkan pautan atau ID Google Sheet Guru Data.');
  const ext = SpreadsheetApp.openById(id);
  const sheetNames = ext.getSheets().map((s) => s.getName());
  const targetName = payload.sheetName && sheetNames.indexOf(payload.sheetName) >= 0 ? payload.sheetName : sheetNames[0];
  const sh = ext.getSheetByName(targetName);
  const values = sh.getDataRange().getDisplayValues();
  return {
    ok: true,
    title: ext.getName(),
    sheetNames: sheetNames,
    activeSheet: targetName,
    previewRows: values.slice(0, 15),
    totalRows: values.length,
  };
}

function handleImportGuruDataSheet_(payload) {
  const id = extractSpreadsheetId_(payload.sheetUrlOrId);
  if (!id) throw new Error('ID Google Sheet tidak sah.');
  const ext = SpreadsheetApp.openById(id);
  const sh = payload.sheetName ? ext.getSheetByName(payload.sheetName) : ext.getSheets()[0];
  if (!sh) throw new Error('Tab tidak dijumpai dalam Google Sheet Guru Data.');
  const rows = sh.getDataRange().getDisplayValues();
  return {
    ok: true,
    title: ext.getName(),
    sheetName: sh.getName(),
    rows: rows,
  };
}

/* ======================== CARA B: PENJANA FAIL SHEET KELAS ======================== */

function handleGenerateAllClassSheets_(payload) {
  const ss = getOrCreateMasterDb_();
  const cfg = readConfigMap_(ss);
  const syllabus = payload.syllabus || (cfg.syllabusJson ? JSON.parse(cfg.syllabusJson) : null);
  if (!syllabus) throw new Error('Data silibus tidak ditemui.');

  const classes = Array.isArray(payload.classes) ? payload.classes : [];
  const results = [];
  for (let i = 0; i < classes.length; i++) {
    const res = generateSingleClassSheet_(ss, cfg, syllabus, classes[i]);
    results.push(res);
  }
  return { ok: true, results: results, message: results.length + ' tapak fail Google Sheet berjaya dijana.' };
}

function handleGenerateClassSheet_(payload) {
  const ss = getOrCreateMasterDb_();
  const cfg = readConfigMap_(ss);
  const syllabus = payload.syllabus || (cfg.syllabusJson ? JSON.parse(cfg.syllabusJson) : null);
  if (!syllabus) throw new Error('Data silibus tidak ditemui.');
  if (!payload.classData) throw new Error('Maklumat kelas diperlukan.');

  const res = generateSingleClassSheet_(ss, cfg, syllabus, payload.classData);
  return { ok: true, result: res, message: 'Tapak kelas ' + payload.classData.className + ' berjaya dijana.' };
}

function generateSingleClassSheet_(masterDb, cfg, syllabus, cls) {
  const rootFolder = getOrCreateRootFolder_(cfg.rootFolderName);
  const formSpec = syllabus[cls.form];
  if (!formSpec) throw new Error('Silibus tidak ditemui untuk ' + cls.form);

  const formFolderName = formSpec.label || cls.form;
  const formFolder = getOrCreateSubFolder_(rootFolder, formFolderName);
  const fileTitle = 'RPM PJK ' + (cfg.year || '2026') + ' - ' + cls.className + (cls.teacherName ? ' (' + cls.teacherName + ')' : '');

  let targetSs = null;
  if (cls.sheetId) {
    try {
      targetSs = SpreadsheetApp.openById(cls.sheetId);
      const file = DriveApp.getFileById(cls.sheetId);
      if (file.isTrashed()) {
        targetSs = null;
      } else {
        targetSs.rename(fileTitle);
      }
    } catch (_) {
      targetSs = null;
    }
  }

  if (!targetSs) {
    targetSs = SpreadsheetApp.create(fileTitle);
    const file = DriveApp.getFileById(targetSs.getId());
    file.moveTo(formFolder);
  }

  buildComponentSheet_(targetSs, 'PJ', cfg, formSpec, cls);
  buildComponentSheet_(targetSs, 'PK', cfg, formSpec, cls);

  const defaultSheet = targetSs.getSheetByName('Sheet1');
  if (defaultSheet && targetSs.getSheets().length > 1) {
    targetSs.deleteSheet(defaultSheet);
  }

  const nowStr = Utilities.formatDate(new Date(), 'Asia/Kuala_Lumpur', 'yyyy-MM-dd HH:mm');
  updateClassSheetLinkInMaster_(masterDb, cls.id, targetSs.getId(), targetSs.getUrl(), nowStr);

  return {
    classId: cls.id,
    className: cls.className,
    sheetId: targetSs.getId(),
    sheetUrl: targetSs.getUrl(),
    lastGeneratedAt: nowStr,
  };
}

function updateClassSheetLinkInMaster_(masterDb, classId, sheetId, sheetUrl, lastGeneratedAt) {
  const sh = masterDb.getSheetByName('Kelas');
  const rows = sh.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) === String(classId)) {
      sh.getRange(i + 1, 6, 1, 3).setValues([[sheetId, sheetUrl, lastGeneratedAt]]);
      return;
    }
  }
}

function buildComponentSheet_(targetSs, component, cfg, formSpec, cls) {
  let sh = targetSs.getSheetByName(component);
  if (!sh) {
    sh = targetSs.insertSheet(component);
  } else {
    sh.clear();
    sh.clearConditionalFormatRules();
    const merges = sh.getDataRange().getMergedRanges();
    merges.forEach((m) => m.breakApart());
  }

  const topics = formSpec[component] || [];
  const COLS_PER_TOPIC = 3; // TP, KAEDAH, TARIKH
  const totalTopicCols = Math.max(1, topics.length) * COLS_PER_TOPIC;
  const totalCols = 4 + totalTopicCols + 2; // A..D + (TP, Kaedah, Tarikh)*N + TP Keseluruhan + Catatan
  const formNum = String(cls.form || '').replace('T', '');
  const titleText = 'BORANG TRANSIT PBD PJK TINGKATAN ' + formNum + ' ' + (cfg.year || '2026');

  // Row 1: Banner Title
  sh.getRange(1, 1, 1, totalCols).merge()
    .setValue(titleText)
    .setFontWeight('bold')
    .setFontSize(13)
    .setHorizontalAlignment('center')
    .setVerticalAlignment('middle')
    .setBackground('#0F4C5C')
    .setFontColor('#FFFFFF');
  sh.setRowHeight(1, 30);

  // Rows 3-5: School info
  sh.getRange(3, 1, 1, totalCols).merge().setValue(cfg.schoolName || '').setFontWeight('bold').setFontSize(11).setHorizontalAlignment('center');
  sh.getRange(4, 1, 1, totalCols).merge().setValue(cfg.addressLine1 || '').setHorizontalAlignment('center');
  sh.getRange(5, 1, 1, totalCols).merge().setValue(cfg.addressLine2 || '').setHorizontalAlignment('center');

  // Row 7: Teacher, Class, Subject
  sh.getRange(7, 1).setValue('GURU:').setFontWeight('bold');
  sh.getRange(7, 2, 1, 2).merge().setValue(cls.teacherName || '-');
  sh.getRange(7, 4).setValue('KELAS: ' + (cls.className || '-')).setFontWeight('bold');
  if (totalCols >= 8) {
    sh.getRange(7, 5, 1, 4).merge().setValue('MATA PELAJARAN: ' + (cfg.subjectName || 'Pendidikan Jasmani Dan Kesihatan')).setFontWeight('bold');
  }

  // Table Headers: Rows 9-13 (5 rows)
  const hStart = 9;
  const subHeaderRow = 13;
  const dataStartRow = 14;

  // Columns A-D
  sh.getRange(hStart, 1, 5, 1).merge().setValue('BIL');
  sh.getRange(hStart, 2, 5, 1).merge().setValue('NAMA');
  sh.getRange(hStart, 3, 5, 1).merge().setValue('NO KAD PENGENALAN');
  sh.getRange(hStart, 4, 5, 1).merge().setValue('JANTINA');

  // Component banner (Row 9)
  const compBanner = component === 'PJ' ? 'KOMPONEN PENDIDIKAN JASMANI' : 'KOMPONEN PENDIDIKAN KESIHATAN';
  sh.getRange(hStart, 5, 1, totalTopicCols).merge().setValue(compBanner);

  // Merge contiguous Categories (Row 10) and Groups (Row 11)
  if (topics.length > 0) {
    let i = 0;
    while (i < topics.length) {
      const cat = topics[i].category || '';
      let j = i;
      while (j + 1 < topics.length && (topics[j + 1].category || '') === cat) j++;
      const span = (j - i + 1) * COLS_PER_TOPIC;
      sh.getRange(hStart + 1, 5 + i * COLS_PER_TOPIC, 1, span).merge().setValue(cat);
      i = j + 1;
    }

    i = 0;
    while (i < topics.length) {
      const grp = topics[i].group || '';
      let j = i;
      while (j + 1 < topics.length && (topics[j + 1].group || '') === grp) j++;
      const span = (j - i + 1) * COLS_PER_TOPIC;
      if (grp) {
        sh.getRange(hStart + 2, 5 + i * COLS_PER_TOPIC, 1, span).merge().setValue(grp);
      }
      i = j + 1;
    }

    // Topic names (Row 12) + Subheaders TP / KAEDAH / TARIKH (Row 13)
    topics.forEach((tp, idx) => {
      const c = 5 + idx * COLS_PER_TOPIC;
      sh.getRange(hStart + 3, c, 1, COLS_PER_TOPIC).merge().setValue(tp.name);
      sh.getRange(subHeaderRow, c).setValue('TP');
      sh.getRange(subHeaderRow, c + 1).setValue('KAEDAH');
      sh.getRange(subHeaderRow, c + 2).setValue('TARIKH');
      sh.setColumnWidth(c, 40);
      sh.setColumnWidth(c + 1, 56);
      sh.setColumnWidth(c + 2, 84);
    });
  }

  // Summary columns on the right
  const summaryCol = 5 + totalTopicCols;
  sh.getRange(hStart, summaryCol, 5, 1).merge().setValue('TP KESELURUHAN');
  sh.getRange(hStart, summaryCol + 1, 5, 1).merge().setValue('CATATAN');
  sh.setColumnWidth(summaryCol, 95);
  sh.setColumnWidth(summaryCol + 1, 220);

  // Header styling
  sh.getRange(hStart, 1, 5, totalCols)
    .setFontWeight('bold')
    .setFontSize(9)
    .setHorizontalAlignment('center')
    .setVerticalAlignment('middle')
    .setWrap(true)
    .setBackground('#E6F0F2')
    .setBorder(true, true, true, true, true, true, '#5F7A82', SpreadsheetApp.BorderStyle.SOLID);
  sh.getRange(hStart, 5, 1, totalTopicCols).setBackground('#1F6E7A').setFontColor('#FFFFFF');

  // Column widths A-D
  sh.setColumnWidth(1, 42);
  sh.setColumnWidth(2, 240);
  sh.setColumnWidth(3, 125);
  sh.setColumnWidth(4, 70);

  // Student rows
  const students = cls.students && cls.students.length ? cls.students : [];
  const rowCount = Math.max(students.length, 15);
  const classRecords = (cls.records && cls.records[component]) || {};

  const rowsData = [];
  for (let r = 0; r < rowCount; r++) {
    const st = students[r];
    const rowArr = new Array(totalCols).fill('');
    if (st) {
      rowArr[0] = r + 1;
      rowArr[1] = st.name || '';
      rowArr[2] = st.ic ? "'" + String(st.ic).replace(/^'/, '') : '';
      rowArr[3] = st.gender || '';
      const skey = getStudentKey_(st, r);
      const stRec = classRecords[skey] || {};
      const notesList = [];
      topics.forEach((tp, idx) => {
        const rec = stRec[tp.id];
        if (rec) {
          const base = 4 + idx * COLS_PER_TOPIC;
          rowArr[base] = rec.tp ? Number(rec.tp) : '';
          rowArr[base + 1] = Array.isArray(rec.methods) ? rec.methods.join(',') : (rec.methods || '');
          rowArr[base + 2] = rec.assessedDate ? "'" + String(rec.assessedDate).replace(/^'/, '') : '';
          if (rec.note && String(rec.note).trim()) {
            notesList.push(tp.name + ': ' + String(rec.note).trim());
          }
        }
      });
      if (topics.length > 0) {
        const tpCells = topics.map((_, idx) => colToLetter_(5 + idx * COLS_PER_TOPIC) + (dataStartRow + r));
        rowArr[summaryCol - 1] = '=IF(COUNT(' + tpCells.join(',') + ')=0,"",ROUND(AVERAGE(' + tpCells.join(',') + '),0))';
      }
      rowArr[summaryCol] = notesList.join(' | ');
    } else {
      rowArr[0] = r + 1;
    }
    rowsData.push(rowArr);
  }

  sh.getRange(dataStartRow, 1, rowCount, totalCols).setValues(rowsData);
  sh.getRange(dataStartRow, 3, rowCount, 1).setNumberFormat('@');
  sh.getRange(dataStartRow, 1, rowCount, 1).setHorizontalAlignment('center');
  sh.getRange(dataStartRow, 4, rowCount, totalCols - 4).setHorizontalAlignment('center');
  sh.getRange(dataStartRow, 2, rowCount, 1).setHorizontalAlignment('left');
  sh.getRange(dataStartRow, summaryCol + 1, rowCount, 1).setHorizontalAlignment('left').setWrap(true);
  sh.getRange(dataStartRow, 1, rowCount, totalCols)
    .setFontSize(9)
    .setVerticalAlignment('middle')
    .setBorder(true, true, true, true, true, true, '#9FB3B8', SpreadsheetApp.BorderStyle.SOLID);

  // Data validation TP 1-6 + Conditional Formatting + Date text format
  if (topics.length > 0) {
    const tpRule = SpreadsheetApp.newDataValidation().requireValueInList(['1', '2', '3', '4', '5', '6'], true).setAllowInvalid(true).build();
    const cfRules = [];
    const tpColors = {
      1: '#FEE2E2',
      2: '#FFEDD5',
      3: '#FEF9C3',
      4: '#DBEAFE',
      5: '#D1FAE5',
      6: '#A7F3D0',
    };

    topics.forEach((_, idx) => {
      const colNum = 5 + idx * COLS_PER_TOPIC;
      const rng = sh.getRange(dataStartRow, colNum, rowCount, 1);
      rng.setDataValidation(tpRule);
      sh.getRange(dataStartRow, colNum + 2, rowCount, 1).setNumberFormat('@');
      Object.keys(tpColors).forEach((tpVal) => {
        cfRules.push(
          SpreadsheetApp.newConditionalFormatRule()
            .whenNumberEqualTo(Number(tpVal))
            .setBackground(tpColors[tpVal])
            .setRanges([rng])
            .build()
        );
      });
    });
    sh.setConditionalFormatRules(cfRules);
  }

  // Footer: Kaedah Pentaksiran & Analisis TP1-TP6
  const footerStart = dataStartRow + rowCount + 1;
  sh.getRange(footerStart, 2).setValue('KAEDAH PENTAKSIRAN').setFontWeight('bold');
  sh.getRange(footerStart + 1, 2).setValue('L = LISAN');
  sh.getRange(footerStart + 2, 2).setValue('B = BERTULIS');
  sh.getRange(footerStart + 3, 2).setValue('P = PEMERHATIAN');

  // TP Summary COUNTIF rows
  if (topics.length > 0) {
    for (let tpVal = 1; tpVal <= 6; tpVal++) {
      const rIdx = footerStart + tpVal - 1;
      sh.getRange(rIdx, 4).setValue('JUMLAH TP ' + tpVal).setFontWeight('bold').setFontSize(8);
      topics.forEach((_, idx) => {
        const colNum = 5 + idx * COLS_PER_TOPIC;
        const colLet = colToLetter_(colNum);
        const rangeStr = colLet + dataStartRow + ':' + colLet + (dataStartRow + rowCount - 1);
        sh.getRange(rIdx, colNum).setFormula('=COUNTIF(' + rangeStr + ',' + tpVal + ')').setHorizontalAlignment('center').setFontSize(8);
      });
    }
  }

  sh.setFrozenRows(subHeaderRow);
  sh.setFrozenColumns(2);
}

/* ======================== SIMPAN REKOD GURU (TELEFON) ======================== */

function handleSaveRecords_(payload) {
  const ss = getOrCreateMasterDb_();
  const cfg = readConfigMap_(ss);
  const classId = payload.classId;
  const component = payload.component;
  const updates = Array.isArray(payload.updates) ? payload.updates : []; // [{ studentKey, bil, name, ic, topicId, tp, methods }]
  const teacherPin = payload.teacherPin;
  const updatedBy = payload.updatedBy || 'Guru';

  if (!classId || !component) throw new Error('classId dan component diperlukan.');

  // Verify PIN (teacherPin of class OR adminPin)
  const kelasSh = ss.getSheetByName('Kelas');
  const kelasRows = kelasSh.getDataRange().getValues();
  let classRowIdx = -1;
  let classRow = null;
  for (let i = 1; i < kelasRows.length; i++) {
    if (String(kelasRows[i][0]) === String(classId)) {
      classRowIdx = i + 1;
      classRow = kelasRows[i];
      break;
    }
  }
  if (!classRow) throw new Error('Kelas tidak ditemui dalam Master DB.');

  const expectedTeacherPin = String(classRow[4] || '');
  const expectedAdminPin = String(cfg.adminPin || DEFAULT_CONFIG.adminPin);
  if (expectedTeacherPin && String(teacherPin || '') !== expectedTeacherPin && String(teacherPin || '') !== expectedAdminPin) {
    throw new Error('Kod PIN Guru tidak sah.');
  }

  const nowStr = Utilities.formatDate(new Date(), 'Asia/Kuala_Lumpur', 'yyyy-MM-dd HH:mm:ss');

  // 1. Update Master DB Rekod tab (10 cols)
  const rekodSh = ss.getSheetByName('Rekod');
  const rekodRows = rekodSh.getDataRange().getDisplayValues();
  const indexMap = {};
  const notesByStudent = {};
  for (let i = 1; i < rekodRows.length; i++) {
    const rClassId = rekodRows[i][0];
    const rComp = rekodRows[i][1];
    const rStuKey = rekodRows[i][2];
    const rTopicId = rekodRows[i][3];
    const key = rClassId + '|' + rComp + '|' + rStuKey + '|' + rTopicId;
    indexMap[key] = i + 1;
    if (String(rClassId) === String(classId) && String(rComp) === String(component)) {
      if (!notesByStudent[rStuKey]) notesByStudent[rStuKey] = {};
      if (rekodRows[i][9]) notesByStudent[rStuKey][rTopicId] = String(rekodRows[i][9]);
    }
  }

  const toAppend = [];
  updates.forEach((u) => {
    const k = classId + '|' + component + '|' + u.studentKey + '|' + u.topicId;
    const methodsStr = Array.isArray(u.methods) ? u.methods.join(',') : String(u.methods || '');
    const dateVal = u.assessedDate ? "'" + String(u.assessedDate).replace(/^'/, '') : '';
    const noteVal = u.note ? String(u.note).trim() : '';
    if (!notesByStudent[u.studentKey]) notesByStudent[u.studentKey] = {};
    if (noteVal) {
      notesByStudent[u.studentKey][u.topicId] = noteVal;
    } else {
      delete notesByStudent[u.studentKey][u.topicId];
    }

    const rowVals = [classId, component, u.studentKey, u.topicId, u.tp ? Number(u.tp) : '', methodsStr, nowStr, updatedBy, dateVal, noteVal];
    if (indexMap[k]) {
      rekodSh.getRange(indexMap[k], 1, 1, 10).setValues([rowVals]);
    } else {
      toAppend.push(rowVals);
    }
  });
  if (toAppend.length > 0) {
    rekodSh.getRange(rekodSh.getLastRow() + 1, 1, toAppend.length, 10).setValues(toAppend);
  }

  // 2. Sync straight into the generated Class Google Sheet (Cara B) if it exists
  let sheetSynced = false;
  const classSheetId = String(classRow[5] || '');
  if (classSheetId) {
    try {
      const targetSs = SpreadsheetApp.openById(classSheetId);
      const compSh = targetSs.getSheetByName(component);
      const syllabus = cfg.syllabusJson ? JSON.parse(cfg.syllabusJson) : null;
      const formSpec = syllabus && syllabus[classRow[1]];
      if (compSh && formSpec) {
        syncUpdatesToClassSheet_(compSh, formSpec[component] || [], updates, notesByStudent);
        sheetSynced = true;
      }
    } catch (_) {
      sheetSynced = false;
    }
  }

  return {
    ok: true,
    sheetSynced: sheetSynced,
    savedCount: updates.length,
    updatedAt: nowStr,
  };
}

function syncUpdatesToClassSheet_(compSh, topics, updates, notesByStudent) {
  const dataStartRow = 14;
  const lastRow = compSh.getLastRow();
  if (lastRow < dataStartRow) return;

  const idRows = compSh.getRange(dataStartRow, 1, lastRow - dataStartRow + 1, 4).getDisplayValues();
  const studentRowByKey = {};
  const studentRowByName = {};

  for (let i = 0; i < idRows.length; i++) {
    const bil = String(idRows[i][0] || '').trim();
    const name = String(idRows[i][1] || '').trim().toUpperCase();
    const ic = String(idRows[i][2] || '').trim();
    if (!name && !ic) continue;
    if (ic) studentRowByKey[ic] = dataStartRow + i;
    if (name) studentRowByName[name] = dataStartRow + i;
    if (bil) studentRowByKey['BIL_' + bil] = dataStartRow + i;
  }

  // Support both 3-col layout (TP, KAEDAH, TARIKH) and legacy 2-col layout
  const subHeaderFirst = String(compSh.getRange(13, 7).getDisplayValue() || '').trim().toUpperCase();
  const colsPerTopic = subHeaderFirst === 'TARIKH' ? 3 : 2;
  const summaryCol = 5 + Math.max(1, topics.length) * colsPerTopic;
  const catatanCol = summaryCol + 1;

  const topicIndexMap = {};
  const topicNameById = {};
  topics.forEach((tp, idx) => {
    topicIndexMap[tp.id] = 5 + idx * colsPerTopic;
    topicNameById[tp.id] = tp.name;
  });

  const touchedStudents = {};
  updates.forEach((u) => {
    const colStart = topicIndexMap[u.topicId];
    if (!colStart) return;
    let rowNum = studentRowByKey[u.studentKey] || studentRowByName[String(u.name || '').trim().toUpperCase()];
    if (!rowNum && u.bil) rowNum = studentRowByKey['BIL_' + u.bil];
    if (!rowNum) return;

    const tpVal = u.tp ? Number(u.tp) : '';
    const methodsVal = Array.isArray(u.methods) ? u.methods.join(',') : String(u.methods || '');
    const dateVal = u.assessedDate ? "'" + String(u.assessedDate).replace(/^'/, '') : '';
    if (colsPerTopic === 3) {
      compSh.getRange(rowNum, colStart, 1, 3).setValues([[tpVal, methodsVal, dateVal]]);
    } else {
      compSh.getRange(rowNum, colStart, 1, 2).setValues([[tpVal, methodsVal]]);
    }
    touchedStudents[u.studentKey] = rowNum;
  });

  // Update combined CATATAN column for touched students
  if (notesByStudent) {
    Object.keys(touchedStudents).forEach((sKey) => {
      const rowNum = touchedStudents[sKey];
      const stNotes = notesByStudent[sKey] || {};
      const parts = [];
      topics.forEach((tp) => {
        if (stNotes[tp.id]) {
          parts.push(tp.name + ': ' + stNotes[tp.id]);
        }
      });
      compSh.getRange(rowNum, catatanCol).setValue(parts.join(' | '));
    });
  }
}

function getStudentKey_(st, idx) {
  const ic = String(st.ic || '').trim();
  if (ic) return ic;
  return 'BIL_' + (st.bil || idx + 1);
}

function colToLetter_(col) {
  let letter = '';
  let temp = col;
  while (temp > 0) {
    const rem = (temp - 1) % 26;
    letter = String.fromCharCode(65 + rem) + letter;
    temp = Math.floor((temp - 1) / 26);
  }
  return letter;
}
