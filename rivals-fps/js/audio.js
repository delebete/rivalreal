(function (global) {
  'use strict';

  var Rivals = global.Rivals = global.Rivals || {};

  var AudioEngine = {
    ctx: null,
    masterGain: null,
    compressor: null,
    whiteNoiseBuffer: null,
    pinkNoiseBuffer: null,
    volume: 0.7,
    initialized: false,
    _lastPlayed: {},

    init: function () {
      if (this.initialized && this.ctx) return true;

      if (Rivals.Settings && Rivals.Settings.current && typeof Rivals.Settings.current.masterVolume === 'number') {
        this.volume = Math.max(0, Math.min(1, Rivals.Settings.current.masterVolume));
      }

      var AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx) {
        this.initialized = true;
        return false;
      }

      try {
        if (!this.ctx) {
          this.ctx = new AudioCtx();
          this.compressor = this.ctx.createDynamicsCompressor();
          this.compressor.threshold.value = -14;
          this.compressor.knee.value = 18;
          this.compressor.ratio.value = 6;
          this.compressor.attack.value = 0.003;
          this.compressor.release.value = 0.15;

          this.masterGain = this.ctx.createGain();
          this.masterGain.gain.value = this.volume;

          this.compressor.connect(this.masterGain);
          this.masterGain.connect(this.ctx.destination);

          this._buildNoiseBuffers();
        }
        this.initialized = true;
        return true;
      } catch (e) {
        this.initialized = true;
        return false;
      }
    },

    unlock: function () {
      if (!this.ctx) {
        this.init();
      }
      if (!this.ctx) return false;
      try {
        if (this.ctx.state === 'suspended' && typeof this.ctx.resume === 'function') {
          this.ctx.resume().catch(function () {});
        }
        return true;
      } catch (e) {
        return false;
      }
    },

    setVolume: function (v) {
      var clamped = Math.max(0, Math.min(1, Number(v) || 0));
      this.volume = clamped;
      if (this.masterGain && this.ctx) {
        try {
          this.masterGain.gain.setTargetAtTime(clamped, this.ctx.currentTime, 0.015);
        } catch (e) {
          this.masterGain.gain.value = clamped;
        }
      }
    },

    _buildNoiseBuffers: function () {
      if (!this.ctx) return;
      var sampleRate = this.ctx.sampleRate || 44100;
      var length = Math.floor(sampleRate * 2.0);

      var white = this.ctx.createBuffer(1, length, sampleRate);
      var wData = white.getChannelData(0);
      for (var i = 0; i < length; i++) {
        wData[i] = Math.random() * 2 - 1;
      }
      this.whiteNoiseBuffer = white;

      var pink = this.ctx.createBuffer(1, length, sampleRate);
      var pData = pink.getChannelData(0);
      var b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (var j = 0; j < length; j++) {
        var r = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + r * 0.0555179;
        b1 = 0.99332 * b1 + r * 0.0750759;
        b2 = 0.96900 * b2 + r * 0.1538520;
        b3 = 0.86650 * b3 + r * 0.3104856;
        b4 = 0.55000 * b4 + r * 0.5329522;
        b5 = -0.7616 * b5 - r * 0.0168980;
        pData[j] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + r * 0.5362) * 0.11;
        b6 = r * 0.115926;
      }
      this.pinkNoiseBuffer = pink;
    },

    _ready: function () {
      if (!this.ctx) this.init();
      if (!this.ctx || !this.compressor) return false;
      if (this.ctx.state === 'suspended') {
        try {
          this.ctx.resume().catch(function () {});
        } catch (e) {}
      }
      return true;
    },

    _canPlay: function (tag, minIntervalMs) {
      var now = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
      var prev = this._lastPlayed[tag] || 0;
      if (now - prev < minIntervalMs) return false;
      this._lastPlayed[tag] = now;
      return true;
    },

    _playTone: function (opts) {
      if (!this._ready()) return;
      var ctx = this.ctx;
      var now = ctx.currentTime + (opts.delay || 0);
      var dur = Math.max(0.01, opts.duration || 0.1);
      var attack = Math.min(dur * 0.5, opts.attack !== undefined ? opts.attack : 0.003);
      var peak = Math.max(0.0001, opts.gain !== undefined ? opts.gain : 0.25);

      var osc = ctx.createOscillator();
      osc.type = opts.type || 'sine';
      var f0 = Math.max(20, opts.freqStart || 440);
      var f1 = Math.max(20, opts.freqEnd !== undefined ? opts.freqEnd : f0);
      osc.frequency.setValueAtTime(f0, now);
      if (f1 !== f0) {
        if (opts.linearFreq) {
          osc.frequency.linearRampToValueAtTime(f1, now + dur);
        } else {
          osc.frequency.exponentialRampToValueAtTime(f1, now + dur);
        }
      }

      var gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(peak, now + attack);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      var dest = this.compressor;
      if (opts.filterType) {
        var filter = ctx.createBiquadFilter();
        filter.type = opts.filterType;
        var cf0 = opts.filterFreq || 1200;
        var cf1 = opts.filterEnd !== undefined ? opts.filterEnd : cf0;
        filter.frequency.setValueAtTime(cf0, now);
        if (cf1 !== cf0) {
          filter.frequency.exponentialRampToValueAtTime(Math.max(40, cf1), now + dur);
        }
        if (opts.q) filter.Q.value = opts.q;
        osc.connect(filter);
        filter.connect(gain);
      } else {
        osc.connect(gain);
      }

      gain.connect(dest);
      osc.start(now);
      osc.stop(now + dur + 0.02);
    },

    _playNoise: function (opts) {
      if (!this._ready()) return;
      var ctx = this.ctx;
      var buf = opts.pink ? this.pinkNoiseBuffer : this.whiteNoiseBuffer;
      if (!buf) return;

      var now = ctx.currentTime + (opts.delay || 0);
      var dur = Math.max(0.01, opts.duration || 0.12);
      var attack = Math.min(dur * 0.5, opts.attack !== undefined ? opts.attack : 0.002);
      var peak = Math.max(0.0001, opts.gain !== undefined ? opts.gain : 0.25);

      var src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;

      var offset = Math.random() * Math.max(0.1, buf.duration - dur);

      var gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(peak, now + attack);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      if (opts.filterType) {
        var filter = ctx.createBiquadFilter();
        filter.type = opts.filterType;
        var f0 = opts.freqStart || 1000;
        var f1 = opts.freqEnd !== undefined ? opts.freqEnd : f0;
        filter.frequency.setValueAtTime(Math.max(30, f0), now);
        if (f1 !== f0) {
          filter.frequency.exponentialRampToValueAtTime(Math.max(30, f1), now + dur);
        }
        if (opts.q) filter.Q.value = opts.q;
        src.connect(filter);
        filter.connect(gain);
      } else {
        src.connect(gain);
      }

      gain.connect(this.compressor);
      src.start(now, offset);
      src.stop(now + dur + 0.02);
    },

    playGunshot: function (weaponId, isLocal) {
      if (!this._ready()) return;
      var localMult = isLocal === false ? 0.45 : 1.0;
      var pitchJitter = 0.96 + Math.random() * 0.08;
      var id = weaponId || 'assault_rifle';

      if (id === 'minigun' || id === 'uzi' || id === 'chainsaw' || id === 'flamethrower') {
        if (!this._canPlay('gun_' + id + '_' + (isLocal === false ? 'r' : 'l'), 40)) return;
      }

      switch (id) {
        case 'sniper':
          this._playTone({ type: 'triangle', freqStart: 165 * pitchJitter, freqEnd: 28, duration: 0.26, gain: 0.52 * localMult });
          this._playNoise({ duration: 0.28, gain: 0.48 * localMult, filterType: 'bandpass', freqStart: 2800, freqEnd: 480, q: 0.7 });
          this._playTone({ type: 'square', freqStart: 920, freqEnd: 420, duration: 0.05, gain: 0.14 * localMult, delay: 0.18 });
          break;

        case 'shotgun':
        case 'shorty':
          var isShorty = id === 'shorty';
          this._playTone({ type: 'sine', freqStart: (isShorty ? 140 : 115) * pitchJitter, freqEnd: 30, duration: isShorty ? 0.18 : 0.24, gain: 0.5 * localMult });
          this._playNoise({ duration: isShorty ? 0.19 : 0.25, gain: 0.48 * localMult, pink: true, filterType: 'lowpass', freqStart: 3200, freqEnd: 320 });
          break;

        case 'assault_rifle':
        case 'burst_rifle':
          this._playTone({ type: 'triangle', freqStart: (id === 'burst_rifle' ? 155 : 135) * pitchJitter, freqEnd: 42, duration: 0.1, gain: 0.34 * localMult });
          this._playNoise({ duration: 0.095, gain: 0.32 * localMult, filterType: 'bandpass', freqStart: 2200 * pitchJitter, freqEnd: 650, q: 0.9 });
          break;

        case 'minigun':
          this._playTone({ type: 'sawtooth', freqStart: 120 * pitchJitter, freqEnd: 46, duration: 0.06, gain: 0.24 * localMult, filterType: 'lowpass', filterFreq: 1100 });
          this._playNoise({ duration: 0.055, gain: 0.22 * localMult, filterType: 'bandpass', freqStart: 1800, freqEnd: 700, q: 1.0 });
          break;

        case 'rpg':
          this._playTone({ type: 'sine', freqStart: 130, freqEnd: 36, duration: 0.22, gain: 0.46 * localMult });
          this._playNoise({ duration: 0.38, gain: 0.4 * localMult, pink: true, filterType: 'bandpass', freqStart: 900, freqEnd: 320, q: 0.6 });
          break;

        case 'grenade_launcher':
          this._playTone({ type: 'triangle', freqStart: 205 * pitchJitter, freqEnd: 68, duration: 0.15, gain: 0.42 * localMult });
          this._playNoise({ duration: 0.12, gain: 0.25 * localMult, filterType: 'lowpass', freqStart: 1200, freqEnd: 280 });
          break;

        case 'flamethrower':
          this._playNoise({ duration: 0.14, gain: 0.24 * localMult, pink: true, filterType: 'bandpass', freqStart: 520 * pitchJitter, freqEnd: 260, q: 0.8 });
          break;

        case 'bow':
          this._playTone({ type: 'triangle', freqStart: 250 * pitchJitter, freqEnd: 130, duration: 0.14, gain: 0.26 * localMult });
          this._playNoise({ duration: 0.09, gain: 0.14 * localMult, filterType: 'highpass', freqStart: 2400 });
          break;

        case 'crossbow':
          this._playTone({ type: 'triangle', freqStart: 360 * pitchJitter, freqEnd: 165, duration: 0.11, gain: 0.32 * localMult });
          this._playNoise({ duration: 0.08, gain: 0.2 * localMult, filterType: 'bandpass', freqStart: 3200, freqEnd: 1200 });
          break;

        case 'paintball_gun':
        case 'slingshot':
          this._playTone({ type: 'sine', freqStart: (id === 'slingshot' ? 430 : 320) * pitchJitter, freqEnd: 115, duration: 0.085, gain: 0.28 * localMult });
          this._playNoise({ duration: 0.045, gain: 0.12 * localMult, filterType: 'bandpass', freqStart: 1600, freqEnd: 800 });
          break;

        case 'energy_rifle':
        case 'energy_pistols':
          var isPistol = id === 'energy_pistols';
          this._playTone({
            type: 'sawtooth',
            freqStart: (isPistol ? 1380 : 1080) * pitchJitter,
            freqEnd: isPistol ? 340 : 210,
            duration: isPistol ? 0.11 : 0.15,
            gain: 0.24 * localMult,
            filterType: 'bandpass',
            filterFreq: 2100,
            filterEnd: 480,
            q: 2.0
          });
          break;

        case 'exogun':
          this._playTone({
            type: 'square',
            freqStart: 690 * pitchJitter,
            freqEnd: 150,
            duration: 0.17,
            gain: 0.26 * localMult,
            filterType: 'lowpass',
            filterFreq: 2200,
            filterEnd: 360
          });
          break;

        case 'revolver':
          this._playTone({ type: 'triangle', freqStart: 190 * pitchJitter, freqEnd: 40, duration: 0.17, gain: 0.44 * localMult });
          this._playNoise({ duration: 0.16, gain: 0.4 * localMult, filterType: 'bandpass', freqStart: 2600, freqEnd: 540, q: 0.8 });
          break;

        case 'handgun':
        case 'uzi':
        case 'spray':
          var baseFreq = id === 'handgun' ? 165 : 195;
          var dur = id === 'handgun' ? 0.095 : 0.065;
          this._playTone({ type: 'triangle', freqStart: baseFreq * pitchJitter, freqEnd: 55, duration: dur, gain: 0.28 * localMult });
          this._playNoise({ duration: dur, gain: 0.26 * localMult, filterType: 'bandpass', freqStart: 2300, freqEnd: 820, q: 1.0 });
          break;

        case 'daggers':
          this._playNoise({ duration: 0.075, gain: 0.1 * localMult, filterType: 'highpass', freqStart: 2900, freqEnd: 1400 });
          break;

        case 'flare_gun':
          this._playTone({ type: 'sine', freqStart: 280 * pitchJitter, freqEnd: 95, duration: 0.16, gain: 0.34 * localMult });
          this._playNoise({ duration: 0.22, gain: 0.22 * localMult, filterType: 'highpass', freqStart: 1800 });
          break;

        case 'chainsaw':
          this._playTone({ type: 'sawtooth', freqStart: 78 * pitchJitter, freqEnd: 92, duration: 0.11, gain: 0.22 * localMult, filterType: 'lowpass', filterFreq: 900 });
          this._playNoise({ duration: 0.1, gain: 0.12 * localMult, filterType: 'bandpass', freqStart: 1300, freqEnd: 1500 });
          break;

        case 'fists':
        case 'knife':
        case 'katana':
        case 'scythe':
        case 'battle_axe':
        case 'trowel':
          var heavy = id === 'battle_axe' || id === 'scythe';
          this._playNoise({
            duration: heavy ? 0.18 : 0.11,
            gain: 0.24 * localMult,
            filterType: 'bandpass',
            freqStart: heavy ? 900 : 1800,
            freqEnd: heavy ? 280 : 600,
            q: 1.1
          });
          if (id === 'katana' || id === 'trowel') {
            this._playTone({ type: 'sine', freqStart: id === 'katana' ? 1480 : 980, freqEnd: 1200, duration: 0.12, gain: 0.08 * localMult });
          }
          break;

        case 'freeze_ray':
          this.playFreeze();
          break;

        case 'medkit':
          this._playTone({ type: 'sine', freqStart: 523, freqEnd: 659, duration: 0.18, gain: 0.18 * localMult });
          break;

        default:
          this._playNoise({ duration: 0.11, gain: 0.2 * localMult, filterType: 'bandpass', freqStart: 1400, freqEnd: 500 });
          break;
      }
    },

    playHitmarker: function (isHeadshot) {
      if (!this._ready()) return;
      if (isHeadshot) {
        this._playTone({ type: 'triangle', freqStart: 1480, freqEnd: 1880, duration: 0.06, gain: 0.28 });
        this._playTone({ type: 'sine', freqStart: 2220, freqEnd: 2640, duration: 0.08, gain: 0.24, delay: 0.025 });
        this._playNoise({ duration: 0.04, gain: 0.16, filterType: 'highpass', freqStart: 3000 });
      } else {
        this._playTone({ type: 'triangle', freqStart: 1050, freqEnd: 720, duration: 0.04, gain: 0.2 });
        this._playNoise({ duration: 0.03, gain: 0.12, filterType: 'bandpass', freqStart: 2500, q: 1.5 });
      }
    },

    playKill: function () {
      if (!this._ready()) return;
      this._playTone({ type: 'triangle', freqStart: 587.33, freqEnd: 587.33, duration: 0.1, gain: 0.26 });
      this._playTone({ type: 'triangle', freqStart: 880, freqEnd: 880, duration: 0.16, gain: 0.3, delay: 0.055 });
      this._playTone({ type: 'sine', freqStart: 1174.66, freqEnd: 1174.66, duration: 0.22, gain: 0.22, delay: 0.1 });
    },

    playSlide: function () {
      if (!this._ready() || !this._canPlay('slide', 150)) return;
      this._playNoise({
        duration: 0.34,
        gain: 0.24,
        pink: true,
        attack: 0.02,
        filterType: 'bandpass',
        freqStart: 1400,
        freqEnd: 320,
        q: 1.2
      });
    },

    playJump: function (isDouble) {
      if (!this._ready()) return;
      if (isDouble) {
        this._playTone({ type: 'sine', freqStart: 280, freqEnd: 620, duration: 0.14, gain: 0.2 });
        this._playNoise({ duration: 0.12, gain: 0.15, filterType: 'highpass', freqStart: 1600, freqEnd: 3200 });
      } else {
        this._playTone({ type: 'sine', freqStart: 160, freqEnd: 310, duration: 0.11, gain: 0.18 });
        this._playNoise({ duration: 0.08, gain: 0.1, filterType: 'lowpass', freqStart: 900, freqEnd: 350 });
      }
    },

    playDash: function () {
      if (!this._ready()) return;
      this._playTone({ type: 'sawtooth', freqStart: 420, freqEnd: 130, duration: 0.18, gain: 0.22, filterType: 'lowpass', filterFreq: 1400 });
      this._playNoise({ duration: 0.2, gain: 0.28, filterType: 'bandpass', freqStart: 2200, freqEnd: 450, q: 1.0 });
    },

    playReload: function (stage) {
      if (!this._ready()) return;
      if (stage === 'shell') {
        this._playTone({ type: 'square', freqStart: 620, freqEnd: 440, duration: 0.04, gain: 0.16 });
        this._playNoise({ duration: 0.035, gain: 0.14, filterType: 'bandpass', freqStart: 2600, q: 2.0 });
      } else if (stage === 'finish' || stage === 'mag_in' || stage === 'rack') {
        this._playTone({ type: 'triangle', freqStart: 420, freqEnd: 780, duration: 0.06, gain: 0.2 });
        this._playTone({ type: 'square', freqStart: 960, freqEnd: 680, duration: 0.045, gain: 0.14, delay: 0.05 });
      } else {
        this._playTone({ type: 'triangle', freqStart: 540, freqEnd: 310, duration: 0.055, gain: 0.16 });
        this._playNoise({ duration: 0.04, gain: 0.12, filterType: 'highpass', freqStart: 1900 });
      }
    },

    playExplosion: function () {
      if (!this._ready()) return;
      this._playTone({ type: 'sine', freqStart: 115, freqEnd: 24, duration: 0.55, gain: 0.58 });
      this._playTone({ type: 'triangle', freqStart: 85, freqEnd: 28, duration: 0.45, gain: 0.36 });
      this._playNoise({ duration: 0.65, gain: 0.55, pink: true, filterType: 'lowpass', freqStart: 2400, freqEnd: 160 });
    },

    playFreeze: function () {
      if (!this._ready()) return;
      this._playTone({ type: 'sine', freqStart: 1760, freqEnd: 740, duration: 0.32, gain: 0.22 });
      this._playTone({ type: 'triangle', freqStart: 2640, freqEnd: 1320, duration: 0.28, gain: 0.16, delay: 0.03 });
      this._playNoise({ duration: 0.3, gain: 0.2, filterType: 'highpass', freqStart: 2600, freqEnd: 4200 });
    },

    playShatter: function () {
      if (!this._ready()) return;
      var freqs = [1850, 2420, 3180, 3960];
      for (var i = 0; i < freqs.length; i++) {
        this._playTone({
          type: 'triangle',
          freqStart: freqs[i],
          freqEnd: freqs[i] * 0.72,
          duration: 0.14 + i * 0.02,
          gain: 0.18,
          delay: i * 0.018
        });
      }
      this._playNoise({ duration: 0.22, gain: 0.34, filterType: 'highpass', freqStart: 2200 });
    },

    playFlashbang: function () {
      if (!this._ready()) return;
      this._playTone({ type: 'sine', freqStart: 180, freqEnd: 45, duration: 0.18, gain: 0.38 });
      this._playNoise({ duration: 0.22, gain: 0.42, filterType: 'bandpass', freqStart: 2800, freqEnd: 900 });
      this._playTone({ type: 'sine', freqStart: 3650, freqEnd: 3500, duration: 1.35, gain: 0.14, attack: 0.02, delay: 0.03 });
    },

    playAirblast: function () {
      if (!this._ready()) return;
      this._playNoise({
        duration: 0.24,
        gain: 0.36,
        attack: 0.005,
        filterType: 'bandpass',
        freqStart: 620,
        freqEnd: 2600,
        q: 1.3
      });
      this._playTone({ type: 'sine', freqStart: 260, freqEnd: 95, duration: 0.14, gain: 0.22 });
    },

    playDeflect: function () {
      if (!this._ready()) return;
      this._playTone({ type: 'sine', freqStart: 1120, freqEnd: 2480, duration: 0.14, gain: 0.26 });
      this._playTone({ type: 'triangle', freqStart: 1680, freqEnd: 3120, duration: 0.18, gain: 0.2, delay: 0.02 });
      this._playNoise({ duration: 0.08, gain: 0.16, filterType: 'highpass', freqStart: 3200 });
    },

    playHorn: function (type) {
      if (!this._ready()) return;
      if (type === 'win') {
        this._playTone({ type: 'sawtooth', freqStart: 392, freqEnd: 392, duration: 0.18, gain: 0.22, filterType: 'lowpass', filterFreq: 1800 });
        this._playTone({ type: 'sawtooth', freqStart: 493.88, freqEnd: 493.88, duration: 0.18, gain: 0.22, delay: 0.12, filterType: 'lowpass', filterFreq: 1900 });
        this._playTone({ type: 'sawtooth', freqStart: 587.33, freqEnd: 587.33, duration: 0.42, gain: 0.26, delay: 0.24, filterType: 'lowpass', filterFreq: 2100 });
      } else if (type === 'loss') {
        this._playTone({ type: 'sawtooth', freqStart: 293.66, freqEnd: 277.18, duration: 0.26, gain: 0.22, filterType: 'lowpass', filterFreq: 1200 });
        this._playTone({ type: 'sawtooth', freqStart: 220, freqEnd: 196, duration: 0.45, gain: 0.24, delay: 0.2, filterType: 'lowpass', filterFreq: 1000 });
      } else if (type === 'overtime') {
        this._playTone({ type: 'sawtooth', freqStart: 220, freqEnd: 220, duration: 0.35, gain: 0.24, filterType: 'lowpass', filterFreq: 1400 });
        this._playTone({ type: 'sawtooth', freqStart: 311.13, freqEnd: 311.13, duration: 0.45, gain: 0.24, delay: 0.16, filterType: 'lowpass', filterFreq: 1500 });
      } else {
        // 'start' or 'alert'
        this._playTone({ type: 'sawtooth', freqStart: 261.63, freqEnd: 261.63, duration: 0.24, gain: 0.22, filterType: 'lowpass', filterFreq: 1600 });
        this._playTone({ type: 'sawtooth', freqStart: 392.0, freqEnd: 392.0, duration: 0.32, gain: 0.24, delay: 0.08, filterType: 'lowpass', filterFreq: 1800 });
      }
    },

    playFootstep: function () {
      if (!this._ready() || !this._canPlay('footstep', 120)) return;
      var jitter = 0.88 + Math.random() * 0.24;
      this._playTone({ type: 'sine', freqStart: 105 * jitter, freqEnd: 44, duration: 0.055, gain: 0.12 });
      this._playNoise({ duration: 0.045, gain: 0.08, pink: true, filterType: 'lowpass', freqStart: 750 * jitter, freqEnd: 220 });
    },

    playTick: function () {
      if (!this._ready()) return;
      this._playTone({ type: 'sine', freqStart: 880, freqEnd: 880, duration: 0.03, gain: 0.14 });
    }
  };

  Rivals.Audio = AudioEngine;
})(typeof window !== 'undefined' ? window : globalThis);
