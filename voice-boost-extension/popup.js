// Khớp với PRESETS trong content.js
const PRESET_DEFAULTS = {
  light:    { voiceBand: 3, musicCutDb: -8  },
  standard: { voiceBand: 5, musicCutDb: -16 },
  strong:   { voiceBand: 7, musicCutDb: -24 }
};

const DEFAULT_SETTINGS = {
  enabled:           false,
  preset:            'standard',
  voiceBandOverride: null,
  musicCutOverride:  null
};

const mainToggle   = document.getElementById('mainToggle');
const statusDot    = document.getElementById('statusDot');
const statusText   = document.getElementById('statusText');
const controls     = document.getElementById('controls');
const presetBtns   = document.querySelectorAll('.preset-btn');
const speechSlider = document.getElementById('speechSlider');
const speechVal    = document.getElementById('speechVal');
const musicSlider  = document.getElementById('musicSlider');
const musicVal     = document.getElementById('musicVal');

let settings = { ...DEFAULT_SETTINGS };

function setStatus(type, text) {
  statusDot.className = 'status-dot' + (type ? ` ${type}` : '');
  statusText.textContent = text;
}

function presetLabel(p) {
  return { light: 'Light', standard: 'Standard', strong: 'Strong' }[p] || p;
}

function fmtVoice(v) {
  return `+${parseFloat(v).toFixed(1)} dB`;
}

function fmtMusic(v) {
  const n = parseFloat(v);
  if (n === 0) return '0 dB (off)';
  return `${n.toFixed(0)} dB`;
}

function updateUI() {
  mainToggle.checked = settings.enabled;
  controls.classList.toggle('disabled', !settings.enabled);

  presetBtns.forEach(btn =>
    btn.classList.toggle('active', btn.dataset.preset === settings.preset)
  );

  const def = PRESET_DEFAULTS[settings.preset] || PRESET_DEFAULTS.standard;
  const vb = settings.voiceBandOverride ?? def.voiceBand;
  const mc = settings.musicCutOverride  ?? def.musicCutDb;

  speechSlider.value = vb;
  speechVal.textContent = fmtVoice(vb);

  musicSlider.value = mc;
  musicVal.textContent = fmtMusic(mc);
}

function loadSettings(cb) {
  chrome.storage.local.get('vb_settings_v3', res => {
    if (res.vb_settings_v3) settings = { ...DEFAULT_SETTINGS, ...res.vb_settings_v3 };
    cb();
  });
}

function saveSettings() {
  chrome.storage.local.set({ vb_settings_v3: settings });
}

async function getYouTubeTab() {
  return new Promise(resolve => {
    chrome.tabs.query({ active: true, currentWindow: true }, tabs => {
      const t = tabs[0];
      resolve(t?.url?.includes('youtube.com') ? t : null);
    });
  });
}

async function sendToContent(msg) {
  const tab = await getYouTubeTab();
  if (!tab) return null;
  return new Promise(resolve => {
    chrome.tabs.sendMessage(tab.id, msg, res =>
      resolve(chrome.runtime.lastError ? null : res)
    );
  });
}

async function applyToTab() {
  const tab = await getYouTubeTab();
  if (!tab) { setStatus('error', 'Not a YouTube tab'); return; }

  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
  } catch (_) {}

  const def = PRESET_DEFAULTS[settings.preset] || PRESET_DEFAULTS.standard;
  const payload = {
    ...settings,
    voiceBandOverride: settings.voiceBandOverride ?? def.voiceBand,
    musicCutOverride:  settings.musicCutOverride  ?? def.musicCutDb
  };

  const res = await sendToContent({ type: 'APPLY_SETTINGS', settings: payload });

  if (!res)
    setStatus('error', 'Cannot connect to page');
  else if (!res.success)
    setStatus('error', res.error || 'Unknown error');
  else if (settings.enabled)
    setStatus('active', `Active · ${presetLabel(settings.preset)} mode`);
  else
    setStatus('', 'Off · original audio');
}

// Events
mainToggle.addEventListener('change', () => {
  settings.enabled = mainToggle.checked;
  updateUI();
  saveSettings();
  applyToTab();
});

presetBtns.forEach(btn => btn.addEventListener('click', () => {
  settings.preset = btn.dataset.preset;
  settings.voiceBandOverride = null;
  settings.bassShelfOverride = null;
  updateUI();
  saveSettings();
  if (settings.enabled) applyToTab();
}));

speechSlider.addEventListener('input', () => {
  settings.voiceBandOverride = parseFloat(speechSlider.value);
  speechVal.textContent = fmtVoice(settings.voiceBandOverride);
});
speechSlider.addEventListener('change', () => {
  settings.voiceBandOverride = parseFloat(speechSlider.value);
  saveSettings();
  if (settings.enabled) applyToTab();
});

musicSlider.addEventListener('input', () => {
  settings.musicCutOverride = parseFloat(musicSlider.value);
  musicVal.textContent = fmtMusic(settings.musicCutOverride);
});
musicSlider.addEventListener('change', () => {
  settings.musicCutOverride = parseFloat(musicSlider.value);
  saveSettings();
  if (settings.enabled) applyToTab();
});

// Init
loadSettings(async () => {
  updateUI();
  const tab = await getYouTubeTab();
  if (!tab) { setStatus('error', 'Open YouTube to use this extension'); return; }

  const res = await sendToContent({ type: 'GET_STATUS' });
  if (!res || !res.hasVideo) {
    setStatus('', 'Ready · toggle on to start');
    return;
  }
  if (settings.enabled) {
    setStatus('active', `Active · ${presetLabel(settings.preset)} mode`);
    applyToTab();
  } else {
    setStatus('', 'Ready · toggle on to start');
  }
});
