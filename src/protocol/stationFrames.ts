/** Wiersze sterownika stacji uzbrajania (`src/main.cpp`, opis w docs/protokol.md, część B). */

export const IO_KEYS = ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'STOP', 'START', 'M1', 'Y1A', 'Y1B', 'Y2A', 'Y2B', 'Y3'] as const;
export type IoKey = (typeof IO_KEYS)[number];
export type IoValues = Partial<Record<IoKey, boolean>>;

export type StationLine =
  /** Tryb LOG: `t_ms,STAN,x,F`. */
  | { kind: 'log'; tMs: number; state: string; x: number; F: number | null }
  /** Odpowiedź na STATUS: `STAN ALARM armed=0 latched=0 x=0.00 F=0.0`. */
  | { kind: 'status'; state: string; fault: string | null; armed: boolean; latched: boolean; x: number; F: number }
  /** `FAULT KOD`, opcjonalnie z ostrzeżeniem o zatrzaśniętych zaczepach. */
  | { kind: 'alarm'; code: string; latched: boolean; text: string }
  /** Stała kalibracji do wpisania w config.h. */
  | { kind: 'calib'; name: 'kForceZeroCounts' | 'kForceNPerCount'; value: string }
  /** Odmowa lub błąd zgłoszony tekstem. */
  | { kind: 'notice'; text: string }
  /** Proponowane rozszerzenie: stan wejść i wyjść. */
  | { kind: 'io'; io: IoValues }
  | { kind: 'text'; text: string };

const NUM = '[+-]?(?:\\d+\\.?\\d*|\\.\\d+)';
const LOG = new RegExp(`^(\\d+)\\s*,\\s*([A-Z][A-Z0-9_]*)\\s*,\\s*(${NUM})\\s*,\\s*(${NUM}|-?nan|-?inf)$`, 'i');
const STATUS = new RegExp(`^([A-Z][A-Z0-9_]*) ([A-Z][A-Z0-9_]*) armed=([01]) latched=([01]) x=(${NUM}) F=(${NUM}|-?nan)$`);
const ALARM = /^(?:FAULT|ALARM) ([A-Z][A-Z0-9_]*)\b(.*)$/;
const CALIB = /^(kForceZeroCounts|kForceNPerCount)=([+-]?[\d.]+)$/;
const NOTICE = /^(BRAK KALIBRACJI|BLAD|ODRZUCONO|START odrzucony)/;
const IO = /^IO S=([01]{8}) Y=([01]{5}) M=([01])$/;

const S_ORDER: IoKey[] = ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'STOP', 'START'];
const Y_ORDER: IoKey[] = ['Y1A', 'Y1B', 'Y2A', 'Y2B', 'Y3'];

const force = (s: string): number | null => {
  const v = Number(s);
  return Number.isFinite(v) ? v : null;
};

export function parseStationLine(line: string): StationLine {
  const text = line.trim();
  let m = LOG.exec(text);
  if (m) return { kind: 'log', tMs: Number(m[1]), state: m[2], x: Number(m[3]), F: force(m[4]) };
  m = STATUS.exec(text);
  if (m) {
    return {
      kind: 'status', state: m[1], fault: m[2] === 'NONE' ? null : m[2],
      armed: m[3] === '1', latched: m[4] === '1', x: Number(m[5]), F: force(m[6]) ?? 0,
    };
  }
  m = ALARM.exec(text);
  if (m) return { kind: 'alarm', code: m[1], latched: /zatrzasniete/.test(m[2]), text };
  m = CALIB.exec(text);
  if (m) return { kind: 'calib', name: m[1] as 'kForceZeroCounts' | 'kForceNPerCount', value: m[2] };
  if (NOTICE.test(text)) return { kind: 'notice', text };
  m = IO.exec(text);
  if (m) {
    const io: IoValues = { M1: m[3] === '1' };
    S_ORDER.forEach((k, i) => { io[k] = m![1][i] === '1'; });
    Y_ORDER.forEach((k, i) => { io[k] = m![2][i] === '1'; });
    return { kind: 'io', io };
  }
  return { kind: 'text', text };
}
