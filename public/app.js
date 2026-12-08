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
    deferredInstallPrompt: null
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
    panels: {
      adjust: document.getElementById('panel-adjust'),
      phd: document.getElementById('panel-phd'),
      merge: document.getElementById('panel-merge'),
      analyzer: document.getElementById('panel-analyzer'),
      replicator: document.getElementById('panel-replicator'),
      'basic-editor': document.getElementById('panel-basic-editor'),
      'gpx-to-fit': document.getElementById('panel-gpx-to-fit')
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
    // FIT timestamp editing elements
    beFitTimestampSection: document.getElementById('be-fit-timestamp-section'),
    beFitCurrentStart: document.getElementById('be-fit-current-start'),
    beFitNewStart: document.getElementById('be-fit-new-start'),
    // GPX-only sections
    beGpxTagsSection: document.getElementById('be-gpx-tags-section'),
    beTrimSection: document.getElementById('be-trim-section'),
    beCreatorSection: document.getElementById('be-creator-section'),

    // GPX to FIT Converter
    formGpxToFit: document.getElementById('form-gpx-to-fit'),
    gfGpxFile: document.getElementById('gf-gpx-file'),
    gfGpxMeta: document.getElementById('gf-gpx-meta'),
    gfActivityType: document.getElementById('gf-activity-type'),
    gfDeviceName: document.getElementById('gf-device-name'),
    gfCustomDeviceContainer: document.getElementById('gf-custom-device-container'),
    gfCustomDevice: document.getElementById('gf-custom-device'),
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
    if (mode === 'login') {
      els.tabLogin.className = 'py-2 text-sm font-medium rounded-lg bg-sky-600 text-white transition cursor-pointer';
      els.tabRegister.className = 'py-2 text-sm font-medium rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition cursor-pointer';
      els.authSubmitBtn.textContent = 'Sign In';
    } else {
      els.tabRegister.className = 'py-2 text-sm font-medium rounded-lg bg-sky-600 text-white transition cursor-pointer';
      els.tabLogin.className = 'py-2 text-sm font-medium rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition cursor-pointer';
      els.authSubmitBtn.textContent = 'Create Account';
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
      metaTheme.setAttribute('content', isDark ? '#0b1120' : '#f8fafc');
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

  function renderAuthGate() {
    const loggedIn = Boolean(state.session?.user);
    els.authView.classList.toggle('hidden', loggedIn);
    els.appView.classList.toggle('hidden', !loggedIn);
    if (loggedIn) {
      els.userEmailBadge.textContent = state.session.user.email || 'Authenticated User';
      showLanding();
    }
  }

  function showLanding() {
    state.activeTool = null;
    els.workspaceView.classList.add('hidden');
    els.landingView.classList.remove('hidden');
    els.resultBox.classList.add('hidden');
  }

  function openTool(toolName) {
    if (!els.panels[toolName]) return;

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
      'gpx-to-fit': 'TOOL: GPX TO FIT CONVERTER'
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
      'gpx-to-fit': 'panel-gpx-to-fit'
    };
    const activePanel = document.getElementById(panelIdMap[toolName] || 'panel-' + toolName);
    if (activePanel) {
      activePanel.style.removeProperty('display');
      activePanel.classList.remove('hidden');
    }

    window.dispatchEvent(new CustomEvent('powergpx:tool-opened', { detail: { toolName } }));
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
    const f1 = els.mergeGpx1.files?.[0];
    const f2 = els.mergeGpx2.files?.[0];

    if (f1) {
      const info1 = await inspectGPXFile(f1);
      els.mergeGpx1Preview.textContent = `Points: ${info1.timeCount} | End: ${info1.endTime || 'N/A'}`;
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

  function showResult(filename, summaryObj, xmlContent) {
    state.lastDownload = { filename, xmlContent };
    els.resultFilename.textContent = `Output file: ${filename}`;
    els.resultSummary.textContent = JSON.stringify(summaryObj, null, 2);
    els.resultBox.classList.remove('hidden');
    els.resultBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  async function postFormData(endpoint, formData) {
    const res = await fetch(endpoint, {
      method: 'POST',
      body: formData
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    return data;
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

    els.btnHome.addEventListener('click', showLanding);
    els.btnBackHome.addEventListener('click', showLanding);

    document.querySelectorAll('[data-open-tool]').forEach((btn) => {
      btn.addEventListener('click', () => openTool(btn.getAttribute('data-open-tool')));
    });

    els.toolSearch.addEventListener('input', () => {
      const q = els.toolSearch.value.trim().toLowerCase();
      document.querySelectorAll('.tool-card').forEach((card) => {
        const match = card.textContent.toLowerCase().includes(q);
        card.classList.toggle('hidden', !match);
      });
    });

    // Adjust events
    els.adjustFile.addEventListener('change', async () => {
      const info = await inspectGPXFile(els.adjustFile.files?.[0]);
      els.adjustFileMeta.textContent = info
        ? `${info.name} (${info.sizeKb} KB) • ${info.timeCount} time points`
        : '';
    });

    els.formAdjust.addEventListener('submit', async (e) => {
      e.preventDefault();
      const file = els.adjustFile.files?.[0];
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
      const info = await inspectGPXFile(els.phdGpxFile.files?.[0]);
      els.phdGpxMeta.textContent = info
        ? `${info.name} (${info.sizeKb} KB) • ${info.timeCount} time points`
        : '';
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
      const gpxFile = els.phdGpxFile.files?.[0];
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
    els.mergeGpx1.addEventListener('change', updateMergePreview);
    els.mergeGpx2.addEventListener('change', updateMergePreview);

    els.formMerge.addEventListener('submit', async (e) => {
      e.preventDefault();
      const f1 = els.mergeGpx1.files?.[0];
      const f2 = els.mergeGpx2.files?.[0];
      if (!f1 || !f2) return showToast('Please upload both GPX 1 and GPX 2.', 'error');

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
      const blob = new Blob([state.lastDownload.xmlContent], { type: 'application/gpx+xml' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = state.lastDownload.filename;
      a.click();
      URL.revokeObjectURL(url);
    });

    // Analyze result directly in Run Analyzer
    document.getElementById('btn-analyze-result')?.addEventListener('click', () => {
      if (!state.lastDownload?.xmlContent) return;
      const { xmlContent, filename } = state.lastDownload;
      openTool('analyzer');
      requestAnimationFrame(() => {
        window.dispatchEvent(new CustomEvent('powergpx:load-gpx-xml', {
          detail: { xml: xmlContent, filename }
        }));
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
    let beOriginalValues = { name: '', type: '', creator: '', totalDistanceKm: 0, isFit: false };

    async function inspectBasicEditorGPX(file) {
      if (!file) return null;
      const text = await file.text();
      const matches = [...text.matchAll(/<time\b[^>]*>([\s\S]*?)<\/time>/gi)];
      const validTimes = matches
        .map((m) => m[1].trim())
        .filter((t) => !Number.isNaN(Date.parse(t)));

      // Extract distance from trkpt elements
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

      // Extract original name and type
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
      const arrayBuffer = await file.arrayBuffer();

      // Parse FIT file using a simple approach
      // We'll use the server API to get the info since browser can't easily parse FIT
      const formData = new FormData();
      formData.append('gpx', file);

      const res = await fetch('/api/basic-editor', {
        method: 'POST',
        body: formData
      });

      if (!res.ok) {
        throw new Error('Failed to inspect FIT file');
      }

      const data = await res.json();
      if (!data.ok || !data.fitInfo) {
        throw new Error('Invalid FIT file response');
      }

      return {
        name: file.name,
        sizeKb: (file.size / 1024).toFixed(1),
        totalDistanceKm: 0, // FIT files don't have distance in same way
        originalName: '',
        originalType: '',
        originalCreator: '',
        isFit: true,
        fitInfo: data.fitInfo
      };
    }

    els.beFile?.addEventListener('change', async () => {
      const file = els.beFile.files?.[0];
      if (!file) {
        els.beFileMeta.textContent = '';
        els.beTotalDistance.value = '';
        beOriginalValues = { name: '', type: '', creator: '', totalDistanceKm: 0, isFit: false };
        // Show GPX sections, hide FIT section
        els.beGpxTagsSection?.classList.remove('hidden');
        els.beTrimSection?.classList.remove('hidden');
        els.beCreatorSection?.classList.remove('hidden');
        els.beFitTimestampSection?.classList.add('hidden');
        els.beDistanceHint.textContent = 'Upload a GPX to see total distance';
        return;
      }

      const isFit = file.name.toLowerCase().endsWith('.fit');

      if (isFit) {
        // Handle FIT file
        try {
          const info = await inspectBasicEditorFIT(file);
          beOriginalValues = {
            name: '',
            type: '',
            creator: '',
            totalDistanceKm: 0,
            isFit: true
          };

          // Show FIT timestamp section, hide GPX sections
          els.beGpxTagsSection?.classList.add('hidden');
          els.beTrimSection?.classList.add('hidden');
          els.beCreatorSection?.classList.add('hidden');
          els.beFitTimestampSection?.classList.remove('hidden');
          els.beDistanceHint.textContent = 'FIT file detected — timestamp editing available';

          if (info.fitInfo?.earliestTimestamp) {
            const date = new Date(info.fitInfo.earliestTimestamp);
            els.beFitCurrentStart.value = date.toLocaleString();
            // Set default new start to current detected time (user can change)
            const localISO = date.toISOString().slice(0, 16);
            els.beFitNewStart.value = localISO;
          }

          els.beFileMeta.textContent = `${info.name} (${info.sizeKb} KB) • FIT activity`;
        } catch (err) {
          els.beFileMeta.textContent = `${file.name} (error: ${err.message})`;
          showToast('Failed to inspect FIT file: ' + err.message, 'error');
        }
      } else {
        // Handle GPX file (existing logic)
        try {
          const info = await inspectBasicEditorGPX(file);
          beOriginalValues = {
            name: info.originalName,
            type: info.originalType,
            creator: info.originalCreator,
            totalDistanceKm: info.totalDistanceKm,
            isFit: false
          };

          // Show GPX sections, hide FIT section
          els.beGpxTagsSection?.classList.remove('hidden');
          els.beTrimSection?.classList.remove('hidden');
          els.beCreatorSection?.classList.remove('hidden');
          els.beFitTimestampSection?.classList.add('hidden');
          els.beDistanceHint.textContent = 'Upload a GPX to see total distance';

          els.beFileMeta.textContent = `${info.name} (${info.sizeKb} KB) • ${info.timeCount} time points`;
          els.beTotalDistance.value = info.totalDistanceKm.toFixed(2) + ' km';

          // Update trim preset max values (disable presets > total distance)
          const totalKm = info.totalDistanceKm;
          Array.from(els.beTrimPreset.options).forEach((opt, idx) => {
            if (idx === 0) return;
            const val = parseFloat(opt.value);
            opt.disabled = val >= totalKm;
            if (val >= totalKm) opt.textContent += ` (max: ${totalKm.toFixed(2)} km)`;
          });
          els.beTrimCustom.max = totalKm.toFixed(2);
          els.beTrimCustom.placeholder = `e.g., ${Math.min(10, totalKm - 0.01).toFixed(2)}`;
        } catch {
          els.beFileMeta.textContent = file.name;
        }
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
      if (val > 0 && val < max) {
        els.beTrimHint.classList.add('hidden');
        els.beTrimCustom.classList.remove('border-rose-500');
        els.beTrimCustom.classList.add('border-slate-300');
      } else if (val >= max) {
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
      showToast('Original values loaded.', 'info');
    });

    els.beBtnResetAll?.addEventListener('click', () => {
      els.beName.value = '';
      els.beType.value = '';
      els.beTrimPreset.value = '';
      els.beTrimCustom.value = '';
      els.beTrimHint.classList.add('hidden');
      els.beTrimCustom.classList.remove('border-rose-500');
      els.beCreatorSelect.value = '';
      els.beCreatorCustom.value = '';
      showToast('All fields reset.', 'info');
    });

    els.beBtnAutoName?.addEventListener('click', () => {
      const file = els.beFile.files?.[0];
      if (!file) return showToast('Upload a GPX file first.', 'error');
      if (file.name.toLowerCase().endsWith('.fit')) return showToast('Auto-name only available for GPX files.', 'error');
      const now = new Date();
      const dateStr = now.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      const timeStr = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false }).replace(':', '.');
      els.beName.value = `${dateStr} Run`;
      els.beType.value = 'running';
      showToast('Auto-generated name applied.', 'success');
    });

    els.formBasicEditor?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const file = els.beFile.files?.[0];
      if (!file) return showToast('Please select a GPX or FIT file first.', 'error');

      const isFit = file.name.toLowerCase().endsWith('.fit');

      if (isFit) {
        // Handle FIT file - timestamp editing
        const fitNewStartTime = els.beFitNewStart.value;
        if (!fitNewStartTime) {
          return showToast('Please select a new start time for the FIT activity.', 'error');
        }

        try {
          showToast('Editing FIT timestamps...', 'info');
          const fd = new FormData();
          fd.append('gpx', file);
          fd.append('fitNewStartTime', fitNewStartTime);

          const res = await fetch('/api/basic-editor', {
            method: 'POST',
            body: fd
          });

          if (!res.ok) {
            const errData = await res.json();
            throw new Error(errData.error || `Edit failed (${res.status})`);
          }

          // Handle binary FIT file response
          const blob = await res.blob();
          const fitName = file.name.replace(/\.fit$/i, '_edited.fit');

          // Create download
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = fitName;
          a.click();
          URL.revokeObjectURL(url);

          // Show result box
          const summary = { message: 'FIT timestamps edited successfully', originalFile: file.name, outputFile: fitName, newStartTime: fitNewStartTime };
          showResult(fitName, summary, ''); // Empty XML since it's binary FIT

          showToast('FIT timestamp editing completed.', 'success');
        } catch (err) {
          showToast(err.message, 'error');
        }
      } else {
        // Handle GPX file (existing logic)
        // Validate trim distance
        const trimCustom = parseFloat(els.beTrimCustom.value);
        const trimPreset = parseFloat(els.beTrimPreset.value);
        const trimDistance = trimCustom || trimPreset;
        const maxDistance = beOriginalValues.totalDistanceKm;

        if (trimDistance && trimDistance >= maxDistance) {
          return showToast(`Trim distance (${trimDistance} km) cannot exceed total distance (${maxDistance.toFixed(2)} km).`, 'error');
        }

        const name = els.beName.value.trim();
        const type = els.beType.value.trim();
        const creator = els.beCreatorCustom.value.trim() || els.beCreatorSelect.value.trim();

        try {
          showToast('Applying Basic Editor changes...', 'info');
          const fd = new FormData();
          fd.append('gpx', file);
          if (name) fd.append('name', name);
          if (type) fd.append('type', type);
          if (creator) fd.append('creator', creator);
          if (trimDistance) fd.append('trimDistanceKm', String(trimDistance));

          const data = await postFormData('/api/basic-editor', fd);
          showResult(data.filename, data.summary, data.xml);
          showToast('Basic Editor completed.', 'success');
        } catch (err) {
          showToast(err.message, 'error');
        }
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
        showResult(fitName, summary, gpxXml);

        showToast('GPX to FIT conversion completed.', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    renderReplicatorRows(els.repLapCount?.value || 3);
  }

  window.PowerGPX = {
    showToast
  };

  async function init() {
    initTheme();
    els.phdLapsJson.value = JSON.stringify(SAMPLE_LAPS, null, 2);
    bindEvents();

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
