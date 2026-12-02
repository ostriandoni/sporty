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
    analyzer: {
      activity: null,
      useMovingTime: true,
      splitStepMeters: 1000,
      highlightedSplitIdx: null,
      mapColorMode: 'pace',
      seriesVisibility: { pace: true, hr: true, ele: true },
      mapTransform: null,
      hoverPointIndex: null,
      chartHoverIdx: null,
      chartSamples: []
    }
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
      analyzer: document.getElementById('panel-analyzer')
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
      els.tabRegister.className = 'py-2 text-sm font-medium rounded-lg text-slate-400 hover:text-white transition cursor-pointer';
      els.authSubmitBtn.textContent = 'Sign In';
    } else {
      els.tabRegister.className = 'py-2 text-sm font-medium rounded-lg bg-sky-600 text-white transition cursor-pointer';
      els.tabLogin.className = 'py-2 text-sm font-medium rounded-lg text-slate-400 hover:text-white transition cursor-pointer';
      els.authSubmitBtn.textContent = 'Create Account';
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
      analyzer: 'TOOL: RUN ANALYZER'
    };
    els.workspaceBadge.textContent = labels[toolName] || toolName.toUpperCase();

    Object.entries(els.panels).forEach(([key, panel]) => {
      panel.classList.toggle('hidden', key !== toolName);
    });

    if (toolName === 'analyzer' && state.analyzer.activity) {
      requestAnimationFrame(() => renderAnalyzer());
    }
  }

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
      if (supabaseClient) {
        await supabaseClient.auth.signOut();
      }
      state.session = null;
      renderAuthGate();
      showToast('Signed out.', 'info');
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

    document.getElementById('analyzer-gpx-file')?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const txt = await file.text();
        state.analyzer.activity = parseGPXForAnalyzer(txt, file.name);
        state.analyzer.highlightedSplitIdx = null;
        renderAnalyzer();
        showToast(`Loaded ${file.name}`, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
      e.target.value = '';
    });

    document.getElementById('btn-analyzer-sample')?.addEventListener('click', () => {
      state.analyzer.activity = parseGPXForAnalyzer(buildSampleRunGPX(), 'Sample_Run.gpx');
      state.analyzer.highlightedSplitIdx = null;
      renderAnalyzer();
      showToast('Sample run loaded.', 'success');
    });

    document.getElementById('analyzer-time-moving')?.addEventListener('click', () => {
      state.analyzer.useMovingTime = true;
      renderAnalyzer();
    });

    document.getElementById('analyzer-time-elapsed')?.addEventListener('click', () => {
      state.analyzer.useMovingTime = false;
      renderAnalyzer();
    });

    document.getElementById('analyzer-split-step')?.addEventListener('change', (e) => {
      state.analyzer.splitStepMeters = Number(e.target.value);
      state.analyzer.highlightedSplitIdx = null;
      renderAnalyzer();
    });

    document.getElementById('an-map-color')?.addEventListener('click', (e) => {
      state.analyzer.mapColorMode = state.analyzer.mapColorMode === 'pace' ? 'elevation' : 'pace';
      e.target.textContent = state.analyzer.mapColorMode === 'pace' ? 'Color: Pace' : 'Color: Elevation';
      renderAnalyzer();
    });

    document.getElementById('an-map-clear')?.addEventListener('click', (e) => {
      state.analyzer.highlightedSplitIdx = null;
      e.target.classList.add('hidden');
      renderAnalyzer();
    });

    ['pace', 'hr', 'ele'].forEach((k) => {
      document.getElementById(`an-tog-${k}`)?.addEventListener('click', () => {
        state.analyzer.seriesVisibility[k] = !state.analyzer.seriesVisibility[k];
        renderAnalyzer();
      });
    });

    document.getElementById('an-copy-md')?.addEventListener('click', exportAnalyzerMarkdown);
    document.getElementById('an-export-csv')?.addEventListener('click', exportAnalyzerCSV);
    document.getElementById('an-export-json')?.addEventListener('click', exportAnalyzerLapsJSON);
  }

  function haversineMeters(lat1, lon1, lat2, lon2) {
    const R = 6371000;
    const toRad = (deg) => (deg * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    return R * (2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
  }

  function extractHeartRateFromNode(trkpt) {
    const descendants = trkpt.getElementsByTagName('*');
    for (let i = 0; i < descendants.length; i++) {
      const localName = (descendants[i].localName || descendants[i].nodeName).toLowerCase();
      if (localName === 'hr' || localName.endsWith(':hr') || localName === 'heartrate') {
        const val = parseFloat(descendants[i].textContent.trim());
        if (!Number.isNaN(val) && val > 25 && val < 245) return val;
      }
    }
    return null;
  }

  function formatPaceSec(secPerKm) {
    if (!secPerKm || !Number.isFinite(secPerKm) || secPerKm <= 0 || secPerKm > 3600) return '--:--';
    const totalSec = Math.round(secPerKm);
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  }

  function formatDurationSec(totalSeconds) {
    if (!totalSeconds || !Number.isFinite(totalSeconds) || totalSeconds < 0) return '00:00';
    const s = Math.round(totalSeconds);
    const hrs = Math.floor(s / 3600);
    const mins = Math.floor((s % 3600) / 60);
    const secs = s % 60;
    return hrs > 0
      ? `${hrs}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`
      : `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }

  function parseGPXForAnalyzer(xmlString, fileName = 'Activity.gpx') {
    const parser = new DOMParser();
    const xmlDoc = parser.parseFromString(xmlString, 'application/xml');
    if (xmlDoc.querySelector('parsererror')) {
      throw new Error('Invalid GPX XML file.');
    }

    const nameEl = xmlDoc.querySelector('trk > name') || xmlDoc.querySelector('metadata > name');
    const name = nameEl?.textContent?.trim() || fileName.replace(/\.gpx$/i, '');
    const trkpts = Array.from(xmlDoc.querySelectorAll('trkpt'));
    if (trkpts.length < 2) {
      throw new Error('GPX file must contain at least 2 <trkpt> points.');
    }

    const raw = [];
    for (const pt of trkpts) {
      const lat = parseFloat(pt.getAttribute('lat'));
      const lon = parseFloat(pt.getAttribute('lon'));
      if (Number.isNaN(lat) || Number.isNaN(lon)) continue;
      const eleEl = pt.querySelector('ele');
      const timeEl = pt.querySelector('time');
      const ele = eleEl ? parseFloat(eleEl.textContent) : null;
      const timeMs = timeEl ? Date.parse(timeEl.textContent.trim()) : null;
      raw.push({
        lat,
        lon,
        ele: ele !== null && !Number.isNaN(ele) ? ele : null,
        timeMs: timeMs !== null && !Number.isNaN(timeMs) ? timeMs : null,
        hr: extractHeartRateFromNode(pt)
      });
    }

    if (raw.length < 2) {
      throw new Error('Fewer than 2 valid coordinates found.');
    }

    let cumDist = 0;
    let cumMovingSec = 0;
    let cumElapsedSec = 0;
    let eleGain = 0;
    let hrSum = 0;
    let hrCount = 0;
    let hrMax = 0;

    const points = raw.map((curr, i) => {
      let segDist = 0;
      let segElapsedSec = 0;
      let segMovingSec = 0;
      let speedMps = 0;

      if (i > 0) {
        const prev = raw[i - 1];
        segDist = haversineMeters(prev.lat, prev.lon, curr.lat, curr.lon);
        if (curr.timeMs !== null && prev.timeMs !== null && curr.timeMs >= prev.timeMs) {
          segElapsedSec = (curr.timeMs - prev.timeMs) / 1000;
        }
        if (segElapsedSec > 0) {
          speedMps = segDist / segElapsedSec;
          if (speedMps >= 0.8 && segElapsedSec <= 30) {
            segMovingSec = segElapsedSec;
          }
        }
        if (curr.ele !== null && prev.ele !== null && curr.ele - prev.ele > 0.6) {
          eleGain += curr.ele - prev.ele;
        }
      }

      cumDist += segDist;
      cumElapsedSec += segElapsedSec;
      cumMovingSec += segMovingSec;

      if (curr.hr !== null) {
        hrSum += curr.hr;
        hrCount++;
        if (curr.hr > hrMax) hrMax = curr.hr;
      }

      return {
        ...curr,
        cumDist,
        cumMovingSec,
        cumElapsedSec,
        segDist,
        speedMps
      };
    });

    const hasTimestamps = points.some((p) => p.timeMs !== null) && cumElapsedSec > 0;
    if (cumMovingSec === 0 && cumElapsedSec > 0) cumMovingSec = cumElapsedSec;

    return {
      name,
      points,
      totalDist: cumDist,
      totalMovingSec: cumMovingSec,
      totalElapsedSec: cumElapsedSec,
      eleGain,
      avgHr: hrCount > 0 ? Math.round(hrSum / hrCount) : null,
      maxHr: hrCount > 0 ? Math.round(hrMax) : null,
      hasTimestamps,
      hasElevation: points.some((p) => p.ele !== null)
    };
  }

  function calculateAnalyzerSplits(activity, stepMeters, useMovingTime) {
    const pts = activity.points;
    const splits = [];
    let nextTarget = stepMeters;
    let startDist = 0;
    let startTime = 0;
    let startIdx = 0;

    function metricsBetween(aIdx, bIdx) {
      let hrWeighted = 0;
      let hrWeight = 0;
      let gain = 0;
      let loss = 0;
      for (let k = aIdx; k <= bIdx; k++) {
        if (pts[k].hr !== null) {
          const w = pts[k].segDist > 0 ? pts[k].segDist : 1;
          hrWeighted += pts[k].hr * w;
          hrWeight += w;
        }
        if (k > aIdx && pts[k].ele !== null && pts[k - 1].ele !== null) {
          const d = pts[k].ele - pts[k - 1].ele;
          if (d > 0) gain += d;
          else loss += Math.abs(d);
        }
      }
      return {
        avgHr: hrWeight > 0 ? Math.round(hrWeighted / hrWeight) : null,
        eleGain: Math.round(gain),
        eleLoss: Math.round(loss)
      };
    }

    for (let i = 1; i < pts.length; i++) {
      const prev = pts[i - 1];
      const curr = pts[i];
      while (curr.cumDist >= nextTarget && nextTarget <= activity.totalDist + 0.01) {
        const span = curr.cumDist - prev.cumDist;
        const ratio = span > 0 ? (nextTarget - prev.cumDist) / span : 0;
        const tPrev = useMovingTime ? prev.cumMovingSec : prev.cumElapsedSec;
        const tCurr = useMovingTime ? curr.cumMovingSec : curr.cumElapsedSec;
        const interpTime = tPrev + ratio * (tCurr - tPrev);
        const dist = nextTarget - startDist;
        const dur = Math.max(0, interpTime - startTime);
        const paceSecPerKm = dist > 0 ? dur / (dist / 1000) : 0;
        const m = metricsBetween(startIdx, i - 1);

        splits.push({
          number: splits.length + 1,
          isPartial: false,
          distanceM: dist,
          durationSec: dur,
          cumulativeSec: interpTime,
          paceSecPerKm,
          eleGain: m.eleGain,
          eleLoss: m.eleLoss,
          avgHr: m.avgHr,
          startPtIdx: startIdx,
          endPtIdx: i
        });

        startDist = nextTarget;
        startTime = interpTime;
        startIdx = i;
        nextTarget += stepMeters;
      }
    }

    const last = pts[pts.length - 1];
    const remDist = last.cumDist - startDist;
    if (remDist >= 5) {
      const finalTime = useMovingTime ? last.cumMovingSec : last.cumElapsedSec;
      const dur = Math.max(0, finalTime - startTime);
      const paceSecPerKm = remDist > 0 ? dur / (remDist / 1000) : 0;
      const m = metricsBetween(startIdx, pts.length - 1);
      splits.push({
        number: splits.length + 1,
        isPartial: true,
        distanceM: remDist,
        durationSec: dur,
        cumulativeSec: finalTime,
        paceSecPerKm,
        eleGain: m.eleGain,
        eleLoss: m.eleLoss,
        avgHr: m.avgHr,
        startPtIdx: startIdx,
        endPtIdx: pts.length - 1
      });
    }

    return splits;
  }

  function triggerDownload(content, filename, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  function exportAnalyzerMarkdown() {
    const an = state.analyzer;
    if (!an.activity) return;
    const splits = calculateAnalyzerSplits(an.activity, an.splitStepMeters, an.useMovingTime);
    const lines = [
      `### ${an.activity.name} (${(an.activity.totalDist / 1000).toFixed(2)} km)`,
      `| Split | Distance | Split Time | Pace (/km) | Elev + / - | Avg HR | Cumulative Time |`,
      `| :--- | :--- | :--- | :--- | :--- | :--- | :--- |`
    ];
    splits.forEach((s) => {
      const ele = an.activity.hasElevation ? `+${s.eleGain}m / -${s.eleLoss}m` : '-';
      const hr = s.avgHr ? `${s.avgHr} bpm` : '-';
      lines.push(`| #${s.number} | ${(s.distanceM / 1000).toFixed(2)} km | ${formatDurationSec(s.durationSec)} | ${formatPaceSec(s.paceSecPerKm)} | ${ele} | ${hr} | ${formatDurationSec(s.cumulativeSec)} |`);
    });
    navigator.clipboard?.writeText(lines.join('\n')).catch(() => { });
    showToast('Markdown splits copied.', 'success');
  }

  function exportAnalyzerCSV() {
    const an = state.analyzer;
    if (!an.activity) return;
    const splits = calculateAnalyzerSplits(an.activity, an.splitStepMeters, an.useMovingTime);
    const headers = ['Split', 'Distance_km', 'Split_Time', 'Pace_min_km', 'Elev_Gain_m', 'Elev_Loss_m', 'Avg_HR_bpm', 'Cumulative_Time'];
    const rows = splits.map((s) => [
      s.number,
      (s.distanceM / 1000).toFixed(2),
      formatDurationSec(s.durationSec),
      formatPaceSec(s.paceSecPerKm),
      s.eleGain,
      s.eleLoss,
      s.avgHr ?? '',
      formatDurationSec(s.cumulativeSec)
    ]);
    triggerDownload(
      [headers.join(','), ...rows.map((r) => r.join(','))].join('\n'),
      `${an.activity.name.replace(/[^a-z0-9_-]/gi, '_')}_splits.csv`,
      'text/csv;charset=utf-8;'
    );
    showToast('CSV exported.', 'success');
  }

  // Format matches laps.json.example: [{"p":"6:12","h":130,"d":1.00}, ...]
  function exportAnalyzerLapsJSON() {
    const an = state.analyzer;
    if (!an.activity) return;
    const splits = calculateAnalyzerSplits(an.activity, an.splitStepMeters, an.useMovingTime);
    const lapsPayload = splits.map((s) => {
      const paceFormatted = formatPaceSec(s.paceSecPerKm);
      return {
        p: paceFormatted === '--:--' ? '6:00' : paceFormatted,
        h: s.avgHr ?? an.activity.avgHr ?? 140,
        d: Number((s.distanceM / 1000).toFixed(2))
      };
    });
    triggerDownload(
      JSON.stringify(lapsPayload, null, 2),
      'laps.json',
      'application/json;charset=utf-8;'
    );
    showToast('Laps JSON exported (laps.json format).', 'success');
  }

  function drawAnalyzerRouteAndChart(activity, splits) {
    const routeCanvas = document.getElementById('an-route-canvas');
    const chartCanvas = document.getElementById('an-chart-canvas');
    if (!routeCanvas || !chartCanvas || !activity) return;

    const dpr = window.devicePixelRatio || 1;
    const rRect = routeCanvas.getBoundingClientRect();
    if (rRect.width > 0 && rRect.height > 0) {
      routeCanvas.width = Math.round(rRect.width * dpr);
      routeCanvas.height = Math.round(rRect.height * dpr);
      const rCtx = routeCanvas.getContext('2d');
      rCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      rCtx.clearRect(0, 0, rRect.width, rRect.height);

      const pts = activity.points;
      let minLat = Infinity, maxLat = -Infinity, minLon = Infinity, maxLon = -Infinity;
      for (const p of pts) {
        if (p.lat < minLat) minLat = p.lat;
        if (p.lat > maxLat) maxLat = p.lat;
        if (p.lon < minLon) minLon = p.lon;
        if (p.lon > maxLon) maxLon = p.lon;
      }
      const lonScale = Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180);
      const spanX = Math.max(1e-6, (maxLon - minLon) * lonScale);
      const spanY = Math.max(1e-6, maxLat - minLat);
      const pad = 28;
      const scale = Math.min((rRect.width - pad * 2) / spanX, (rRect.height - pad * 2) / spanY);
      const ox = pad + ((rRect.width - pad * 2) - spanX * scale) / 2;
      const oy = pad + ((rRect.height - pad * 2) - spanY * scale) / 2;
      const project = (lat, lon) => ({
        x: ox + (lon - minLon) * lonScale * scale,
        y: oy + (maxLat - lat) * scale
      });

      rCtx.beginPath();
      pts.forEach((p, idx) => {
        const { x, y } = project(p.lat, p.lon);
        if (idx === 0) rCtx.moveTo(x, y);
        else rCtx.lineTo(x, y);
      });
      rCtx.strokeStyle = state.analyzer.mapColorMode === 'elevation' ? '#10b981' : '#f97316';
      rCtx.lineWidth = 3.5;
      rCtx.stroke();

      const hlIdx = state.analyzer.highlightedSplitIdx;
      if (hlIdx !== null && splits[hlIdx]) {
        const sp = splits[hlIdx];
        rCtx.beginPath();
        for (let i = sp.startPtIdx; i <= sp.endPtIdx; i++) {
          const { x, y } = project(pts[i].lat, pts[i].lon);
          if (i === sp.startPtIdx) rCtx.moveTo(x, y);
          else rCtx.lineTo(x, y);
        }
        rCtx.strokeStyle = '#38bdf8';
        rCtx.lineWidth = 6;
        rCtx.stroke();
      }
    }

    const cRect = chartCanvas.getBoundingClientRect();
    if (cRect.width > 0 && cRect.height > 0) {
      chartCanvas.width = Math.round(cRect.width * dpr);
      chartCanvas.height = Math.round(cRect.height * dpr);
      const cCtx = chartCanvas.getContext('2d');
      cCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cCtx.clearRect(0, 0, cRect.width, cRect.height);

      const vis = state.analyzer.seriesVisibility;
      const pts = activity.points;
      const padL = 36, padR = 16, padT = 16, padB = 24;
      const pw = Math.max(20, cRect.width - padL - padR);
      const ph = Math.max(20, cRect.height - padT - padB);

      if (vis.ele) {
        const eles = pts.map((p) => p.ele).filter((v) => v !== null);
        if (eles.length > 1) {
          const minE = Math.min(...eles), maxE = Math.max(...eles), spanE = Math.max(1, maxE - minE);
          cCtx.beginPath();
          let started = false;
          pts.forEach((p, i) => {
            if (p.ele === null) return;
            const x = padL + (i / (pts.length - 1)) * pw;
            const y = padT + ph - ((p.ele - minE) / spanE) * ph;
            if (!started) { cCtx.moveTo(x, y); started = true; }
            else cCtx.lineTo(x, y);
          });
          cCtx.strokeStyle = '#10b981';
          cCtx.lineWidth = 1.8;
          cCtx.stroke();
        }
      }

      if (vis.hr) {
        const hrs = pts.map((p) => p.hr).filter((v) => v !== null);
        if (hrs.length > 1) {
          const minH = Math.min(...hrs), maxH = Math.max(...hrs), spanH = Math.max(1, maxH - minH);
          cCtx.beginPath();
          let started = false;
          pts.forEach((p, i) => {
            if (p.hr === null) return;
            const x = padL + (i / (pts.length - 1)) * pw;
            const y = padT + ph - ((p.hr - minH) / spanH) * ph;
            if (!started) { cCtx.moveTo(x, y); started = true; }
            else cCtx.lineTo(x, y);
          });
          cCtx.strokeStyle = '#f43f5e';
          cCtx.lineWidth = 1.8;
          cCtx.stroke();
        }
      }

      if (vis.pace) {
        cCtx.beginPath();
        let started = false;
        pts.forEach((p, i) => {
          const spd = Math.max(0.5, Math.min(8, p.speedMps || 2.5));
          const x = padL + (i / (pts.length - 1)) * pw;
          const y = padT + ph - ((spd - 0.5) / 7.5) * ph;
          if (!started) { cCtx.moveTo(x, y); started = true; }
          else cCtx.lineTo(x, y);
        });
        cCtx.strokeStyle = '#38bdf8';
        cCtx.lineWidth = 2;
        cCtx.stroke();
      }
    }
  }

  function renderAnalyzer() {
    const an = state.analyzer;
    const act = an.activity;
    const contentEl = document.getElementById('analyzer-content');
    const metaEl = document.getElementById('analyzer-title-meta');
    if (!act || !contentEl) return;

    contentEl.classList.remove('hidden');
    metaEl.textContent = `${act.name} • ${(act.totalDist / 1000).toFixed(2)} km • ${act.points.length} pts`;

    const splits = calculateAnalyzerSplits(act, an.splitStepMeters, an.useMovingTime);
    const distKm = act.totalDist / 1000;
    const durSec = an.useMovingTime ? act.totalMovingSec : act.totalElapsedSec;
    const avgPace = act.hasTimestamps && distKm > 0 ? durSec / distKm : 0;

    document.getElementById('an-kpi-dist').textContent = `${distKm.toFixed(2)} km`;
    document.getElementById('an-kpi-time-label').textContent = an.useMovingTime ? 'Moving Time' : 'Elapsed Time';
    document.getElementById('an-kpi-time').textContent = act.hasTimestamps ? formatDurationSec(durSec) : '--:--';
    document.getElementById('an-kpi-pace').textContent = `${formatPaceSec(avgPace)} /km`;
    document.getElementById('an-kpi-hr').textContent = act.avgHr ? `${act.avgHr} bpm` : '-- bpm';
    document.getElementById('an-kpi-ele').textContent = act.hasElevation ? `+${Math.round(act.eleGain)} m` : '-- m';

    const validSplits = splits.filter((s) => s.paceSecPerKm > 0 && !s.isPartial);
    const bestPool = validSplits.length > 0 ? validSplits : splits.filter((s) => s.paceSecPerKm > 0);
    if (bestPool.length > 0) {
      const best = bestPool.reduce((m, s) => (s.paceSecPerKm < m.paceSecPerKm ? s : m), bestPool[0]);
      document.getElementById('an-kpi-best').textContent = `${formatPaceSec(best.paceSecPerKm)} /km`;
    } else {
      document.getElementById('an-kpi-best').textContent = '--:-- /km';
    }

    const tbody = document.getElementById('an-splits-body');
    tbody.innerHTML = splits.map((s, idx) => {
      const active = an.highlightedSplitIdx === idx;
      return `
        <tr data-an-split="${idx}" class="cursor-pointer transition ${active ? 'bg-sky-500/15' : 'hover:bg-slate-800/50'}">
          <td class="py-2.5 px-4 font-bold">#${s.number}</td>
          <td class="py-2.5 px-4 font-mono">${(s.distanceM / 1000).toFixed(2)} km</td>
          <td class="py-2.5 px-4 font-mono">${act.hasTimestamps ? formatDurationSec(s.durationSec) : '--:--'}</td>
          <td class="py-2.5 px-4 font-mono font-semibold text-sky-300">${formatPaceSec(s.paceSecPerKm)}</td>
          <td class="py-2.5 px-4 text-right font-mono text-emerald-400">+${s.eleGain}m / -${s.eleLoss}m</td>
          <td class="py-2.5 px-4 text-right font-mono text-rose-400">${s.avgHr ? `${s.avgHr} bpm` : '--'}</td>
          <td class="py-2.5 px-4 text-right font-mono text-slate-400">${act.hasTimestamps ? formatDurationSec(s.cumulativeSec) : '--:--'}</td>
        </tr>
      `;
    }).join('');

    tbody.querySelectorAll('[data-an-split]').forEach((tr) => {
      tr.addEventListener('click', () => {
        const idx = Number(tr.getAttribute('data-an-split'));
        an.highlightedSplitIdx = an.highlightedSplitIdx === idx ? null : idx;
        document.getElementById('an-map-clear')?.classList.toggle('hidden', an.highlightedSplitIdx === null);
        renderAnalyzer();
      });
    });

    drawAnalyzerRouteAndChart(act, splits);
  }

  function buildSampleRunGPX() {
    let xml = '<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1" xmlns:ns3="http://www.garmin.com/xmlschemas/TrackPointExtension/v1"><trk><name>Sample Tempo Run</name><trkseg>';
    const baseTime = Date.now() - 1800 * 1000;
    for (let i = 0; i <= 120; i++) {
      const t = i / 120;
      const lat = -6.2 + Math.sin(t * Math.PI * 2) * 0.006;
      const lon = 106.8 + Math.cos(t * Math.PI * 2) * 0.006;
      const ele = (25 + Math.sin(t * Math.PI * 4) * 8).toFixed(1);
      const hr = Math.round(135 + t * 25);
      const iso = new Date(baseTime + i * 12 * 1000).toISOString();
      xml += `<trkpt lat="${lat.toFixed(6)}" lon="${lon.toFixed(6)}"><ele>${ele}</ele><time>${iso}</time><extensions><ns3:TrackPointExtension><ns3:hr>${hr}</ns3:hr></ns3:TrackPointExtension></extensions></trkpt>`;
    }
    return `${xml}</trkseg></trk></gpx>`;
  }

  async function init() {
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
