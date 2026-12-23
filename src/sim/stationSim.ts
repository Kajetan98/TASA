import { FW } from './firmwareConfig';
import { Rng } from './rng';
import type { Inputs, StationHal } from './stationCore';
import { StationCore } from './stationCore';

/**
 * Symulator stacji: model mechaniki (przeniesiony z `test/sim_hal.h`) i terminal szeregowy
 * (przeniesiony z `src/main.cpp`) wokół maszyny stanów StationCore. Wysyła te same wiersze
 * co sterownik: `t_ms,STAN,x,F` w trybie LOG, odpowiedź STATUS i wiersze `FAULT <KOD>`.
 */

const X0 = 190.0; // położenie oparcia prętów o popychacze [mm]
const STROKE = 43.3;
const XC = X0 + STROKE; // położenie zatrzaśnięcia zaczepów [mm]
const K_CONTACT = 500 / 6; // sztywność kontaktu na jedną sprężynę [N/mm]
const LOG_PERIOD_MS = 20;
const IO_PERIOD_MS = 500;

interface Spring {
  present: boolean;
  hookOk: boolean;
  releaseOk: boolean;
  latched: boolean;
  scale: number;
}

export interface StationSimConfig {
  /** Numery (1–6) sprężyn usuniętych. */
  missing: number[];
  /** Numery zaczepów, które się nie zatrzaskują. */
  hookFault: number[];
  /** Numery zaczepów, które nie zwalniają sprężyny po impulsie Y3. */
  releaseFault: number[];
  /** Mnożnik siły sprężyn. */
  scale: number;
  s2Ok: boolean;
  /** Kotwica w gnieździe już przy włączeniu sterownika. */
  anchorAtBoot: boolean;
  startHeldAtBoot: boolean;
  /** Czujnik siły skalibrowany (stałe wpisane w config.h). */
  calibrated: boolean;
  /** Położenie płyty przy włączeniu [mm]. */
  xBoot: number;
  /** Odchylenie standardowe szumu czujnika siły [N]. */
  noiseN: number;
  seed: number;
  /** Proponowane rozszerzenie firmware: wiersze IO ze stanem wejść i wyjść (docs/protokol.md, B.5). */
  ioLines: boolean;
}

export const defaultStationSimConfig = (): StationSimConfig => ({
  missing: [],
  hookFault: [],
  releaseFault: [],
  scale: 1,
  s2Ok: true,
  anchorAtBoot: false,
  startHeldAtBoot: false,
  calibrated: true,
  xBoot: 20,
  noiseN: 1,
  seed: 7,
  ioLines: true,
});

/** Naruszenia bezpieczeństwa: stany, do których sterownik nie może doprowadzić. */
export interface SafetyCounters {
  y3: number;
  arrows: number;
  pin: number;
  unclamp: number;
  move: number;
}

export class StationSim implements StationHal {
  readonly cfg: StationSimConfig;
  core: StationCore;
  readonly springs: Spring[];
  // środowisko
  s3: boolean;
  s6 = true;
  startBtn: boolean;
  stopBtn = false;
  sensorOk = true;
  s2Ok: boolean;
  forceOffset = 0;
  calibrated: boolean;
  // mechanika
  x: number;
  v = 0;
  y3Pulses = 0;
  readonly unsafe: SafetyCounters = { y3: 0, arrows: 0, pin: 0, unclamp: 0, move: 0 };

  private ms = 0;
  private bootMs = 0;
  private offUntil: number | null = null;
  private pc: number;
  private vcmd = 0;
  private enabled = false;
  private out = { y1: false, y2i: false, y2r: false, y3: false };
  private prev = { y1: false, y2i: false, y2r: false, y3: false };
  private s4 = false;
  private s5 = false;
  private tY1 = -1e12;
  private tY2 = -1e12;
  private tNextSample = 0;
  private rng: Rng;
  private zeroed = false;
  private logOn = false;
  private tLog = 0;
  private tIo = 0;
  private lastIo = '';
  private lines: string[] = [];
  private lastState = 'INIT';
  private stateSince = 0;
  readonly faultsSeen: string[] = [];

  constructor(cfg: Partial<StationSimConfig> = {}) {
    this.cfg = { ...defaultStationSimConfig(), ...cfg };
    const c = this.cfg;
    this.rng = new Rng(c.seed);
    this.x = this.pc = c.xBoot;
    this.s3 = c.anchorAtBoot;
    this.startBtn = c.startHeldAtBoot;
    this.s2Ok = c.s2Ok;
    this.calibrated = c.calibrated;
    this.springs = Array.from({ length: 6 }, (_, i) => ({
      present: !c.missing.includes(i + 1),
      hookOk: !c.hookFault.includes(i + 1),
      releaseOk: !c.releaseFault.includes(i + 1),
      latched: false,
      scale: c.scale,
    }));
    this.core = this.boot();
  }

  get elapsedMs(): number {
    return this.ms;
  }

  /** Czas w bieżącym stanie sterownika [ms]. */
  get stateMs(): number {
    return this.ms - this.stateSince;
  }

  get latchedHooks(): number {
    return this.springs.filter((s) => s.present && s.latched).length;
  }

  get safe(): boolean {
    return Object.values(this.unsafe).every((n) => n === 0);
  }

  private boot(): StationCore {
    this.bootMs = this.ms;
    this.logOn = false;
    this.lastIo = '';
    this.tLog = this.tIo = 0;
    if (!this.calibrated) this.log('BRAK KALIBRACJI SILY: ZERO, CAL <N>, potem RESET');
    const core = new StationCore(this);
    core.begin();
    this.stateSince = this.ms;
    this.lastState = core.state;
    return core;
  }

  /** Zanik zasilania na zadany czas; szczęki (siłownik bistabilny) i płyta zostają w miejscu. */
  powerLoss(ms: number) {
    this.motorStop();
    this.enabled = false;
    this.out = { ...this.out, y2i: false, y2r: false, y3: false };
    this.offUntil = this.ms + ms;
  }

  // ───────────── mechanika (sim_hal.h) ─────────────
  private springForce(): number {
    let F = 0;
    for (const s of this.springs) {
      if (!s.present) continue;
      if (s.latched) {
        if (this.x > XC) F += K_CONTACT * (this.x - XC);
      } else if (this.x > X0) {
        F += s.scale * (46.19 + 4.267 * Math.min(this.x - X0, STROKE));
        if (this.x > XC) F += K_CONTACT * (this.x - XC);
      }
    }
    return F;
  }

  private physics() {
    this.ms += 1;
    const dt = 0.001;
    const vt = this.enabled ? this.vcmd : 0;
    const dv = FW.kAccel * dt;
    this.v = Math.abs(vt - this.v) <= dv ? vt : this.v + (vt > this.v ? dv : -dv);
    this.x += this.v * dt;
    this.pc += this.v * dt;
    this.x = Math.min(XC + 2, Math.max(0, this.x)); // opory mechaniczne: silnik gubi kroki, licznik biegnie dalej
    for (const s of this.springs) if (s.present && !s.latched && s.hookOk && this.v > 0 && this.x >= XC - 0.02) s.latched = true;

    const o = this.out;
    const p = this.prev;
    const t = this.ms;
    if (o.y1 !== p.y1) {
      this.tY1 = t;
      if (!o.y1 && (this.x > 1 || this.springForce() > 20)) this.unsafe.unclamp++;
    }
    this.s4 = o.y1 ? this.s4 || t - this.tY1 >= 2000 : this.s4 && t - this.tY1 < 1000;
    if (o.y2i !== p.y2i || o.y2r !== p.y2r) this.tY2 = t;
    const s5was = this.s5;
    if (o.y2i && t - this.tY2 >= 1500) this.s5 = true;
    if (o.y2r && t - this.tY2 >= 1500) this.s5 = false;
    const latched = this.latchedHooks > 0;
    const unsupported = this.x < XC - 0.5;
    if (s5was && !this.s5 && latched && unsupported) this.unsafe.pin++;
    if (!this.s5 && latched && this.v < 0 && unsupported) this.unsafe.move++;
    if (o.y3 && !p.y3) {
      this.y3Pulses++;
      if (latched && (unsupported || !this.s6 || this.s5)) this.unsafe.y3++;
      if (!this.s5 && this.s6) {
        if (latched && unsupported) this.unsafe.arrows++;
        for (const s of this.springs) if (s.releaseOk) s.latched = false;
      }
    }
    this.prev = { ...o };
  }

  // ───────────── StationHal ─────────────
  millis() {
    return this.ms - this.bootMs;
  }
  inputs(): Inputs {
    return {
      s1: this.x <= 0.2,
      s2: this.s2Ok && this.x >= XC + 0.05,
      s3: this.s3,
      s4: this.s4,
      s5: this.s5,
      s6: this.s6,
      start: this.startBtn,
      stop: this.stopBtn,
    };
  }
  forceSample(): number | null {
    if (!this.calibrated || !this.sensorOk || this.ms < this.tNextSample) return null;
    this.tNextSample = this.ms + 1000 / 320;
    return this.springForce() + this.forceOffset + (this.cfg.noiseN > 0 ? this.rng.gauss(this.cfg.noiseN) : 0);
  }
  motorEnable(on: boolean) {
    this.enabled = on;
  }
  motorRun(mmPerS: number) {
    this.vcmd = mmPerS;
  }
  motorStop() {
    this.vcmd = 0;
    this.v = 0;
  }
  positionMm() {
    return this.pc;
  }
  setPositionMm(mm: number) {
    this.pc = mm;
  }
  y1(clamp: boolean) {
    this.out.y1 = clamp;
  }
  y2Insert(on: boolean) {
    this.out.y2i = on;
  }
  y2Retract(on: boolean) {
    this.out.y2r = on;
  }
  y3(on: boolean) {
    this.out.y3 = on;
  }
  log(msg: string) {
    const m = /^FAULT (\w+)/.exec(msg);
    if (m) this.faultsSeen.push(m[1]);
    this.lines.push(msg);
  }

  // ───────────── terminal (main.cpp) ─────────────
  command(raw: string) {
    if (this.offUntil !== null) return; // sterownik bez zasilania
    const c = this.core;
    const cmd = raw.trim();
    if (cmd === 'START') c.cmdStart();
    else if (cmd === 'DISCHARGE') c.cmdDischarge();
    else if (cmd === 'RESET') c.cmdReset();
    else if (cmd === 'LOG') this.logOn = !this.logOn;
    else if (cmd === 'ZERO' || cmd.startsWith('CAL ')) {
      if (c.state !== 'IDLE' && c.state !== 'FAULT') this.log('ODRZUCONO: plyta w ruchu');
      else if (cmd === 'ZERO') {
        if (!this.sensorOk) this.log('BLAD: brak probek czujnika');
        else {
          this.zeroed = true;
          this.log(`kForceZeroCounts=${(84210 + this.rng.gauss(4)).toFixed(1)}`);
        }
      } else {
        const n = parseFloat(cmd.slice(4));
        if (!(n > 0) || !this.sensorOk || !(this.zeroed || this.calibrated)) this.log('BLAD: kalibracja odrzucona');
        else {
          this.calibrated = true;
          this.log(`kForceNPerCount=${(0.00023842 + this.rng.gauss(2e-8)).toFixed(8)}`);
        }
      }
    } else if (cmd === 'STATUS') {
      this.log(`${c.state} ${c.fault} armed=${c.armed ? 1 : 0} latched=${c.latched ? 1 : 0} x=${c.positionMm.toFixed(2)} F=${c.forceN.toFixed(1)}`);
      if (this.cfg.ioLines) this.log(this.ioLine());
    }
  }

  private ioLine(): string {
    const i = this.inputs();
    const b = (v: boolean) => (v ? '1' : '0');
    const o = this.out;
    const S = [i.s1, i.s2, i.s3, i.s4, i.s5, i.s6, i.stop, i.start].map(b).join('');
    // Y1B jest wzbudzone zawsze, gdy nie działa zacisk (Stm32Hal::y1)
    const Y = [o.y1, !o.y1, o.y2i, o.y2r, o.y3].map(b).join('');
    return `IO S=${S} Y=${Y} M=${b(this.v !== 0)}`;
  }

  step() {
    this.physics();
    if (this.offUntil !== null) {
      if (this.ms < this.offUntil) return;
      this.offUntil = null;
      this.core = this.boot();
    }
    this.core.update();
    if (this.core.state !== this.lastState) {
      this.lastState = this.core.state;
      this.stateSince = this.ms;
    }
    if (!this.logOn) return;
    const now = this.millis();
    if (this.cfg.ioLines) {
      const io = this.ioLine();
      if (io !== this.lastIo || now - this.tIo >= IO_PERIOD_MS) {
        this.lastIo = io;
        this.tIo = now;
        this.lines.push(io);
      }
    }
    if (now - this.tLog >= LOG_PERIOD_MS) {
      this.tLog = now;
      this.lines.push(`${now},${this.core.state},${this.core.positionMm.toFixed(2)},${this.core.forceN.toFixed(1)}`);
    }
  }

  advance(ms: number, onStep?: () => void): string[] {
    const n = Math.max(0, Math.round(ms));
    for (let i = 0; i < n; i++) {
      this.step();
      onStep?.();
    }
    return this.drain();
  }

  drain(): string[] {
    const out = this.lines;
    this.lines = [];
    return out;
  }
}
