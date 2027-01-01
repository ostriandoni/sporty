(() => {
  // Replace with your Supabase Project URL and Publishable Key (sb_publishable_...)
  const SUPABASE_URL = window.__SUPABASE_URL__ || 'https://yavgggmvbkvkguhhnfch.supabase.co';
  const SUPABASE_ANON_KEY = window.__SUPABASE_ANON_KEY__ || 'sb_publishable_VQ2ZIEmAODyBDyy0VExb5A_h8OPl1pi';

  const supabaseClient =
    window.supabase && !SUPABASE_URL.includes('YOUR_PROJECT_REF')
      ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
      : null;

  const SAMPLE_LAPS = [
    { p: '6:12', h: 130, d: 1.0 },
    { p: '6:07', h: 152, d: 1.0 },
    { p: '5:51', h: 154, d: 1.0 },
    { p: '5:39', h: 158, d: 1.0 },
    { p: '5:55', h: 158, d: 1.0 },
    { p: '5:52', h: 154, d: 1.0 },
    { p: '5:55', h: 154, d: 0.09 }
  ];

  const state = {
    authMode: 'login',
    session: null,
    activeTool: null,
    lastDownload: null,
    deferredInstallPrompt: null,
    // Global active file (loaded from landing page)
    activeFile: null,
    activeFileMeta: null,
    originalActiveFile: null,
    originalActiveFileMeta: null,
    pendingTool: null
  };

  const els = {
    authView: document.getElementById('auth-view'),
    appView: document.getElementById('app-view'),
    tabLogin: document.getElementById('tab-login'),
    tabRegister: document.getElementById('tab-register'),
    authForm: document.getElementById('auth-form'),
    authEmail: document.getElementById('auth-email'),
    authPassword: document.getElementById('auth-password'),
    authSubmitBtn: document.getElementById('auth-submit-btn'),
    userEmailBadge: document.getElementById('user-email-badge'),
    btnLogout: document.getElementById('btn-logout'),
    btnInstallPwa: document.getElementById('btn-install-pwa'),
    landingView: document.getElementById('landing-view'),
    workspaceView: document.getElementById('workspace-view'),
    workspaceBadge: document.getElementById('workspace-badge'),
    btnHome: document.getElementById('btn-home'),
    btnBackHome: document.getElementById('btn-back-home'),
    toolSearch: document.getElementById('tool-search'),
    // Landing page file upload elements
    landingFileInput: document.getElementById('landing-file-input'),
    landingDropzone: document.getElementById('landing-dropzone'),
    landingActiveFile: document.getElementById('landing-active-file'),
    landingActiveFilename: document.getElementById('landing-active-filename'),
    landingActiveMeta: document.getElementById('landing-active-meta'),
    landingRevertFile: document.getElementById('landing-revert-file'),
    landingClearFile: document.getElementById('landing-clear-file'),
    landingBtnSample: document.getElementById('landing-btn-sample'),
    toolsGridHint: document.getElementById('tools-grid-hint'),
    panels: {
      adjust: document.getElementById('panel-adjust'),
      phd: document.getElementById('panel-phd'),
      merge: document.getElementById('panel-merge'),
      analyzer: document.getElementById('panel-analyzer'),
      replicator: document.getElementById('panel-replicator'),
      'basic-editor': document.getElementById('panel-basic-editor'),
      'gpx-to-fit': document.getElementById('panel-gpx-to-fit'),
      'gpx-to-png': document.getElementById('panel-gpx-to-png'),
      'fit-to-gpx': document.getElementById('panel-fit-to-gpx'),
      sanitizer: document.getElementById('panel-sanitizer'),
      'privacy-crop': document.getElementById('panel-privacy-crop')
    },
    formAdjust: document.getElementById('form-adjust'),
    adjustFile: document.getElementById('adjust-file'),
    adjustFileMeta: document.getElementById('adjust-file-meta'),
    adjustSeconds: document.getElementById('adjust-seconds'),
    formPhd: document.getElementById('form-phd'),
    phdGpxFile: document.getElementById('phd-gpx-file'),
    phdGpxMeta: document.getElementById('phd-gpx-meta'),
    phdLapsFile: document.getElementById('phd-laps-file'),
    phdLapsJson: document.getElementById('phd-laps-json'),
    lapPace: document.getElementById('lap-pace'),
    lapHr: document.getElementById('lap-hr'),
    lapDist: document.getElementById('lap-dist'),
    btnAddLapRow: document.getElementById('btn-add-lap-row'),
    btnLoadSampleLaps: document.getElementById('btn-load-sample-laps'),
    btnClearLapsJson: document.getElementById('btn-clear-laps-json'),
    formMerge: document.getElementById('form-merge'),
    mergeGpx1: document.getElementById('merge-gpx-1'),
    mergeGpx2: document.getElementById('merge-gpx-2'),
    mergeGpx1Preview: document.getElementById('merge-gpx1-preview'),
    mergeGpx2Preview: document.getElementById('merge-gpx2-preview'),
    mergeStitchPreview: document.getElementById('merge-stitch-preview'),
    stitchLine1: document.getElementById('stitch-line-1'),
    stitchLine2: document.getElementById('stitch-line-2'),
    formReplicator: document.getElementById('form-replicator'),
    repGpxFile: document.getElementById('rep-gpx-file'),
    repGpxMeta: document.getElementById('rep-gpx-meta'),
    repLapCount: document.getElementById('rep-lap-count'),
    repLapsContainer: document.getElementById('rep-laps-container'),
    repBtnApplyFirst: document.getElementById('rep-btn-apply-first'),
    repBtnNegativeSplit: document.getElementById('rep-btn-negative-split'),
    formBasicEditor: document.getElementById('form-basic-editor'),
    beFile: document.getElementById('be-file'),
    beFileMeta: document.getElementById('be-file-meta'),
    beTotalDistance: document.getElementById('be-total-distance'),
    beDistanceHint: document.getElementById('be-distance-hint'),
    beName: document.getElementById('be-name'),
    beType: document.getElementById('be-type'),
    beTrimPreset: document.getElementById('be-trim-preset'),
    beTrimCustom: document.getElementById('be-trim-custom'),
    beTrimHint: document.getElementById('be-trim-hint'),
    beCreatorSelect: document.getElementById('be-creator-select'),
    beCreatorCustom: document.getElementById('be-creator-custom'),
    beBtnLoadOriginal: document.getElementById('be-btn-load-original'),
    beBtnResetAll: document.getElementById('be-btn-reset-all'),
    beBtnAutoName: document.getElementById('be-btn-auto-name'),
    beTimestampSection: document.getElementById('be-timestamp-section') || document.getElementById('be-fit-timestamp-section'),
    beCurrentStart: document.getElementById('be-current-start') || document.getElementById('be-fit-current-start'),
    beNewStart: document.getElementById('be-new-start') || document.getElementById('be-fit-new-start'),
    beTagsSection: document.getElementById('be-tags-section') || document.getElementById('be-gpx-tags-section'),
    gtiGpxFile: document.getElementById('gti-gpx-file'),
    gtiFilename: document.getElementById('gti-filename'),
    gtiPreviewCanvas: document.getElementById('gti-preview-canvas'),
    gtiCanvasCaption: document.getElementById('gti-canvas-caption'),
    gtiResetTransform: document.getElementById('gti-reset-transform'),
    gtiColorBtn: document.getElementById('gti-color-btn'),
    gtiColorSwatch: document.getElementById('gti-color-swatch'),
    gtiColorPopover: document.getElementById('gti-color-popover'),
    gtiColorGrid: document.getElementById('gti-color-grid'),
    gtiThicknessBtn: document.getElementById('gti-thickness-btn'),
    gtiThicknessLabel: document.getElementById('gti-thickness-label'),
    gtiThicknessMenu: document.getElementById('gti-thickness-menu'),
    gtiWhiteOutline: document.getElementById('gti-white-outline'),
    gtiBgFile: document.getElementById('gti-bg-file'),
    gtiRemoveBgBtn: document.getElementById('gti-remove-bg-btn'),
    gtiDownloadBtn: document.getElementById('gti-download-btn'),
    beTrimSection: document.getElementById('be-trim-section'),
    beCreatorSection: document.getElementById('be-creator-section'),
    beElevationSection: document.getElementById('be-elevation-section'),
    beRemoveEle: document.getElementById('be-remove-ele'),

    // GPX to FIT Converter
    formGpxToFit: document.getElementById('form-gpx-to-fit'),
    gfGpxFile: document.getElementById('gf-gpx-file'),
    gfGpxMeta: document.getElementById('gf-gpx-meta'),
    gfActivityType: document.getElementById('gf-activity-type'),
    gfDeviceName: document.getElementById('gf-device-name'),
    gfCustomDeviceContainer: document.getElementById('gf-custom-device-container'),
    gfCustomDevice: document.getElementById('gf-custom-device'),
    // FIT to GPX Converter
    formFitToGpx: document.getElementById('form-fit-to-gpx'),
    fgFitFile: document.getElementById('fg-fit-file'),
    fgFitMeta: document.getElementById('fg-fit-meta'),
    fgActivityName: document.getElementById('fg-activity-name'),
    fgActivityType: document.getElementById('fg-activity-type'),
    fgCreator: document.getElementById('fg-creator'),
    // Sanitizer & Auto-Fixer
    formSanitizer: document.getElementById('form-sanitizer'),
    sanFile: document.getElementById('san-file'),
    sanFileMeta: document.getElementById('san-file-meta'),
    sanMaxSpeed: document.getElementById('san-max-speed'),
    sanFixSpikes: document.getElementById('san-fix-spikes'),
    sanFixTimestamps: document.getElementById('san-fix-timestamps'),
    sanFixElevation: document.getElementById('san-fix-elevation'),
    sanDemLookup: document.getElementById('san-dem-lookup'),
    sanScanBtn: document.getElementById('san-scan-btn'),
    sanReportBox: document.getElementById('san-report-box'),
    sanReportBadge: document.getElementById('san-report-badge'),
    sanReportStats: document.getElementById('san-report-stats'),
    sanReportSamples: document.getElementById('san-report-samples'),
    // Privacy Zone
    formPrivacyCrop: document.getElementById('form-privacy-crop'),
    pcFile: document.getElementById('pc-file'),
    pcFileMeta: document.getElementById('pc-file-meta'),
    pcMode: document.getElementById('pc-mode'),
    pcBasis: document.getElementById('pc-basis'),
    pcStartMeters: document.getElementById('pc-start-meters'),
    pcEndMeters: document.getElementById('pc-end-meters'),
    pcPreviewBox: document.getElementById('pc-preview-box'),
    pcPreviewStats: document.getElementById('pc-preview-stats'),
    pcPreviewBtn: document.getElementById('pc-preview-btn'),
    resultBox: document.getElementById('result-box'),
    resultFilename: document.getElementById('result-filename'),
    resultSummary: document.getElementById('result-summary'),
    btnDownloadResult: document.getElementById('btn-download-result'),
    toastContainer: document.getElementById('toast-container')
  };

  function showToast(message, type = 'info') {
    const colors = {
      info: 'bg-slate-800 border-sky-500/50 text-slate-100',
      success: 'bg-emerald-950/90 border-emerald-500/60 text-emerald-200',
      error: 'bg-rose-950/90 border-rose-500/60 text-rose-200'
    };
    const item = document.createElement('div');
    item.className = `px-4 py-3 rounded-xl border text-xs font-medium shadow-xl transition ${colors[type] || colors.info}`;
    item.textContent = message;
    els.toastContainer.appendChild(item);
    setTimeout(() => {
      item.style.opacity = '0';
      setTimeout(() => item.remove(), 250);
    }, 3500);
  }

  function setAuthMode(mode) {
    state.authMode = mode;
    const activeTabCls = 'py-1.5 text-[13px] font-medium rounded-[6px] bg-white dark:bg-[#18191a] text-slate-900 dark:text-rc-ink border border-slate-200 dark:border-white/10 shadow-sm transition cursor-pointer';
    const inactiveTabCls = 'py-1.5 text-[13px] font-medium rounded-[6px] text-slate-500 dark:text-rc-mute hover:text-slate-900 dark:hover:text-rc-ink border border-transparent transition cursor-pointer';

    if (mode === 'login') {
      els.tabLogin.className = activeTabCls;
      els.tabRegister.className = inactiveTabCls;
      els.authSubmitBtn.textContent = 'Sign In';
      els.authPassword.setAttribute('autocomplete', 'current-password');
    } else {
      els.tabRegister.className = activeTabCls;
      els.tabLogin.className = inactiveTabCls;
      els.authSubmitBtn.textContent = 'Create Account';
      els.authPassword.setAttribute('autocomplete', 'new-password');
    }
  }

  function applyTheme(theme) {
    const isDark = theme === 'dark';
    document.documentElement.classList.toggle('dark', isDark);
    const label = document.getElementById('theme-mode-label');
    if (label) {
      label.textContent = isDark ? 'Dark' : 'Light';
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', isDark ? '#07080a' : '#f8fafc');
    }
    try {
      localStorage.setItem('powergpx-theme', isDark ? 'dark' : 'light');
    } catch { }
    window.dispatchEvent(new CustomEvent('powergpx:theme-changed', { detail: { isDark } }));
  }

  function initTheme() {
    let saved = null;
    try {
      saved = localStorage.getItem('powergpx-theme');
    } catch { }
    if (saved === 'light' || saved === 'dark') {
      applyTheme(saved);
    } else {
      applyTheme(document.documentElement.classList.contains('dark') ? 'dark' : 'light');
    }
  }

  const VALID_TOOLS = ['adjust', 'phd', 'merge', 'analyzer', 'replicator', 'basic-editor', 'gpx-to-fit', 'gpx-to-png', 'fit-to-gpx', 'sanitizer', 'privacy-crop'];

  function isToolCompatible(toolName, isFit) {
    if (!toolName || !els.panels[toolName]) return false;
    if (isFit === null || isFit === undefined) return false;
    if (isFit) {
      return toolName === 'analyzer' || toolName === 'basic-editor' || toolName === 'fit-to-gpx' || toolName === 'sanitizer' || toolName === 'privacy-crop';
    }
    return toolName !== 'fit-to-gpx';
  }

  function getRequestedToolFromURL() {
    const params = new URLSearchParams(window.location.search);
    const paramTool = params.get('tool');
    if (paramTool && VALID_TOOLS.includes(paramTool)) return paramTool;

    const pathSlug = window.location.pathname.replace(/^\/+|\/+$/g, '');
    if (pathSlug && VALID_TOOLS.includes(pathSlug)) return pathSlug;
    return null;
  }

  function renderAuthGate() {
    const loggedIn = Boolean(state.session?.user);
    els.authView.classList.toggle('hidden', loggedIn);
    els.appView.classList.toggle('hidden', !loggedIn);
    if (loggedIn) {
      els.userEmailBadge.textContent = state.session.user.email || 'Authenticated User';
      if (!state.activeTool) {
        const requested = getRequestedToolFromURL();
        if (requested) {
          if (!tryOpenToolWithActiveFile(requested, { updateHistory: false })) {
            showLanding({ updateHistory: true });
          }
        } else {
          showLanding({ updateHistory: false });
        }
      }
    } else {
      state.activeTool = null;
    }
  }

  function showLanding(options = {}) {
    const { updateHistory = true } = options;
    state.activeTool = null;
    els.workspaceView.classList.add('hidden');
    els.landingView.classList.remove('hidden');
    els.resultBox.classList.add('hidden');
    updateLandingUI();

    if (updateHistory) {
      const hasToolUrl = window.location.search.includes('tool=') || getRequestedToolFromURL() !== null;
      if (hasToolUrl) {
        history.pushState({ tool: null }, '', '/');
      }
    }
  }

  function openTool(toolName, options = {}) {
    const { updateHistory = true } = options;
    if (!els.panels[toolName]) return false;

    const isFit = state.activeFile ? state.activeFile.name.toLowerCase().endsWith('.fit') : null;
    if (!state.activeFile || !isToolCompatible(toolName, isFit)) {
      state.pendingTool = toolName;
      showLanding({ updateHistory: true });
      showToast(
        state.activeFile
          ? `This tool needs a GPX file.`
          : `Upload a GPX or FIT file to use this tool.`,
        'info'
      );
      return false;
    }

    state.pendingTool = null;
    state.activeTool = toolName;
    els.landingView.classList.add('hidden');
    els.workspaceView.classList.remove('hidden');
    els.resultBox.classList.add('hidden');

    const labels = {
      adjust: 'TOOL: TIME ADJUST (1 GPX)',
      phd: 'TOOL: PACE x HR x DISTANCE',
      merge: 'TOOL: GPX STITCHER (2 GPX)',
      analyzer: 'TOOL: RUN ANALYZER',
      replicator: 'TOOL: LAP REPLICATOR',
      'basic-editor': 'TOOL: BASIC EDITOR',
      'gpx-to-fit': 'TOOL: GPX TO FIT CONVERTER',
      'gpx-to-png': 'TOOL: GPX TO PNG',
      'fit-to-gpx': 'TOOL: FIT TO GPX CONVERTER',
      sanitizer: 'TOOL: GPX / FIT SANITIZER',
      'privacy-crop': 'TOOL: PRIVACY ZONE'
    };
    els.workspaceBadge.textContent = labels[toolName] || toolName.toUpperCase();

    // AGGRESSIVE panel hiding - use inline styles with !important to override any CSS
    document.querySelectorAll('.tool-panel').forEach((panel) => {
      panel.style.setProperty('display', 'none', 'important');
      panel.classList.add('hidden');
    });
    // Show only the selected panel
    const panelIdMap = {
      'adjust': 'panel-adjust',
      'phd': 'panel-phd',
      'merge': 'panel-merge',
      'analyzer': 'panel-analyzer',
      'replicator': 'panel-replicator',
      'basic-editor': 'panel-basic-editor',
      'gpx-to-fit': 'panel-gpx-to-fit',
      'gpx-to-png': 'panel-gpx-to-png',
      'fit-to-gpx': 'panel-fit-to-gpx',
      sanitizer: 'panel-sanitizer',
      'privacy-crop': 'panel-privacy-crop'
    };
    const activePanel = document.getElementById(panelIdMap[toolName] || 'panel-' + toolName);
    if (activePanel) {
      activePanel.style.removeProperty('display');
      activePanel.classList.remove('hidden');
    }

    if (updateHistory) {
      const targetUrl = `/?tool=${encodeURIComponent(toolName)}`;
      if (window.location.search !== `?tool=${encodeURIComponent(toolName)}`) {
        history.pushState({ tool: toolName }, '', targetUrl);
      }
    }

    window.dispatchEvent(new CustomEvent('powergpx:tool-opened', { detail: { toolName } }));
    return true;
  }

  function tryOpenToolWithActiveFile(toolName, options = {}) {
    if (!state.activeFile) {
      return openTool(toolName, options);
    }
    const isFit = state.activeFile.name.toLowerCase().endsWith('.fit');
    if (!isToolCompatible(toolName, isFit)) {
      return openTool(toolName, options);
    }
    populateToolWithActiveFile(toolName);
    return openTool(toolName, options);
  }

  // Ensure all panels are hidden on initial load
  function initPanels() {
    document.querySelectorAll('.tool-panel').forEach((panel) => {
      panel.style.setProperty('display', 'none', 'important');
      panel.classList.add('hidden');
    });
  }
  initPanels();

  async function inspectGPXFile(file) {
    if (!file) return null;
    const text = await file.text();
    const matches = [...text.matchAll(/<time\b[^>]*>([\s\S]*?)<\/time>/gi)];
    const validTimes = matches
      .map((m) => m[1].trim())
      .filter((t) => !Number.isNaN(Date.parse(t)));

    return {
      name: file.name,
      sizeKb: (file.size / 1024).toFixed(1),
      timeCount: validTimes.length,
      startTime: validTimes[0] || null,
      endTime: validTimes[validTimes.length - 1] || null
    };
  }

  async function updateMergePreview() {
    const f1 = els.mergeGpx1?.files?.[0] || state.activeFile;
    const f2 = els.mergeGpx2.files?.[0];

    if (f1) {
      const info1 = await inspectGPXFile(f1);
      els.mergeGpx1Preview.textContent = `${info1.name} • Points: ${info1.timeCount} | End: ${info1.endTime || 'N/A'}`;
    } else {
      els.mergeGpx1Preview.textContent = '';
    }

    if (f2) {
      const info2 = await inspectGPXFile(f2);
      els.mergeGpx2Preview.textContent = `Points: ${info2.timeCount} | Start: ${info2.startTime || 'N/A'}`;
    } else {
      els.mergeGpx2Preview.textContent = '';
    }

    if (f1 && f2) {
      const info1 = await inspectGPXFile(f1);
      const info2 = await inspectGPXFile(f2);
      if (info1?.endTime) {
        const nextStartIso = new Date(Date.parse(info1.endTime) + 1000)
          .toISOString()
          .replace(/\.\d{3}Z$/, 'Z');
        els.mergeStitchPreview.classList.remove('hidden');
        els.stitchLine1.textContent = `GPX 1 End Time : ${info1.endTime} (GPX 2 Orig Start: ${info2?.startTime || '-'})`;
        els.stitchLine2.textContent = `GPX 2 New Start: ${nextStartIso} (+1s from GPX 1 end)`;
      }
    } else {
      els.mergeStitchPreview.classList.add('hidden');
    }
  }

  function showResult(filename, summaryObj, xmlContent, binaryBlob = null) {
    state.lastDownload = { filename, xmlContent, binaryBlob };
    els.resultFilename.textContent = `Output file: ${filename}`;
    els.resultSummary.textContent = JSON.stringify(summaryObj, null, 2);

    const isFitOutput = filename.toLowerCase().endsWith('.fit');
    els.btnDownloadResult.textContent = isFitOutput ? 'Download (.fit)' : 'Download (.gpx)';

    const btnAnalyze = document.getElementById('btn-analyze-result');
    if (btnAnalyze) {
      const canAnalyze = isFitOutput ? Boolean(binaryBlob) : Boolean(xmlContent);
      btnAnalyze.classList.toggle('hidden', !canAnalyze);
    }

    // Add "Set as Active File" button to result box
    let btnSetActive = document.getElementById('btn-set-active-result');
    if (!btnSetActive) {
      btnSetActive = document.createElement('button');
      btnSetActive.id = 'btn-set-active-result';
      btnSetActive.type = 'button';
      btnSetActive.className = 'mt-3 px-4 py-2 rounded-lg text-sm font-medium bg-slate-700 hover:bg-slate-600 text-white transition cursor-pointer';
      btnSetActive.textContent = '✅ Set as Active File';
      els.resultBox.appendChild(btnSetActive);
    }
    btnSetActive.onclick = async () => {
      const blob = binaryBlob || new Blob([xmlContent], { type: isFitOutput ? 'application/octet-stream' : 'application/gpx+xml' });
      const file = new File([blob], filename, { type: blob.type });
      if (!state.originalActiveFile && state.activeFile) {
        state.originalActiveFile = state.activeFile;
        state.originalActiveFileMeta = state.activeFileMeta;
      }
      const meta = await loadActiveFileMeta(file);
      state.activeFileMeta = meta;
      setActiveFile(file, isFitOutput);
      showToast('Result set as active file.', 'success');
    };

    els.resultBox.classList.remove('hidden');
    els.resultBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  // ========== ACTIVE FILE MANAGEMENT & INDEXEDDB PERSISTENCE ==========
  function openActiveFileDB() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) return reject(new Error('IndexedDB unavailable'));
      const req = indexedDB.open('powergpx-active-file-db', 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('files')) {
          db.createObjectStore('files');
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  function getLocalDateKey(date = new Date()) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  async function saveActiveFileToDB() {
    try {
      const db = await openActiveFileDB();
      const tx = db.transaction('files', 'readwrite');
      const store = tx.objectStore('files');
      store.put({
        file: state.activeFile,
        meta: state.activeFileMeta,
        originalFile: state.originalActiveFile,
        originalMeta: state.originalActiveFileMeta,
        savedDate: getLocalDateKey()
      }, 'current');
    } catch { }
  }

  async function loadActiveFileFromDB() {
    try {
      const db = await openActiveFileDB();
      return await new Promise((resolve) => {
        const tx = db.transaction('files', 'readonly');
        const req = tx.objectStore('files').get('current');
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      });
    } catch {
      return null;
    }
  }

  async function clearActiveFileFromDB() {
    try {
      const db = await openActiveFileDB();
      const tx = db.transaction('files', 'readwrite');
      tx.objectStore('files').delete('current');
    } catch { }
  }

  function updateLandingUI() {
    const hasFile = Boolean(state.activeFile);
    const isFit = hasFile ? state.activeFile.name.toLowerCase().endsWith('.fit') : null;

    if (els.landingDropzone) {
      els.landingDropzone.classList.toggle('hidden', hasFile);
    }

    if (els.landingActiveFile) {
      els.landingActiveFile.classList.toggle('hidden', !hasFile);
    }

    if (hasFile && els.landingActiveFilename && els.landingActiveMeta) {
      els.landingActiveFilename.textContent = state.activeFile.name;
      const parts = [];
      if (state.activeFileMeta) {
        const m = state.activeFileMeta;
        if (m.distanceKm) parts.push(`${m.distanceKm.toFixed(2)} km`);
        if (m.type) parts.push(m.type.charAt(0).toUpperCase() + m.type.slice(1));
        if (m.startTime) {
          parts.push(new Date(m.startTime).toLocaleDateString(undefined, {
            weekday: 'short',
            month: 'short',
            day: 'numeric',
            year: 'numeric'
          }));
        }
      }
      els.landingActiveMeta.textContent = parts.join(' • ') || (isFit ? 'FIT file' : 'GPX file');
    }

    if (els.landingRevertFile) {
      els.landingRevertFile.classList.toggle('hidden', !(hasFile && state.originalActiveFile));
    }

    if (els.toolsGridHint) {
      els.toolsGridHint.classList.toggle('hidden', hasFile);
    }

    // Update all 7 tool cards in #tools-grid
    document.querySelectorAll('#tools-grid .tool-card').forEach((card) => {
      const tool = card.getAttribute('data-open-tool');
      const reasonEl = card.querySelector('.tool-card-reason');

      let disabled = false;
      let reason = '';

      if (!hasFile) {
        disabled = true;
      } else if (!isToolCompatible(tool, isFit)) {
        disabled = true;
        reason = isFit ? 'Needs GPX' : 'Needs FIT';
      }

      card.disabled = disabled;
      card.setAttribute('aria-disabled', String(disabled));
      card.tabIndex = disabled ? -1 : 0;
      card.classList.toggle('opacity-45', disabled);
      card.classList.toggle('cursor-not-allowed', disabled);
      card.classList.toggle('cursor-pointer', !disabled);
      card.classList.toggle('pointer-events-none', disabled);

      if (reasonEl) {
        reasonEl.textContent = reason;
        reasonEl.classList.toggle('hidden', !reason);
      }
    });
  }

  function setActiveFile(file, isFit = null) {
    if (!file) {
      clearActiveFile();
      return;
    }

    state.activeFile = file;
    updateLandingUI();
    saveActiveFileToDB();
  }

  function clearActiveFile() {
    state.activeFile = null;
    state.activeFileMeta = null;
    state.originalActiveFile = null;
    state.originalActiveFileMeta = null;
    state.pendingTool = null;

    if (els.landingActiveFilename) els.landingActiveFilename.textContent = '';
    if (els.landingActiveMeta) els.landingActiveMeta.textContent = '';

    clearActiveFileFromDB();
    try {
      localStorage.removeItem('powergpx-active-file-meta');
    } catch { }

    window.dispatchEvent(new CustomEvent('powergpx:clear-active-file'));
    updateLandingUI();
  }

  async function loadActiveFileMeta(file) {
    // Inspect file to get metadata
    if (!file) return null;

    const isFit = file.name.toLowerCase().endsWith('.fit');

    try {
      if (isFit) {
        const formData = new FormData();
        formData.append('gpx', file);
        formData.append('inspectOnly', 'true');
        const res = await fetch('/api/basic-editor', { method: 'POST', body: formData });
        if (res.ok) {
          const data = await res.json();
          if (data.ok && data.fitInfo) {
            return {
              name: data.fitInfo.name || '',
              type: data.fitInfo.sport || '',
              creator: data.fitInfo.creator || '',
              distanceKm: Number(data.fitInfo.totalDistanceKm || 0),
              startTime: data.fitInfo.earliestTimestamp || null,
              endTime: data.fitInfo.endTimestamp || null,
              isFit: true,
              fitInfo: data.fitInfo
            };
          }
        }
      } else {
        // GPX inspection
        const text = await file.text();
        const matches = [...text.matchAll(/<time\b[^>]*>([\s\S]*?)<\/time>/gi)];
        const validTimes = matches.map(m => m[1].trim()).filter(t => !Number.isNaN(Date.parse(t)));

        const parser = new DOMParser();
        const xmlDoc = parser.parseFromString(text, 'application/xml');
        const trkpts = Array.from(xmlDoc.querySelectorAll('trkpt'));
        let totalDist = 0, prevLat = null, prevLon = null;
        for (const pt of trkpts) {
          const lat = parseFloat(pt.getAttribute('lat'));
          const lon = parseFloat(pt.getAttribute('lon'));
          if (!Number.isNaN(lat) && !Number.isNaN(lon)) {
            if (prevLat !== null) {
              const R = 6371000;
              const toRad = (d) => (d * Math.PI) / 180;
              const dLat = toRad(lat - prevLat);
              const dLon = toRad(lon - prevLon);
              const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(prevLat)) * Math.cos(toRad(lat)) * Math.sin(dLon / 2) ** 2;
              totalDist += R * (2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
            }
            prevLat = lat;
            prevLon = lon;
          }
        }

        const nameEl = xmlDoc.querySelector('trk > name') || xmlDoc.querySelector('metadata > name');
        const typeEl = xmlDoc.querySelector('trk > type');
        const creatorAttr = xmlDoc.querySelector('gpx')?.getAttribute('creator');

        return {
          name: nameEl?.textContent?.trim() || '',
          type: typeEl?.textContent?.trim() || '',
          creator: creatorAttr || '',
          distanceKm: totalDist / 1000,
          startTime: validTimes[0] || null,
          endTime: validTimes[validTimes.length - 1] || null,
          isFit: false,
          timeCount: validTimes.length
        };
      }
    } catch (err) {
      console.warn('Failed to load active file meta:', err);
    }
    return null;
  }

  async function handleLandingFileUpload(file) {
    if (!file) return;

    const isFit = file.name.toLowerCase().endsWith('.fit');
    showToast(`Loading ${isFit ? 'FIT' : 'GPX'} file...`, 'info');

    // Fresh upload resets any previous "original" backup
    state.originalActiveFile = null;
    state.originalActiveFileMeta = null;

    const meta = await loadActiveFileMeta(file);
    state.activeFileMeta = meta;

    setActiveFile(file, isFit);
    showToast(`${file.name} loaded as active file.`, 'success');

    if (state.pendingTool) {
      const pending = state.pendingTool;
      if (isToolCompatible(pending, isFit)) {
        tryOpenToolWithActiveFile(pending, { updateHistory: true });
      } else {
        state.pendingTool = null;
        showToast(`${pending} needs a GPX file.`, 'info');
      }
    }
  }

  function populateToolWithActiveFile(toolName) {
    if (!state.activeFile) {
      showToast('No active file selected.', 'error');
      return false;
    }

    const isFit = state.activeFile.name.toLowerCase().endsWith('.fit');
    const file = state.activeFile;

    switch (toolName) {
      case 'basic-editor':
        // Populate Basic Editor file input
        if (els.beFile) {
          const dt = new DataTransfer();
          dt.items.add(file);
          els.beFile.files = dt.files;
          // Trigger change event to inspect
          els.beFile.dispatchEvent(new Event('change', { bubbles: true }));
        }
        break;
      case 'analyzer':
        // Run Analyzer - dispatch custom event for analyzer.js to handle
        if (isFit) {
          window.dispatchEvent(new CustomEvent('powergpx:load-fit-blob', {
            detail: { blob: state.activeFile, filename: state.activeFile.name }
          }));
        } else {
          // For GPX, we need to read as text first
          file.text().then(xml => {
            window.dispatchEvent(new CustomEvent('powergpx:load-gpx-xml', {
              detail: { xml, filename: state.activeFile.name }
            }));
          });
        }
        break;
      case 'gpx-to-fit':
        if (els.gfGpxFile) {
          const dt = new DataTransfer();
          dt.items.add(file);
          els.gfGpxFile.files = dt.files;
          els.gfGpxFile.dispatchEvent(new Event('change', { bubbles: true }));
        }
        break;
      case 'gpx-to-png':
        loadGpxToImageFile(file);
        break;
      case 'fit-to-gpx':
        if (els.fgFitFile) {
          const dt = new DataTransfer();
          dt.items.add(file);
          els.fgFitFile.files = dt.files;
          els.fgFitFile.dispatchEvent(new Event('change', { bubbles: true }));
        }
        break;
      case 'sanitizer':
        if (els.sanFile) {
          const dt = new DataTransfer();
          dt.items.add(file);
          els.sanFile.files = dt.files;
          els.sanFile.dispatchEvent(new Event('change', { bubbles: true }));
        }
        break;
      case 'privacy-crop':
        if (els.pcFile) {
          const dt = new DataTransfer();
          dt.items.add(file);
          els.pcFile.files = dt.files;
          els.pcFile.dispatchEvent(new Event('change', { bubbles: true }));
        }
        break;
      case 'adjust':
        if (els.adjustFile) {
          const dt = new DataTransfer();
          dt.items.add(file);
          els.adjustFile.files = dt.files;
          els.adjustFile.dispatchEvent(new Event('change', { bubbles: true }));
        }
        break;
      case 'replicator':
        if (els.repGpxFile) {
          const dt = new DataTransfer();
          dt.items.add(file);
          els.repGpxFile.files = dt.files;
          els.repGpxFile.dispatchEvent(new Event('change', { bubbles: true }));
        }
        break;
      case 'phd':
        if (els.phdGpxFile) {
          const dt = new DataTransfer();
          dt.items.add(file);
          els.phdGpxFile.files = dt.files;
          els.phdGpxFile.dispatchEvent(new Event('change', { bubbles: true }));
        }
        break;
      case 'merge':
        // Merge needs 2 files - fill first slot
        if (els.mergeGpx1) {
          const dt = new DataTransfer();
          dt.items.add(file);
          els.mergeGpx1.files = dt.files;
          els.mergeGpx1.dispatchEvent(new Event('change', { bubbles: true }));
        }
        break;
    }
    return true;
  }

  async function restoreActiveFileFromStorage() {
    const saved = await loadActiveFileFromDB();
    if (saved && saved.file) {
      if (saved.savedDate !== getLocalDateKey()) {
        await clearActiveFileFromDB();
        try {
          localStorage.removeItem('powergpx-active-file-meta');
        } catch { }
      } else {
        state.activeFile = saved.file;
        state.activeFileMeta = saved.meta || null;
        state.originalActiveFile = saved.originalFile || null;
        state.originalActiveFileMeta = saved.originalMeta || null;
      }
    }
    updateLandingUI();
  }

  async function postFormData(endpoint, formData) {
    const res = await fetch(endpoint, {
      method: 'POST',
      body: formData
    });
    const rawText = await res.text();
    let data;
    try {
      data = JSON.parse(rawText);
    } catch {
      throw new Error(rawText ? `Server error (${res.status}): ${rawText.slice(0, 140)}` : `Request failed (${res.status})`);
    }
    if (!res.ok || !data.ok) {
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    return data;
  }

  function applyDetectedMetadataToForm(info) {
    // 1. Auto-fill Activity Name
    if (els.beName) {
      els.beName.value = info.originalName || '';
    }

    // 2. Auto-fill Activity Type (cocokkan dengan opsi dropdown)
    if (els.beType) {
      const normalizedType = (info.originalType || '').toLowerCase().trim();
      const typeMatch = Array.from(els.beType.options).find(
        (opt) => opt.value.toLowerCase() === normalizedType
      );
      els.beType.value = typeMatch ? typeMatch.value : '';
    }

    // 3. Auto-fill Creator / Device Name (pilih di dropdown jika ada, atau isi ke Custom jika tidak ada)
    if (els.beCreatorSelect && els.beCreatorCustom) {
      const detectedCreator = (info.originalCreator || '').trim();
      if (!detectedCreator) {
        els.beCreatorSelect.value = '';
        els.beCreatorCustom.value = '';
      } else {
        const creatorMatch = Array.from(els.beCreatorSelect.options).find(
          (opt) => opt.value.toLowerCase() === detectedCreator.toLowerCase()
        );
        if (creatorMatch) {
          els.beCreatorSelect.value = creatorMatch.value;
          els.beCreatorCustom.value = creatorMatch.value;
        } else {
          els.beCreatorSelect.value = '';
          els.beCreatorCustom.value = detectedCreator;
        }
      }
    }
  }

  function bindEvents() {
    els.tabLogin.addEventListener('click', () => setAuthMode('login'));
    els.tabRegister.addEventListener('click', () => setAuthMode('register'));

    els.authForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = els.authEmail.value.trim();
      const password = els.authPassword.value;

      if (!supabaseClient) {
        showToast('Configure SUPABASE_URL and SUPABASE_ANON_KEY in app.js first.', 'error');
        return;
      }

      els.authSubmitBtn.disabled = true;
      try {
        if (state.authMode === 'login') {
          const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
          if (error) throw error;
          state.session = data.session;
          showToast('Signed in successfully.', 'success');
          renderAuthGate();
        } else {
          const { data, error } = await supabaseClient.auth.signUp({ email, password });
          if (error) throw error;
          if (data.session) {
            state.session = data.session;
            showToast('Account created and signed in.', 'success');
            renderAuthGate();
          } else {
            showToast('Registration successful. Check your email to verify.', 'info');
            setAuthMode('login');
          }
        }
      } catch (err) {
        showToast(err.message || 'Authentication failed.', 'error');
      } finally {
        els.authSubmitBtn.disabled = false;
      }
    });

    els.btnLogout.addEventListener('click', async () => {
      document.getElementById('user-menu-dropdown')?.classList.add('hidden');
      document.getElementById('btn-user-menu')?.setAttribute('aria-expanded', 'false');
      if (supabaseClient) {
        await supabaseClient.auth.signOut();
      }
      state.session = null;
      renderAuthGate();
      showToast('Signed out.', 'info');
    });

    const userMenuBtn = document.getElementById('btn-user-menu');
    const userMenuDropdown = document.getElementById('user-menu-dropdown');
    const userMenuWrapper = document.getElementById('user-menu-wrapper');

    function setUserMenuOpen(isOpen) {
      if (!userMenuDropdown || !userMenuBtn) return;
      userMenuDropdown.classList.toggle('hidden', !isOpen);
      userMenuBtn.setAttribute('aria-expanded', String(isOpen));
    }

    userMenuBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      const isCurrentlyHidden = userMenuDropdown?.classList.contains('hidden');
      setUserMenuOpen(Boolean(isCurrentlyHidden));
    });

    document.addEventListener('click', (e) => {
      if (userMenuWrapper && !userMenuWrapper.contains(e.target)) {
        setUserMenuOpen(false);
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') setUserMenuOpen(false);
    });

    els.btnHome.addEventListener('click', () => showLanding({ updateHistory: true }));
    els.btnBackHome.addEventListener('click', () => showLanding({ updateHistory: true }));

    window.addEventListener('popstate', () => {
      const requested = getRequestedToolFromURL();
      if (requested) {
        tryOpenToolWithActiveFile(requested, { updateHistory: false });
      } else {
        showLanding({ updateHistory: false });
      }
    });

    document.querySelectorAll('#tools-grid [data-open-tool]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.disabled || btn.getAttribute('aria-disabled') === 'true') return;
        const toolName = btn.getAttribute('data-open-tool');
        tryOpenToolWithActiveFile(toolName, { updateHistory: true });
      });
    });

    // Landing page file upload handlers
    if (els.landingFileInput) {
      els.landingFileInput.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (file) {
          await handleLandingFileUpload(file);
        }
        e.target.value = '';
      });
    }

    if (els.landingBtnSample) {
      els.landingBtnSample.addEventListener('click', async () => {
        const sampleXml = window.PowerGPXAnalyzer?.generateSampleGPX?.();
        if (!sampleXml) {
          return showToast('Sample run generator unavailable.', 'error');
        }
        const sampleFile = new File([sampleXml], 'Morning_Tempo_Run.gpx', { type: 'application/gpx+xml' });
        await handleLandingFileUpload(sampleFile);
      });
    }

    if (els.landingRevertFile) {
      els.landingRevertFile.addEventListener('click', () => {
        if (!state.originalActiveFile) return;
        state.activeFile = state.originalActiveFile;
        state.activeFileMeta = state.originalActiveFileMeta;
        state.originalActiveFile = null;
        state.originalActiveFileMeta = null;
        setActiveFile(state.activeFile);
        showToast('Reverted to original active file.', 'info');
      });
    }

    if (els.landingDropzone) {
      els.landingDropzone.addEventListener('dragover', (e) => {
        e.preventDefault();
        els.landingDropzone.classList.add('border-slate-500', 'dark:border-white/40', 'bg-slate-100', 'dark:bg-rc-elevated');
      });
      els.landingDropzone.addEventListener('dragleave', () => {
        els.landingDropzone.classList.remove('border-slate-500', 'dark:border-white/40', 'bg-slate-100', 'dark:bg-rc-elevated');
      });
      els.landingDropzone.addEventListener('drop', async (e) => {
        e.preventDefault();
        els.landingDropzone.classList.remove('border-slate-500', 'dark:border-white/40', 'bg-slate-100', 'dark:bg-rc-elevated');
        const file = e.dataTransfer.files?.[0];
        if (file) {
          els.landingFileInput.files = e.dataTransfer.files;
          await handleLandingFileUpload(file);
        }
      });
    }

    if (els.landingClearFile) {
      els.landingClearFile.addEventListener('click', () => {
        clearActiveFile();
        if (els.landingFileInput) els.landingFileInput.value = '';
        showToast('Active file cleared.', 'info');
      });
    }

    els.toolSearch.addEventListener('input', () => {
      const q = els.toolSearch.value.trim().toLowerCase();
      document.querySelectorAll('.tool-card').forEach((card) => {
        const match = card.textContent.toLowerCase().includes(q);
        card.classList.toggle('hidden', !match);
      });
    });

    // Adjust events
    els.adjustFile.addEventListener('change', async () => {
      const file = els.adjustFile.files?.[0];
      const info = await inspectGPXFile(file);
      els.adjustFileMeta.textContent = info
        ? `${info.name} (${info.sizeKb} KB) • ${info.timeCount} time points`
        : '';
      if (file) setActiveFile(file, false);
    });

    els.formAdjust.addEventListener('submit', async (e) => {
      e.preventDefault();
      const file = els.adjustFile?.files?.[0] || state.activeFile;
      if (!file) return showToast('Please select a GPX file first.', 'error');

      try {
        showToast('Running Time Adjust...', 'info');
        const fd = new FormData();
        fd.append('gpx', file);
        fd.append('adjustment', els.adjustSeconds.value);
        const data = await postFormData('/api/adjust', fd);
        showResult(data.filename, data.summary, data.xml);
        showToast('Time Adjust completed.', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    // PHD Unified events
    els.phdGpxFile.addEventListener('change', async () => {
      const file = els.phdGpxFile.files?.[0];
      const info = await inspectGPXFile(file);
      els.phdGpxMeta.textContent = info
        ? `${info.name} (${info.sizeKb} KB) • ${info.timeCount} time points`
        : '';
      if (file) setActiveFile(file, false);
    });

    els.phdLapsFile.addEventListener('change', async () => {
      const f = els.phdLapsFile.files?.[0];
      if (!f) return;
      try {
        const txt = await f.text();
        const parsed = JSON.parse(txt);
        els.phdLapsJson.value = JSON.stringify(parsed, null, 2);
        showToast(`Loaded ${parsed.length} laps from ${f.name}`, 'success');
      } catch {
        showToast('Invalid laps JSON file.', 'error');
      }
    });

    els.btnLoadSampleLaps.addEventListener('click', () => {
      els.phdLapsJson.value = JSON.stringify(SAMPLE_LAPS, null, 2);
      showToast('Sample laps loaded.', 'info');
    });

    els.btnClearLapsJson.addEventListener('click', () => {
      els.phdLapsJson.value = '';
      els.phdLapsJson.focus();
      showToast('Laps JSON cleared.', 'info');
    });

    els.btnAddLapRow.addEventListener('click', () => {
      const p = els.lapPace.value.trim();
      const h = Number(els.lapHr.value);
      const d = Number(els.lapDist.value);
      if (!/^\d{1,3}:\d{2}$/.test(p) || !h || !d) {
        return showToast('Enter valid Pace (mm:ss), HR, and Distance (km).', 'error');
      }
      try {
        const current = JSON.parse(els.phdLapsJson.value || '[]');
        current.push({ p, h, d });
        els.phdLapsJson.value = JSON.stringify(current, null, 2);
        els.lapPace.value = '';
        els.lapHr.value = '';
        els.lapDist.value = '';
        showToast('Lap row added to JSON.', 'success');
      } catch {
        showToast('Current JSON is invalid.', 'error');
      }
    });

    els.formPhd.addEventListener('submit', async (e) => {
      e.preventDefault();
      const gpxFile = els.phdGpxFile?.files?.[0] || state.activeFile;
      if (!gpxFile) return showToast('Please select a GPX file first.', 'error');

      try {
        JSON.parse(els.phdLapsJson.value);
      } catch {
        return showToast('Invalid laps JSON format.', 'error');
      }

      try {
        showToast('Running PHD GPX...', 'info');
        const fd = new FormData();
        fd.append('gpx', gpxFile);
        fd.append('laps', els.phdLapsJson.value);
        const data = await postFormData('/api/phd', fd);
        showResult(data.filename, data.summary, data.xml);
        showToast('PHD GPX completed.', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    // Merge / Stitcher events
    els.mergeGpx1.addEventListener('change', () => {
      updateMergePreview();
      const file = els.mergeGpx1.files?.[0];
      if (file) setActiveFile(file, false);
    });
    els.mergeGpx2.addEventListener('change', () => {
      updateMergePreview();
      const file = els.mergeGpx2.files?.[0];
      if (file) setActiveFile(file, false);
    });

    els.formMerge.addEventListener('submit', async (e) => {
      e.preventDefault();
      const f1 = els.mergeGpx1?.files?.[0] || state.activeFile;
      const f2 = els.mergeGpx2.files?.[0];
      if (!f1 || !f2) return showToast('Please upload GPX File 2 to stitch.', 'error');

      try {
        showToast('Stitching GPX 1 & GPX 2...', 'info');
        const fd = new FormData();
        fd.append('gpx1', f1);
        fd.append('gpx2', f2);
        const data = await postFormData('/api/merge', fd);
        showResult(data.filename, data.summary, data.xml);
        showToast('GPX stitch completed.', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    // Download result
    els.btnDownloadResult.addEventListener('click', () => {
      if (!state.lastDownload) return;
      const blob =
        state.lastDownload.binaryBlob ||
        new Blob([state.lastDownload.xmlContent], { type: 'application/gpx+xml' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = state.lastDownload.filename;
      a.click();
      URL.revokeObjectURL(url);
    });

    // Analyze result directly in Run Analyzer
    document.getElementById('btn-analyze-result')?.addEventListener('click', () => {
      if (!state.lastDownload) return;
      const { xmlContent, filename, binaryBlob } = state.lastDownload;
      const isFit = filename?.toLowerCase().endsWith('.fit') && binaryBlob;
      if (!isFit && !xmlContent) return;

      openTool('analyzer');
      requestAnimationFrame(() => {
        if (isFit) {
          window.dispatchEvent(new CustomEvent('powergpx:load-fit-blob', {
            detail: { blob: binaryBlob, filename }
          }));
        } else {
          window.dispatchEvent(new CustomEvent('powergpx:load-gpx-xml', {
            detail: { xml: xmlContent, filename }
          }));
        }
      });
    });

    // PWA Install prompt
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      state.deferredInstallPrompt = e;
      els.btnInstallPwa.classList.remove('hidden');
    });

    els.btnInstallPwa.addEventListener('click', async () => {
      if (!state.deferredInstallPrompt) return;
      state.deferredInstallPrompt.prompt();
      await state.deferredInstallPrompt.userChoice;
      state.deferredInstallPrompt = null;
      els.btnInstallPwa.classList.add('hidden');
    });

    document.getElementById('btn-theme-toggle')?.addEventListener('click', () => {
      const next = document.documentElement.classList.contains('dark') ? 'light' : 'dark';
      applyTheme(next);
    });

    // Lap Replicator events
    let repDefaultPace = '6:00';
    let repDefaultHr = 145;

    function getReplicatorRowValues() {
      if (!els.repLapsContainer) return [];
      const rows = Array.from(els.repLapsContainer.querySelectorAll('[data-rep-lap]'));
      return rows.map((row) => ({
        p: row.querySelector('.rep-pace-input')?.value?.trim() || repDefaultPace,
        h: row.querySelector('.rep-hr-input')?.value?.trim() || String(repDefaultHr)
      }));
    }

    function renderReplicatorRows(count, forceDefaults = false) {
      if (!els.repLapsContainer) return;
      const n = Math.max(1, Math.min(50, Number(count) || 1));
      const existing = forceDefaults ? [] : getReplicatorRowValues();
      const html = [];
      for (let i = 0; i < n; i++) {
        const paceVal = existing[i]?.p || repDefaultPace;
        const hrVal = existing[i]?.h || String(repDefaultHr);
        html.push(`
          <div data-rep-lap="${i}" class="grid grid-cols-12 gap-2.5 items-center">
            <div class="col-span-12 sm:col-span-2 text-xs font-bold text-slate-700 dark:text-slate-300">
              Lap #${i + 1}
            </div>
            <div class="col-span-6 sm:col-span-5">
              <label class="block text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-1">Avg Pace (mm:ss /km)</label>
              <input type="text" required pattern="\\d{1,3}:\\d{2}" value="${paceVal}" placeholder="6:00"
                class="rep-pace-input w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500" />
            </div>
            <div class="col-span-6 sm:col-span-5">
              <label class="block text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-1">Avg HR (bpm)</label>
              <input type="number" required min="26" max="244" value="${hrVal}" placeholder="145"
                class="rep-hr-input w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500" />
            </div>
          </div>
        `);
      }
      els.repLapsContainer.innerHTML = html.join('');
    }

    function haversineMetersSimple(lat1, lon1, lat2, lon2) {
      const R = 6371000;
      const toRad = (d) => (d * Math.PI) / 180;
      const dLat = toRad(lat2 - lat1);
      const dLon = toRad(lon2 - lon1);
      const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
      return R * (2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
    }

    els.repLapCount?.addEventListener('input', () => {
      renderReplicatorRows(els.repLapCount.value);
    });

    // Helper: convert pace string (mm:ss) to total seconds
    function paceToSeconds(paceStr) {
      const [m, s] = paceStr.split(':').map(Number);
      return m * 60 + s;
    }
    // Helper: convert seconds to pace string (mm:ss)
    function secondsToPace(totalSec) {
      const m = Math.floor(totalSec / 60);
      const s = totalSec % 60;
      return `${m}:${String(s).padStart(2, '0')}`;
    }

    // Apply Lap 1 to All
    els.repBtnApplyFirst?.addEventListener('click', () => {
      const rows = Array.from(els.repLapsContainer?.querySelectorAll('[data-rep-lap]') || []);
      if (rows.length < 2) return showToast('Need at least 2 laps to apply.', 'info');
      const firstPace = rows[0]?.querySelector('.rep-pace-input')?.value?.trim();
      const firstHr = rows[0]?.querySelector('.rep-hr-input')?.value?.trim();
      if (!firstPace || !firstHr) return showToast('Lap 1 must have pace and HR filled.', 'error');
      rows.forEach((row, i) => {
        if (i === 0) return;
        row.querySelector('.rep-pace-input').value = firstPace;
        row.querySelector('.rep-hr-input').value = firstHr;
      });
      showToast(`Applied Lap 1 values (${firstPace}/km, ${firstHr} bpm) to all ${rows.length} laps.`, 'success');
    });

    // Negative Split Generator: each lap faster by -5s/km, HR +2 bpm
    els.repBtnNegativeSplit?.addEventListener('click', () => {
      const rows = Array.from(els.repLapsContainer?.querySelectorAll('[data-rep-lap]') || []);
      if (rows.length < 2) return showToast('Need at least 2 laps for negative splits.', 'info');
      const firstPace = rows[0]?.querySelector('.rep-pace-input')?.value?.trim();
      const firstHr = rows[0]?.querySelector('.rep-hr-input')?.value?.trim();
      if (!firstPace || !firstHr) return showToast('Lap 1 must have pace and HR filled to generate negative splits.', 'error');
      const baseSec = paceToSeconds(firstPace);
      const baseHr = Number(firstHr);
      rows.forEach((row, i) => {
        const targetSec = baseSec - i * 5; // -5s/km per lap
        const targetHr = baseHr + i * 2;   // +2 bpm per lap
        row.querySelector('.rep-pace-input').value = secondsToPace(targetSec);
        row.querySelector('.rep-hr-input').value = String(targetHr);
      });
      showToast(`Generated negative splits: -5s/km & +2 bpm per lap from Lap 1 (${firstPace}/km, ${firstHr} bpm).`, 'success');
    });

    els.repGpxFile?.addEventListener('change', async () => {
      const file = els.repGpxFile.files?.[0];
      if (!file) {
        if (els.repGpxMeta) els.repGpxMeta.textContent = '';
        return;
      }
      try {
        const text = await file.text();
        const xmlDoc = new DOMParser().parseFromString(text, 'application/xml');
        const trkpts = Array.from(xmlDoc.querySelectorAll('trkpt'));
        let distM = 0;
        let prevLat = null;
        let prevLon = null;
        let firstMs = null;
        let lastMs = null;
        let hrSum = 0;
        let hrCount = 0;

        for (const pt of trkpts) {
          const lat = parseFloat(pt.getAttribute('lat'));
          const lon = parseFloat(pt.getAttribute('lon'));
          if (!Number.isNaN(lat) && !Number.isNaN(lon)) {
            if (prevLat !== null) distM += haversineMetersSimple(prevLat, prevLon, lat, lon);
            prevLat = lat;
            prevLon = lon;
          }
          const tEl = pt.querySelector('time');
          const tMs = tEl ? Date.parse(tEl.textContent.trim()) : NaN;
          if (!Number.isNaN(tMs)) {
            if (firstMs === null) firstMs = tMs;
            lastMs = tMs;
          }
          const desc = pt.getElementsByTagName('*');
          for (let i = 0; i < desc.length; i++) {
            const ln = (desc[i].localName || desc[i].nodeName).toLowerCase();
            if (ln === 'hr' || ln.endsWith(':hr') || ln === 'heartrate') {
              const hrVal = parseFloat(desc[i].textContent.trim());
              if (!Number.isNaN(hrVal) && hrVal > 25 && hrVal < 245) {
                hrSum += hrVal;
                hrCount++;
              }
            }
          }
        }

        const distKm = distM / 1000;
        const durSec = firstMs !== null && lastMs !== null && lastMs > firstMs ? (lastMs - firstMs) / 1000 : 0;
        if (distKm > 0 && durSec > 0) {
          const paceSec = Math.round(durSec / distKm);
          repDefaultPace = `${Math.floor(paceSec / 60)}:${String(paceSec % 60).padStart(2, '0')}`;
        }
        if (hrCount > 0) {
          repDefaultHr = Math.round(hrSum / hrCount);
        }
        if (els.repGpxMeta) {
          els.repGpxMeta.textContent = `${file.name} • ${distKm.toFixed(2)} km • ${trkpts.length} pts • Orig Pace ${repDefaultPace}/km • Orig HR ${hrCount > 0 ? repDefaultHr + ' bpm' : 'N/A'}`;
        }
        renderReplicatorRows(els.repLapCount?.value || 3, true);
        setActiveFile(file, false);
      } catch {
        if (els.repGpxMeta) els.repGpxMeta.textContent = file.name;
      }
    });

    els.formReplicator?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const gpxFile = els.repGpxFile?.files?.[0];
      if (!gpxFile) return showToast('Please select a single-lap GPX file first.', 'error');

      const rawRows = getReplicatorRowValues();
      const laps = [];
      for (let i = 0; i < rawRows.length; i++) {
        const p = rawRows[i].p;
        const h = Number(rawRows[i].h);
        if (!/^\d{1,3}:\d{2}$/.test(p) || !Number.isFinite(h) || h <= 25 || h >= 245) {
          return showToast(`Invalid pace (mm:ss) or HR (26-244) on Lap #${i + 1}.`, 'error');
        }
        laps.push({ p, h });
      }

      try {
        showToast(`Replicating ${laps.length} laps...`, 'info');
        const fd = new FormData();
        fd.append('gpx', gpxFile);
        fd.append('laps', JSON.stringify(laps));
        const data = await postFormData('/api/replicate', fd);
        showResult(data.filename, data.summary, data.xml);
        showToast('Lap replication completed.', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    // Basic Editor events
    let beOriginalValues = { name: '', type: '', creator: '', totalDistanceKm: 0, startTime: null, isFit: false };

    function updateTrimOptions(totalKm) {
      Array.from(els.beTrimPreset.options).forEach((opt, idx) => {
        if (idx === 0) return;
        const val = parseFloat(opt.value);
        // Bersihkan label lama jika pernah ditambah "(max: ...)"
        opt.textContent = opt.textContent.replace(/\s*\(max:.*?\)/, '');
        opt.disabled = totalKm > 0 && val >= totalKm;
        if (totalKm > 0 && val >= totalKm) {
          opt.textContent += ` (max: ${totalKm.toFixed(2)} km)`;
        }
      });
      if (totalKm > 0) {
        els.beTrimCustom.max = totalKm.toFixed(2);
        els.beTrimCustom.placeholder = `e.g., ${Math.min(10, Math.max(0.01, totalKm - 0.01)).toFixed(2)}`;
      }
    }

    function toLocalDatetimeInputValue(dateInput) {
      if (!dateInput) return '';
      const d = new Date(dateInput);
      if (Number.isNaN(d.getTime())) return '';
      const pad = (n) => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    }

    function getBrowserTzOffsetString() {
      const offsetMin = -new Date().getTimezoneOffset();
      const sign = offsetMin >= 0 ? '+' : '-';
      const abs = Math.abs(offsetMin);
      const hh = String(Math.floor(abs / 60)).padStart(2, '0');
      const mm = String(abs % 60).padStart(2, '0');
      return `${sign}${hh}:${mm}`;
    }

    function buildStartTimeWithTimezone(rawDatetime, tzValue) {
      if (!rawDatetime) return '';
      const normalized = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(rawDatetime)
        ? `${rawDatetime}:00`
        : rawDatetime;
      const offset = !tzValue || tzValue === 'local' ? getBrowserTzOffsetString() : tzValue;
      return `${normalized}${offset}`;
    }

    function buildDefaultPowerGpxFilename(ext = 'gpx') {
      const rawNew = els.beNewStart?.value;
      if (rawNew) {
        const m = rawNew.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/);
        if (m) {
          return `powergpx-${m[1]}${m[2]}${m[3]}-${m[4]}${m[5]}${m[6] || '00'}.${ext}`;
        }
      }
      const refDate = beOriginalValues?.startTime ? new Date(beOriginalValues.startTime) : new Date();
      const d = Number.isNaN(refDate.getTime()) ? new Date() : refDate;
      const pad = (n) => String(n).padStart(2, '0');
      const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
      return `powergpx-${stamp}.${ext}`;
    }

    function updateBeFilenamePlaceholder() {
      const outNameEl = document.getElementById('be-output-filename');
      if (outNameEl) {
        outNameEl.placeholder = buildDefaultPowerGpxFilename(beOriginalValues?.isFit ? 'fit' : 'gpx');
      }
    }

    els.beNewStart?.addEventListener('input', updateBeFilenamePlaceholder);
    els.beNewStart?.addEventListener('change', updateBeFilenamePlaceholder);

    const beTimezoneEl = document.getElementById('be-timezone');
    if (beTimezoneEl) {
      const localOpt = beTimezoneEl.querySelector('option[value="local"]');
      if (localOpt) {
        localOpt.textContent = `Local (UTC${getBrowserTzOffsetString()})`;
      }
    }

    async function inspectBasicEditorGPX(file) {
      if (!file) return null;
      const text = await file.text();
      const matches = [...text.matchAll(/<time\b[^>]*>([\s\S]*?)<\/time>/gi)];
      const validTimes = matches
        .map((m) => m[1].trim())
        .filter((t) => !Number.isNaN(Date.parse(t)));

      const parser = new DOMParser();
      const xmlDoc = parser.parseFromString(text, 'application/xml');
      const trkpts = Array.from(xmlDoc.querySelectorAll('trkpt'));
      let totalDist = 0;
      let prevLat = null, prevLon = null;
      for (const pt of trkpts) {
        const lat = parseFloat(pt.getAttribute('lat'));
        const lon = parseFloat(pt.getAttribute('lon'));
        if (!Number.isNaN(lat) && !Number.isNaN(lon)) {
          if (prevLat !== null) {
            const R = 6371000;
            const toRad = (d) => (d * Math.PI) / 180;
            const dLat = toRad(lat - prevLat);
            const dLon = toRad(lon - prevLon);
            const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(prevLat)) * Math.cos(toRad(lat)) * Math.sin(dLon / 2) ** 2;
            totalDist += R * (2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
          }
          prevLat = lat;
          prevLon = lon;
        }
      }

      const nameEl = xmlDoc.querySelector('trk > name') || xmlDoc.querySelector('metadata > name');
      const typeEl = xmlDoc.querySelector('trk > type');
      const creatorAttr = xmlDoc.querySelector('gpx')?.getAttribute('creator');

      return {
        name: file.name,
        sizeKb: (file.size / 1024).toFixed(1),
        timeCount: validTimes.length,
        startTime: validTimes[0] || null,
        endTime: validTimes[validTimes.length - 1] || null,
        totalDistanceKm: totalDist / 1000,
        originalName: nameEl?.textContent?.trim() || '',
        originalType: typeEl?.textContent?.trim() || '',
        originalCreator: creatorAttr || ''
      };
    }

    async function inspectBasicEditorFIT(file) {
      if (!file) return null;
      const formData = new FormData();
      formData.append('gpx', file);
      formData.append('inspectOnly', 'true');

      const res = await fetch('/api/basic-editor', {
        method: 'POST',
        body: formData
      });

      if (!res.ok) {
        throw new Error('Failed to inspect FIT file');
      }

      const data = await res.json();
      if (!data.ok || !data.fitInfo) {
        throw new Error(data.error || 'Invalid FIT file response');
      }

      return {
        name: file.name,
        sizeKb: (file.size / 1024).toFixed(1),
        totalDistanceKm: Number(data.fitInfo.totalDistanceKm || 0),
        originalName: data.fitInfo.name || '',
        originalType: data.fitInfo.sport || '',
        originalCreator: data.fitInfo.creator || '',
        startTime: data.fitInfo.earliestTimestamp || null,
        isFit: true,
        fitInfo: data.fitInfo
      };
    }

    els.beFile?.addEventListener('change', async () => {
      const file = els.beFile.files?.[0];
      if (!file) {
        if (els.beFileMeta) els.beFileMeta.textContent = '';
        if (els.beTotalDistance) els.beTotalDistance.value = '';
        if (els.beCurrentStart) els.beCurrentStart.value = '';
        if (els.beNewStart) els.beNewStart.value = '';
        beOriginalValues = { name: '', type: '', creator: '', totalDistanceKm: 0, startTime: null, isFit: false };
        applyDetectedMetadataToForm(beOriginalValues);
        if (els.beDistanceHint) els.beDistanceHint.textContent = 'Upload a GPX or FIT file to see total distance';
        // Show Trim Distance and Elevation sections when no file selected (default to GPX mode)
        if (els.beTrimSection) {
          els.beTrimSection.classList.remove('hidden');
        }
        if (els.beElevationSection) {
          els.beElevationSection.classList.remove('hidden');
        }
        return;
      }

      const isFit = file.name.toLowerCase().endsWith('.fit');

      try {
        const info = isFit ? await inspectBasicEditorFIT(file) : await inspectBasicEditorGPX(file);
        beOriginalValues = {
          name: info.originalName,
          type: info.originalType,
          creator: info.originalCreator,
          totalDistanceKm: info.totalDistanceKm,
          startTime: info.startTime,
          isFit
        };

        applyDetectedMetadataToForm(info);

        if (els.beTotalDistance) {
          els.beTotalDistance.value = info.totalDistanceKm > 0 ? info.totalDistanceKm.toFixed(2) + ' km' : 'N/A';
        }
        if (els.beDistanceHint) {
          els.beDistanceHint.textContent = isFit ? 'FIT activity distance detected' : 'GPX track distance detected';
        }
        updateTrimOptions(info.totalDistanceKm);

        if (info.startTime) {
          const date = new Date(info.startTime);
          if (els.beCurrentStart) els.beCurrentStart.value = date.toLocaleString();
          if (els.beNewStart) els.beNewStart.value = '';
        } else {
          if (els.beCurrentStart) els.beCurrentStart.value = 'Not detected';
          if (els.beNewStart) els.beNewStart.value = '';
        }

        if (els.beFileMeta) {
          els.beFileMeta.textContent = isFit
            ? `${info.name} (${info.sizeKb} KB) • FIT activity`
            : `${info.name} (${info.sizeKb} KB) • ${info.timeCount} time points`;
        }
        updateBeFilenamePlaceholder();

        // Hide Trim Distance and Elevation sections for FIT files (not supported)
        if (els.beTrimSection) {
          els.beTrimSection.classList.toggle('hidden', isFit);
        }
        if (els.beElevationSection) {
          els.beElevationSection.classList.toggle('hidden', isFit);
        }
        // Set as global active file
        setActiveFile(file, isFit);
      } catch (err) {
        if (els.beFileMeta) els.beFileMeta.textContent = `${file.name} (error: ${err.message})`;
        showToast(`Failed to inspect ${isFit ? 'FIT' : 'GPX'} file: ` + err.message, 'error');
      }
    });

    els.beTrimPreset?.addEventListener('change', () => {
      const val = els.beTrimPreset.value;
      if (val) {
        els.beTrimCustom.value = val;
        els.beTrimHint.classList.add('hidden');
      }
    });

    els.beTrimCustom?.addEventListener('input', () => {
      const val = parseFloat(els.beTrimCustom.value);
      const max = parseFloat(els.beTrimCustom.max) || beOriginalValues.totalDistanceKm;
      if (val > 0 && (max <= 0 || val < max)) {
        els.beTrimHint.classList.add('hidden');
        els.beTrimCustom.classList.remove('border-rose-500');
        els.beTrimCustom.classList.add('border-slate-300');
      } else if (max > 0 && val >= max) {
        els.beTrimHint.classList.remove('hidden');
        els.beTrimHint.textContent = `Distance cannot exceed total (${max.toFixed(2)} km)`;
        els.beTrimCustom.classList.add('border-rose-500');
        els.beTrimCustom.classList.remove('border-slate-300');
      } else {
        els.beTrimHint.classList.add('hidden');
        els.beTrimCustom.classList.remove('border-rose-500');
        els.beTrimCustom.classList.add('border-slate-300');
      }
    });

    els.beCreatorSelect?.addEventListener('change', () => {
      const val = els.beCreatorSelect.value;
      if (val) {
        els.beCreatorCustom.value = val;
      }
    });

    els.beBtnLoadOriginal?.addEventListener('click', () => {
      els.beName.value = beOriginalValues.name || 'Morning Run';
      els.beType.value = beOriginalValues.type || 'running';
      els.beCreatorSelect.value = '';
      els.beCreatorCustom.value = beOriginalValues.creator || 'Amazfit Bip 5';
      if (beOriginalValues.startTime) {
        els.beNewStart.value = toLocalDatetimeInputValue(beOriginalValues.startTime);
      }
      showToast('Original values loaded.', 'info');
    });

    els.beBtnResetAll?.addEventListener('click', () => {
      els.beName.value = '';
      els.beType.value = '';
      els.beNewStart.value = '';
      els.beTrimPreset.value = '';
      els.beTrimCustom.value = '';
      els.beTrimHint.classList.add('hidden');
      els.beTrimCustom.classList.remove('border-rose-500');
      els.beCreatorSelect.value = '';
      els.beCreatorCustom.value = '';
      const outNameEl = document.getElementById('be-output-filename');
      if (outNameEl) outNameEl.value = '';
      showToast('All fields reset.', 'info');
    });

    els.beBtnAutoName?.addEventListener('click', () => {
      const file = els.beFile.files?.[0];
      if (!file) return showToast('Upload a GPX or FIT file first.', 'error');
      const refDate = beOriginalValues.startTime ? new Date(beOriginalValues.startTime) : new Date();
      const dateStr = refDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      els.beName.value = `${dateStr} Run`;
      els.beType.value = 'running';
      showToast('Auto-generated name applied.', 'success');
    });

    els.formBasicEditor?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const file = els.beFile.files?.[0];
      if (!file) return showToast('Please select a GPX or FIT file first.', 'error');

      const isFit = file.name.toLowerCase().endsWith('.fit');
      const trimCustom = parseFloat(els.beTrimCustom.value);
      const trimPreset = parseFloat(els.beTrimPreset.value);
      const trimDistance = trimCustom || trimPreset;
      const maxDistance = beOriginalValues.totalDistanceKm;

      // Trim distance validation only applies to GPX files (FIT trim not supported)
      if (!isFit && trimDistance && maxDistance > 0 && trimDistance >= maxDistance) {
        return showToast(`Trim distance (${trimDistance} km) cannot exceed total distance (${maxDistance.toFixed(2)} km).`, 'error');
      }

      const name = els.beName.value.trim();
      const type = els.beType.value.trim();
      const creator = els.beCreatorCustom.value.trim() || els.beCreatorSelect.value.trim();
      const rawNewStartTime = els.beNewStart.value;
      const tzValue = document.getElementById('be-timezone')?.value || 'local';
      const newStartTime = buildStartTimeWithTimezone(rawNewStartTime, tzValue);
      const removeEle = els.beRemoveEle?.checked || false;
      const customOutputName = document.getElementById('be-output-filename')?.value.trim() || '';

      try {
        showToast(`Applying Basic Editor changes to ${isFit ? 'FIT' : 'GPX'}...`, 'info');
        const fd = new FormData();
        fd.append('gpx', file);
        if (name) fd.append('name', name);
        if (type) fd.append('type', type);
        if (creator) fd.append('creator', creator);
        if (!isFit && trimDistance) fd.append('trimDistanceKm', String(trimDistance));
        if (newStartTime) {
          fd.append('newStartTime', newStartTime);
          fd.append('fitNewStartTime', newStartTime); // backward-compatible dengan backend lama
        }
        if (!isFit && removeEle) fd.append('removeEle', 'true');
        if (customOutputName) fd.append('outputFilename', customOutputName);
        fd.append('tzOffsetMin', String(-new Date().getTimezoneOffset()));

        if (isFit) {
          const res = await fetch('/api/basic-editor', {
            method: 'POST',
            body: fd
          });

          if (!res.ok) {
            const errData = await res.json();
            throw new Error(errData.error || `Edit failed (${res.status})`);
          }

          const blob = await res.blob();
          const cd = res.headers.get('Content-Disposition') || '';
          const cdMatch = cd.match(/filename="([^"]+)"/i);
          const fitName = cdMatch?.[1] || (customOutputName
            ? `${customOutputName.replace(/\.(gpx|fit)$/i, '')}.fit`
            : buildDefaultPowerGpxFilename('fit'));

          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = fitName;
          a.click();
          URL.revokeObjectURL(url);

          const summary = {
            message: 'FIT file edited successfully',
            originalFile: file.name,
            outputFile: fitName,
            appliedChanges: {
              ...(name && { name }),
              ...(type && { type }),
              ...(creator && { creator }),
              ...(trimDistance && { trimDistanceKm: trimDistance }),
              ...(newStartTime && { newStartTime })
            }
          };
          showResult(fitName, summary, '', blob);
          showToast('FIT Basic Editor completed.', 'success');
        } else {
          const data = await postFormData('/api/basic-editor', fd);
          showResult(data.filename, data.summary, data.xml);
          showToast('GPX Basic Editor completed.', 'success');
        }
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    // GPX to FIT Converter events
    els.gfDeviceName?.addEventListener('change', () => {
      const val = els.gfDeviceName.value;
      if (val === '') {
        els.gfCustomDeviceContainer.classList.remove('hidden');
        els.gfCustomDevice.focus();
      } else {
        els.gfCustomDeviceContainer.classList.add('hidden');
      }
    });

    els.gfGpxFile?.addEventListener('change', async () => {
      const file = els.gfGpxFile.files?.[0];
      if (!file) {
        els.gfGpxMeta.textContent = '';
        return;
      }
      try {
        const text = await file.text();
        const parser = new DOMParser();
        const xmlDoc = parser.parseFromString(text, 'application/xml');
        const trkpts = Array.from(xmlDoc.querySelectorAll('trkpt'));
        let totalDist = 0;
        let prevLat = null, prevLon = null;
        let hrSum = 0, hrCount = 0;
        let timeCount = 0;

        for (const pt of trkpts) {
          const lat = parseFloat(pt.getAttribute('lat'));
          const lon = parseFloat(pt.getAttribute('lon'));
          if (!Number.isNaN(lat) && !Number.isNaN(lon)) {
            if (prevLat !== null) {
              const R = 6371000;
              const toRad = (d) => (d * Math.PI) / 180;
              const dLat = toRad(lat - prevLat);
              const dLon = toRad(lon - prevLon);
              const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(prevLat)) * Math.cos(toRad(lat)) * Math.sin(dLon / 2) ** 2;
              totalDist += R * (2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
            }
            prevLat = lat;
            prevLon = lon;
          }
          const timeEl = pt.querySelector('time');
          if (timeEl) {
            timeCount++;
          }
          const desc = pt.getElementsByTagName('*');
          for (let i = 0; i < desc.length; i++) {
            const ln = (desc[i].localName || desc[i].nodeName).toLowerCase();
            if (ln === 'hr' || ln.endsWith(':hr') || ln === 'heartrate') {
              const hrVal = parseFloat(desc[i].textContent.trim());
              if (!Number.isNaN(hrVal) && hrVal > 25 && hrVal < 245) {
                hrSum += hrVal;
                hrCount++;
              }
            }
          }
        }

        const distKm = totalDist / 1000;
        const avgHr = hrCount > 0 ? Math.round(hrSum / hrCount) : 0;

        // Try to extract type from GPX
        const typeEl = xmlDoc.querySelector('trk > type');
        const gpxType = typeEl?.textContent?.trim() || 'running';
        if (gpxType && ['running', 'cycling', 'walking', 'hiking', 'swimming', 'other'].includes(gpxType)) {
          els.gfActivityType.value = gpxType;
        }

        // Try to extract creator from GPX
        const creatorAttr = xmlDoc.querySelector('gpx')?.getAttribute('creator');
        if (creatorAttr) {
          // Check if it matches one of our options
          const optionExists = Array.from(els.gfDeviceName.options).some(opt => opt.value === creatorAttr);
          if (optionExists) {
            els.gfDeviceName.value = creatorAttr;
            els.gfCustomDeviceContainer.classList.add('hidden');
          } else {
            els.gfDeviceName.value = '';
            els.gfCustomDeviceContainer.classList.remove('hidden');
            els.gfCustomDevice.value = creatorAttr;
          }
        }

        els.gfGpxMeta.textContent = `${file.name} • ${distKm.toFixed(2)} km • ${trkpts.length} pts • ${timeCount} time pts • Avg HR: ${avgHr || 'N/A'} bpm`;
        setActiveFile(file, false);
      } catch {
        els.gfGpxMeta.textContent = file.name;
      }
    });

    els.formGpxToFit?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const file = els.gfGpxFile.files?.[0];
      if (!file) return showToast('Please select a GPX file first.', 'error');

      const activityType = els.gfActivityType.value;
      let deviceName = els.gfDeviceName.value;
      if (!deviceName) {
        deviceName = els.gfCustomDevice.value.trim();
      }

      try {
        showToast('Converting GPX to FIT...', 'info');

        // Read GPX as text first for "Analyze Result" functionality
        const gpxXml = await file.text();

        const fd = new FormData();
        fd.append('gpx', file);
        if (activityType) fd.append('activityType', activityType);
        if (deviceName) fd.append('deviceName', deviceName);

        const res = await fetch('/api/gpx-to-fit', {
          method: 'POST',
          body: fd
        });

        if (!res.ok) {
          const errData = await res.json();
          throw new Error(errData.error || `Conversion failed (${res.status})`);
        }

        // Handle binary FIT file response
        const blob = await res.blob();
        const fitName = file.name.replace(/\.gpx$/i, '.fit');

        // Create download
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fitName;
        a.click();
        URL.revokeObjectURL(url);

        // Show result box - use original GPX XML for "Analyze Result"
        const summary = { message: 'FIT file generated successfully', originalFile: file.name, outputFile: fitName };
        showResult(fitName, summary, gpxXml, blob);

        showToast('GPX to FIT conversion completed.', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    // FIT to GPX Converter events
    els.fgFitFile?.addEventListener('change', () => {
      const file = els.fgFitFile.files?.[0];
      if (!file) {
        if (els.fgFitMeta) els.fgFitMeta.textContent = '';
        return;
      }
      const sizeKb = (file.size / 1024).toFixed(1);
      const dist = state.activeFileMeta?.distanceKm ? ` • ${state.activeFileMeta.distanceKm.toFixed(2)} km` : '';
      if (els.fgFitMeta) {
        els.fgFitMeta.textContent = `${file.name} (${sizeKb} KB${dist})`;
      }
      if (els.fgActivityName && !els.fgActivityName.value && state.activeFileMeta?.name) {
        els.fgActivityName.placeholder = state.activeFileMeta.name;
      }
      if (els.fgCreator && !els.fgCreator.value && state.activeFileMeta?.creator) {
        els.fgCreator.placeholder = state.activeFileMeta.creator;
      }
      setActiveFile(file, true);
    });

    els.formFitToGpx?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const file = els.fgFitFile?.files?.[0] || state.activeFile;
      if (!file) return showToast('Please select a FIT file first.', 'error');

      try {
        showToast('Converting FIT to GPX...', 'info');
        const fd = new FormData();
        fd.append('fit', file);
        const name = els.fgActivityName?.value.trim();
        const type = els.fgActivityType?.value.trim();
        const creator = els.fgCreator?.value.trim();
        if (name) fd.append('name', name);
        if (type) fd.append('type', type);
        if (creator) fd.append('creator', creator);

        const data = await postFormData('/api/fit-to-gpx', fd);
        showResult(data.filename, data.summary, data.xml);
        showToast('FIT to GPX conversion completed.', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    renderReplicatorRows(els.repLapCount?.value || 3);
    bindGpxToImageEvents();
    bindSanitizerEvents();
    bindPrivacyCropEvents();
  }

  function renderPrivacyPreview(report) {
    if (!els.pcPreviewBox || !els.pcPreviewStats || !report) return;
    els.pcPreviewBox.classList.remove('hidden');
    const items = [
      { label: 'Start Zone Pts', val: report.startAffected },
      { label: 'End Zone Pts', val: report.endAffected },
      { label: 'Output Points', val: `${report.outputPoints} / ${report.totalPoints}` },
      { label: 'Distance', val: `${report.originalDistanceKm} → ${report.outputDistanceKm} km` }
    ];
    els.pcPreviewStats.innerHTML = items.map((item) => `
      <div class="rounded-[6px] bg-white dark:bg-rc-surface border border-slate-200 dark:border-rc-hairline p-2.5">
        <div class="text-[11px] text-slate-500 dark:text-rc-mute">${item.label}</div>
        <div class="text-sm font-semibold text-slate-900 dark:text-rc-ink mt-0.5">${item.val}</div>
      </div>
    `).join('');
  }

  function buildPrivacyFormData(file, inspectOnly = false) {
    const fd = new FormData();
    fd.append('gpx', file);
    if (inspectOnly) fd.append('inspectOnly', 'true');
    fd.append('mode', els.pcMode?.value || 'crop');
    fd.append('basis', els.pcBasis?.value || 'radius');
    fd.append('startMeters', els.pcStartMeters?.value || '200');
    fd.append('endMeters', els.pcEndMeters?.value || '200');
    return fd;
  }

  function bindPrivacyCropEvents() {
    if (!els.formPrivacyCrop) return;

    document.querySelectorAll('.pc-preset-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [target, val] = (btn.getAttribute('data-pc-preset') || '').split(':');
        if (target === 'start' && els.pcStartMeters) els.pcStartMeters.value = val;
        if (target === 'end' && els.pcEndMeters) els.pcEndMeters.value = val;
      });
    });

    els.pcFile?.addEventListener('change', async () => {
      const file = els.pcFile.files?.[0];
      if (!file) {
        if (els.pcFileMeta) els.pcFileMeta.textContent = '';
        if (els.pcPreviewBox) els.pcPreviewBox.classList.add('hidden');
        return;
      }
      const isFit = file.name.toLowerCase().endsWith('.fit');
      if (els.pcFileMeta) {
        els.pcFileMeta.textContent = `${file.name} (${(file.size / 1024).toFixed(1)} KB) • ${isFit ? 'FIT' : 'GPX'}`;
      }
      setActiveFile(file, isFit);
      try {
        const data = await postFormData('/api/privacy-crop', buildPrivacyFormData(file, true));
        renderPrivacyPreview(data.report);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    els.pcPreviewBtn?.addEventListener('click', async () => {
      const file = els.pcFile?.files?.[0] || state.activeFile;
      if (!file) return showToast('Please select a GPX or FIT file first.', 'error');
      try {
        const data = await postFormData('/api/privacy-crop', buildPrivacyFormData(file, true));
        renderPrivacyPreview(data.report);
        showToast('Privacy preview updated.', 'info');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    els.formPrivacyCrop.addEventListener('submit', async (e) => {
      e.preventDefault();
      const file = els.pcFile?.files?.[0] || state.activeFile;
      if (!file) return showToast('Please select a GPX or FIT file first.', 'error');
      const isFit = file.name.toLowerCase().endsWith('.fit');

      try {
        showToast(`Applying privacy zone to ${isFit ? 'FIT' : 'GPX'}...`, 'info');
        const fd = buildPrivacyFormData(file, false);

        if (isFit) {
          const res = await fetch('/api/privacy-crop', { method: 'POST', body: fd });
          if (!res.ok) {
            const errData = await res.json();
            throw new Error(errData.error || `Privacy zone failed (${res.status})`);
          }
          const reportHeader = res.headers.get('X-Privacy-Report');
          const report = reportHeader ? JSON.parse(reportHeader) : null;
          if (report) renderPrivacyPreview(report);

          const blob = await res.blob();
          const fitName = file.name.replace(/\.fit$/i, '_privacy.fit');
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = fitName;
          a.click();
          URL.revokeObjectURL(url);

          showResult(fitName, report || { message: 'FIT privacy zone applied' }, '', blob);
          showToast('FIT privacy zone applied.', 'success');
        } else {
          const data = await postFormData('/api/privacy-crop', fd);
          if (data.report) renderPrivacyPreview(data.report);
          showResult(data.filename, data.report || data.summary, data.xml);
          showToast('GPX privacy zone applied.', 'success');
        }
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  }

  function renderSanitizerReport(report) {
    if (!els.sanReportBox || !report) return;
    els.sanReportBox.classList.remove('hidden');

    if (els.sanReportBadge) {
      const hasIssues = report.totalAnomalies > 0;
      els.sanReportBadge.textContent = hasIssues
        ? `${report.totalAnomalies} anomalies detected`
        : 'Clean (0 anomalies)';
      els.sanReportBadge.className = hasIssues
        ? 'text-[11px] font-medium px-2 py-0.5 rounded-[4px] bg-amber-500/15 text-amber-700 dark:text-rc-yellow border border-amber-500/30'
        : 'text-[11px] font-medium px-2 py-0.5 rounded-[4px] bg-emerald-500/15 text-emerald-700 dark:text-rc-green border border-emerald-500/30';
    }

    if (els.sanReportStats) {
      const stats = [
        { label: 'GPS Spikes', val: report.spikesRemoved },
        { label: 'Duplicate Times', val: report.duplicateTimestampsFixed },
        { label: 'Backward Times', val: report.backwardTimestampsFixed },
        { label: 'Missing Elevation', val: report.missingElevationCount }
      ];
      els.sanReportStats.innerHTML = stats.map((s) => `
        <div class="rounded-[6px] bg-white dark:bg-rc-surface border border-slate-200 dark:border-rc-hairline p-2.5">
          <div class="text-[11px] text-slate-500 dark:text-rc-mute">${s.label}</div>
          <div class="text-sm font-semibold text-slate-900 dark:text-rc-ink mt-0.5">${s.val}</div>
        </div>
      `).join('');
    }

    if (els.sanReportSamples) {
      const samples = Array.isArray(report.samples) ? report.samples : [];
      if (samples.length > 0) {
        const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        els.sanReportSamples.innerHTML = samples.map((s) =>
          `<div>• [${esc(s.type)}] pt #${s.index}: ${esc(s.detail)}</div>`
        ).join('');
        els.sanReportSamples.classList.remove('hidden');
      } else {
        els.sanReportSamples.innerHTML = '';
        els.sanReportSamples.classList.add('hidden');
      }
    }
  }

  function buildSanitizerFormData(file, inspectOnly = false) {
    const fd = new FormData();
    fd.append('gpx', file);
    if (inspectOnly) fd.append('inspectOnly', 'true');
    fd.append('maxSpeedKmh', els.sanMaxSpeed?.value || '45');
    fd.append('fixSpikes', String(els.sanFixSpikes?.checked !== false));
    fd.append('fixTimestamps', String(els.sanFixTimestamps?.checked !== false));
    fd.append('fixElevation', String(els.sanFixElevation?.checked !== false));
    fd.append('demLookup', String(Boolean(els.sanDemLookup?.checked)));
    return fd;
  }

  function bindSanitizerEvents() {
    if (!els.formSanitizer) return;

    els.sanFile?.addEventListener('change', async () => {
      const file = els.sanFile.files?.[0];
      if (!file) {
        if (els.sanFileMeta) els.sanFileMeta.textContent = '';
        if (els.sanReportBox) els.sanReportBox.classList.add('hidden');
        return;
      }
      const isFit = file.name.toLowerCase().endsWith('.fit');
      if (els.sanFileMeta) {
        els.sanFileMeta.textContent = `${file.name} (${(file.size / 1024).toFixed(1)} KB) • ${isFit ? 'FIT' : 'GPX'}`;
      }
      setActiveFile(file, isFit);
      try {
        const data = await postFormData('/api/sanitizer', buildSanitizerFormData(file, true));
        renderSanitizerReport(data.report);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    els.sanScanBtn?.addEventListener('click', async () => {
      const file = els.sanFile?.files?.[0] || state.activeFile;
      if (!file) return showToast('Please select a GPX or FIT file first.', 'error');
      try {
        showToast('Scanning for anomalies...', 'info');
        const data = await postFormData('/api/sanitizer', buildSanitizerFormData(file, true));
        renderSanitizerReport(data.report);
        showToast('Anomaly scan completed.', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    els.formSanitizer.addEventListener('submit', async (e) => {
      e.preventDefault();
      const file = els.sanFile?.files?.[0] || state.activeFile;
      if (!file) return showToast('Please select a GPX or FIT file first.', 'error');
      const isFit = file.name.toLowerCase().endsWith('.fit');

      try {
        showToast(`Sanitizing ${isFit ? 'FIT' : 'GPX'} file...`, 'info');
        const fd = buildSanitizerFormData(file, false);

        if (isFit) {
          const res = await fetch('/api/sanitizer', { method: 'POST', body: fd });
          if (!res.ok) {
            const errData = await res.json();
            throw new Error(errData.error || `Sanitize failed (${res.status})`);
          }
          const reportHeader = res.headers.get('X-Sanitizer-Report');
          const report = reportHeader ? JSON.parse(reportHeader) : null;
          if (report) renderSanitizerReport(report);

          const blob = await res.blob();
          const fitName = file.name.replace(/\.fit$/i, '_sanitized.fit');
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = fitName;
          a.click();
          URL.revokeObjectURL(url);

          showResult(fitName, report || { message: 'FIT sanitized successfully' }, '', blob);
          showToast('FIT sanitized successfully.', 'success');
        } else {
          const data = await postFormData('/api/sanitizer', fd);
          if (data.report) renderSanitizerReport(data.report);
          showResult(data.filename, data.report || data.summary, data.xml);
          showToast('GPX sanitized successfully.', 'success');
        }
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  }

  // =========================================================================
  // GPX TO PNG (Menu ke-8)
  // =========================================================================
  const gtiState = {
    gpxXml: '',
    tracks: null,
    filename: '',
    lineColor: '#000000',
    thickness: 'thick',
    whiteOutline: true,
    backgroundImage: null,
    backgroundObjectUrl: null,
    routeOffsetX: 0,
    routeOffsetY: 0,
    routeScale: 1
  };

  function updateGtiTransformUI() {
    const isModified = gtiState.routeOffsetX !== 0 || gtiState.routeOffsetY !== 0 || gtiState.routeScale !== 1;
    if (els.gtiResetTransform) {
      els.gtiResetTransform.classList.toggle('hidden', !isModified);
    }
    if (els.gtiCanvasCaption) {
      els.gtiCanvasCaption.textContent = gtiState.backgroundImage
        ? '1080 × 1080px with custom background'
        : '1080 × 1080px with transparent background';
    }
  }

  function renderGpxToImagePreview() {
    if (!els.gtiPreviewCanvas || !window.GPXToPNG) return;
    if (!gtiState.tracks) {
      const ctx = els.gtiPreviewCanvas.getContext('2d');
      els.gtiPreviewCanvas.width = 540;
      els.gtiPreviewCanvas.height = 540;
      ctx.clearRect(0, 0, 540, 540);
      return;
    }

    window.GPXToPNG.renderGPXToCanvas(gtiState.tracks, {
      width: 540,
      height: 540,
      lineColor: gtiState.lineColor,
      thickness: gtiState.thickness,
      whiteOutline: gtiState.whiteOutline,
      backgroundImage: gtiState.backgroundImage,
      routeOffsetX: gtiState.routeOffsetX,
      routeOffsetY: gtiState.routeOffsetY,
      routeScale: gtiState.routeScale,
      targetCanvas: els.gtiPreviewCanvas
    });
    updateGtiTransformUI();
  }

  async function loadGpxToImageFile(file) {
    if (!file || !window.GPXToPNG) return;
    try {
      const xml = await file.text();
      const tracks = window.GPXToPNG.parseGPXForRendering(xml);
      gtiState.gpxXml = xml;
      gtiState.tracks = tracks;
      gtiState.filename = file.name;
      gtiState.routeOffsetX = 0;
      gtiState.routeOffsetY = 0;
      gtiState.routeScale = 1;
      if (els.gtiFilename) els.gtiFilename.textContent = file.name;
      renderGpxToImagePreview();
    } catch (err) {
      showToast(err.message || 'Failed to parse GPX for image.', 'error');
    }
  }

  function renderGtiColorPalette() {
    if (!els.gtiColorGrid || !window.GPXToPNG) return;
    const palette = window.GPXToPNG.COLOR_PALETTE || [];
    els.gtiColorGrid.innerHTML = palette.map((hex) => {
      const isSelected = hex.toLowerCase() === gtiState.lineColor.toLowerCase();
      const borderCls = isSelected
        ? 'ring-2 ring-sky-500 ring-offset-2 ring-offset-white dark:ring-offset-rc-surface'
        : 'border border-slate-300 dark:border-white/15 hover:scale-110';
      return `<button type="button" data-gti-color="${hex}" aria-label="Color ${hex}"
        class="w-7 h-7 rounded-[6px] transition cursor-pointer ${borderCls}"
        style="background-color: ${hex};"></button>`;
    }).join('');
  }

  function bindGpxToImageEvents() {
    if (!els.gtiPreviewCanvas) return;

    renderGtiColorPalette();

    // Color popover toggle & selection
    els.gtiColorBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      els.gtiThicknessMenu?.classList.add('hidden');
      const isHidden = els.gtiColorPopover.classList.toggle('hidden');
      els.gtiColorBtn.setAttribute('aria-expanded', String(!isHidden));
    });

    els.gtiColorGrid?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-gti-color]');
      if (!btn) return;
      gtiState.lineColor = btn.getAttribute('data-gti-color');
      if (els.gtiColorSwatch) els.gtiColorSwatch.style.backgroundColor = gtiState.lineColor;
      renderGtiColorPalette();
      els.gtiColorPopover?.classList.add('hidden');
      els.gtiColorBtn?.setAttribute('aria-expanded', 'false');
      renderGpxToImagePreview();
    });

    // Thickness dropdown toggle & selection
    els.gtiThicknessBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      els.gtiColorPopover?.classList.add('hidden');
      const isHidden = els.gtiThicknessMenu.classList.toggle('hidden');
      els.gtiThicknessBtn.setAttribute('aria-expanded', String(!isHidden));
    });

    document.querySelectorAll('.gti-thickness-opt').forEach((opt) => {
      opt.addEventListener('click', () => {
        const val = opt.getAttribute('data-gti-thickness');
        gtiState.thickness = val;
        const preset = window.GPXToPNG?.THICKNESS_PRESETS?.[val];
        if (els.gtiThicknessLabel && preset) {
          els.gtiThicknessLabel.textContent = preset.label;
        }
        document.querySelectorAll('.gti-thickness-opt').forEach((item) => {
          const active = item.getAttribute('data-gti-thickness') === val;
          item.classList.toggle('font-medium', active);
          item.classList.toggle('bg-slate-100/70', active);
          item.classList.toggle('dark:bg-rc-elevated', active);
        });
        els.gtiThicknessMenu?.classList.add('hidden');
        els.gtiThicknessBtn?.setAttribute('aria-expanded', 'false');
        renderGpxToImagePreview();
      });
    });

    // Close popovers on outside click
    document.addEventListener('click', (e) => {
      if (!els.gtiColorPopover?.contains(e.target) && !els.gtiColorBtn?.contains(e.target)) {
        els.gtiColorPopover?.classList.add('hidden');
        els.gtiColorBtn?.setAttribute('aria-expanded', 'false');
      }
      if (!els.gtiThicknessMenu?.contains(e.target) && !els.gtiThicknessBtn?.contains(e.target)) {
        els.gtiThicknessMenu?.classList.add('hidden');
        els.gtiThicknessBtn?.setAttribute('aria-expanded', 'false');
      }
    });

    // White outline toggle
    els.gtiWhiteOutline?.addEventListener('change', (e) => {
      gtiState.whiteOutline = Boolean(e.target.checked);
      renderGpxToImagePreview();
    });

    // GPX file input inside panel
    els.gtiGpxFile?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      setActiveFile(file, false);
      await loadGpxToImageFile(file);
      e.target.value = '';
    });

    // Background image upload & removal
    els.gtiBgFile?.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      if (gtiState.backgroundObjectUrl) {
        URL.revokeObjectURL(gtiState.backgroundObjectUrl);
      }
      const objectUrl = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        gtiState.backgroundImage = img;
        gtiState.backgroundObjectUrl = objectUrl;
        els.gtiRemoveBgBtn?.classList.remove('hidden');
        renderGpxToImagePreview();
      };
      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        showToast('Failed to load background image.', 'error');
      };
      img.src = objectUrl;
      e.target.value = '';
    });

    els.gtiRemoveBgBtn?.addEventListener('click', () => {
      if (gtiState.backgroundObjectUrl) {
        URL.revokeObjectURL(gtiState.backgroundObjectUrl);
      }
      gtiState.backgroundImage = null;
      gtiState.backgroundObjectUrl = null;
      els.gtiRemoveBgBtn.classList.add('hidden');
      renderGpxToImagePreview();
    });

    // Drag to reposition route on preview canvas
    let dragging = false;
    let dragStartX = 0;
    let dragStartY = 0;
    let startOffsetX = 0;
    let startOffsetY = 0;

    els.gtiPreviewCanvas.addEventListener('pointerdown', (e) => {
      if (!gtiState.tracks) return;
      dragging = true;
      dragStartX = e.clientX;
      dragStartY = e.clientY;
      startOffsetX = gtiState.routeOffsetX;
      startOffsetY = gtiState.routeOffsetY;
      els.gtiPreviewCanvas.setPointerCapture(e.pointerId);
    });

    els.gtiPreviewCanvas.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const rect = els.gtiPreviewCanvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const dx = (e.clientX - dragStartX) / rect.width;
      const dy = (e.clientY - dragStartY) / rect.height;
      gtiState.routeOffsetX = Math.max(-0.85, Math.min(0.85, startOffsetX + dx));
      gtiState.routeOffsetY = Math.max(-0.85, Math.min(0.85, startOffsetY + dy));
      renderGpxToImagePreview();
    });

    const stopDrag = () => { dragging = false; };
    els.gtiPreviewCanvas.addEventListener('pointerup', stopDrag);
    els.gtiPreviewCanvas.addEventListener('pointercancel', stopDrag);

    // Wheel to resize route
    els.gtiPreviewCanvas.addEventListener('wheel', (e) => {
      if (!gtiState.tracks) return;
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.08 : 0.92;
      gtiState.routeScale = Math.max(0.25, Math.min(4, Number((gtiState.routeScale * factor).toFixed(3))));
      renderGpxToImagePreview();
    }, { passive: false });

    // Reset position & scale
    els.gtiResetTransform?.addEventListener('click', () => {
      gtiState.routeOffsetX = 0;
      gtiState.routeOffsetY = 0;
      gtiState.routeScale = 1;
      renderGpxToImagePreview();
    });

    // Download 1080x1080 PNG
    els.gtiDownloadBtn?.addEventListener('click', async () => {
      if (!gtiState.gpxXml || !window.GPXToPNG) {
        showToast('Please load a GPX file first.', 'error');
        return;
      }
      try {
        els.gtiDownloadBtn.disabled = true;
        const blob = await window.GPXToPNG.convert(gtiState.gpxXml, {
          width: 1080,
          height: 1080,
          lineColor: gtiState.lineColor,
          thickness: gtiState.thickness,
          whiteOutline: gtiState.whiteOutline,
          backgroundImage: gtiState.backgroundImage,
          routeOffsetX: gtiState.routeOffsetX,
          routeOffsetY: gtiState.routeOffsetY,
          routeScale: gtiState.routeScale
        });
        const baseName = (gtiState.filename || 'route').replace(/\.gpx$/i, '');
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${baseName}-route.png`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        showToast('PNG downloaded.', 'success');
      } catch (err) {
        showToast(err.message || 'Failed to export PNG.', 'error');
      } finally {
        els.gtiDownloadBtn.disabled = false;
      }
    });
  }

  window.PowerGPX = {
    showToast
  };

  async function init() {
    initTheme();
    els.phdLapsJson.value = JSON.stringify(SAMPLE_LAPS, null, 2);
    bindEvents();

    // Restore active file metadata from localStorage
    await restoreActiveFileFromStorage();

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => { });
    }

    if (supabaseClient) {
      const { data } = await supabaseClient.auth.getSession();
      state.session = data?.session || null;
      supabaseClient.auth.onAuthStateChange((_event, session) => {
        state.session = session;
        renderAuthGate();
      });
    }

    renderAuthGate();
  }

  init();
})();
