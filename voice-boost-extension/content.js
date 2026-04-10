(() => {
  if (window.__voiceBoostLoaded) return;
  window.__voiceBoostLoaded = true;

  // ─────────────────────────────────────────────────────────────
  // Nguyên lý: audio phim đã mix sẵn → không tách hoàn toàn được.
  // Chiến lược: cắt mạnh tần số nhạc nền sống (bass, hi-hat),
  //             boost dải thoại (1–4 kHz), compressor nén peak nhạc.
  //
  // Pipeline (single chain):
  //   source
  //     → highpass (100 Hz)          cut sub-bass / ù nền
  //     → lowShelf  (-X dB, 220 Hz)  giảm kick/bass/nhạc nền thấp
  //     → midCut    (-X dB, 400 Hz)  giảm âm đục che lời
  //     → voiceBand (+X dB, 2.8 kHz) boost phụ âm / rõ lời
  //     → hiShelf   (-X dB, 7 kHz)   cắt cymbal / hi-hat
  //     → compressor                 nén peak nhạc, kéo thoại lên
  //     → limiter                    tránh clip
  //     → outputGain                 bù lại âm lượng tổng
  //     → destination
  // ─────────────────────────────────────────────────────────────

  // musicCutDb: giá trị âm, -40 gần như tắt nhạc hoàn toàn
  // Các band scale theo:  bassShelf = cut×1.0, midCut = cut×0.5, hiShelf = cut×0.8
  // voiceBand tự boost thêm khi cut mạnh để bù lại
  // outputGain tăng khi cut mạnh để âm lượng tổng không bị tụt
  const PRESETS = {
    off: {
      musicCutDb: 0, voiceBand: 0,
      compRatio: 1, compThreshold: -60, compAttack: 0.01, compRelease: 0.25
    },
    light: {
      musicCutDb: -8,  voiceBand: 3,
      compRatio: 3,  compThreshold: -20, compAttack: 0.008, compRelease: 0.12
    },
    standard: {
      musicCutDb: -16, voiceBand: 5,
      compRatio: 6,  compThreshold: -22, compAttack: 0.005, compRelease: 0.10
    },
    strong: {
      musicCutDb: -24, voiceBand: 7,
      compRatio: 10, compThreshold: -24, compAttack: 0.003, compRelease: 0.08
    }
  };

  // Tính các giá trị EQ từ musicCutDb
  function calcBands(musicCutDb, voiceBandDb) {
    const cut = Math.max(-40, Math.min(0, musicCutDb));
    const ratio = cut / -40; // 0 (no cut) → 1 (full cut)

    return {
      bassShelf:  cut,              // 100% cut bass
      midCut:     cut * 0.5,        // 50% cut mid mud
      hiShelf:    cut * 0.8,        // 80% cut hi-hat / cymbal
      voiceBand:  voiceBandDb + ratio * 5,  // tự boost thêm tối đa +5 dB khi cut cực mạnh
      outputGain: 0.9 + ratio * 0.8         // bù level: 0.9 → 1.7 khi cut tăng dần
    };
  }

  let state = {
    audioCtx: null, source: null, n: {},
    initialized: false, enabled: false,
    preset: 'standard',
    voiceBandOverride: null,
    musicCutOverride: null
  };

  function getVideo() { return document.querySelector('video'); }

  function buildChain() {
    const ac = state.audioCtx;
    const n  = state.n;

    // High-pass: cut sub-bass ù nền
    n.hp = ac.createBiquadFilter();
    n.hp.type = 'highpass';
    n.hp.frequency.value = 100;
    n.hp.Q.value = 0.7;

    // Low-shelf CUT: bass nhạc (kick drum, bass guitar ≤ 220 Hz)
    n.bassShelf = ac.createBiquadFilter();
    n.bassShelf.type = 'lowshelf';
    n.bassShelf.frequency.value = 220;
    n.bassShelf.gain.value = 0;

    // Mid peaking CUT: ~400 Hz đục che lời (guitar, piano mid)
    n.midCut = ac.createBiquadFilter();
    n.midCut.type = 'peaking';
    n.midCut.frequency.value = 400;
    n.midCut.Q.value = 1.0;
    n.midCut.gain.value = 0;

    // Voice band BOOST: ~2.8 kHz (phụ âm, độ rõ thoại tiếng Trung/Việt)
    n.voiceBand = ac.createBiquadFilter();
    n.voiceBand.type = 'peaking';
    n.voiceBand.frequency.value = 2800;
    n.voiceBand.Q.value = 0.75;
    n.voiceBand.gain.value = 0;

    // High-shelf CUT: cymbal / hi-hat ≥ 7 kHz (nhạc nền nhiều)
    n.hiShelf = ac.createBiquadFilter();
    n.hiShelf.type = 'highshelf';
    n.hiShelf.frequency.value = 7000;
    n.hiShelf.gain.value = 0;

    // Compressor: nén peak nhạc, thoại có xu hướng flat hơn → lên trên
    n.comp = ac.createDynamicsCompressor();
    n.comp.knee.value = 8;
    n.comp.ratio.value = 1;
    n.comp.threshold.value = -60;
    n.comp.attack.value = 0.005;
    n.comp.release.value = 0.10;

    // Limiter: tránh clip sau khi boost EQ
    n.limiter = ac.createDynamicsCompressor();
    n.limiter.ratio.value = 20;
    n.limiter.threshold.value = -1.5;
    n.limiter.knee.value = 0;
    n.limiter.attack.value = 0.001;
    n.limiter.release.value = 0.05;

    // Output gain: compensate tổng level sau EQ
    n.out = ac.createGain();
    n.out.gain.value = 1.0;

    // Wire
    state.source
      .connect(n.hp)
      .connect(n.bassShelf)
      .connect(n.midCut)
      .connect(n.voiceBand)
      .connect(n.hiShelf)
      .connect(n.comp)
      .connect(n.limiter)
      .connect(n.out)
      .connect(ac.destination);
  }

  function initAudio() {
    if (state.initialized) return true;
    const video = getVideo();
    if (!video) return false;
    try {
      state.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      state.source   = state.audioCtx.createMediaElementSource(video);
      buildChain();
      state.initialized = true;
      return true;
    } catch (e) {
      console.error('[VoiceBoost]', e);
      return false;
    }
  }

  function ramp(param, value) {
    param.setTargetAtTime(value, state.audioCtx.currentTime, 0.05);
  }

  function applyPreset(name, voiceBandOverride, musicCutOverride) {
    const p = PRESETS[name] || PRESETS.standard;
    const n = state.n;

    const cutDb  = musicCutOverride  ?? p.musicCutDb;
    const voiceDb = voiceBandOverride ?? p.voiceBand;
    const bands  = calcBands(cutDb, voiceDb);

    ramp(n.bassShelf.gain, bands.bassShelf);
    ramp(n.midCut.gain,    bands.midCut);
    ramp(n.voiceBand.gain, bands.voiceBand);
    ramp(n.hiShelf.gain,   bands.hiShelf);
    ramp(n.out.gain,       bands.outputGain);
    ramp(n.comp.ratio,     p.compRatio);
    ramp(n.comp.threshold, p.compThreshold);
    n.comp.attack.value  = p.compAttack;
    n.comp.release.value = p.compRelease;
  }

  function applySettings(s) {
    if (!state.initialized && !initAudio())
      return { success: false, error: 'No video found. Please open a YouTube video first.' };

    if (state.audioCtx.state === 'suspended') state.audioCtx.resume();

    const preset = s.enabled ? (s.preset || 'standard') : 'off';
    applyPreset(
      preset,
      s.enabled ? s.voiceBandOverride : null,
      s.enabled ? s.musicCutOverride  : null
    );

    state.enabled          = s.enabled;
    state.preset           = s.preset || 'standard';
    state.voiceBandOverride = s.voiceBandOverride ?? null;
    state.musicCutOverride  = s.musicCutOverride  ?? null;

    return { success: true, enabled: state.enabled };
  }

  chrome.runtime.onMessage.addListener((msg, _s, respond) => {
    if (msg.type === 'APPLY_SETTINGS') respond(applySettings(msg.settings));
    else if (msg.type === 'GET_STATUS')
      respond({ initialized: state.initialized, enabled: state.enabled,
                hasVideo: !!getVideo(), preset: state.preset });
    return true;
  });

})();
