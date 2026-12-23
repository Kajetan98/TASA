import type { StationSimConfig } from './stationSim';
import { StationSim } from './stationSim';

/**
 * Scenariusze stacji uzbrajania z testów programu sterownika (`test/run_tests.cpp`, T1–T14;
 * T0 dotyczy generatora impulsów i nie ma odpowiednika w aplikacji) oraz pierwsze uruchomienie
 * z kalibracją (README programu). Zdarzenia środowiska wykonuje symulator, a kroki operatora
 * użytkownik w panelu stacji albo automat w testach.
 */

/** Obserwacja stacji wyłącznie z odebranych wierszy. */
export interface StationObservation {
  state: string | null;
  /** Flagi z odpowiedzi STATUS; null = nieznane dla bieżącego stanu. */
  armed: boolean | null;
  latched: boolean | null;
  alarmsSeen: string[];
  /** null, gdy sterownik nie wysyła wierszy IO. */
  y3Pulses: number | null;
  x: number | null;
  /** Czas bez ruchu płyty [ms]. */
  stillMs: number;
}

export interface EnvEvent {
  id: string;
  description: string;
  when: (sim: StationSim, firedAt: Record<string, number>) => boolean;
  apply: (sim: StationSim) => void;
}

export interface OperatorStep {
  command: 'START' | 'RESET' | 'DISCHARGE' | 'ZERO' | 'CAL';
  hint: string;
  when: (o: StationObservation) => boolean;
}

export interface ExpectedOutcome {
  summary: string;
  finalState: 'IDLE' | 'FAULT';
  alarms: string[];
  armed: boolean;
  latched: boolean;
  y3Pulses: number;
  plateAtS1: boolean;
}

export interface StationScenario {
  id: string;
  name: string;
  description: string;
  config: Partial<StationSimConfig>;
  env: EnvEvent[];
  operator: OperatorStep[];
  expected: ExpectedOutcome;
}

const idle = (o: StationObservation) => o.state === 'IDLE' && o.stillMs > 300 && o.latched === false;
const armed = (o: StationObservation) => o.state === 'IDLE' && o.armed === true;
const fault = (o: StationObservation) => o.state === 'FAULT' && o.stillMs > 300;

const START: OperatorStep = { command: 'START', hint: 'Wyślij START (okno potwierdzenia).', when: idle };
const DISCHARGE: OperatorStep = { command: 'DISCHARGE', hint: 'Gdy kotwica jest uzbrojona (stan IDLE), wyślij DISCHARGE.', when: armed };
const RESET = (hint: string): OperatorStep => ({ command: 'RESET', hint, when: fault });

const doorEvents = (open: EnvEvent['when'], text: string): EnvEvent[] => [
  { id: 'door-open', description: `otwarcie osłony ${text}`, when: open, apply: (s) => { s.s6 = false; } },
  {
    id: 'door-close',
    description: 'zamknięcie osłony po 3 s',
    when: (s, f) => f['door-open'] !== undefined && s.elapsedMs - f['door-open'] >= 3000,
    apply: (s) => { s.s6 = true; },
  },
];

const armedOutcome = { finalState: 'IDLE', alarms: [], armed: true, latched: true, y3Pulses: 0, plateAtS1: true } as const;

export const STATION_SCENARIOS: StationScenario[] = [
  {
    id: 'T1',
    name: 'Uzbrajanie bez usterek',
    description: 'Sześć sprężyn, wszystkie zaczepy sprawne.',
    config: {},
    env: [],
    operator: [START],
    expected: { summary: 'stan IDLE, kotwica uzbrojona, nachylenie ok. 25,6 N/mm, siła resztkowa < 20 N', ...armedOutcome, alarms: [] },
  },
  {
    id: 'T2',
    name: 'Brak jednej sprężyny',
    description: 'Sprężyna 4 usunięta; nachylenie ok. 21,3 N/mm.',
    config: { missing: [4] },
    env: [],
    operator: [START],
    expected: {
      summary: 'przerwanie naciągu w etapie 4, powrót do S1 w etapie 9, alarm SPRING_SLOPE',
      finalState: 'FAULT', alarms: ['SPRING_SLOPE'], armed: false, latched: false, y3Pulses: 0, plateAtS1: true,
    },
  },
  {
    id: 'T3',
    name: 'Trwale niezatrzaśnięty zaczep',
    description: 'Zaczep 3 nie zatrzaskuje się; siła resztkowa ok. 210 N.',
    config: { hookFault: [3] },
    env: [],
    operator: [START],
    expected: {
      summary: '2 próby naciągu, rozładowanie jednym impulsem Y3, alarm ARM_FAILED',
      finalState: 'FAULT', alarms: ['ARM_FAILED'], armed: false, latched: false, y3Pulses: 1, plateAtS1: true,
    },
  },
  {
    id: 'T4',
    name: 'Przejściowa usterka zaczepu',
    description: 'Zaczep 2 nie zatrzaskuje się w 1. próbie, w 2. próbie działa.',
    config: { hookFault: [2] },
    env: [{ id: 'hook-ok', description: 'zaczep 2 działa po 1. próbie', when: (s) => s.core.attempts === 1, apply: (s) => { s.springs[1].hookOk = true; } }],
    operator: [START],
    expected: { summary: 'uzbrojona w 2. próbie, brak alarmu', ...armedOutcome, alarms: [] },
  },
  {
    id: 'T5',
    name: 'Otwarcie osłony w trakcie naciągu',
    description: 'Osłona S6 otwiera się 2 s po rozpoczęciu naciągu.',
    config: {},
    env: doorEvents((s) => s.core.state === 'COCK' && s.stateMs >= 2000, '2 s po rozpoczęciu naciągu'),
    operator: [START, RESET('Po alarmie DOOR i zamknięciu osłony wyślij RESET.')],
    expected: {
      summary: 'alarm DOOR i zatrzymanie napędu; RESET prowadzi do bazowania i stanu IDLE',
      finalState: 'IDLE', alarms: ['DOOR'], armed: false, latched: false, y3Pulses: 0, plateAtS1: true,
    },
  },
  {
    id: 'T6a',
    name: 'Utrata czujnika siły',
    description: 'Czujnik siły przestaje podawać próbki na początku naciągu.',
    config: {},
    env: [{ id: 'sensor-lost', description: 'zanik próbek czujnika siły w etapie 4', when: (s) => s.core.state === 'COCK', apply: (s) => { s.sensorOk = false; } }],
    operator: [START],
    expected: {
      summary: 'alarm SENSOR, napęd zatrzymany w położeniu naciągu',
      finalState: 'FAULT', alarms: ['SENSOR'], armed: false, latched: false, y3Pulses: 0, plateAtS1: false,
    },
  },
  {
    id: 'T6b',
    name: 'Przeciążenie',
    description: 'Odczyt siły jest zawyżony o 600 N, więc przekracza 1600 N przed końcem naciągu.',
    config: {},
    env: [{ id: 'overload', description: 'przesunięcie odczytu siły o +600 N w etapie 4', when: (s) => s.core.state === 'COCK', apply: (s) => { s.forceOffset = 600; } }],
    operator: [START],
    expected: {
      summary: 'alarm OVERLOAD powyżej 1600 N, napęd zatrzymany',
      finalState: 'FAULT', alarms: ['OVERLOAD'], armed: false, latched: false, y3Pulses: 0, plateAtS1: false,
    },
  },
  {
    id: 'T7',
    name: 'Rozładowanie na rozkaz (B11)',
    description: 'Uzbrojenie jak w T1, następnie polecenie DISCHARGE.',
    config: {},
    env: [],
    operator: [START, DISCHARGE],
    expected: {
      summary: 'jeden impuls Y3 przy podpartych popychaczach, zaczepy zwolnione, stan IDLE, brak alarmu',
      finalState: 'IDLE', alarms: [], armed: false, latched: false, y3Pulses: 1, plateAtS1: true,
    },
  },
  {
    id: 'T8',
    name: 'Siła szczytowa poza tolerancją',
    description: 'Sprężyny o 9% sztywniejsze: nachylenie w tolerancji, siła szczytowa ok. 1505 N.',
    config: { scale: 1.09 },
    env: [],
    operator: [START],
    expected: {
      summary: 'wykrycie po zatrzaśnięciu zaczepów, rozładowanie w etapie 8, alarm SPRING_FORCE',
      finalState: 'FAULT', alarms: ['SPRING_FORCE'], armed: false, latched: false, y3Pulses: 1, plateAtS1: true,
    },
  },
  {
    id: 'T9',
    name: 'Zaczep nie zwalnia sprężyny',
    description: 'Zaczep 5 trzyma sprężynę mimo impulsów Y3; po RESET usterka ustępuje.',
    config: { releaseFault: [5] },
    env: [{
      id: 'release-ok',
      description: 'zaczep 5 działa po RESET',
      when: (s) => s.faultsSeen.includes('RELEASE_FAILED') && s.core.state === 'INIT',
      apply: (s) => { s.springs[4].releaseOk = true; },
    }],
    operator: [
      START,
      DISCHARGE,
      RESET('Po alarmie RELEASE_FAILED wyślij RESET: sterownik wsunie zawleczkę i cofnie płytę.'),
      { command: 'DISCHARGE', hint: 'Kotwica nadal ma napięte sprężyny (latched=1): wyślij DISCHARGE ponownie.', when: (o) => o.state === 'IDLE' && o.latched === true },
    ],
    expected: {
      summary: 'alarm RELEASE_FAILED po 2 impulsach Y3, po RESET ponowne rozładowanie bez alarmu',
      finalState: 'IDLE', alarms: ['RELEASE_FAILED'], armed: false, latched: false, y3Pulses: 3, plateAtS1: true,
    },
  },
  {
    id: 'T10',
    name: 'Otwarcie osłony po uzbrojeniu',
    description: 'Osłona otwiera się w etapie 6, gdy płyta wraca do S1.',
    config: {},
    env: doorEvents((s) => s.core.state === 'RETURN' && s.stateMs >= 2000, '2 s po rozpoczęciu powrotu płyty'),
    operator: [START, RESET('Po alarmie DOOR i zamknięciu osłony wyślij RESET.')],
    expected: { summary: 'alarm DOOR, po RESET kotwica nadal zgłaszana jako uzbrojona', ...armedOutcome, alarms: ['DOOR'] },
  },
  {
    id: 'T11',
    name: 'Przytrzymany przycisk START',
    description: 'Przycisk START wciśnięty przy włączeniu zasilania, zwolniony i ponownie przytrzymany.',
    config: { anchorAtBoot: true, startHeldAtBoot: true },
    env: [
      { id: 'btn-up', description: 'zwolnienie przycisku START 2 s po bazowaniu', when: (s) => s.core.state === 'IDLE' && s.stateMs >= 2000, apply: (s) => { s.startBtn = false; } },
      { id: 'btn-down', description: 'ponowne wciśnięcie i przytrzymanie START', when: (s, f) => f['btn-up'] !== undefined && s.elapsedMs - f['btn-up'] >= 500, apply: (s) => { s.startBtn = true; } },
    ],
    operator: [DISCHARGE],
    expected: {
      summary: 'jeden cykl na jedno wciśnięcie; po rozładowaniu sterownik nie powtarza cyklu',
      finalState: 'IDLE', alarms: [], armed: false, latched: false, y3Pulses: 1, plateAtS1: true,
    },
  },
  {
    id: 'T12',
    name: 'Awaria krańcówki S2',
    description: 'S2 nie działa; naciąg zatrzymuje granica programowa.',
    config: { s2Ok: false },
    env: [],
    operator: [START, RESET('Po alarmie BAD_STROKE wyślij RESET.')],
    expected: {
      summary: 'alarm BAD_STROKE, po RESET płyta w S1, zgłoszone napięte sprężyny (latched=1)',
      finalState: 'IDLE', alarms: ['BAD_STROKE'], armed: false, latched: true, y3Pulses: 0, plateAtS1: true,
    },
  },
  {
    id: 'T13',
    name: 'Utrata czujnika siły przed Y3',
    description: 'Czujnik siły przestaje działać podczas wysuwania zawleczki w etapie 8.',
    config: {},
    env: [{ id: 'sensor-lost', description: 'zanik próbek czujnika siły w stanie D_PIN_OUT', when: (s) => s.core.state === 'D_PIN_OUT', apply: (s) => { s.sensorOk = false; } }],
    operator: [START, DISCHARGE],
    expected: {
      summary: 'alarm SENSOR, brak impulsu Y3, popychacze nadal podparte',
      finalState: 'FAULT', alarms: ['SENSOR'], armed: true, latched: true, y3Pulses: 0, plateAtS1: false,
    },
  },
  {
    id: 'T14',
    name: 'Zanik zasilania w trakcie naciągu',
    description: 'Po 8 s naciągu sterownik traci zasilanie na 5 s, następnie uruchamia się ponownie.',
    config: {},
    env: [{ id: 'power', description: 'zanik zasilania na 5 s', when: (s) => s.core.state === 'COCK' && s.stateMs >= 8000, apply: (s) => s.powerLoss(5000) }],
    operator: [START],
    expected: {
      summary: 'po powrocie zasilania wolne cofnięcie płyty do S1 i stan IDLE, brak alarmu',
      finalState: 'IDLE', alarms: [], armed: false, latched: false, y3Pulses: 0, plateAtS1: true,
    },
  },
  {
    id: 'K',
    name: 'Pierwsze uruchomienie z kalibracją',
    description: 'Czujnik siły bez kalibracji: sterownik zgłasza SENSOR i nie rusza płytą.',
    config: { calibrated: false },
    env: [],
    operator: [
      { command: 'ZERO', hint: 'Przy nieobciążonym czujniku wyślij ZERO.', when: fault },
      { command: 'CAL', hint: 'Przyłóż znaną siłę i wyślij CAL z jej wartością.', when: fault },
      RESET('Wyślij RESET, aby rozpocząć bazowanie.'),
    ],
    expected: {
      summary: 'alarm SENSOR, stałe kalibracji do wpisania w config.h, po RESET stan IDLE',
      finalState: 'IDLE', alarms: ['SENSOR'], armed: false, latched: false, y3Pulses: 0, plateAtS1: true,
    },
  },
];

export const scenarioById = (id: string) => STATION_SCENARIOS.find((s) => s.id === id);

/** Wstawienie kotwicy do gniazda po bazowaniu z pustym gniazdem (jak w testach programu). */
const insertAnchor: EnvEvent = {
  id: 'anchor-in',
  description: 'wstawienie kotwicy do gniazda po bazowaniu',
  when: (s) => s.core.state === 'IDLE',
  apply: (s) => { s.s3 = true; },
};

/** Symulator stacji z dołączonym scenariuszem (zdarzenia środowiska sprawdzane co krok 1 ms). */
export class ScenarioDriver {
  readonly sim: StationSim;
  readonly firedAt: Record<string, number> = {};
  private pending: EnvEvent[];

  constructor(readonly scenario: StationScenario | null, extra: Partial<StationSimConfig> = {}) {
    this.sim = new StationSim({ ...(scenario?.config ?? {}), ...extra });
    this.pending = [...(this.sim.cfg.anchorAtBoot ? [] : [insertAnchor]), ...(scenario?.env ?? [])];
  }

  advance(ms: number): string[] {
    return this.sim.advance(ms, () => {
      if (this.pending.length === 0) return;
      this.pending = this.pending.filter((e) => {
        if (!e.when(this.sim, this.firedAt)) return true;
        e.apply(this.sim);
        this.firedAt[e.id] = this.sim.elapsedMs;
        return false;
      });
    });
  }
}

export interface OutcomeCheck {
  label: string;
  expected: string;
  observed: string;
  /** null = nie do sprawdzenia (brak danych od sterownika). */
  ok: boolean | null;
}

const yn = (v: boolean | null) => (v === null ? 'brak danych' : v ? 'tak' : 'nie');

export function checkOutcome(exp: ExpectedOutcome, o: StationObservation): OutcomeCheck[] {
  const fmt = (a: string[]) => (a.length ? a.join(', ') : 'brak');
  const atS1 = o.x === null ? null : Math.abs(o.x) < 0.5;
  return [
    { label: 'Stan końcowy', expected: exp.finalState, observed: o.state ?? 'brak danych', ok: o.state === exp.finalState },
    { label: 'Alarmy', expected: fmt(exp.alarms), observed: fmt(o.alarmsSeen), ok: fmt(exp.alarms) === fmt(o.alarmsSeen) },
    { label: 'Kotwica uzbrojona (armed)', expected: yn(exp.armed), observed: yn(o.armed), ok: o.armed === exp.armed },
    { label: 'Napięte sprężyny (latched)', expected: yn(exp.latched), observed: yn(o.latched), ok: o.latched === exp.latched },
    { label: 'Płyta w S1 (x = 0)', expected: yn(exp.plateAtS1), observed: yn(atS1), ok: atS1 === exp.plateAtS1 },
    { label: 'Impulsy Y3', expected: String(exp.y3Pulses), observed: o.y3Pulses === null ? 'brak wierszy IO' : String(o.y3Pulses), ok: o.y3Pulses === null ? null : o.y3Pulses === exp.y3Pulses },
  ];
}

/** Stan ustalony: stacja w IDLE lub FAULT, płyta stoi, flagi STATUS odczytane. */
export function isSettled(o: StationObservation): boolean {
  return (o.state === 'IDLE' || o.state === 'FAULT') && o.stillMs >= 1000 && o.latched !== null;
}
