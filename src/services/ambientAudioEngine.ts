import { PlaceCapsule, PlaceId, ResolvedWeatherState, RoofMaterial } from '../types/naut';
import type { PlanetId } from '../components/globe/PlanetRenderer';

export interface AmbientAudioParams {
  placeId: PlaceId;
  roofMaterial: RoofMaterial;
  windSpeedKmh: number;
  windGustsKmh: number;
  rainIntensity: number; // 0..1 (honest effective rain intensity)
  snowIntensity: number; // 0..1
}

export function ambientAudioParamsFromWeather(
  place: PlaceCapsule,
  weather?: ResolvedWeatherState
): AmbientAudioParams {
  return {
    placeId: place.id,
    roofMaterial: place.builtCharacter.roofMaterial,
    windSpeedKmh: weather?.windSpeedKmh ?? 0,
    windGustsKmh: weather?.windGustsKmh ?? 0,
    rainIntensity: weather?.effectiveRainIntensity ?? 0,
    snowIntensity: weather?.effectiveSnowIntensity ?? 0,
  };
}

function createNoiseBuffer(ctx: AudioContext, seconds = 6): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const length = sampleRate * seconds;
  const buffer = ctx.createBuffer(2, length, sampleRate);

  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      // Paul Kellet refined pink noise filter
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.065;
      b6 = white * 0.115926;
    }
  }
  return buffer;
}

/**
 * Zero-dependency Web Audio procedural soundscape engine.
 * Muted by default; only instantiates/resumes AudioContext on user click.
 * Layers:
 *  1) Live wind bandpass wash modulated by non-harmonic prime LFOs
 *  2) Stable local hydrological/place baseline (waterfall, surf, paddy channel, plateau air)
 *  3) Roof-material-tuned rain wash & stochastic droplet impulses (tin, thatch, timber, earth)
 */
class AmbientAudioEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private masterGain: GainNode | null = null;
  private snowShelf: BiquadFilterNode | null = null;

  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;

  private rainFilter: BiquadFilterNode | null = null;
  private rainGain: GainNode | null = null;

  private baselineLowFilter: BiquadFilterNode | null = null;
  private baselineLowGain: GainNode | null = null;
  private baselineHighFilter: BiquadFilterNode | null = null;
  private baselineHighGain: GainNode | null = null;
  private surfLfo: OscillatorNode | null = null;
  private surfLfoGain: GainNode | null = null;

  private dropletTimer: number | null = null;
  private isEnabled = false;
  private isSheltered = false;

  // Orbital soundscape (per-solar-system-body) — a separate layer from the
  // terrestrial wind/rain/place baseline. Driven by `setPlanetSoundscape` and
  // smoothly crossfaded during a spatial flight.
  private planetGain: GainNode | null = null;
  private planetNodes: Array<() => void> = [];
  private currentPlanet: PlanetId | null = null;
  // Velocity-driven transit whoosh (spatial flight). Created in beginPlanetFlight,
  // scaled each frame by setPlanetFlightSpeed so it howls louder and brighter as
  // the spacecraft accelerates and eases off as it arrives.
  private flightSource: AudioBufferSourceNode | null = null;
  private flightGain: GainNode | null = null;
  private flightWindFilter: BiquadFilterNode | null = null;
  private flightTurbulence: OscillatorNode | null = null;
  private flightTurbulenceDepth: GainNode | null = null;
  private solarPassSource: AudioBufferSourceNode | null = null;
  private solarPassFilter: BiquadFilterNode | null = null;
  private solarPassGain: GainNode | null = null;
  private params: AmbientAudioParams = {
    placeId: 'lauterbrunnen',
    roofMaterial: 'timber',
    windSpeedKmh: 6,
    windGustsKmh: 10,
    rainIntensity: 0,
    snowIntensity: 0,
  };

  private initGraph(): void {
    if (this.ctx) return;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    this.ctx = ctx;
    this.noiseBuffer = createNoiseBuffer(ctx, 6);

    const masterGain = ctx.createGain();
    masterGain.gain.value = 0.0001;
    const snowShelf = ctx.createBiquadFilter();
    snowShelf.type = 'highshelf';
    snowShelf.frequency.value = 1800;
    snowShelf.gain.value = 0;

    snowShelf.connect(masterGain);

    // Orbital soundscape layer — mixed post-snowShelf to avoid the terrestrial
    // snow absorption shelf, so it stays controlled by its own planet gain.
    const planetGain = ctx.createGain();
    planetGain.gain.value = 0;
    planetGain.connect(snowShelf);

    masterGain.connect(ctx.destination);
    this.masterGain = masterGain;
    this.snowShelf = snowShelf;
    this.planetGain = planetGain;

    // 1. Dynamic Wind Layer
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = this.noiseBuffer;
    windSrc.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 260;
    windFilter.Q.value = 1.4;
    const windGain = ctx.createGain();
    windGain.gain.value = 0.04;

    // Prime-ratio LFOs avoid any perceptible loop pattern
    const windLfo1 = ctx.createOscillator();
    windLfo1.frequency.value = 0.07;
    const windLfo1Gain = ctx.createGain();
    windLfo1Gain.gain.value = 95;
    windLfo1.connect(windLfo1Gain).connect(windFilter.frequency);
    windLfo1.start();

    const windLfo2 = ctx.createOscillator();
    windLfo2.frequency.value = 0.13;
    const windLfo2Gain = ctx.createGain();
    windLfo2Gain.gain.value = 0.02;
    windLfo2.connect(windLfo2Gain).connect(windGain.gain);
    windLfo2.start();

    windSrc.connect(windFilter).connect(windGain).connect(snowShelf);
    windSrc.start();
    this.windFilter = windFilter;
    this.windGain = windGain;

    // 2. Rain Wash Layer
    const rainSrc = ctx.createBufferSource();
    rainSrc.buffer = this.noiseBuffer;
    rainSrc.loop = true;
    const rainFilter = ctx.createBiquadFilter();
    rainFilter.type = 'bandpass';
    rainFilter.frequency.value = 1000;
    rainFilter.Q.value = 0.7;
    const rainGain = ctx.createGain();
    rainGain.gain.value = 0;

    rainSrc.connect(rainFilter).connect(rainGain).connect(snowShelf);
    rainSrc.start();
    this.rainFilter = rainFilter;
    this.rainGain = rainGain;

    // 3. Stable Local Place Baseline (hydrologically honest: invariant to local rain)
    const baseSrc1 = ctx.createBufferSource();
    baseSrc1.buffer = this.noiseBuffer;
    baseSrc1.loop = true;
    const baseLowFilter = ctx.createBiquadFilter();
    baseLowFilter.type = 'lowpass';
    baseLowFilter.frequency.value = 320;
    const baseLowGain = ctx.createGain();
    baseLowGain.gain.value = 0;
    baseSrc1.connect(baseLowFilter).connect(baseLowGain).connect(snowShelf);
    baseSrc1.start();

    const baseSrc2 = ctx.createBufferSource();
    baseSrc2.buffer = this.noiseBuffer;
    baseSrc2.loop = true;
    const baseHighFilter = ctx.createBiquadFilter();
    baseHighFilter.type = 'bandpass';
    baseHighFilter.frequency.value = 960;
    baseHighFilter.Q.value = 0.8;
    const baseHighGain = ctx.createGain();
    baseHighGain.gain.value = 0;
    baseSrc2.connect(baseHighFilter).connect(baseHighGain).connect(snowShelf);
    baseSrc2.start();

    // Surf swell LFO (active strictly for Bruny Island)
    const surfLfo = ctx.createOscillator();
    surfLfo.frequency.value = 0.11;
    const surfLfoGain = ctx.createGain();
    surfLfoGain.gain.value = 0;
    surfLfo.connect(surfLfoGain).connect(baseLowFilter.frequency);
    surfLfo.start();

    this.baselineLowFilter = baseLowFilter;
    this.baselineLowGain = baseLowGain;
    this.baselineHighFilter = baseHighFilter;
    this.baselineHighGain = baseHighGain;
    this.surfLfo = surfLfo;
    this.surfLfoGain = surfLfoGain;

    this.startDropletScheduler();
    this.applyParams();
  }

  private startDropletScheduler(): void {
    if (this.dropletTimer !== null) return;
    this.dropletTimer = window.setInterval(() => {
      if (!this.isEnabled || !this.ctx || !this.noiseBuffer || !this.snowShelf) return;
      const intensity = this.params.rainIntensity;
      if (intensity <= 0.08) return;

      const ctx = this.ctx;
      const mat = this.params.roofMaterial;
      const burstCount = Math.floor(1 + intensity * (mat === 'tin' ? 7 : 5) * Math.random());

      for (let i = 0; i < burstCount; i++) {
        const offset = Math.random() * 0.095;
        const t = ctx.currentTime + offset;

        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const filter = ctx.createBiquadFilter();
        const gain = ctx.createGain();

        let freq = 900;
        let q = 2.0;
        let decay = 0.045;
        let peak = 0.08 * intensity;

        if (mat === 'tin') {
          freq = 1400 + Math.random() * 2000;
          q = 4.2;
          decay = 0.035;
          peak = 0.09 * intensity;
        } else if (mat === 'thatch') {
          freq = 280 + Math.random() * 520;
          q = 1.2;
          decay = 0.07;
        } else if (mat === 'clay') {
          freq = 1050 + Math.random() * 1150;
          q = 3.1;
          decay = 0.04;
          peak = 0.075 * intensity;
          peak = 0.065 * intensity;
        } else if (mat === 'timber') {
          freq = 480 + Math.random() * 1020;
          q = 2.1;
          decay = 0.045;
          peak = 0.075 * intensity;
        } else {
          // earth adobe
          freq = 240 + Math.random() * 480;
          q = 1.4;
          decay = 0.06;
          peak = 0.06 * intensity;
        }

        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(freq, t);
        filter.Q.setValueAtTime(q, t);

        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.exponentialRampToValueAtTime(Math.max(0.001, peak), t + 0.004);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + decay);

        src.connect(filter).connect(gain).connect(this.snowShelf);
        src.start(t, Math.random() * 4.5, decay + 0.02);
      }

      // Occasional gentle water drop plink for thatch eaves into flooded paddy water
      if (mat === 'thatch' && Math.random() < 0.22 * intensity) {
        const t = ctx.currentTime + Math.random() * 0.09;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        const baseF = 580 + Math.random() * 280;
        osc.frequency.setValueAtTime(baseF, t);
        osc.frequency.exponentialRampToValueAtTime(baseF * 1.42, t + 0.045);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.028 * intensity, t + 0.005);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
        osc.connect(g).connect(this.snowShelf);
        osc.start(t);
        osc.stop(t + 0.08);
      }
    }, 100);
  }

  private applyParams(): void {
    if (!this.ctx || !this.windFilter || !this.windGain || !this.rainFilter || !this.rainGain) {
      return;
    }
    const now = this.ctx.currentTime;
    const { windSpeedKmh, windGustsKmh, rainIntensity, snowIntensity, placeId, roofMaterial } = this.params;

    // Wind mapping (muffled when stepping under shelter)
    const effWind = Math.min(45, windSpeedKmh * 0.75 + windGustsKmh * 0.25);
    const windShelterMult = this.isSheltered ? 0.52 : 1.0;
    const windFreq = (190 + (effWind / 45) * 560) * (this.isSheltered ? 0.74 : 1.0);
    const windGainVal = (0.035 + (effWind / 45) * 0.24) * windShelterMult;
    this.windFilter.frequency.setTargetAtTime(windFreq, now, 0.55);
    this.windGain.gain.setTargetAtTime(windGainVal, now, 0.55);

    // Snow acoustic absorption shelf
    if (this.snowShelf) {
      this.snowShelf.gain.setTargetAtTime(snowIntensity > 0.1 ? -4.5 * snowIntensity : 0, now, 0.8);
    }

    // Rain wash tuned by roof material (boosted warm roof acoustics under eaves!)
    const rainFreqMap: Record<RoofMaterial, number> = {
      tin: 1950,
      clay: 1360,
      timber: 960,
      thatch: 520,
      earth: 460,
    };
    const rainShelterMult = this.isSheltered ? 1.32 : 1.0;
    this.rainFilter.frequency.setTargetAtTime(
      rainFreqMap[roofMaterial] * (this.isSheltered ? 1.06 : 0.88),
      now,
      0.4
    );
    this.rainGain.gain.setTargetAtTime(
      rainIntensity > 0.05 ? (0.05 + rainIntensity * 0.22) * rainShelterMult : 0.0,
      now,
      0.45
    );

    // Stable local place baseline (invariant to rainfall)
    if (
      this.baselineLowFilter &&
      this.baselineLowGain &&
      this.baselineHighFilter &&
      this.baselineHighGain &&
      this.surfLfoGain
    ) {
      if (placeId === 'lauterbrunnen') {
        this.baselineLowFilter.frequency.setTargetAtTime(260, now, 0.6);
        this.baselineLowGain.gain.setTargetAtTime(0.14, now, 0.6);
        this.baselineHighFilter.frequency.setTargetAtTime(950, now, 0.6);
        this.baselineHighGain.gain.setTargetAtTime(0.065, now, 0.6);
        this.surfLfoGain.gain.setTargetAtTime(0, now, 0.6);
      } else if (placeId === 'bruny') {
        this.baselineLowFilter.frequency.setTargetAtTime(360, now, 0.6);
        this.baselineLowGain.gain.setTargetAtTime(0.16, now, 0.6);
        this.baselineHighFilter.frequency.setTargetAtTime(720, now, 0.6);
        this.baselineHighGain.gain.setTargetAtTime(0.025, now, 0.6);
        this.surfLfoGain.gain.setTargetAtTime(190, now, 0.6);
      } else if (placeId === 'shirakawago') {
        this.baselineLowFilter.frequency.setTargetAtTime(300, now, 0.6);
        this.baselineLowGain.gain.setTargetAtTime(0.028, now, 0.6);
        this.baselineHighFilter.frequency.setTargetAtTime(1250, now, 0.6);
        this.baselineHighGain.gain.setTargetAtTime(0.032, now, 0.6);
        this.surfLfoGain.gain.setTargetAtTime(0, now, 0.6);
      } else if (placeId === 'cazin') {
        // Hillside orchard breeze & subtle valley floor hum
        this.baselineLowFilter.frequency.setTargetAtTime(240, now, 0.6);
        this.baselineLowGain.gain.setTargetAtTime(0.055, now, 0.6);
        this.baselineHighFilter.frequency.setTargetAtTime(1100, now, 0.6);
        this.baselineHighGain.gain.setTargetAtTime(0.038, now, 0.6);
        this.surfLfoGain.gain.setTargetAtTime(0, now, 0.6);
      } else if (placeId === 'vienna') {
        // Sheltered granite courtyard breeze & subtle urban basin air
        this.baselineLowFilter.frequency.setTargetAtTime(210, now, 0.6);
        this.baselineLowGain.gain.setTargetAtTime(0.036, now, 0.6);
        this.baselineHighFilter.frequency.setTargetAtTime(880, now, 0.6);
        this.baselineHighGain.gain.setTargetAtTime(0.018, now, 0.6);
        this.surfLfoGain.gain.setTargetAtTime(0, now, 0.6);
      } else {
        // Taos high desert quiet plateau air
        this.baselineLowFilter.frequency.setTargetAtTime(190, now, 0.6);
        this.baselineLowGain.gain.setTargetAtTime(0.018, now, 0.6);
        this.baselineHighFilter.frequency.setTargetAtTime(600, now, 0.6);
        this.baselineHighGain.gain.setTargetAtTime(0.0, now, 0.6);
        this.surfLfoGain.gain.setTargetAtTime(0, now, 0.6);
      }
    }
  }

  // ---- Orbital soundscape (per solar-system body) ---------------------------

  private ensureAudioReady(): void {
    this.initGraph();
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  private stopPlanetNodes(): void {
    for (const node of this.planetNodes) node();
    this.planetNodes = [];
  }

  /** Ramp the orbital layer's output level (0 = silent). Sweeps over `seconds`. */
  private rampPlanetGain(to: number, seconds = 0.9): void {
    if (!this.planetGain || !this.ctx) return;
    this.planetGain.gain.cancelScheduledValues(this.ctx.currentTime);
    this.planetGain.gain.setTargetAtTime(to, this.ctx.currentTime, seconds / 3.5);
  }

  /** A softly-breathing oscillator drone, returns a stop() closure. */
  private startDrone(
    dest: AudioNode,
    opts: {
      freq: number;
      detune?: number;
      type?: OscillatorType;
      gain: number;
      lfoFreq?: number;
      lfoDepth?: number;
    }
  ): () => void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = opts.type ?? 'sine';
    osc.frequency.value = opts.freq;
    if (opts.detune) osc.detune.value = opts.detune;
    const g = ctx.createGain();
    g.gain.value = 0;
    osc.connect(g).connect(dest);
    let lfo: OscillatorNode | null = null;
    let lfoGain: GainNode | null = null;
    if (opts.lfoFreq && opts.lfoDepth) {
      lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = opts.lfoFreq;
      lfoGain = ctx.createGain();
      lfoGain.gain.value = opts.lfoDepth;
      lfo.connect(lfoGain).connect(g.gain);
      lfo.start();
    }
    g.gain.setTargetAtTime(opts.gain, ctx.currentTime, 1.1);
    osc.start();
    return () => {
      try {
        g.gain.cancelScheduledValues(ctx.currentTime);
        g.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.14);
      } catch {
        /* already stopped */
      }
      osc.stop(ctx.currentTime + 0.5);
      lfo?.stop(ctx.currentTime + 0.5);
    };
  }

  /** Filtered noise bed with optional slow amplitude LFO; returns a stop() closure. */
  private startNoise(
    dest: AudioNode,
    opts: {
      type: BiquadFilterType;
      freq: number;
      q?: number;
      gain: number;
      lfoFreq?: number;
      lfoDepth?: number;
    }
  ): () => void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = opts.type;
    filter.frequency.value = opts.freq;
    filter.Q.value = opts.q ?? 0.9;
    const g = ctx.createGain();
    g.gain.value = 0;
    src.connect(filter).connect(g).connect(dest);
    let lfo: OscillatorNode | null = null;
    let lfoGain: GainNode | null = null;
    if (opts.lfoFreq && opts.lfoDepth) {
      lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = opts.lfoFreq;
      lfoGain = ctx.createGain();
      lfoGain.gain.value = opts.lfoDepth;
      lfo.connect(lfoGain).connect(g.gain);
      lfo.start();
    }
    g.gain.setTargetAtTime(opts.gain, ctx.currentTime, 1.1);
    src.start();
    return () => {
      try {
        g.gain.cancelScheduledValues(ctx.currentTime);
        g.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.14);
      } catch {
        /* already stopped */
      }
      src.stop(ctx.currentTime + 0.5);
      lfo?.stop(ctx.currentTime + 0.5);
    };
  }

  /** Stochastic crackle impulses (solar hiss / metallic shivers). Returns stop(). */
  private startCrackle(
    dest: AudioNode,
    opts: { rate: number; freq: number; q: number; gain: number; decay: number }
  ): () => void {
    const ctx = this.ctx!;
    const timer = window.setInterval(() => {
      if (!this.planetGain || this.planetGain.gain.value < 0.01) return;
      const count = Math.floor(1 + opts.rate * Math.random());
      for (let i = 0; i < count; i++) {
        const t = ctx.currentTime + Math.random() * 0.08;
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const f = ctx.createBiquadFilter();
        f.type = 'bandpass';
        f.frequency.setValueAtTime(opts.freq * (0.6 + Math.random() * 0.9), t);
        f.Q.value = opts.q;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(Math.max(0.0008, opts.gain * (0.4 + Math.random() * 0.8)), t + 0.004);
        g.gain.exponentialRampToValueAtTime(0.0001, t + opts.decay);
        src.connect(f).connect(g).connect(dest);
        src.start(t, Math.random() * 4.5, opts.decay + 0.03);
      }
    }, 260);
    return () => window.clearInterval(timer);
  }

  /** Stochastic sparse chime/ping plucks (wind-chime dissonance). Returns stop(). */
  private startPings(
    dest: AudioNode,
    opts: { minFreq: number; maxFreq: number; density: number; gain: number; decay: number }
  ): () => void {
    const ctx = this.ctx!;
    const timer = window.setInterval(() => {
      if (!this.planetGain || this.planetGain.gain.value < 0.01) return;
      if (Math.random() > opts.density) return;
      const t = ctx.currentTime + Math.random() * 0.05;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      // Dissonant, non-diatonic pitches for eerie glassy chimes.
      const base = opts.minFreq + Math.random() * (opts.maxFreq - opts.minFreq);
      osc.frequency.setValueAtTime(base, t);
      osc.frequency.exponentialRampToValueAtTime(base * (1.0 + (Math.random() - 0.5) * 0.04), t + opts.decay);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(opts.gain * (0.5 + Math.random() * 0.5), t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + opts.decay);
      osc.connect(g).connect(dest);
      osc.start(t);
      osc.stop(t + opts.decay + 0.02);
    }, 380);
    return () => window.clearInterval(timer);
  }

  /**
   * Build and crossfade an interpretive, data-inspired planet soundscape.
   * These are translated plasma, radio, seismic, or atmospheric textures, not
   * recordings of ordinary sound propagating through interplanetary space.
   * `null` silences the orbital layer (e.g. while inside a Place Capsule).
   */
  public setPlanetSoundscape(planetId: PlanetId | null): void {
    if (planetId === null) {
      this.stopPlanetNodes();
      this.rampPlanetGain(0, 0.6);
      this.currentPlanet = null;
      return;
    }
    this.ensureAudioReady();
    this.isEnabled = true;
    // Ramp the master up (caller gates on the mute toggle at the App/View level).
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.cancelScheduledValues(this.ctx.currentTime);
      this.masterGain.gain.setTargetAtTime(0.55, this.ctx.currentTime, 0.35);
    }
    this.stopPlanetNodes();
    if (!this.ctx || !this.planetGain) return;

    const dest = this.planetGain;
    const stops: Array<() => void> = [];

    // Shared recipe per body — composed from drones, filtered noise, crackle
    // and chime layers. Levels are conservative; master + planet gain scale them.
    switch (planetId) {
      case 'EARTH':
        // Natural ambience instead of the pitched drone buzz: a slow-breathing
        // wind wash, high leafy forest rustle, and a deep water/ocean hum.
        // Wind — broad, swelling broadband wash (no pitched tone).
        stops.push(this.startNoise(dest, { type: 'bandpass', freq: 480, q: 0.9, gain: 0.012, lfoFreq: 0.05, lfoDepth: 0.005 }));
        // Forest — soft high canopy rustle passing through the frame.
        stops.push(this.startNoise(dest, { type: 'highpass', freq: 2200, q: 0.7, gain: 0.004, lfoFreq: 0.12, lfoDepth: 0.0018 }));
        // Water — deep planetary-ocean hum, the hydrosphere's slow breath.
        stops.push(this.startNoise(dest, { type: 'lowpass', freq: 190, q: 1.1, gain: 0.013, lfoFreq: 0.035, lfoDepth: 0.006 }));
        // Water — mid surf shimmer riding the swell.
        stops.push(this.startNoise(dest, { type: 'bandpass', freq: 760, q: 1.6, gain: 0.0045, lfoFreq: 0.055, lfoDepth: 0.002 }));
        break;
      case 'MERCURY':
        stops.push(this.startNoise(dest, { type: 'highpass', freq: 2400, q: 1.4, gain: 0.012, lfoFreq: 0.16, lfoDepth: 0.006 }));
        stops.push(this.startCrackle(dest, { rate: 2.4, freq: 3200, q: 4.2, gain: 0.02, decay: 0.04 }));
        stops.push(this.startDrone(dest, { freq: 60, gain: 0.006, lfoFreq: 0.05, lfoDepth: 0.002 }));
        break;
      case 'VENUS':
        stops.push(this.startDrone(dest, { freq: 55, gain: 0.016, lfoFreq: 0.04, lfoDepth: 0.005 }));
        stops.push(this.startDrone(dest, { freq: 55, detune: 9, gain: 0.011, lfoFreq: 0.06, lfoDepth: 0.004 }));
        stops.push(this.startNoise(dest, { type: 'lowpass', freq: 260, q: 1.1, gain: 0.014, lfoFreq: 0.07, lfoDepth: 0.006 }));
        stops.push(this.startNoise(dest, { type: 'bandpass', freq: 520, q: 4.0, gain: 0.004, lfoFreq: 0.03, lfoDepth: 0.002 }));
        // Brief upper-atmosphere radio bursts, inspired by Parker FIELDS data.
        stops.push(this.startCrackle(dest, { rate: 0.32, freq: 1650, q: 3.2, gain: 0.006, decay: 0.22 }));
        break;
      case 'MARS':
        stops.push(this.startNoise(dest, { type: 'bandpass', freq: 700, q: 3.2, gain: 0.010, lfoFreq: 0.05, lfoDepth: 0.005 }));
        stops.push(this.startNoise(dest, { type: 'highpass', freq: 1800, q: 1.2, gain: 0.004, lfoFreq: 0.08, lfoDepth: 0.002 }));
        stops.push(this.startDrone(dest, { freq: 98, type: 'triangle', gain: 0.003 }));
        // InSight's measured wind and seismic events are mostly bass-heavy.
        stops.push(this.startNoise(dest, { type: 'lowpass', freq: 145, q: 1.1, gain: 0.006, lfoFreq: 0.035, lfoDepth: 0.002 }));
        break;
      case 'JUPITER':
        stops.push(this.startDrone(dest, { freq: 31, gain: 0.02, lfoFreq: 0.05, lfoDepth: 0.006 }));
        stops.push(this.startDrone(dest, { freq: 37, detune: 7, gain: 0.012, lfoFreq: 0.07, lfoDepth: 0.005 }));
        stops.push(this.startNoise(dest, { type: 'lowpass', freq: 180, q: 1.4, gain: 0.016, lfoFreq: 0.045, lfoDepth: 0.008 }));
        stops.push(this.startCrackle(dest, { rate: 0.7, freq: 92, q: 1.5, gain: 0.016, decay: 0.5 }));
        break;
      case 'SATURN':
        stops.push(this.startNoise(dest, { type: 'lowpass', freq: 240, gain: 0.012, lfoFreq: 0.05, lfoDepth: 0.005 }));
        stops.push(this.startDrone(dest, { freq: 110, gain: 0.008 }));
        stops.push(this.startCrackle(dest, { rate: 0.42, freq: 920, q: 3.4, gain: 0.005, decay: 0.34 }));
        stops.push(this.startDrone(dest, { freq: 220, detune: 6, type: 'sine', gain: 0.004, lfoFreq: 0.09, lfoDepth: 0.002 }));
        break;
      case 'URANUS':
        stops.push(this.startDrone(dest, { freq: 82, gain: 0.008 }));
        stops.push(this.startCrackle(dest, { rate: 0.2, freq: 1850, q: 3.6, gain: 0.0035, decay: 0.5 }));
        stops.push(this.startNoise(dest, { type: 'highpass', freq: 1500, q: 0.8, gain: 0.003, lfoFreq: 0.06, lfoDepth: 0.0015 }));
        stops.push(this.startDrone(dest, { freq: 41.2, gain: 0.006, lfoFreq: 0.04, lfoDepth: 0.002 }));
        break;
      case 'NEPTUNE':
        stops.push(this.startDrone(dest, { freq: 46, detune: 11, type: 'sawtooth', gain: 0.006, lfoFreq: 0.03, lfoDepth: 0.003 }));
        stops.push(this.startDrone(dest, { freq: 74, detune: -8, gain: 0.005, lfoFreq: 0.05, lfoDepth: 0.002 }));
        stops.push(this.startNoise(dest, { type: 'bandpass', freq: 900, q: 5.0, gain: 0.008, lfoFreq: 0.04, lfoDepth: 0.005 }));
        stops.push(this.startNoise(dest, { type: 'lowpass', freq: 160, q: 1.6, gain: 0.012, lfoFreq: 0.025, lfoDepth: 0.006 }));
        break;
      case 'PLUTO':
        stops.push(this.startDrone(dest, { freq: 27.5, gain: 0.005, lfoFreq: 0.02, lfoDepth: 0.002 }));
        stops.push(this.startPings(dest, { minFreq: 1400, maxFreq: 5200, density: 0.06, gain: 0.0025, decay: 1.6 }));
        stops.push(this.startNoise(dest, { type: 'bandpass', freq: 5000, q: 4.0, gain: 0.0012, lfoFreq: 0.03, lfoDepth: 0.0006 }));
        break;
    }

    this.planetNodes = stops;
    this.currentPlanet = planetId;
    this.rampPlanetGain(0.9, 1.2);
  }

  /**
   * Begin a spatial flight. Instead of a static whoosh, this lays down a
   * velocity-driven wind bed: the deeper the spacecraft's speed (0-100%), the
   * louder it roars and the brighter it whistles. `setPlanetFlightSpeed` is
   * called every frame from the travel loop while the flight is active.
   */
  public beginPlanetFlight(): void {
    this.ensureAudioReady();
    this.isEnabled = true;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.cancelScheduledValues(this.ctx.currentTime);
      this.masterGain.gain.setTargetAtTime(0.55, this.ctx.currentTime, 0.35);
    }
    this.stopPlanetNodes();
    if (!this.ctx || !this.planetGain) return;
    const ctx = this.ctx;
    // Dedicated chain: noise -> lowpass (wind tone) -> flightGain (wind volume).
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const wind = ctx.createBiquadFilter();
    wind.type = 'lowpass';
    wind.frequency.value = 240;
    wind.Q.value = 0.7;
    const g = ctx.createGain();
    g.gain.value = 0.0008;
    src.connect(wind).connect(g).connect(this.planetGain);
    src.start();

    // A speed-controlled tremolo adds faster turbulence as the ship accelerates.
    // Its depth starts at zero, so launch and arrival stay soft.
    const turbulence = ctx.createOscillator();
    turbulence.type = 'sine';
    turbulence.frequency.value = 0.6;
    const turbulenceDepth = ctx.createGain();
    turbulenceDepth.gain.value = 0;
    turbulence.connect(turbulenceDepth).connect(g.gain);
    turbulence.start();

    // A separate low, crackling plasma/fire layer is mixed only near the Sun.
    const solarSource = ctx.createBufferSource();
    solarSource.buffer = this.noiseBuffer;
    solarSource.loop = true;
    const solarFilter = ctx.createBiquadFilter();
    solarFilter.type = 'bandpass';
    solarFilter.frequency.value = 220;
    solarFilter.Q.value = 1.7;
    const solarGain = ctx.createGain();
    solarGain.gain.value = 0;
    solarSource.connect(solarFilter).connect(solarGain).connect(this.planetGain);
    solarSource.start();

    this.flightSource = src;
    this.flightWindFilter = wind;
    this.flightGain = g;
    this.flightTurbulence = turbulence;
    this.flightTurbulenceDepth = turbulenceDepth;
    this.solarPassSource = solarSource;
    this.solarPassFilter = solarFilter;
    this.solarPassGain = solarGain;
    this.planetNodes = [
      () => {
        try {
          g.gain.cancelScheduledValues(ctx.currentTime);
          g.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.12);
        } catch {
          /* already stopped */
        }
        src.stop(ctx.currentTime + 0.4);
        turbulence.stop(ctx.currentTime + 0.4);
        solarSource.stop(ctx.currentTime + 0.4);
        this.flightSource = null;
        this.flightWindFilter = null;
        this.flightGain = null;
        this.flightTurbulence = null;
        this.flightTurbulenceDepth = null;
        this.solarPassSource = null;
        this.solarPassFilter = null;
        this.solarPassGain = null;
      },
    ];
    this.currentPlanet = null;
    this.rampPlanetGain(0.9, 1.1);
  }

  /**
   * Drive the transit whoosh from the spacecraft's current velocity fraction
   * (`speedFraction` in 0..1, where 1 is the shared speed cap). Loudness, tonal
   * brightness, and turbulence all scale with the sampled travel velocity.
   */
  public setPlanetFlightSpeed(speedFraction: number): void {
    if (!this.ctx || !this.flightGain || !this.flightWindFilter) return;
    const p = Math.max(0, Math.min(1, speedFraction));
    const now = this.ctx.currentTime;
    const gain = 0.0008 + 0.064 * Math.pow(p, 1.35);
    const freq = 180 + 2800 * Math.pow(p, 1.4);
    this.flightGain.gain.cancelScheduledValues(now);
    this.flightGain.gain.setTargetAtTime(gain, now, 0.08);
    this.flightWindFilter.frequency.cancelScheduledValues(now);
    this.flightWindFilter.frequency.setTargetAtTime(freq, now, 0.1);
    if (this.flightTurbulence && this.flightTurbulenceDepth) {
      this.flightTurbulence.frequency.setTargetAtTime(0.6 + 13.4 * p, now, 0.08);
      this.flightTurbulenceDepth.gain.setTargetAtTime(gain * (0.02 + 0.22 * p), now, 0.08);
    }
  }

  /** Fade in a magma-like roar only while the camera is inside the solar photosphere. */
  public setSolarPassIntensity(intensity: number): void {
    if (!this.ctx || !this.solarPassGain || !this.solarPassFilter) return;
    const p = Math.max(0, Math.min(1, intensity));
    const now = this.ctx.currentTime;
    this.solarPassGain.gain.setTargetAtTime(0.0001 + 0.075 * Math.pow(p, 1.25), now, 0.14);
    this.solarPassFilter.frequency.setTargetAtTime(180 + 520 * p, now, 0.12);
  }

  public update(params: AmbientAudioParams): void {
    this.params = params;
    this.applyParams();
  }

  public async setEnabled(enabled: boolean): Promise<boolean> {
    this.isEnabled = enabled;
    if (enabled) {
      this.initGraph();
      if (this.ctx && this.ctx.state === 'suspended') {
        await this.ctx.resume();
      }
      if (this.masterGain && this.ctx) {
        this.masterGain.gain.cancelScheduledValues(this.ctx.currentTime);
        this.masterGain.gain.setTargetAtTime(0.55, this.ctx.currentTime, 0.35);
      }
      this.applyParams();
    } else if (this.masterGain && this.ctx) {
      this.masterGain.gain.cancelScheduledValues(this.ctx.currentTime);
      this.masterGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.25);
    }
    return this.isEnabled;
  }

  public getEnabled(): boolean {
    return this.isEnabled;
  }

  public setSheltered(sheltered: boolean): void {
    if (this.isSheltered === sheltered) return;
    this.isSheltered = sheltered;
    this.applyParams();
  }

  public triggerThunder(distanceM: number): void {
    if (!this.isEnabled || !this.ctx || !this.noiseBuffer || !this.masterGain) return;
    const ctx = this.ctx;
    const delaySec = Math.max(0.12, Math.min(2.6, distanceM / 343));
    const startAt = ctx.currentTime + delaySec;
    const prox = 1 - Math.max(0, Math.min(1, distanceM / 320));

    // Sharp initial crack for closer strikes
    if (prox > 0.35) {
      const crackSrc = ctx.createBufferSource();
      crackSrc.buffer = this.noiseBuffer;
      const crackFilter = ctx.createBiquadFilter();
      crackFilter.type = 'bandpass';
      crackFilter.frequency.setValueAtTime(1250, startAt);
      crackFilter.Q.setValueAtTime(1.1, startAt);
      const crackGain = ctx.createGain();
      crackGain.gain.setValueAtTime(0.0001, startAt);
      crackGain.gain.exponentialRampToValueAtTime(0.45 * prox, startAt + 0.018);
      crackGain.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.38);
      crackSrc.connect(crackFilter).connect(crackGain).connect(this.masterGain);
      crackSrc.start(startAt, Math.random() * 3.0, 0.45);
    }

    // Deep rolling sub-thunder tail
    const rumbleSrc = ctx.createBufferSource();
    rumbleSrc.buffer = this.noiseBuffer;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(160 + prox * 120, startAt);
    lp.frequency.exponentialRampToValueAtTime(48, startAt + 3.2);
    const rg = ctx.createGain();
    rg.gain.setValueAtTime(0.0001, startAt);
    rg.gain.exponentialRampToValueAtTime(0.32 + prox * 0.4, startAt + 0.14);
    rg.gain.exponentialRampToValueAtTime(0.18 + prox * 0.14, startAt + 0.9);
    rg.gain.exponentialRampToValueAtTime(0.0001, startAt + 3.6);
    rumbleSrc.connect(lp).connect(rg).connect(this.masterGain);
    rumbleSrc.start(startAt, Math.random() * 2.0, 3.8);
  }

  public playFootstep(surface: 'grass' | 'snow' | 'wet'): void {
    if (!this.isEnabled || !this.ctx || !this.noiseBuffer || !this.masterGain) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    const gain = ctx.createGain();

    if (surface === 'snow') {
      filter.frequency.setValueAtTime(750 + Math.random() * 260, now);
      filter.Q.setValueAtTime(1.8, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.055, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
    } else if (surface === 'wet') {
      filter.frequency.setValueAtTime(1500 + Math.random() * 600, now);
      filter.Q.setValueAtTime(2.6, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.05, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);
    } else {
      filter.frequency.setValueAtTime(340 + Math.random() * 140, now);
      filter.Q.setValueAtTime(1.3, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.048, now + 0.014);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
    }

    src.connect(filter).connect(gain).connect(this.masterGain);
    src.start(now, Math.random() * 4.5, 0.14);
  }

  public setIssSoundscape(mode: 'cabin' | 'eva' | null): void {
    if (mode === null) {
      this.stopPlanetNodes();
      this.rampPlanetGain(0, 0.5);
      this.currentPlanet = null;
      return;
    }
    this.ensureAudioReady();
    this.isEnabled = true;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.cancelScheduledValues(this.ctx.currentTime);
      this.masterGain.gain.setTargetAtTime(0.55, this.ctx.currentTime, 0.3);
    }
    this.stopPlanetNodes();
    if (!this.ctx || !this.planetGain) return;
    const dest = this.planetGain;
    const stops: Array<() => void> = [];

    if (mode === 'cabin') {
      // Gentle realistic ISS ECLSS ventilation fan & avionics rack hum
      stops.push(this.startNoise(dest, { type: 'bandpass', freq: 175, q: 1.4, gain: 0.018, lfoFreq: 0.06, lfoDepth: 0.002 }));
      stops.push(this.startNoise(dest, { type: 'bandpass', freq: 410, q: 2.1, gain: 0.009, lfoFreq: 0.09, lfoDepth: 0.001 }));
      stops.push(this.startDrone(dest, { freq: 120, type: 'sine', gain: 0.0055, lfoFreq: 0.04, lfoDepth: 0.0008 }));
      stops.push(this.startDrone(dest, { freq: 240, type: 'triangle', gain: 0.0018 }));
    } else {
      // Vacuum exterior: ultra-quiet muffled suit helmet O2 flow & soft comm hum
      stops.push(this.startNoise(dest, { type: 'bandpass', freq: 340, q: 1.2, gain: 0.007, lfoFreq: 0.24, lfoDepth: 0.0025 }));
      stops.push(this.startNoise(dest, { type: 'highpass', freq: 2400, q: 0.8, gain: 0.0018, lfoFreq: 0.14, lfoDepth: 0.0006 }));
      stops.push(this.startDrone(dest, { freq: 64, type: 'sine', gain: 0.0025 }));
    }

    this.planetNodes = stops;
    this.currentPlanet = null;
    this.rampPlanetGain(0.85, 0.7);
  }

  public playAirlockCycle(mode: 'depressurize' | 'repressurize'): void {
    if (!this.isEnabled || !this.ctx || !this.noiseBuffer || !this.masterGain) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // 1. Hatch 1/2 mechanical latch clunk
    const clunk = (t: number, freq: number) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.42, t + 0.14);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.24, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
      osc.connect(g).connect(this.masterGain!);
      osc.start(t);
      osc.stop(t + 0.2);
    };

    clunk(now + 0.36, 165);
    clunk(now + 1.48, 195);

    // 2. Pneumatic pump-down / repressurization airflow sweep (0.45s .. 1.45s)
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.6;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now + 0.42);

    if (mode === 'depressurize') {
      filter.frequency.setValueAtTime(1600, now + 0.42);
      filter.frequency.exponentialRampToValueAtTime(180, now + 1.46);
      g.gain.exponentialRampToValueAtTime(0.22, now + 0.56);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 1.48);
    } else {
      filter.frequency.setValueAtTime(220, now + 0.42);
      filter.frequency.exponentialRampToValueAtTime(1500, now + 1.46);
      g.gain.exponentialRampToValueAtTime(0.2, now + 0.72);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 1.48);
    }

    src.connect(filter).connect(g).connect(this.masterGain);
    src.start(now + 0.4);
    src.stop(now + 1.54);
  }

  public playInstrumentSfx(
    kind: 'beacon' | 'shutter' | 'lock' | 'complete' | 'guess_right' | 'guess_wrong'
  ): void {
    if (!this.isEnabled || !this.ctx || !this.masterGain) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const tone = (freq: number, start: number, dur: number, peak: number, type: OscillatorType = 'sine') => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, start);
      g.gain.setValueAtTime(0.0001, start);
      g.gain.exponentialRampToValueAtTime(peak, start + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
      osc.connect(g).connect(this.masterGain!);
      osc.start(start);
      osc.stop(start + dur + 0.02);
    };

    if (kind === 'beacon') {
      tone(523.25, now, 0.18, 0.14, 'triangle');
      tone(783.99, now + 0.11, 0.28, 0.16, 'sine');
    } else if (kind === 'lock') {
      tone(987.77, now, 0.09, 0.09, 'sine');
    } else if (kind === 'shutter') {
      if (this.noiseBuffer) {
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 1800;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, now);
        g.gain.exponentialRampToValueAtTime(0.24, now + 0.004);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
        src.connect(hp).connect(g).connect(this.masterGain);
        src.start(now, Math.random() * 4.0, 0.07);
      }
      tone(1320, now + 0.02, 0.08, 0.05, 'triangle');
    } else if (kind === 'complete' || kind === 'guess_right') {
      tone(523.25, now, 0.35, 0.13, 'triangle');
      tone(659.25, now + 0.12, 0.35, 0.13, 'triangle');
      tone(783.99, now + 0.24, 0.55, 0.16, 'sine');
      tone(1046.5, now + 0.36, 0.72, 0.12, 'sine');
    } else if (kind === 'guess_wrong') {
      tone(220, now, 0.22, 0.12, 'sawtooth');
      tone(185, now + 0.14, 0.3, 0.1, 'sawtooth');
    }
  }
}

export const ambientAudio = new AmbientAudioEngine();
