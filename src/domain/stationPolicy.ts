import { LOG_FIRST_WAIT_MS, LOG_LOST_WAIT_MS, LOG_MAX_TRIES, STATUS_RETRY_MS } from '../config/tasa';

/**
 * Zapytania wysyłane automatycznie: włączenie trybu LOG i odczyt STATUS. Oba tylko odczytują stan.
 * LOG jest przełącznikiem, więc polecenie jest wysyłane wyłącznie przy braku wierszy.
 */
export class StationPolicy {
  private lastRowAt: number | null = null;
  private lastLogTry: number;
  private logTries = 0;
  private lastStatusTry = -Infinity;
  private statusEpoch = -1;

  constructor(private readonly connectedAt: number) {
    this.lastLogTry = connectedAt;
  }

  /** Sterownik nie zaczął wysyłać wierszy LOG mimo prób. */
  get logFailed(): boolean {
    return this.logTries >= LOG_MAX_TRIES;
  }

  noteRow(now: number): void {
    this.lastRowAt = now;
    this.logTries = 0;
  }

  /** Polecenia do wysłania w tej chwili; `epoch` to numer zmiany stanu sterownika. */
  poll(now: number, needStatus: boolean, epoch: number): ('LOG' | 'STATUS')[] {
    const out: ('LOG' | 'STATUS')[] = [];
    const wait = this.lastRowAt === null && this.logTries === 0 ? LOG_FIRST_WAIT_MS : LOG_LOST_WAIT_MS;
    const since = now - Math.max(this.lastRowAt ?? this.connectedAt, this.lastLogTry);
    if (since >= wait && !this.logFailed) {
      out.push('LOG');
      this.lastLogTry = now;
      this.logTries++;
    }
    if (needStatus && (epoch !== this.statusEpoch || now - this.lastStatusTry >= STATUS_RETRY_MS)) {
      this.statusEpoch = epoch;
      out.push('STATUS');
      this.lastStatusTry = now;
    }
    return out;
  }
}
