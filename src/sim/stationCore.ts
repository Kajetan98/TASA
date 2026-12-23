import type { StationStateName } from '../config/tasa';
import { FW } from './firmwareConfig';

/**
 * Maszyna stanów stacji uzbrajania: przeniesienie `src/core/station.cpp` z programu sterownika
 * (Nucleo-L476RG) na TypeScript, krok po kroku i z tymi samymi nazwami stanów i alarmów.
 * Zgodność przejść z oryginałem sprawdza tests/firmwareParity.test.ts.
 */

export type FaultName =
  | 'NONE' | 'STOP' | 'DOOR' | 'TIMEOUT' | 'OVERLOAD' | 'SENSOR' | 'BAD_CONTACT' | 'BAD_STROKE'
  | 'SPRING_SLOPE' | 'SPRING_FORCE' | 'ARM_FAILED' | 'NO_SUPPORT' | 'RELEASE_FAILED';

export interface Inputs {
  s1: boolean;
  s2: boolean;
  s3: boolean;
  s4: boolean;
  s5: boolean;
  s6: boolean;
  start: boolean;
  stop: boolean;
}

/** Odpowiednik `IHal`. */
export interface StationHal {
  millis(): number;
  inputs(): Inputs;
  /** Nowa próbka siły [N] albo null. */
  forceSample(): number | null;
  motorEnable(on: boolean): void;
  motorRun(mmPerS: number): void;
  motorStop(): void;
  positionMm(): number;
  setPositionMm(mm: number): void;
  y1(clamp: boolean): void;
  y2Insert(on: boolean): void;
  y2Retract(on: boolean): void;
  y3(on: boolean): void;
  log(msg: string): void;
}

class SlopeFit {
  private n = 0;
  private sx = 0;
  private sy = 0;
  private sxx = 0;
  private sxy = 0;

  reset() {
    this.n = this.sx = this.sy = this.sxx = this.sxy = 0;
  }

  add(x: number, y: number) {
    this.n++;
    this.sx += x;
    this.sy += y;
    this.sxx += x * x;
    this.sxy += x * y;
  }

  /** Nachylenie [N/mm]; null, gdy za mało próbek. */
  slope(): number | null {
    if (this.n < 20) return null;
    const d = this.n * this.sxx - this.sx * this.sx;
    if (Math.abs(d) < 1e-9) return null;
    return (this.n * this.sxy - this.sx * this.sy) / d;
  }
}

const slopeInTolerance = (k: number, n: number) => {
  const nom = (FW.kSlopeNom / FW.kNomSprings) * n;
  return Math.abs(k - nom) <= FW.kSlopeTol * nom;
};
const endForceInTolerance = (f: number, n: number) => {
  const nom = (FW.kFEndNom / FW.kNomSprings) * n;
  return Math.abs(f - nom) <= FW.kFEndTol * nom;
};

const NO_INPUTS: Inputs = { s1: false, s2: false, s3: false, s4: false, s5: false, s6: false, start: false, stop: false };

export class StationCore {
  state: StationStateName = 'INIT';
  fault: FaultName = 'NONE';
  armed = false;
  /** Co najmniej jeden zaczep może trzymać napiętą sprężynę. */
  latched = false;
  attempts = 0;
  slope = 0;
  residual = 0;
  peakForce = 0;
  contactMm = 0;
  forceN = 0;
  positionMm = 0;

  private pending: FaultName = 'NONE';
  private slopeChecked = false;
  private expected: number = FW.kNomSprings;
  private y3Tries = 0;
  private now = 0;
  private tEnter = 0;
  private tSample = 0;
  private tY3 = 0;
  private inp: Inputs = NO_INPUTS;
  private vCmd = 999;
  private fFull: number = FW.kFEndNom;
  private ring: number[] = [];
  private haveF = false;
  private y3Sent = false;
  private settling = false;
  private newSample = false;
  private startPrev = true;
  private startEdge = false;
  private backTarget = 0;
  private fit = new SlopeFit();

  constructor(private readonly h: StationHal) {}

  begin() {
    this.h.motorEnable(true);
    this.now = this.h.millis();
    this.tSample = this.now;
    this.enter('INIT');
  }

  cmdStart() {
    const i = this.inp;
    if (this.state !== 'IDLE' || !i.s3 || !i.s6 || i.stop) return;
    if (this.latched) {
      this.h.log('START odrzucony: kotwica ma napiete sprezyny, uzyj DISCHARGE');
      return;
    }
    this.attempts = 0;
    this.expected = FW.kNomSprings;
    this.pending = 'NONE';
    this.enter('CLAMP');
  }

  cmdDischarge() {
    const i = this.inp;
    if (this.state !== 'IDLE' || !i.s3 || !i.s6 || i.stop) return;
    this.pending = 'NONE';
    this.enter('D_CLAMP');
  }

  cmdReset() {
    if (this.state !== 'FAULT' || !this.inp.s6 || this.inp.stop) return;
    this.fault = 'NONE';
    this.pending = 'NONE';
    this.enter('INIT');
  }

  update() {
    this.now = this.h.millis();
    this.inp = this.h.inputs();
    this.startEdge = this.inp.start && !this.startPrev;
    this.startPrev = this.inp.start;
    this.newSample = false;
    for (let f = this.h.forceSample(); f !== null; f = this.h.forceSample()) {
      this.pushForce(f);
      this.newSample = true;
    }
    this.positionMm = this.h.positionMm();

    if (this.state !== 'FAULT') {
      if (this.inp.stop) return this.toFault('STOP');
      if (!this.inp.s6 && this.state !== 'IDLE') return this.toFault('DOOR');
      if (this.haveF && Math.abs(this.forceN) > FW.kFMax) return this.toFault('OVERLOAD');
      if (this.needsForce() && this.now - this.tSample > FW.kSensorLossMs) return this.toFault('SENSOR');
      if (this.now - this.tEnter > this.timeout()) {
        if (this.state === 'COCK') this.abortCock('TIMEOUT');
        else this.toFault('TIMEOUT');
        return;
      }
    }
    this.step();
  }

  private avgForce(): number {
    if (this.ring.length === 0) return 0;
    let s = 0;
    for (const f of this.ring) s += f;
    return s / this.ring.length;
  }

  private pushForce(f: number) {
    this.forceN = f;
    this.haveF = true;
    this.tSample = this.now;
    this.ring.push(f);
    if (this.ring.length > FW.kForceAvgN) this.ring.shift();
  }

  private setSpeed(v: number) {
    if (v !== this.vCmd) {
      this.vCmd = v;
      this.h.motorRun(v);
    }
  }

  private setRetractSpeed() {
    this.setSpeed(this.forceN >= FW.kFk || this.positionMm > FW.kContactNom - 5 ? -FW.kVSlow : -FW.kVFast);
  }

  /** Warunki impulsu Y3: osłona, brak STOP, kotwica zaciśnięta, zawleczka wysunięta, S2, aktualna siła podparcia. */
  private y3Allowed(): boolean {
    const i = this.inp;
    const fresh = this.haveF && this.now - this.tSample <= FW.kSensorLossMs;
    const f = this.avgForce();
    return i.s6 && !i.stop && i.s3 && i.s4 && !i.s5 && i.s2 && this.state === 'D_RELEASE' && fresh && f >= FW.kFSupport && f <= FW.kFMax;
  }

  private needsForce(): boolean {
    switch (this.state) {
      case 'IDLE': case 'CLAMP': case 'PIN': case 'D_CLAMP': case 'D_PIN_OUT': case 'RELEASE': case 'FAULT':
        return false;
      default:
        return true;
    }
  }

  private timeout(): number {
    switch (this.state) {
      case 'CLAMP': case 'PIN': case 'D_CLAMP': case 'D_PIN_OUT': case 'RELEASE': return FW.kTOutActuator;
      case 'APPROACH': case 'D_APPROACH': return FW.kTOutApproach;
      case 'COCK': return FW.kTOutCock;
      case 'BACKOFF': case 'D_RELEASE': return 10000;
      case 'INIT': case 'RETURN': case 'RETRY': case 'D_RETRACT': case 'ABORT_RETRACT': return FW.kTOutMove;
      default: return Infinity;
    }
  }

  private enter(s: StationStateName) {
    this.state = s;
    this.tEnter = this.now;
    this.settling = false;
    this.vCmd = 999;
    switch (s) {
      case 'IDLE': this.h.motorStop(); break;
      case 'CLAMP': case 'D_CLAMP': this.h.y1(true); break;
      case 'PIN': this.h.y2Insert(true); break;
      case 'D_PIN_OUT': this.h.motorStop(); this.h.y2Retract(true); break;
      case 'APPROACH': this.fit.reset(); this.slopeChecked = false; this.slope = 0; this.setSpeed(FW.kVFast); break;
      case 'COCK': this.peakForce = 0; this.setSpeed(FW.kVSlow); break;
      case 'BACKOFF': this.backTarget = this.positionMm - FW.kBackoff; this.setSpeed(-FW.kVSlow); break;
      case 'RETRY': this.attempts++; break;
      case 'D_RELEASE': this.y3Sent = false; this.y3Tries = 0; this.h.motorStop(); break;
      case 'RELEASE': this.h.motorStop(); this.h.y1(false); break;
      default: break;
    }
  }

  /** Alarm zatrzymuje płytę i pozostawia szczęki zaciśnięte. */
  private toFault(f: FaultName) {
    this.h.motorStop();
    this.h.y2Insert(false);
    this.h.y2Retract(false);
    this.h.y3(false);
    this.fault = f;
    this.state = 'FAULT';
    this.tEnter = this.now;
    this.h.log(`FAULT ${f}${this.latched ? ' (zaczepy moga byc zatrzasniete)' : ''}`);
  }

  /**
   * Przerwanie naciągu: przed możliwym zatrzaśnięciem zaczepów powrót do S1 (krok 9), po zatrzaśnięciu
   * i przy aktywnej S2 rozładowanie kontrolowane (krok 8), bez S2 zatrzymanie w alarmie.
   */
  private abortCock(why: FaultName) {
    this.h.motorStop();
    if (!this.latched) {
      this.pending = why;
      this.enter('ABORT_RETRACT');
    } else if (this.inp.s2) {
      this.pending = why;
      this.enter('D_APPROACH');
    } else this.toFault(why);
  }

  private home(next: StationStateName) {
    this.h.motorStop();
    this.h.setPositionMm(0);
    this.enter(next);
  }

  private step() {
    const { h, inp } = this;
    const pos = this.positionMm;
    switch (this.state) {
      case 'INIT':
        h.y1(true);
        if (inp.s3 && !inp.s5) {
          h.y2Insert(true);
          if (this.now - this.tEnter > FW.kTOutActuator) this.toFault('TIMEOUT');
          break;
        }
        h.y2Insert(false);
        this.setSpeed(this.haveF && this.forceN < FW.kFk ? -FW.kVFast : -FW.kVSlow);
        if (inp.s1) this.home('RELEASE');
        break;

      case 'IDLE':
        if (!inp.s3) {
          this.armed = this.latched = false;
          this.fFull = FW.kFEndNom;
        }
        if (this.startEdge) this.cmdStart();
        break;

      case 'CLAMP': if (inp.s4) this.enter('PIN'); break;
      case 'PIN': if (inp.s5) { h.y2Insert(false); this.enter('APPROACH'); } break;

      case 'APPROACH':
        if (this.forceN >= FW.kFk) {
          this.contactMm = pos;
          if (Math.abs(pos - FW.kContactNom) > FW.kContactTol) { this.toFault('BAD_CONTACT'); break; }
          this.enter('COCK');
        } else if (inp.s2 || pos > FW.kContactNom + FW.kContactTol) this.toFault('BAD_CONTACT');
        break;

      case 'COCK': {
        const d = pos - this.contactMm;
        if (inp.s2 || d >= FW.kCockStroke - FW.kLatchMargin) this.latched = true;
        if (this.newSample && d >= FW.kFitSkipMm && d <= FW.kCockStroke - FW.kFitEndMargin) this.fit.add(d, this.forceN);
        if (d > 10) this.peakForce = Math.max(this.peakForce, this.avgForce());
        if (!this.slopeChecked && d >= FW.kFitCheckMm) {
          const k = this.fit.slope();
          if (k !== null) {
            this.slope = k;
            this.slopeChecked = true;
            if (!slopeInTolerance(k, this.expected)) { this.abortCock('SPRING_SLOPE'); break; }
          }
        }
        if (inp.s2) {
          h.motorStop();
          if (this.expected === FW.kNomSprings) this.fFull = this.peakForce;
          if (Math.abs(d - FW.kCockStroke) > FW.kStrokeTol) { this.abortCock('BAD_STROKE'); break; }
          const k = this.fit.slope();
          if (k !== null) this.slope = k;
          if (k === null || !slopeInTolerance(k, this.expected)) { this.abortCock('SPRING_SLOPE'); break; }
          if (!endForceInTolerance(this.peakForce, this.expected)) { this.abortCock('SPRING_FORCE'); break; }
          this.enter('BACKOFF');
        } else if (d > FW.kCockStroke + FW.kStrokeTol) this.abortCock('BAD_STROKE');
        break;
      }

      case 'BACKOFF':
        if (!this.settling && pos <= this.backTarget) {
          h.motorStop();
          this.settling = true;
          this.tEnter = this.now;
        }
        if (this.settling && this.now - this.tEnter >= FW.kSettleMs) {
          this.residual = this.avgForce();
          if (this.residual < FW.kFk) {
            this.armed = true;
            this.enter('RETURN');
          } else {
            this.expected = Math.min(this.expected, Math.max(1, Math.round(this.residual / FW.kResidualPerSpring)));
            this.enter('RETRY');
          }
        }
        break;

      case 'RETURN':
        this.setSpeed(this.forceN >= FW.kFk ? -FW.kVSlow : -FW.kVFast);
        if (inp.s1) {
          this.pending = 'NONE';
          this.home('RELEASE');
        }
        break;

      case 'RETRY':
        this.setRetractSpeed();
        if (inp.s1) {
          if (this.attempts < FW.kMaxAttempts) this.home('APPROACH');
          else {
            this.pending = 'ARM_FAILED';
            this.home('D_CLAMP');
          }
        }
        break;

      case 'D_CLAMP': if (inp.s4) this.enter('D_APPROACH'); break;
      case 'D_APPROACH':
        if (inp.s2) {
          if (!this.settling) {
            h.motorStop();
            this.settling = true;
            this.tY3 = this.now;
          }
          if (this.now - this.tY3 >= FW.kSupportMs) {
            if (this.avgForce() >= FW.kFSupport) this.enter('D_PIN_OUT');
            else this.toFault('NO_SUPPORT');
          }
        } else if (this.settling || pos > FW.kXMax) this.toFault('BAD_STROKE');
        else this.setSpeed(pos < FW.kContactNom - 15 ? FW.kVFast : FW.kVSlow);
        break;
      case 'D_PIN_OUT': if (!inp.s5) { h.y2Retract(false); this.enter('D_RELEASE'); } break;
      case 'D_RELEASE': {
        if (!this.y3Sent) {
          if (this.y3Allowed()) {
            h.y3(true);
            this.y3Sent = true;
            this.y3Tries++;
            this.tY3 = this.now;
            this.armed = false; // część zaczepów może być już zwolniona; latched zostaje do potwierdzenia siłą
          } else if (this.now - this.tEnter > 1000) this.toFault('NO_SUPPORT');
          break;
        }
        const dt = this.now - this.tY3;
        if (dt >= FW.kY3PulseMs) h.y3(false);
        if (dt >= FW.kY3PulseMs + FW.kY3WaitMs) {
          // Zwolnione sprężyny naciskają na pręty pełną siłą; jeden trzymający zaczep obniża ją do 5/6.
          if (this.avgForce() >= (1 - FW.kFEndTol) * this.fFull) {
            this.armed = this.latched = false;
            this.enter('D_RETRACT');
          } else if (this.y3Tries < FW.kY3MaxTries) {
            this.y3Sent = false;
            this.tEnter = this.now;
          } else this.toFault('RELEASE_FAILED');
        }
        break;
      }
      case 'D_RETRACT':
      case 'ABORT_RETRACT':
        this.setRetractSpeed();
        if (inp.s1) this.home('RELEASE');
        break;

      case 'RELEASE':
        if (!inp.s4) {
          if (this.pending !== 'NONE') {
            const p = this.pending;
            this.pending = 'NONE';
            this.toFault(p);
          } else this.enter('IDLE');
        }
        break;

      case 'FAULT':
        break;
    }
  }
}
