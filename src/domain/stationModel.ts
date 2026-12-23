import { stateInfo } from '../config/tasa';
import type { IoValues, StationLine } from '../protocol/stationFrames';
import type { StationObservation } from '../sim/stationScenarios';
import type { StationAlarmEntry, StationCycle, StationRow } from './stationAnalysis';
import { CycleRecorder } from './stationAnalysis';

export interface StationConsumeResult {
  row: StationRow | null;
  alarm: StationAlarmEntry | null;
  closedCycle: StationCycle | null;
  /** Odmowa, błąd lub ostrzeżenie zgłoszone przez sterownik. */
  notice: string | null;
}

type ModelRow = StationRow & { state: string };

/**
 * Stan stacji wyznaczany wyłącznie z odebranych wierszy. Nie odtwarza wejść z nazwy stanu
 * i nie zakłada skutków wysłanych poleceń.
 */
export class StationModel {
  lastRow: ModelRow | null = null;
  /** Liczba zmian stanu sterownika od połączenia. */
  stateChanges = 0;
  /** Flagi z odpowiedzi STATUS, ważne tylko dla stanu, w którym je odczytano; null = nieznane. */
  armed: boolean | null = null;
  latched: boolean | null = null;
  /** Potrzebna odpowiedź STATUS (wejście w IDLE lub FAULT). */
  needStatus = false;
  /** Aktywny alarm; null = brak. */
  activeAlarm: string | null = null;
  alarms: StationAlarmEntry[] = [];
  io: IoValues = {};
  /** Impulsy Y3 od wyzerowania liczników; null, gdy sterownik nie wysyła wierszy IO. */
  y3Pulses: number | null = null;
  calib: { kForceZeroCounts?: string; kForceNPerCount?: string } = {};
  readonly cycles = new CycleRecorder();
  private alarmsSeen = new Set<string>();
  private lastMoveT = 0;

  consume(line: StationLine): StationConsumeResult {
    const res: StationConsumeResult = { row: null, alarm: null, closedCycle: null, notice: null };
    switch (line.kind) {
      case 'log':
        this.addRow({ t: line.tMs / 1000, state: line.state, stage: stateInfo(line.state).stage, x: line.x, F: line.F }, res);
        break;
      case 'status':
        // Odpowiedź dotyczy innego stanu niż ostatni wiersz LOG: zostanie ponowiona po zmianie stanu.
        if (this.lastRow && this.lastRow.state !== line.state) break;
        this.armed = line.armed;
        this.latched = line.latched;
        this.needStatus = false;
        // Alarm sprzed połączenia: znany tylko z odpowiedzi STATUS.
        if (line.fault && this.activeAlarm !== line.fault) res.alarm = this.addAlarm(line.fault, line.latched, 'alarm aktywny przy odczycie STATUS');
        this.activeAlarm = line.fault;
        break;
      case 'alarm':
        res.alarm = this.addAlarm(line.code, line.latched, line.text);
        break;
      case 'io': {
        const rising = line.io.Y3 === true && this.io.Y3 !== true;
        this.io = line.io;
        this.y3Pulses = (this.y3Pulses ?? 0) + (rising ? 1 : 0);
        this.cycles.noteY3(rising);
        break;
      }
      case 'calib':
        this.calib = { ...this.calib, [line.name]: line.value };
        break;
      case 'notice':
        res.notice = line.text;
        break;
      case 'text':
        break;
    }
    return res;
  }

  private addAlarm(code: string, latched: boolean, text: string): StationAlarmEntry {
    const entry: StationAlarmEntry = { code, text, t: this.lastRow?.t ?? null, at: new Date().toISOString() };
    this.alarms.push(entry);
    this.alarmsSeen.add(code);
    this.activeAlarm = code;
    this.cycles.addAlarm(entry, latched);
    return entry;
  }

  private addRow(row: ModelRow, res: StationConsumeResult) {
    let prev = this.lastRow;
    if (prev && row.t < prev.t) {
      // Czas sterownika cofnął się: ponowne uruchomienie (zanik zasilania, watchdog).
      res.closedCycle = this.cycles.flush();
      this.forget();
      prev = null;
    }
    if (!prev || Math.abs(row.x - prev.x) > 0.005) this.lastMoveT = row.t;
    if (!prev || prev.state !== row.state) {
      if (prev) this.stateChanges++;
      this.armed = this.latched = null;
      this.needStatus = row.state === 'IDLE' || row.state === 'FAULT';
      if (row.state !== 'FAULT') this.activeAlarm = null;
    }
    this.lastRow = row;
    res.row = row;
    res.closedCycle = this.cycles.addRow(row) ?? res.closedCycle;
  }

  /** Ponowne uruchomienie sterownika: poprzedni stan przestaje być ważny, historia alarmów zostaje. */
  private forget() {
    this.lastRow = null;
    this.stateChanges++;
    this.armed = this.latched = null;
    this.activeAlarm = null;
    this.io = {};
  }

  observation(): StationObservation {
    const r = this.lastRow;
    return {
      state: r?.state ?? null,
      armed: this.armed,
      latched: this.latched,
      alarmsSeen: [...this.alarmsSeen],
      y3Pulses: this.y3Pulses,
      x: r?.x ?? null,
      stillMs: r ? (r.t - this.lastMoveT) * 1000 : 0,
    };
  }

  /** Początek scenariusza: nowe liczniki i nieznany stan sterownika. */
  resetForScenario(): void {
    this.forget();
    this.alarmsSeen.clear();
    this.y3Pulses = null;
    this.calib = {};
  }
}
