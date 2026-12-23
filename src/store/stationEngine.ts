import { COMMAND_REACTION_MS } from '../config/tasa';
import type { StationAlarmEntry, StationCycle } from '../domain/stationAnalysis';
import { StationModel } from '../domain/stationModel';
import { StationPolicy } from '../domain/stationPolicy';
import { parseStationLine } from '../protocol/stationFrames';
import { SourceEngine } from './sourceEngine';

export type StationCommand = 'START' | 'DISCHARGE' | 'RESET' | 'STATUS' | 'ZERO' | 'CAL';

/** Warunki przyjęcia polecenia z kodu sterownika; bez ich spełnienia sterownik pomija polecenie bez odpowiedzi. */
const ACCEPT_CONDITIONS: Partial<Record<StationCommand, string>> = {
  START: 'stan IDLE, kotwica w gnieździe (S3), osłona zamknięta (S6), STOP zwolniony, brak napiętych sprężyn (latched=0)',
  DISCHARGE: 'stan IDLE, kotwica w gnieździe (S3), osłona zamknięta (S6), STOP zwolniony',
  RESET: 'stan FAULT, osłona zamknięta (S6), STOP zwolniony',
};

/** Źródło B: sterownik stacji uzbrajania. */
export class StationEngine extends SourceEngine {
  model = new StationModel();
  /** Ostatni zamknięty cykl (wykres F(x) pozostaje widoczny po zakończeniu). */
  lastCycle: StationCycle | null = null;
  onCycle: ((c: StationCycle) => void) | null = null;
  onAlarm: ((a: StationAlarmEntry) => void) | null = null;
  onNotice: ((text: string) => void) | null = null;
  ioAt: number | null = null; // performance.now() ostatniego wiersza IO
  rowVersion = 0;
  private policy: StationPolicy | null = null;
  private pending: { cmd: StationCommand; at: number; changes: number } | null = null;

  protected onReset(): void {
    this.model = new StationModel();
    this.lastCycle = null;
    this.ioAt = null;
    this.policy = null;
    this.pending = null;
  }

  get logFailed(): boolean {
    return this.policy?.logFailed ?? false;
  }

  protected handleLine(line: string): boolean {
    const parsed = parseStationLine(line);
    const r = this.model.consume(parsed);
    if (parsed.kind === 'io') this.ioAt = performance.now();
    if (parsed.kind !== 'log' && parsed.kind !== 'io') this.log(parsed.kind === 'alarm' || parsed.kind === 'notice' ? 'error' : 'rx', line);
    if (r.row) {
      this.rowVersion++;
      this.policy?.noteRow(performance.now());
    }
    if (r.alarm) this.onAlarm?.(r.alarm);
    if (r.closedCycle) this.closeCycle(r.closedCycle);
    if (r.notice) {
      this.pending = null; // sterownik podał przyczynę odmowy
      this.onNotice?.(r.notice);
    }
    return true;
  }

  /** Wywoływane cyklicznie: włączenie LOG, odczyt STATUS i kontrola reakcji na polecenie. */
  tick(): void {
    const now = performance.now();
    if (this.status !== 'connected') {
      this.policy = null;
      return;
    }
    this.policy ??= new StationPolicy(now);
    for (const cmd of this.policy.poll(now, this.model.needStatus, this.model.stateChanges)) void this.writeLine(cmd).catch(() => undefined);
    const p = this.pending;
    if (p && this.model.stateChanges !== p.changes) this.pending = null;
    else if (p && now - p.at > COMMAND_REACTION_MS) {
      this.pending = null;
      this.onNotice?.(`Sterownik nie zmienił stanu po ${p.cmd}. Warunki przyjęcia: ${ACCEPT_CONDITIONS[p.cmd]}.`);
    }
  }

  private closeCycle(c: StationCycle) {
    this.lastCycle = c;
    this.onCycle?.(c);
  }

  /** Zamyka otwarty rekord cyklu (rozłączenie, zmiana scenariusza), aby dane nie zostały utracone. */
  flushCycle(): void {
    const c = this.model.cycles.flush();
    if (c) this.closeCycle(c);
  }

  /** Nowy sterownik na tym samym łączu (zmiana scenariusza): polecenia czekają na jego pierwszy wiersz. */
  restart(): void {
    this.flushCycle();
    this.lastCycle = null;
    this.model.resetForScenario();
    this.lastFrameAt = null;
    this.policy = null;
    this.pending = null;
    this.version++;
  }

  async disconnect(): Promise<void> {
    this.flushCycle();
    await super.disconnect();
  }

  /** Cykl do wyświetlenia na wykresie: bieżący albo ostatni zamknięty. */
  get displayCycle(): StationCycle | null {
    return this.model.cycles.active ?? this.lastCycle;
  }

  async send(cmd: StationCommand, arg?: string): Promise<void> {
    if (ACCEPT_CONDITIONS[cmd]) this.pending = { cmd, at: performance.now(), changes: this.model.stateChanges };
    await this.writeLine(arg ? `${cmd} ${arg}` : cmd);
  }
}
