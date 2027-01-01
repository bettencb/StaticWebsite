/**
 * Farm Time — Procedural Web Audio Engine
 * Synthesizes authentic combine diesel rumble, threshing rotor load,
 * crop shear rustle, hydraulic actuator hiss, unloading auger grain rush, and prairie wind.
 */
(function () {
  'use strict';
  const FT = (window.FarmTime = window.FarmTime || {});

  class HarvestAudio {
    constructor() {
      this.ctx = null;
      this.started = false;
      this.muted = false;
      this.masterGain = null;
      this.nodes = {};
    }

    init() {
      if (this.started) {
        if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
        return;
      }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try {
        const ctx = new AC();
        this.ctx = ctx;

        const master = ctx.createGain();
        master.gain.value = 0.0001;
        master.connect(ctx.destination);
        this.masterGain = master;

        // Shared 2-second white noise buffer
        const bufLen = ctx.sampleRate * 2;
        const noiseBuf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
        const ch = noiseBuf.getChannelData(0);
        for (let i = 0; i < bufLen; i++) ch[i] = Math.random() * 2 - 1;

        // 1. Turbocharged 6-cyl Diesel Engine (layered oscillators + lowpass)
        const dieselFilter = ctx.createBiquadFilter();
        dieselFilter.type = 'lowpass';
        dieselFilter.frequency.value = 170;
        dieselFilter.Q.value = 1.6;

        const dieselGain = ctx.createGain();
        dieselGain.gain.value = 0.16;

        const osc1 = ctx.createOscillator();
        osc1.type = 'sawtooth';
        osc1.frequency.value = 46;

        const osc2 = ctx.createOscillator();
        osc2.type = 'triangle';
        osc2.frequency.value = 23;

        const osc3 = ctx.createOscillator();
        osc3.type = 'sawtooth';
        osc3.frequency.value = 92;
        const osc3Gain = ctx.createGain();
        osc3Gain.gain.value = 0.35;

        osc1.connect(dieselFilter);
        osc2.connect(dieselFilter);
        osc3.connect(osc3Gain);
        osc3Gain.connect(dieselFilter);
        dieselFilter.connect(dieselGain);
        dieselGain.connect(master);

        osc1.start();
        osc2.start();
        osc3.start();

        // 2. Threshing Rotor & Cleaning Fan Hum
        const rotorOsc = ctx.createOscillator();
        rotorOsc.type = 'sawtooth';
        rotorOsc.frequency.value = 128;
        const rotorFilter = ctx.createBiquadFilter();
        rotorFilter.type = 'bandpass';
        rotorFilter.frequency.value = 240;
        rotorFilter.Q.value = 2.8;
        const rotorGain = ctx.createGain();
        rotorGain.gain.value = 0.0;
        rotorOsc.connect(rotorFilter);
        rotorFilter.connect(rotorGain);
        rotorGain.connect(master);
        rotorOsc.start();

        // 3. Wheat Shear & Cutter-Bar Rustle (high-mid shaped noise)
        const cutNoise = ctx.createBufferSource();
        cutNoise.buffer = noiseBuf;
        cutNoise.loop = true;
        const cutFilter = ctx.createBiquadFilter();
        cutFilter.type = 'bandpass';
        cutFilter.frequency.value = 1850;
        cutFilter.Q.value = 0.85;
        const cutGain = ctx.createGain();
        cutGain.gain.value = 0.0;
        cutNoise.connect(cutFilter);
        cutFilter.connect(cutGain);
        cutGain.connect(master);
        cutNoise.start();

        // 4. Unloading Auger Grain Pour (crisp granular hiss)
        const augerNoise = ctx.createBufferSource();
        augerNoise.buffer = noiseBuf;
        augerNoise.loop = true;
        const augerFilter = ctx.createBiquadFilter();
        augerFilter.type = 'bandpass';
        augerFilter.frequency.value = 3200;
        augerFilter.Q.value = 1.4;
        const augerGain = ctx.createGain();
        augerGain.gain.value = 0.0;
        augerNoise.connect(augerFilter);
        augerFilter.connect(augerGain);
        augerGain.connect(master);
        augerNoise.start();

        // 5. Prairie Wind Ambience
        const windNoise = ctx.createBufferSource();
        windNoise.buffer = noiseBuf;
        windNoise.loop = true;
        const windFilter = ctx.createBiquadFilter();
        windFilter.type = 'lowpass';
        windFilter.frequency.value = 420;
        const windGain = ctx.createGain();
        windGain.gain.value = 0.045;
        windNoise.connect(windFilter);
        windFilter.connect(windGain);
        windGain.connect(master);
        windNoise.start();

        this.nodes = {
          noiseBuf,
          osc1, osc2, osc3, dieselFilter, dieselGain,
          rotorOsc, rotorFilter, rotorGain,
          cutFilter, cutGain,
          augerGain,
          windFilter, windGain,
        };
        this.started = true;
        master.gain.setTargetAtTime(this.muted ? 0.0001 : 0.42, ctx.currentTime, 0.25);
      } catch (e) {
        // Ignore audio errors in headless environments
      }
    }

    setMuted(m) {
      this.muted = !!m;
      if (this.ctx && this.masterGain) {
        this.masterGain.gain.setTargetAtTime(
          this.muted ? 0.0001 : 0.42,
          this.ctx.currentTime,
          0.1
        );
      }
    }

    triggerHydraulic(duration) {
      if (!this.started || !this.ctx || this.muted) return;
      const now = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.nodes.noiseBuf;
      const filt = this.ctx.createBiquadFilter();
      filt.type = 'bandpass';
      filt.frequency.setValueAtTime(900, now);
      filt.frequency.exponentialRampToValueAtTime(1400, now + (duration || 0.45));
      filt.Q.value = 4.5;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.065, now + 0.06);
      g.gain.exponentialRampToValueAtTime(0.0001, now + (duration || 0.45));
      src.connect(filt);
      filt.connect(g);
      g.connect(this.masterGain);
      src.start(now);
      src.stop(now + (duration || 0.5));
    }

    update(state) {
      if (!this.started || !this.ctx) return;
      const t = this.ctx.currentTime;
      const n = this.nodes;
      const cabMuffle = state.inCab ? 0.62 : 1.0;

      // Diesel pitch drops slightly under heavy crop load (authentic lugging)
      const baseHz = 40 + state.rpmNorm * 32 - state.cropLoad * 4.5;
      n.osc1.frequency.setTargetAtTime(baseHz, t, 0.08);
      n.osc2.frequency.setTargetAtTime(baseHz * 0.5, t, 0.08);
      n.osc3.frequency.setTargetAtTime(baseHz * 2.0, t, 0.08);
      n.dieselFilter.frequency.setTargetAtTime((135 + state.rpmNorm * 145 + state.cropLoad * 55) * cabMuffle, t, 0.08);
      n.dieselGain.gain.setTargetAtTime((0.14 + state.rpmNorm * 0.11) * (state.inCab ? 0.72 : 1.0), t, 0.1);

      // Threshing rotor hum
      const rotorActive = state.headerDown ? 1.0 : 0.12;
      n.rotorOsc.frequency.setTargetAtTime(118 + state.rpmNorm * 26 - state.cropLoad * 14, t, 0.1);
      n.rotorGain.gain.setTargetAtTime(rotorActive * (0.045 + state.cropLoad * 0.055) * cabMuffle, t, 0.12);

      // Cutting rustle proportional to active cut rate
      n.cutGain.gain.setTargetAtTime(Math.min(0.16, state.cropLoad * 0.14) * cabMuffle, t, 0.08);

      // Unloading auger grain stream
      n.augerGain.gain.setTargetAtTime(state.unloading ? 0.11 * cabMuffle : 0.0001, t, 0.1);

      // Gentle gusting wind
      n.windFilter.frequency.setTargetAtTime((340 + Math.sin(t * 0.45) * 110) * cabMuffle, t, 0.25);
      n.windGain.gain.setTargetAtTime(state.inCab ? 0.014 : 0.042, t, 0.2);
    }
  }

  FT.HarvestAudio = HarvestAudio;
})();
