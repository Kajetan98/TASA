/**
 * Stałe sprzętowe, progi i parametry TASA Monitor.
 *
 * Źródło wartości opisano przy każdej stałej:
 *  - "praca"            – wartość podana w pracy inżynierskiej (Tensinigryt/TASA) lub w zadaniu,
 *  - "do potwierdzenia" – wartość założona, której nie podano; wymaga sprawdzenia na sprzęcie
 *                         lub w firmware przed użyciem wyników.
 */

// ───────────────────────── Kotwica: geometria i stan ─────────────────────────

/** Liczba popychaczy (sprężyn, grotów). Praca. */
export const PUSHER_COUNT = 6;

/** Skok sprężyny / popychacza [mm]. Praca. */
export const SPRING_STROKE_MM = 50;

/**
 * Odległość punktów przełączania czujników START i KONIEC na listwie [mm],
 * używana do średniej prędkości popychacza. Nominalnie równa skokowi; rzeczywista
 * zależy od histerezy czujników Halla. Do potwierdzenia (pomiar na listwie).
 */
export const HALL_SWITCH_DISTANCE_MM = 50;

/** Energia jednej sprężyny [J]. Praca. */
export const SPRING_ENERGY_J = 6;

/** Kąt obrotu tarczy zwalniającej przy wyzwoleniu [°]. Praca. */
export const RELEASE_DISK_ANGLE_DEG = 25;

/** Kąt przewrócenia: alarm przechyłu po przyziemieniu [°]. Praca. */
export const TIP_OVER_ANGLE_DEG = 28.8;

/** Próg ostrzeżenia o przechyle, ułamek kąta przewrócenia. Do potwierdzenia. */
export const TILT_WARNING_FRACTION = 0.75;

/** Masa urządzenia [kg], zakres. Praca. */
export const ANCHOR_MASS_KG = { min: 2.0, max: 2.7 } as const;

/** Kąt pochylenia rur prowadzących względem osi ψ [°]. Praca (wariant bazowy 30°). */
export const GUIDE_TUBE_PSI_DEG = 30;

// ───────────────────────── Moduł pomiarowy kotwicy ─────────────────────────

/** Wersja protokołu modułu (docs/protokol.md). */
export const ANCHOR_PROTOCOL_VERSION = 1;

/** Nominalna częstotliwość ramek telemetry [Hz]. Do potwierdzenia. */
export const ANCHOR_TELEMETRY_HZ = 50;

/** Częstotliwość próbkowania okna szybkiej rejestracji [Hz]. Do potwierdzenia (typ IMU niewybrany). */
export const ANCHOR_WINDOW_HZ = 10_000;

/** Okno szybkiej rejestracji w module: przed / po zboczu tarczy [ms]. Do potwierdzenia. */
export const ANCHOR_WINDOW_PRE_MS = 50;
export const ANCHOR_WINDOW_POST_MS = 150;

/** Okno zapisu ramek w aplikacji wokół zdarzenia: przed / po obrocie tarczy [ms czasu µC]. Do potwierdzenia. */
export const ACTIVATION_PRE_MS = 1500;
export const ACTIVATION_POST_MS = 1500;

/** Limit oczekiwania na porcje okna `window` po zamknięciu okna ramek [ms czasu przeglądarki]. Do potwierdzenia. */
export const ACTIVATION_WINDOW_WAIT_MS = 4000;

/** Długość bufora kołowego ramek kotwicy [s czasu µC]. */
export const ANCHOR_BUFFER_S = 12;

/** Długość wykresu przyspieszenia na żywo [s]. */
export const ANCHOR_LIVE_CHART_S = 10;

/** Akumulator LiPo 1S: progi ostrzeżenia i alarmu [V]. Do potwierdzenia (typ ogniwa). */
export const VBAT_WARN_V = 3.6;
export const VBAT_CRITICAL_V = 3.4;
export const VBAT_FULL_V = 4.2;

/** RSSI: próg słabego sygnału [dBm]. Do potwierdzenia. */
export const RSSI_WEAK_DBM = -80;

/** Bluetooth LE: Nordic UART Service na XIAO ESP32-S3. UUID standardowe NUS; prefiks nazwy do potwierdzenia. */
export const BLE_NUS_SERVICE = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';
export const BLE_NUS_RX = '6e400002-b5a3-f393-e0a9-e50e24dcca9e'; // zapis: aplikacja → moduł
export const BLE_NUS_TX = '6e400003-b5a3-f393-e0a9-e50e24dcca9e'; // powiadomienia: moduł → aplikacja
export const BLE_NAME_PREFIX = 'TASA';
/** Największa porcja zapisu do charakterystyki RX [B]; 20 B działa przy domyślnym MTU 23. */
export const BLE_WRITE_CHUNK = 20;

/** Prędkość portu szeregowego modułu (USB CDC ignoruje tę wartość). Do potwierdzenia. */
export const ANCHOR_SERIAL_BAUD = 115_200;

// ───────────────────────── Stacja uzbrajania ─────────────────────────

/** Prędkość portu szeregowego Nucleo-L476RG (ST-LINK VCP). Kod sterownika: `Serial.begin(115200)`. */
export const STATION_SERIAL_BAUD = 115_200;

/** Zakończenie linii polecenia. Kod sterownika przyjmuje `\n` i `\r`. */
export const STATION_LINE_ENDING = '\n';

/** Okres wiersza LOG [ms]. Praca i kod sterownika. */
export const STATION_LOG_PERIOD_MS = 20;

/** Argument polecenia CAL: znana siła [N] z kropką dziesiętną (kod sterownika: `CAL <N>`, atof). */
export const formatCalForce = (forceN: number): string => forceN.toFixed(1);

/**
 * Tryb LOG jest po starcie sterownika wyłączony, a polecenie LOG go przełącza. Aplikacja wysyła LOG,
 * gdy po połączeniu nie ma wierszy przez LOG_FIRST_WAIT_MS albo gdy wiersze ustały na LOG_LOST_WAIT_MS
 * (dłużej niż ZERO i CAL, które wstrzymują pętlę sterownika do 1 s). Najwyżej LOG_MAX_TRIES razy z rzędu.
 */
export const LOG_FIRST_WAIT_MS = 1000;
export const LOG_LOST_WAIT_MS = 2000;
export const LOG_MAX_TRIES = 3;

/** Ponowienie zapytania STATUS, gdy sterownik nie odpowiedział [ms]. */
export const STATUS_RETRY_MS = 1000;

/** Wiersz IO starszy niż [ms] jest nieaktualny (rozszerzenie wysyła go przy zmianie i co 500 ms). */
export const IO_TIMEOUT_MS = 1500;

/** Czas na zmianę stanu sterownika po START, DISCHARGE i RESET [ms czasu przeglądarki]. */
export const COMMAND_REACTION_MS = 1000;

/** Nachylenie charakterystyki F(x) przy 6 sprężynach [N/mm]. Praca. */
export const SLOPE_NOMINAL_N_PER_MM = 25.6;

/** Tolerancja nachylenia (±). Praca. */
export const SLOPE_TOLERANCE = 0.10;

/** Siła szczytowa na płycie [N]. Praca. */
export const PEAK_FORCE_N = 1386;

/** Droga naciągu płyty od oparcia do S2 [mm]. Praca. */
export const COCK_STROKE_MM = 43.3;

/** Próg przeciążenia [N]. Praca. */
export const OVERLOAD_FORCE_N = 1600;

/** Próg wykrycia oparcia prętów o groty (F_k) i próg siły resztkowej [N]. Praca. */
export const CONTACT_FORCE_N = 20;
export const RESIDUAL_FORCE_LIMIT_N = 20;

/** Siła resztkowa przy jednym niezatrzaśniętym zaczepie [N]. Kod sterownika: kResidualPerSpring. */
export const RESIDUAL_ONE_LATCH_N = 209.6;

/** Cofnięcie płyty przy pomiarze siły resztkowej [mm]. Praca. */
export const BACKOFF_MM = 5;

/** Prędkość naciągu [mm/s]. Praca. */
export const COCK_SPEED_MM_S = 3;

/** Dopasowanie prostej F(x): pominięcie początku i końca naciągu [mm]. Kod sterownika: kFitSkipMm, kFitEndMargin. */
export const FIT_SKIP_START_MM = 3;
export const FIT_END_MARGIN_MM = 1.5;

/** Liczba wierszy LOG w średniej kroczącej siły szczytowej; sterownik uśrednia ok. 100 ms (kForceAvgN). */
export const PEAK_AVG_ROWS = 5;

// ───────────────────────── Łączność ─────────────────────────

/** Brak ramki dłużej niż [ms] = utrata łączności, blokada poleceń. Wymaganie bezpieczeństwa. */
export const LINK_TIMEOUT_MS = 500;

// ───────────────────────── Etapy GRAFCET i stany sterownika ─────────────────────────

export interface StageInfo {
  id: number;
  short: string;
}

/** Etapy sekwencji (numeracja z README i `station.h` sterownika: kroki GRAFCET 0–9). */
export const STAGES: readonly StageInfo[] = [
  { id: 0, short: 'Oczekiwanie' },
  { id: 1, short: 'Zacisk Y1' },
  { id: 2, short: 'Zawleczka Y2' },
  { id: 3, short: 'Dojazd' },
  { id: 4, short: 'Naciąg' },
  { id: 5, short: 'Cofnięcie' },
  { id: 6, short: 'Powrót (uzbrojona)' },
  { id: 7, short: 'Ponowienie' },
  { id: 8, short: 'Rozładowanie' },
  { id: 9, short: 'Przerwanie' },
];

/**
 * Stany sterownika w kolejności `enum class State`. Pole `stage` to krok GRAFCET; bazowanie,
 * zwolnienie szczęk i alarm nie mają numeru. Etap 8 obejmuje pięć stanów.
 */
export const STATION_STATES = {
  INIT: { stage: null, short: 'Bazowanie', description: 'zawleczka (jeżeli jest kotwica) i bazowanie płyty do S1' },
  IDLE: { stage: 0, short: 'Oczekiwanie', description: 'oczekiwanie na polecenie' },
  CLAMP: { stage: 1, short: 'Zacisk Y1', description: 'zacisk szczęk na pierścieniu dolnym' },
  PIN: { stage: 2, short: 'Zawleczka Y2', description: 'wsunięcie zawleczki' },
  APPROACH: { stage: 3, short: 'Dojazd', description: `dojazd szybki do oparcia prętów (F ≥ ${CONTACT_FORCE_N} N)` },
  COCK: { stage: 4, short: 'Naciąg', description: `naciąg ${COCK_SPEED_MM_S} mm/s do S2, kontrola nachylenia F(x) i siły szczytowej` },
  BACKOFF: { stage: 5, short: 'Cofnięcie', description: `cofnięcie o ${BACKOFF_MM} mm, pomiar siły resztkowej` },
  RETURN: { stage: 6, short: 'Powrót (uzbrojona)', description: 'kotwica uzbrojona, powrót płyty do S1' },
  RETRY: { stage: 7, short: 'Ponowienie', description: 'powrót do S1 po nieudanej próbie' },
  D_CLAMP: { stage: 8, short: 'Rozładowanie: zacisk', description: 'rozładowanie, zacisk szczęk' },
  D_APPROACH: { stage: 8, short: 'Rozładowanie: podparcie', description: 'rozładowanie, dojazd do S2 i podparcie popychaczy' },
  D_PIN_OUT: { stage: 8, short: 'Rozładowanie: zawleczka', description: 'rozładowanie, wysunięcie zawleczki przy podpartych popychaczach' },
  D_RELEASE: { stage: 8, short: 'Rozładowanie: impuls Y3', description: 'rozładowanie, impuls Y3 i sprawdzenie, czy pręty przejęły siłę sprężyn' },
  D_RETRACT: { stage: 8, short: 'Rozładowanie: cofanie', description: 'rozładowanie, kontrolowane cofanie płyty' },
  ABORT_RETRACT: { stage: 9, short: 'Przerwanie', description: 'naciąg przerwany przed zatrzaśnięciem zaczepów, powrót płyty do S1' },
  RELEASE: { stage: null, short: 'Zwolnienie szczęk', description: 'zwolnienie szczęk po powrocie płyty do S1' },
  FAULT: { stage: null, short: 'Alarm', description: 'alarm, napęd zatrzymany; wymaga RESET' },
} as const satisfies Record<string, { stage: number | null; short: string; description: string }>;

export type StationStateName = keyof typeof STATION_STATES;

export interface StateInfo {
  stage: number | null;
  short: string;
  description: string;
}

/** Opis stanu; nazwa spoza listy (nowsza wersja programu) jest pokazywana bez opisu. */
export const stateInfo = (name: string): StateInfo =>
  (STATION_STATES as Record<string, StateInfo>)[name] ?? { stage: null, short: name, description: 'stan spoza listy znanej aplikacji' };
