/* ==========================================================================
   MALIBU WORKSHOP // COMMAND CONSOLE CONTROLLER
   Handles: Clap synth & optional mic AnalyserNode, 3-stage wake-up lighting
            sequence (0.0-0.3s wall amber -> 0.3-0.6s floor LEDs -> 0.6-1.0s
            hero monitors), horizontal sliding Hall of Armor track (buttons,
            tabs, keyboard arrows, mouse drag & touch swipe), Lab bay jumper,
            email copy & freelance side-drawer.
   ========================================================================== */

(function () {
  'use strict';

  const prefersReducedMotion =
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const hasGsap = typeof window.gsap !== 'undefined';
  const hasScrollTrigger = typeof window.ScrollTrigger !== 'undefined';
  if (hasGsap && hasScrollTrigger) {
    window.gsap.registerPlugin(window.ScrollTrigger);
  }

  const a11yStatus = document.getElementById('a11y-status');
  function announce(msg) {
    if (a11yStatus) a11yStatus.textContent = msg;
  }

  /* ------------------------------------------------------------------------
     1. WORKSHOP RIFF AUDIO (plays once per trigger, loop = false)
     ------------------------------------------------------------------------ */
  const riffAudio = document.getElementById('workshop-riff');
  const audioToggleBtn = document.getElementById('audio-toggle-btn');
  const audioReplayBtn = document.getElementById('audio-replay-btn');

  let audioCtx = null;

  function ensureAudioContext() {
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return null;
    if (!audioCtx) audioCtx = new AudioCtor();
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(function () {});
    }
    return audioCtx;
  }

  if (riffAudio) {
    riffAudio.loop = false;
  }

  function syncAudioUI(state) {
    if (!audioToggleBtn || !audioReplayBtn) return;
    if (state === 'playing') {
      audioToggleBtn.textContent = '[ PAUSE ]';
      audioToggleBtn.setAttribute('aria-pressed', 'true');
      audioToggleBtn.classList.add('is-playing');
      audioReplayBtn.classList.remove('is-ended');
    } else if (state === 'ended') {
      audioToggleBtn.textContent = '[ PLAY ]';
      audioToggleBtn.setAttribute('aria-pressed', 'false');
      audioToggleBtn.classList.remove('is-playing');
      audioReplayBtn.classList.add('is-ended');
    } else {
      audioToggleBtn.textContent = '[ PLAY ]';
      audioToggleBtn.setAttribute('aria-pressed', 'false');
      audioToggleBtn.classList.remove('is-playing');
      audioReplayBtn.classList.remove('is-ended');
    }
  }

  function playRiffFromStart() {
    if (!riffAudio) return;
    riffAudio.loop = false;
    try {
      riffAudio.currentTime = 0;
    } catch (e) { /* metadata may not be ready yet */ }
    const playPromise = riffAudio.play();
    if (playPromise && typeof playPromise.then === 'function') {
      playPromise
        .then(function () {
          syncAudioUI('playing');
        })
        .catch(function () {
          syncAudioUI('paused');
        });
    } else {
      syncAudioUI('playing');
    }
  }

  function stopAndResetRiff() {
    if (!riffAudio) return;
    riffAudio.pause();
    try {
      riffAudio.currentTime = 0;
    } catch (e) { /* ignore */ }
    syncAudioUI('paused');
  }

  if (riffAudio) {
    riffAudio.addEventListener('play', function () {
      syncAudioUI('playing');
    });
    riffAudio.addEventListener('pause', function () {
      if (!riffAudio.ended) {
        syncAudioUI('paused');
      }
    });
    riffAudio.addEventListener('ended', function () {
      riffAudio.loop = false;
      try {
        riffAudio.currentTime = 0;
      } catch (e) { /* ignore */ }
      syncAudioUI('ended');
      announce('Workshop riff finished. Ready to replay once again.');
    });
  }

  if (audioToggleBtn) {
    audioToggleBtn.addEventListener('click', function () {
      if (!riffAudio) return;
      if (riffAudio.paused || riffAudio.ended) {
        riffAudio.loop = false;
        if (riffAudio.ended) {
          try { riffAudio.currentTime = 0; } catch (e) { /* ignore */ }
        }
        const p = riffAudio.play();
        if (p && typeof p.then === 'function') {
          p.then(function () { syncAudioUI('playing'); })
           .catch(function () { syncAudioUI('paused'); });
        } else {
          syncAudioUI('playing');
        }
      } else {
        riffAudio.pause();
        syncAudioUI('paused');
      }
    });
  }

  if (audioReplayBtn) {
    audioReplayBtn.addEventListener('click', function () {
      playRiffFromStart();
    });
  }

  syncAudioUI('paused');

  /* ------------------------------------------------------------------------
     2. WAKE-UP LOGIC: CLICK (SILENT) vs. MIC CLAP (RIFF ONCE) & RESET POWER
     ------------------------------------------------------------------------ */
  const htmlEl = document.documentElement;
  const powerOverlay = document.getElementById('power-overlay');
  const powerUpBtn = document.getElementById('power-up-btn');
  const enableMicBtn = document.getElementById('enable-mic-btn');
  const micStatus = document.getElementById('mic-status');
  const resetPowerBtn = document.getElementById('reset-power-btn');

  let wakeTimer = null;
  let micStream = null;
  let micRaf = null;
  let micActive = false;

  function stopMicDetection() {
    micActive = false;
    if (micRaf) {
      cancelAnimationFrame(micRaf);
      micRaf = null;
    }
    if (micStream) {
      micStream.getTracks().forEach(function (track) { track.stop(); });
      micStream = null;
    }
    if (enableMicBtn) {
      enableMicBtn.classList.remove('is-listening');
      enableMicBtn.setAttribute('aria-pressed', 'false');
      enableMicBtn.textContent = '[ ENABLE MIC ]';
    }
  }

  function startMicDetection() {
    if (micActive) {
      stopMicDetection();
      if (micStatus) micStatus.textContent = 'AUDIO: RIFF ARMED ON CLAP';
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      if (micStatus) micStatus.textContent = 'MIC: UNAVAILABLE — CLICK TO ENTER';
      return;
    }
    const ctx = ensureAudioContext();
    if (!ctx) {
      if (micStatus) micStatus.textContent = 'AUDIO API UNAVAILABLE';
      return;
    }
    if (micStatus) micStatus.textContent = 'MIC: REQUESTING ACCESS...';

    navigator.mediaDevices
      .getUserMedia({ audio: { echoCancellation: true, noiseSuppression: false } })
      .then(function (stream) {
        if (!htmlEl.classList.contains('workshop-sleeping')) {
          stream.getTracks().forEach(function (t) { t.stop(); });
          return;
        }
        micStream = stream;
        micActive = true;

        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 512;
        analyser.smoothingTimeConstant = 0.2;
        source.connect(analyser);

        const timeData = new Uint8Array(analyser.fftSize);
        let baseline = 0.04;
        const armedAt = performance.now() + 350;

        if (enableMicBtn) {
          enableMicBtn.classList.add('is-listening');
          enableMicBtn.setAttribute('aria-pressed', 'true');
          enableMicBtn.textContent = '[ MIC: LIVE ]';
        }
        if (micStatus) micStatus.textContent = 'LISTENING — CLAP TO LAUNCH RIFF';

        function sampleMic(now) {
          if (!micActive || !htmlEl.classList.contains('workshop-sleeping')) {
            stopMicDetection();
            return;
          }
          analyser.getByteTimeDomainData(timeData);
          let peak = 0;
          let sumSq = 0;
          for (let i = 0; i < timeData.length; i++) {
            const v = (timeData[i] - 128) / 128;
            const abs = Math.abs(v);
            if (abs > peak) peak = abs;
            sumSq += v * v;
          }
          const rms = Math.sqrt(sumSq / timeData.length);

          if (now > armedAt && peak > 0.36 && peak - baseline > 0.24) {
            wakeWorkshop('mic');
            return;
          }
          baseline = baseline * 0.94 + rms * 0.06;
          micRaf = requestAnimationFrame(sampleMic);
        }

        micRaf = requestAnimationFrame(sampleMic);
      })
      .catch(function () {
        stopMicDetection();
        if (micStatus) micStatus.textContent = 'MIC: DENIED — CLICK TO ENTER';
      });
  }

  function wakeWorkshop(source) {
    if (!htmlEl.classList.contains('workshop-sleeping')) return;

    stopMicDetection();
    try {
      sessionStorage.setItem('workshopAwake', '1');
    } catch (e) { /* ignore */ }

    if (source === 'mic') {
      // Clap detected: play workshop riff once from 0:00
      playRiffFromStart();
    } else {
      // Click / Enter silent mode: do NOT play riff or any clap sound
      stopAndResetRiff();
    }

    clearTimeout(wakeTimer);
    htmlEl.classList.remove('workshop-sleeping');
    htmlEl.classList.add('workshop-waking');
    announce(
      source === 'mic'
        ? 'Malibu workshop powered up by clap. Playing workshop riff once.'
        : 'Malibu workshop entered silently.'
    );

    wakeTimer = setTimeout(function () {
      htmlEl.classList.remove('workshop-waking');
      htmlEl.classList.add('workshop-awake');
      positionArmorTrack(false);
      if (hasScrollTrigger) window.ScrollTrigger.refresh();
    }, prefersReducedMotion ? 50 : 1020);
  }

  function resetWorkshopPower() {
    clearTimeout(wakeTimer);
    stopMicDetection();
    stopAndResetRiff();
    try {
      sessionStorage.removeItem('workshopAwake');
    } catch (e) { /* ignore */ }

    if (drawer && drawer.classList.contains('is-open')) closeDrawer(true);
    setMobileMenu(false);

    window.scrollTo({ top: 0, behavior: 'instant' });
    if (micStatus) micStatus.textContent = 'AUDIO: RIFF ARMED ON CLAP';
    htmlEl.classList.remove('workshop-awake', 'workshop-waking');
    htmlEl.classList.add('workshop-sleeping');
    if (powerUpBtn) powerUpBtn.focus();
    announce('Workshop returned to standby mode.');
  }

  if (powerOverlay) {
    powerOverlay.addEventListener('click', function (e) {
      if (e.target.closest('#enable-mic-btn')) return;
      wakeWorkshop('click');
    });
  }
  if (powerUpBtn) {
    powerUpBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      wakeWorkshop('click');
    });
  }
  if (enableMicBtn) {
    enableMicBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      startMicDetection();
    });
  }
  if (resetPowerBtn) {
    resetPowerBtn.addEventListener('click', resetWorkshopPower);
  }
  window.addEventListener('beforeunload', stopMicDetection);

  /* ------------------------------------------------------------------------
     3. VERIFIED SKILL -> ARMOR BAY CROSS-REFERENCE MAP
     ------------------------------------------------------------------------ */
  const SKILL_MAP = {
    'Python': {
      category: 'PROGRAMMING',
      projects: ['MK-01', 'MK-02', 'MK-03', 'MK-04'],
      context: 'Primary language across incident triage correlation, hybrid LLM/Ollama assistants, RAG document pipelines, and student coding analytics.',
      refs: ['B.Tech Coursework', 'Infosys Python Foundation', 'MK-01..MK-04']
    },
    'C': {
      category: 'PROGRAMMING',
      projects: [],
      context: 'Core systems and procedural programming foundation built through academic coursework and data structures training.',
      refs: ['B.Tech Coursework', 'DSA Foundation']
    },
    'Java': {
      category: 'PROGRAMMING',
      projects: [],
      context: 'Object-oriented programming foundation completed as part of the B.Tech Artificial Intelligence & Data Science curriculum.',
      refs: ['B.Tech Coursework', 'OOP Foundation']
    },
    'Pandas': {
      category: 'DATA ANALYSIS',
      projects: [],
      context: 'Tabular data wrangling, validation, and exploratory dataframe manipulation within the Python data analytics workflow.',
      refs: ['Data Analytics Toolkit', 'Deloitte VEP Context']
    },
    'NumPy': {
      category: 'DATA ANALYSIS',
      projects: [],
      context: 'Array computing and numerical operations foundation validated through formal Infosys Springboard certification.',
      refs: ['Basics of NumPy — Infosys (2026)', 'Data Analytics Toolkit']
    },
    'Data Cleaning': {
      category: 'DATA ANALYSIS',
      projects: [],
      context: 'Applied structured data cleaning and validation on simulated business datasets to catch inconsistencies and quality issues.',
      refs: ['Deloitte VEP (01/2026)', 'Forensic Validation']
    },
    'Exploratory Data Analysis': {
      category: 'DATA ANALYSIS',
      projects: [],
      context: 'Strong foundation in pattern discovery, anomaly inspection, and insight reporting across business and academic datasets.',
      refs: ['Summary Core Skill', 'Deloitte VEP (01/2026)']
    },
    'Statistical Analysis': {
      category: 'DATA ANALYSIS',
      projects: ['MK-01'],
      context: 'Formal coursework in Statistical Analysis paired with explainable correlation scoring and TF-IDF ranking inside MK-01 NITRA.',
      refs: ['B.Tech Coursework', 'MK-01 Correlation']
    },
    'Data Storytelling': {
      category: 'DATA ANALYSIS',
      projects: [],
      context: 'Translating cleaned datasets and dashboard metrics into clear, actionable insight reporting for business stakeholders.',
      refs: ['Summary Core Skill', 'Deloitte VEP (01/2026)']
    },
    'Tableau': {
      category: 'VISUALIZATION / BI',
      projects: [],
      context: 'Built an interactive Tableau dashboard to visualise key business metrics, trends, and forensic data findings.',
      refs: ['Deloitte / Forage (2026)', 'Dashboard Building']
    },
    'Microsoft Power BI': {
      category: 'VISUALIZATION / BI',
      projects: [],
      context: 'Business intelligence reporting and interactive dashboard design as part of core data visualization proficiency.',
      refs: ['Summary Core Skill', 'BI Stack']
    },
    'Matplotlib': {
      category: 'VISUALIZATION / BI',
      projects: ['MK-04'],
      context: 'Python plotting and graphical representation workflow supporting analytical visual output in CodeTrack-style student dashboards.',
      refs: ['MK-04 Visualization', 'Python Data Stack']
    },
    'Google Looker Studio': {
      category: 'VISUALIZATION / BI',
      projects: [],
      context: 'Cloud dashboarding and web-shareable KPI visualization within the BI toolkit.',
      refs: ['BI & Reporting Stack']
    },
    'Dashboard Creation': {
      category: 'VISUALIZATION / BI',
      projects: ['MK-04'],
      context: 'Hands-on dashboard design combining interactive Tableau business views (Deloitte VEP) with custom student performance dashboards.',
      refs: ['Deloitte VEP (01/2026)', 'MK-04 CodeTrack']
    },
    'NLP': {
      category: 'AI / COMPUTER VISION',
      projects: ['MK-02', 'MK-03'],
      context: 'Natural language processing layers deployed in ALPHA hybrid assistant, KnoVault RAG study retrieval, and Codec Technologies training.',
      refs: ['Codec Tech (06/2026)', 'MK-02', 'MK-03']
    },
    'RAG': {
      category: 'AI / COMPUTER VISION',
      projects: ['MK-03'],
      context: 'Retrieval-Augmented Generation using chunking and vector retrieval in KnoVault; studied in depth during AI internship.',
      refs: ['Codec Tech (06/2026)', 'MK-03 KnoVault']
    },
    'LLMs': {
      category: 'AI / COMPUTER VISION',
      projects: ['MK-02', 'MK-03'],
      context: 'Online and offline LLM integration (including Ollama local inference) for structured study answers and conversational learning.',
      refs: ['Codec Tech (06/2026)', 'MK-02 ALPHA', 'MK-03 KnoVault']
    },
    'Vector Databases': {
      category: 'AI / COMPUTER VISION',
      projects: ['MK-03'],
      context: 'Stores chunked multi-format student notes (PDF, PPT, DOC, Excel) for semantic topic retrieval inside KnoVault.',
      refs: ['Codec Tech (06/2026)', 'MK-03 KnoVault']
    },
    'OpenCV': {
      category: 'AI / COMPUTER VISION',
      projects: ['MK-05'],
      context: 'Real-time webcam computer vision and hand gesture tracking powering the Spider-Man web-release mechanic in Web Master.',
      refs: ['MK-05 Web Master']
    },
    'Microsoft Excel': {
      category: 'TOOLS',
      projects: ['MK-03'],
      context: 'Spreadsheet analysis toolkit and supported source format (Excel note ingestion) inside KnoVault.',
      refs: ['MK-03 Note Ingestion', 'Analytics Toolkit']
    },
    'Google Sheets': {
      category: 'TOOLS',
      projects: [],
      context: 'Collaborative spreadsheet organization, quick tabular inspection, and reporting workflows.',
      refs: ['Analytics Toolkit']
    },
    'GitHub': {
      category: 'TOOLS',
      projects: ['MK-01', 'MK-02', 'MK-03', 'MK-04', 'MK-05', 'MK-06'],
      context: 'Version control host for prototype archives and live data source integrated via API inside CodeTrack (MK-04).',
      refs: ['github.com/mcellanchezhiyan-ctrl', 'MK-04 API Source']
    },
    'VS Code': {
      category: 'TOOLS',
      projects: ['MK-01', 'MK-02', 'MK-03', 'MK-04', 'MK-05', 'MK-06'],
      context: 'Primary local engineering workbench for Python, frontend web builds, OpenCV prototypes, and test execution.',
      refs: ['Dev Workbench']
    },
    'Google Colab': {
      category: 'TOOLS',
      projects: [],
      context: 'Cloud notebook environment for Python experimentation, exploratory data analysis, and AI prototyping.',
      refs: ['Python / AI Notebook Environment']
    }
  };

  /* ------------------------------------------------------------------------
     4. MOBILE MENU & SCROLL-SPY NAVIGATION
     ------------------------------------------------------------------------ */
  const mobileMenuBtn = document.getElementById('mobile-menu-btn');
  const mobileNavPanel = document.getElementById('mobile-nav-panel');
  const mobileNavLinks = Array.from(document.querySelectorAll('[data-mobile-nav]'));

  function setMobileMenu(open) {
    if (!mobileMenuBtn || !mobileNavPanel) return;
    mobileMenuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    mobileNavPanel.hidden = !open;
  }

  if (mobileMenuBtn && mobileNavPanel) {
    mobileMenuBtn.addEventListener('click', function () {
      setMobileMenu(mobileMenuBtn.getAttribute('aria-expanded') !== 'true');
    });
    mobileNavLinks.forEach(function (link) {
      link.addEventListener('click', function () { setMobileMenu(false); });
    });
    window.addEventListener('resize', function () {
      if (window.innerWidth > 960) setMobileMenu(false);
    });
  }

  const navLinks = Array.from(document.querySelectorAll('[data-nav]'));
  const observedSections = navLinks
    .map(function (link) { return document.getElementById(link.getAttribute('data-nav')); })
    .filter(Boolean);

  if ('IntersectionObserver' in window && observedSections.length) {
    const navObserver = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          const id = entry.target.id;
          navLinks.forEach(function (link) {
            link.classList.toggle('is-active', link.getAttribute('data-nav') === id);
          });
        });
      },
      { rootMargin: '-35% 0px -55% 0px', threshold: 0 }
    );
    observedSections.forEach(function (sec) { navObserver.observe(sec); });
  }

  /* ------------------------------------------------------------------------
     5. HALL OF ARMOR — HORIZONTAL SLIDING SUIT BAY TRACK
        Buttons, selector tabs, keyboard arrows, mouse drag & touch swipe.
     ------------------------------------------------------------------------ */
  const bayTabs = Array.from(document.querySelectorAll('.bay-tab'));
  const bays = Array.from(document.querySelectorAll('.suit-bay'));
  const bayPrevBtn = document.getElementById('bay-prev-btn');
  const bayNextBtn = document.getElementById('bay-next-btn');
  const bayReadout = document.getElementById('bay-status-readout');
  const baySelectorWrap = document.querySelector('.bay-selector-wrap');
  const deckViewport = document.getElementById('armor-deck-viewport');
  const deckTrack = document.getElementById('armor-deck-track');
  const projectsSection = document.getElementById('projects');

  let activeBayIdx = 0;

  function computeTrackOffset(index) {
    if (!deckViewport || !deckTrack || !bays.length) return 0;
    const vpWidth = deckViewport.clientWidth;
    const bayWidth = bays[0].offsetWidth;
    const gap = parseFloat(window.getComputedStyle(deckTrack).gap) || 0;
    return (vpWidth - bayWidth) / 2 - index * (bayWidth + gap);
  }

  function positionArmorTrack(animate, extraDragPx) {
    if (!deckTrack || !bays.length) return;
    if (!animate) deckTrack.classList.add('is-dragging');
    const offset = computeTrackOffset(activeBayIdx) + (extraDragPx || 0);
    deckTrack.style.transform = 'translateX(' + offset.toFixed(1) + 'px)';
    if (!animate) {
      void deckTrack.offsetWidth;
      deckTrack.classList.remove('is-dragging');
    }
  }

  function selectBay(targetIdx, shouldPulse) {
    const total = bays.length;
    if (!total) return;

    const normalized = ((targetIdx % total) + total) % total;
    activeBayIdx = normalized;

    if (baySelectorWrap) {
      baySelectorWrap.style.setProperty('--active-bay', String(normalized));
    }

    bayTabs.forEach(function (tab, i) {
      const active = i === normalized;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
    });

    bays.forEach(function (bay, i) {
      const active = i === normalized;
      bay.classList.toggle('is-active', active);
      bay.setAttribute('aria-hidden', active ? 'false' : 'true');
    });

    if (bayReadout) {
      bayReadout.textContent =
        'BAY ' + String(normalized + 1).padStart(2, '0') + ' / ' + String(total).padStart(2, '0');
    }

    positionArmorTrack(!prefersReducedMotion, 0);

    if (shouldPulse) {
      const targetBay = bays[normalized];
      targetBay.classList.remove('is-pulse');
      void targetBay.offsetWidth;
      targetBay.classList.add('is-pulse');
      setTimeout(function () { targetBay.classList.remove('is-pulse'); }, 1150);
    }

    const activeId = bays[normalized].getAttribute('data-project-id');
    announce('Centered armor bay ' + activeId + ' (' + (normalized + 1) + ' of ' + total + ').');
  }

  function selectBayById(projectId, shouldPulse) {
    const idx = bays.findIndex(function (bay) {
      return bay.getAttribute('data-project-id') === projectId;
    });
    if (idx === -1) return;
    if (projectsSection) {
      projectsSection.scrollIntoView({
        behavior: prefersReducedMotion ? 'auto' : 'smooth',
        block: 'start'
      });
    }
    selectBay(idx, shouldPulse);
  }

  bayTabs.forEach(function (tab) {
    tab.addEventListener('click', function () {
      selectBay(parseInt(tab.getAttribute('data-bay-index'), 10), false);
    });
  });

  if (bayPrevBtn) {
    bayPrevBtn.addEventListener('click', function () { selectBay(activeBayIdx - 1, false); });
  }
  if (bayNextBtn) {
    bayNextBtn.addEventListener('click', function () { selectBay(activeBayIdx + 1, false); });
  }

  // Clicking an adjacent peeking bay slides it directly to center
  bays.forEach(function (bay, idx) {
    bay.addEventListener('click', function (e) {
      if (idx === activeBayIdx) return;
      if (e.target.closest('a, button')) return;
      selectBay(idx, false);
    });
  });

  // Live Mouse Drag & Touch Swipe support
  if (deckViewport && deckTrack) {
    let dragging = false;
    let startX = 0;
    let startY = 0;
    let dragDelta = 0;
    let axisLocked = null;
    let pointerId = null;
    let captured = false;

    deckViewport.addEventListener('dragstart', function (e) {
      e.preventDefault();
    });

    deckViewport.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (e.target.closest('a, button')) return;
      dragging = true;
      startX = e.clientX;
      startY = e.clientY;
      dragDelta = 0;
      axisLocked = null;
      pointerId = e.pointerId;
      captured = false;
      deckViewport.classList.add('is-dragging');
      deckTrack.classList.add('is-dragging');
    });

    deckViewport.addEventListener('pointermove', function (e) {
      if (!dragging || e.pointerId !== pointerId) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;

      if (!axisLocked && (Math.abs(dx) > 6 || Math.abs(dy) > 6)) {
        axisLocked = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
        if (axisLocked === 'x' && deckViewport.setPointerCapture) {
          try {
            deckViewport.setPointerCapture(pointerId);
            captured = true;
          } catch (err) { /* ignore synthetic events */ }
        }
      }

      if (axisLocked === 'x') {
        e.preventDefault();
        dragDelta = dx;
        positionArmorTrack(false, dragDelta);
      }
    });

    function finishDrag() {
      if (!dragging) return;
      const lastPointer = pointerId;
      dragging = false;
      deckViewport.classList.remove('is-dragging');
      deckTrack.classList.remove('is-dragging');

      if (captured && lastPointer !== null && deckViewport.releasePointerCapture) {
        try { deckViewport.releasePointerCapture(lastPointer); } catch (err) { /* ignore */ }
      }

      const threshold = 48;
      if (axisLocked === 'x' && Math.abs(dragDelta) > threshold) {
        if (dragDelta < 0) selectBay(activeBayIdx + 1, false);
        else selectBay(activeBayIdx - 1, false);
      } else {
        positionArmorTrack(true, 0);
      }
      dragDelta = 0;
      axisLocked = null;
      pointerId = null;
      captured = false;
    }

    deckViewport.addEventListener('pointerup', finishDrag);
    deckViewport.addEventListener('pointercancel', finishDrag);
    window.addEventListener('pointerup', finishDrag);
  }

  window.addEventListener('resize', function () {
    positionArmorTrack(false, 0);
  });

  // Initial centering once layout is ready
  requestAnimationFrame(function () { positionArmorTrack(false, 0); });
  window.addEventListener('load', function () { positionArmorTrack(false, 0); });

  /* ------------------------------------------------------------------------
     6. THE LAB — SKILL-TO-BAY DIAGNOSTICS MONITOR
     ------------------------------------------------------------------------ */
  const skillChips = Array.from(document.querySelectorAll('.skill-chip'));
  const diagCat = document.getElementById('diag-category');
  const diagSkillName = document.getElementById('diag-skill-name');
  const diagMatchCount = document.getElementById('diag-match-count');
  const diagStatus = document.getElementById('diag-status');
  const diagContextText = document.getElementById('diag-context-text');
  const diagRefs = document.getElementById('diag-refs');
  const diagSlots = Array.from(document.querySelectorAll('.diag-slot'));
  const diagJumpBtn = document.getElementById('diag-jump-btn');
  const diagMonitor = document.querySelector('.diag-monitor');

  let activeSkill = 'Python';

  function renderSkillDiagnostics(skillName, animate) {
    const info = SKILL_MAP[skillName];
    if (!info) return;
    activeSkill = skillName;

    skillChips.forEach(function (chip) {
      const selected = chip.getAttribute('data-skill') === skillName;
      chip.classList.toggle('is-selected', selected);
      chip.setAttribute('aria-pressed', selected ? 'true' : 'false');
    });

    if (diagCat) diagCat.textContent = 'CATEGORY // ' + info.category;
    if (diagSkillName) diagSkillName.textContent = skillName;
    if (diagMatchCount) {
      diagMatchCount.textContent = String(info.projects.length).padStart(2, '0') + ' / 06';
      diagMatchCount.classList.toggle('is-zero', info.projects.length === 0);
    }
    if (diagStatus) {
      diagStatus.textContent = info.projects.length > 0 ? 'LINKED' : 'FIELD SKILL';
      diagStatus.style.color = info.projects.length > 0 ? '#38BDF8' : '#F59E0B';
    }
    if (diagContextText) diagContextText.textContent = info.context;

    if (diagRefs) {
      diagRefs.innerHTML = '';
      info.refs.forEach(function (label) {
        const tag = document.createElement('span');
        tag.className = 'diag-ref-tag';
        tag.textContent = label;
        diagRefs.appendChild(tag);
      });
    }

    diagSlots.forEach(function (slot) {
      const slotId = slot.getAttribute('data-slot');
      const isLinked = info.projects.indexOf(slotId) !== -1;
      slot.classList.toggle('is-linked', isLinked);
      slot.disabled = !isLinked;
      const flag = slot.querySelector('.slot-flag');
      if (flag) flag.textContent = isLinked ? 'LIT' : 'STANDBY';
    });

    if (diagJumpBtn) {
      diagJumpBtn.textContent =
        info.projects.length > 0 ? 'OPEN BAY ' + info.projects[0] : 'OPEN HALL OF ARMOR';
    }

    if (animate && diagMonitor && !prefersReducedMotion) {
      diagMonitor.classList.remove('diag-flash');
      void diagMonitor.offsetWidth;
      diagMonitor.classList.add('diag-flash');
    }
  }

  skillChips.forEach(function (chip) {
    chip.addEventListener('click', function () {
      renderSkillDiagnostics(chip.getAttribute('data-skill'), true);
    });
  });

  diagSlots.forEach(function (slot) {
    slot.addEventListener('click', function () {
      if (slot.disabled) return;
      selectBayById(slot.getAttribute('data-slot'), true);
    });
  });

  if (diagJumpBtn) {
    diagJumpBtn.addEventListener('click', function () {
      const info = SKILL_MAP[activeSkill];
      if (info && info.projects.length > 0) {
        selectBayById(info.projects[0], true);
      } else if (projectsSection) {
        projectsSection.scrollIntoView({ behavior: prefersReducedMotion ? 'auto' : 'smooth' });
      }
    });
  }

  renderSkillDiagnostics('Python', false);

  /* ------------------------------------------------------------------------
     7. ONE-CLICK EMAIL COPY ([ COPY ] -> COPIED ✓)
     ------------------------------------------------------------------------ */
  const copyButtons = Array.from(document.querySelectorAll('.copy-email-btn'));

  function fallbackCopyText(text) {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    document.body.removeChild(textarea);
    return ok;
  }

  function copyToClipboard(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).catch(function () {
        return fallbackCopyText(text) ? Promise.resolve() : Promise.reject(new Error('Copy failed'));
      });
    }
    return fallbackCopyText(text) ? Promise.resolve() : Promise.reject(new Error('Copy failed'));
  }

  copyButtons.forEach(function (btn) {
    const defaultText = btn.textContent;
    let resetTimer = null;

    btn.addEventListener('click', function () {
      const email = btn.getAttribute('data-copy') || 'mcellanchezhiyan@gmail.com';
      copyToClipboard(email)
        .then(function () {
          btn.classList.add('is-copied');
          btn.textContent = 'COPIED ✓';
          announce('Email copied to clipboard: ' + email);
          clearTimeout(resetTimer);
          resetTimer = setTimeout(function () {
            btn.classList.remove('is-copied');
            btn.textContent = defaultText;
          }, 2200);
        })
        .catch(function () {
          btn.textContent = 'COPY FAILED';
          clearTimeout(resetTimer);
          resetTimer = setTimeout(function () { btn.textContent = defaultText; }, 2200);
        });
    });
  });

  /* ------------------------------------------------------------------------
     8. FREELANCE SIDE-DRAWER ([ NEED A BUILD? ])
     ------------------------------------------------------------------------ */
  const openDrawerBtn = document.getElementById('open-freelance-drawer');
  const closeDrawerBtn = document.getElementById('close-freelance-drawer');
  const drawer = document.getElementById('freelance-drawer');
  const drawerBackdrop = document.getElementById('drawer-backdrop');
  let drawerCloseTimer = null;

  function openDrawer() {
    if (!drawer || !drawerBackdrop) return;
    clearTimeout(drawerCloseTimer);
    drawer.hidden = false;
    drawerBackdrop.hidden = false;
    document.body.classList.add('drawer-open');
    if (openDrawerBtn) openDrawerBtn.setAttribute('aria-expanded', 'true');

    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        drawer.classList.add('is-open');
        drawerBackdrop.classList.add('is-open');
        if (closeDrawerBtn) closeDrawerBtn.focus();
      });
    });
  }

  function closeDrawer(skipFocus) {
    if (!drawer || !drawerBackdrop) return;
    drawer.classList.remove('is-open');
    drawerBackdrop.classList.remove('is-open');
    document.body.classList.remove('drawer-open');
    if (openDrawerBtn) openDrawerBtn.setAttribute('aria-expanded', 'false');

    drawerCloseTimer = setTimeout(function () {
      drawer.hidden = true;
      drawerBackdrop.hidden = true;
      if (!skipFocus && openDrawerBtn) openDrawerBtn.focus();
    }, 320);
  }

  if (openDrawerBtn) openDrawerBtn.addEventListener('click', openDrawer);
  if (closeDrawerBtn) closeDrawerBtn.addEventListener('click', function () { closeDrawer(false); });
  if (drawerBackdrop) drawerBackdrop.addEventListener('click', function () { closeDrawer(false); });

  /* ------------------------------------------------------------------------
     9. GLOBAL KEYBOARD SHORTCUTS
     ------------------------------------------------------------------------ */
  document.addEventListener('keydown', function (e) {
    if (htmlEl.classList.contains('workshop-sleeping')) {
      if ((e.key === 'Enter' || e.key === ' ') && e.target !== enableMicBtn) {
        e.preventDefault();
        wakeWorkshop('click');
      }
      return;
    }

    if (e.key === 'Escape') {
      if (drawer && drawer.classList.contains('is-open')) {
        closeDrawer(false);
        return;
      }
      if (mobileNavPanel && !mobileNavPanel.hidden) setMobileMenu(false);
      return;
    }

    const tag = e.target && e.target.tagName ? e.target.tagName.toLowerCase() : '';
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
    if (drawer && drawer.classList.contains('is-open')) return;

    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      const inFocus = projectsSection && projectsSection.contains(document.activeElement);
      const rect = projectsSection ? projectsSection.getBoundingClientRect() : null;
      const inView = rect && rect.top < window.innerHeight * 0.85 && rect.bottom > 120;
      if (inFocus || inView) {
        e.preventDefault();
        selectBay(e.key === 'ArrowRight' ? activeBayIdx + 1 : activeBayIdx - 1, false);
      }
    }
  });

  /* ------------------------------------------------------------------------
     10. GSAP SCROLL REVEALS (Safe once-only, zero stuck opacity)
     ------------------------------------------------------------------------ */
  if (hasGsap && hasScrollTrigger && !prefersReducedMotion) {
    [
      '.bay-selector-wrap',
      '.skill-group',
      '.diag-monitor',
      '.timeline-entry',
      '.edu-row',
      '.cert-badge',
      '.comms-panel'
    ].forEach(function (selector) {
      window.gsap.utils.toArray(selector).forEach(function (el, idx) {
        window.gsap.from(el, {
          y: 18,
          opacity: 0,
          duration: 0.48,
          delay: Math.min(idx * 0.04, 0.16),
          ease: 'power2.out',
          clearProps: 'transform,opacity',
          scrollTrigger: {
            trigger: el,
            start: 'top 90%',
            once: true
          }
        });
      });
    });
  }
})();
