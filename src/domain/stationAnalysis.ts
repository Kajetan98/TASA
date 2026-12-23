import {
  COCK_STROKE_MM,
  FIT_END_MARGIN_MM,
  FIT_SKIP_START_MM,
  PEAK_AVG_ROWS,
  PUSHER_COUNT,
  RESIDUAL_FORCE_LIMIT_N,
  RESIDUAL_ONE_LATCH_N,
  SLOPE_NOMINAL_N_PER_MM,
  SLOPE_TOLERANCE,
} from '../config/tasa';
import type { LineFit } from './stats';
import { fitLine } from './stats';

/** Analiza cyklu uzbrajania z wierszy LOG (t w sekundach, x w mm, F w N). */

export interface StationRow {
  t: number;
  /** Nazwa stanu sterownika; brak w rekordach zapisanych przed wersją z nazwami stanów. */
  state?: string;
  /** Krok GRAFCET 0–9; null dla bazowania, zwolnienia szczęk i alarmu. */
  stage: number | null;
  x: number;
  F: number | null;
}

export interface CockAttempt {
  index: number;
  t0: number;
  x0: number;
  /** Punkty etapu 4 (x, F). */
  xs: number[];
  Fs: number[];
  fit: LineFit | null;
  expectedSlope: number;
  expectedSource: 'nominalna' | 'szacunek z siły resztkowej';
  slopeDevPct: number | null;
  slopeOk: boolean | null;
  peakF: number | null;
  stroke: number | null;
  residualF: number | null;
  residualOk: boolean | null;
  /** Punkt zakotwiczenia linii oczekiwanej (pierwszy punkt dopasowania). */
  anchorX: number | null;
  anchorF: number | null;
  finished: boolean;
}

function newAttempt(index: number, row: StationRow, prev: CockAttempt | null): CockAttempt {
  let expectedSlope = SLOPE_NOMINAL_N_PER_MM;
  let expectedSource: CockAttempt['expectedSource'] = 'nominalna';
  if (prev && prev.residualF !== null && prev.residualF >= RESIDUAL_FORCE_LIMIT_N) {
    const n = Math.min(PUSHER_COUNT, Math.max(1, Math.round(prev.residualF / RESIDUAL_ONE_LATCH_N)));
    expectedSlope = (SLOPE_NOMINAL_N_PER_MM * n) / PUSHER_COUNT;
    expectedSource = 'szacunek z siły resztkowej';
  }
  return {
    index, t0: row.t, x0: row.x, xs: [], Fs: [], fit: null, expectedSlope, expectedSource,
    slopeDevPct: null, slopeOk: null, peakF: null, stroke: null, residualF: null, residualOk: null,
    anchorX: null, anchorF: null, finished: false,
  };
}

/** Dopasowanie prostej do punktów naciągu z pominięciem początku i końca skoku. */
export function analyzeAttempt(a: CockAttempt): void {
  if (a.xs.length === 0) return;
  const xLast = a.xs[a.xs.length - 1];
  const fx: number[] = [];
  const fy: number[] = [];
  let peak = -Infinity;
  let sum = 0;
  for (let i = 0; i < a.xs.length; i++) {
    const d = a.xs[i] - a.x0;
    const F = a.Fs[i];
    sum += F - (i >= PEAK_AVG_ROWS ? a.Fs[i - PEAK_AVG_ROWS] : 0);
    if (d > 10 && i >= PEAK_AVG_ROWS) peak = Math.max(peak, sum / PEAK_AVG_ROWS);
    if (d >= FIT_SKIP_START_MM && d <= COCK_STROKE_MM - FIT_END_MARGIN_MM) {
      fx.push(a.xs[i]);
      fy.push(F);
    }
  }
  a.fit = fitLine(fx, fy);
  a.peakF = Number.isFinite(peak) ? peak : null;
  a.stroke = xLast - a.x0;
  if (fx.length) {
    a.anchorX = fx[0];
    a.anchorF = a.fit ? a.fit.slope * fx[0] + a.fit.intercept : fy[0];
  }
  if (a.fit) {
    a.slopeDevPct = (a.fit.slope / a.expectedSlope - 1) * 100;
    a.slopeOk = Math.abs(a.slopeDevPct) <= SLOPE_TOLERANCE * 100;
  }
}

/** Śledzi wiersze cyklu i wyznacza próby naciągu (etap 4) oraz siłę resztkową (etap 5). */
export class CockAnalyzer {
  attempts: CockAttempt[] = [];
  private stage5: StationRow[] = [];
  private prevStage: number | null = null;

  get current(): CockAttempt | null {
    return this.attempts.length ? this.attempts[this.attempts.length - 1] : null;
  }

  add(row: StationRow): void {
    const prev = this.prevStage;
    this.prevStage = row.stage;
    if (row.stage === 4 && prev !== 4) {
      this.attempts.push(newAttempt(this.attempts.length + 1, row, this.current));
    }
    const a = this.current;
    if (row.stage === 4 && a && row.F !== null) {
      a.xs.push(row.x);
      a.Fs.push(row.F);
      // dopasowanie bieżące co 10 punktów (podgląd na żywo)
      if (a.xs.length % 10 === 0) analyzeAttempt(a);
    }
    if (prev === 4 && row.stage !== 4 && a) {
      analyzeAttempt(a);
      a.finished = true;
    }
    if (row.stage === 5) this.stage5.push(row);
    if (prev === 5 && row.stage !== 5 && a) {
      a.residualF = residualFrom(this.stage5);
      a.residualOk = a.residualF === null ? null : a.residualF < RESIDUAL_FORCE_LIMIT_N;
      this.stage5 = [];
    }
  }
}

/** Siła resztkowa: średnia z wierszy etapu 5 po zatrzymaniu płyty (końcowe położenie). */
export function residualFrom(rows: StationRow[]): number | null {
  if (rows.length === 0) return null;
  const xEnd = rows[rows.length - 1].x;
  const still = rows.filter((r) => Math.abs(r.x - xEnd) < 0.02 && r.F !== null);
  const use = still.length >= 3 ? still.slice(Math.floor(still.length / 3)) : still;
  if (use.length === 0) return null;
  return use.reduce((s, r) => s + (r.F as number), 0) / use.length;
}

// ───────────── rekord cyklu ─────────────

export type StationTrialKind = 'uzbrojenie' | 'rozładowanie';

export interface StationAlarmEntry {
  code: string;
  text: string;
  /** Czas sterownika [s] z ostatniego wiersza LOG przed alarmem. */
  t: number | null;
  /** Czas przeglądarki (ISO). */
  at: string;
}

export interface StationCycle {
  kind: StationTrialKind;
  startT: number;
  endT: number | null;
  startedAt: string;
  rows: StationRow[];
  alarms: StationAlarmEntry[];
  stagesVisited: number[];
  attempts: CockAttempt[];
  /** null, gdy sterownik nie wysyła wierszy IO. */
  y3Pulses: number | null;
  /** Ostatni stan sterownika w rekordzie. */
  finalState: string | null;
  /** Etap 6 osiągnięty bez późniejszego rozładowania. */
  armed: boolean;
  /** Sterownik ostrzegł, że zaczepy mogą trzymać napięte sprężyny. */
  latchedWarning: boolean;
  /** Rekord nie obejmuje całego cyklu: połączenie w trakcie albo przerwanie rejestracji. */
  partial: boolean;
}

/**
 * Rekord próby: otwiera go pierwszy wiersz z krokiem 1–9, a zamyka powrót sterownika do IDLE,
 * alarm (FAULT) albo ponowne bazowanie (INIT). Cykl zaczynający się od kroku 8 jest rozładowaniem.
 */
export class CycleRecorder {
  private cycle: StationCycle | null = null;
  private analyzer = new CockAnalyzer();
  private prevState: string | null = null;

  get active(): StationCycle | null {
    return this.cycle;
  }

  /** Dodaje wiersz; zwraca zamknięty cykl albo null. */
  addRow(row: StationRow & { state: string }): StationCycle | null {
    const prev = this.prevState;
    this.prevState = row.state;
    if (!this.cycle && row.stage !== null && row.stage >= 1) {
      this.analyzer = new CockAnalyzer();
      this.cycle = {
        kind: row.stage === 8 ? 'rozładowanie' : 'uzbrojenie',
        startT: row.t,
        endT: null,
        startedAt: new Date().toISOString(),
        rows: [],
        alarms: [],
        stagesVisited: [],
        attempts: this.analyzer.attempts,
        y3Pulses: null,
        finalState: null,
        armed: false,
        latchedWarning: false,
        partial: prev !== 'IDLE',
      };
    }
    const c = this.cycle;
    if (!c) return null;
    c.rows.push(row);
    this.analyzer.add(row);
    if (row.stage && !c.stagesVisited.includes(row.stage)) c.stagesVisited.push(row.stage);
    return row.state === 'IDLE' || row.state === 'FAULT' || row.state === 'INIT' ? this.close(row.state === 'INIT') : null;
  }

  addAlarm(a: StationAlarmEntry, latched: boolean): void {
    if (!this.cycle) return;
    this.cycle.alarms.push(a);
    if (latched) this.cycle.latchedWarning = true;
  }

  /** Stan wyjścia Y3 z wiersza IO: `pulse` = zbocze narastające. */
  noteY3(pulse: boolean): void {
    if (this.cycle) this.cycle.y3Pulses = (this.cycle.y3Pulses ?? 0) + (pulse ? 1 : 0);
  }

  /** Zamknięcie niepełnego rekordu (rozłączenie, zanik zasilania sterownika, zmiana scenariusza). */
  flush(): StationCycle | null {
    this.prevState = null;
    return this.cycle ? this.close(true) : null;
  }

  private close(incomplete: boolean): StationCycle {
    const c = this.cycle!;
    for (const a of c.attempts) if (!a.finished) analyzeAttempt(a);
    const last = c.rows[c.rows.length - 1];
    c.endT = last.t;
    c.finalState = last.state ?? null;
    c.armed = c.stagesVisited.includes(6) && !c.stagesVisited.includes(8);
    if (incomplete) c.partial = true;
    this.cycle = null;
    return c;
  }
}
