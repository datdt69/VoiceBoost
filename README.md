# VoiceBoost – Dialogue Enhancer

A Chrome/Edge extension that boosts dialogue clarity and reduces background
music when watching videos on YouTube.

## The problem

When watching dramas or movies on YouTube, background music often drowns out
speech. Turning up the volume doesn't help — it makes everything louder.

VoiceBoost fixes this by surgically cutting music frequencies and boosting
the voice band directly in the browser.

## How it works

Processes audio using the **Web Audio API** — no audio is sent anywhere.

- **Bass cut** (≤ 220 Hz) — removes kick drum, bass guitar
- **Voice boost** (2.8 kHz) — boosts consonants and speech clarity  
- **Hi-hat cut** (≥ 7 kHz) — removes cymbals and high music energy
- **Compressor** — tames loud music peaks, pulls speech forward

## Features

- 3 presets: **Light / Standard / Strong**
- **Voice Boost** slider: 0 to +12 dB
- **Music Cut** slider: 0 to −40 dB (near-silent music)
- Settings saved automatically per browser
- 100% local — no account, no API key, no data collection

## Install

### From store
- [Chrome Web Store](#) *(coming soon)*
- [Microsoft Edge Add-ons](#) *(coming soon)*

### Load unpacked (developer)
1. Clone this repo
2. Open `chrome://extensions` → enable **Developer mode**
3. Click **Load unpacked** → select the repo folder

## Tech

- Manifest V3
- Web Audio API (BiquadFilter, DynamicsCompressor, GainNode)
- No dependencies, no build step
