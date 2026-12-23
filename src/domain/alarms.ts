/** Kody alarmów sterownika stacji (`enum class Fault`, `faultName()` w station.cpp) i opisy po polsku. */

interface AlarmInfo {
  title: string;
  description: string;
}

const ALARMS = {
  STOP: {
    title: 'Zatrzymanie',
    description: 'Przycisk STOP wciśnięty albo przerwany obwód NC. Napęd zatrzymany, szczęki pozostają zaciśnięte. RESET po zwolnieniu przycisku prowadzi do bazowania.',
  },
  DOOR: {
    title: 'Osłona otwarta',
    description: 'Czujnik osłony S6 zgłosił otwarcie poza stanem oczekiwania. Napęd zatrzymany, zasilanie odcina także przekaźnik K1. RESET po zamknięciu osłony prowadzi do bazowania.',
  },
  TIMEOUT: {
    title: 'Przekroczony czas etapu',
    description: 'Etap trwał dłużej niż limit: siłowniki 5 s, dojazd 60 s, naciąg 30 s, powroty płyty 90 s.',
  },
  OVERLOAD: {
    title: 'Przeciążenie',
    description: 'Siła na płycie przekroczyła 1600 N. Napęd zatrzymany.',
  },
  SENSOR: {
    title: 'Brak próbek czujnika siły',
    description: 'Czujnik siły nie podał próbki dłużej niż 50 ms w ruchu płyty lub przed impulsem Y3. Ten sam alarm pojawia się bez kalibracji: wyślij ZERO, CAL ze znaną siłą i RESET.',
  },
  BAD_CONTACT: {
    title: 'Oparcie prętów poza zakresem',
    description: 'Pręty oparły się o popychacze poza zakresem 190 ± 10 mm albo nie wykryto oparcia.',
  },
  BAD_STROKE: {
    title: 'Niepoprawny skok naciągu',
    description: 'Droga od oparcia do S2 jest poza zakresem 43,3 ± 3 mm albo krańcówka S2 nie zadziałała.',
  },
  SPRING_SLOPE: {
    title: 'Nachylenie F(x) poza tolerancją',
    description: 'Nachylenie charakterystyki siły odbiega od oczekiwanego o więcej niż 10%; prawdopodobny brak sprężyny. Naciąg przerwany.',
  },
  SPRING_FORCE: {
    title: 'Siła szczytowa poza tolerancją',
    description: 'Siła szczytowa odbiega od oczekiwanej o więcej niż 8%. Zaczepy były już zatrzaśnięte, więc sterownik najpierw wykonuje rozładowanie.',
  },
  ARM_FAILED: {
    title: 'Uzbrojenie nieudane',
    description: 'Siła resztkowa po cofnięciu płyty wynosi co najmniej 20 N w obu próbach; zaczep nie zatrzasnął się. Sterownik wykonał kontrolowane rozładowanie.',
  },
  NO_SUPPORT: {
    title: 'Brak podparcia popychaczy',
    description: 'Przy S2 siła podparcia jest mniejsza niż 20 N albo nie są spełnione warunki impulsu Y3. Impuls nie został wysłany.',
  },
  RELEASE_FAILED: {
    title: 'Zaczep nie zwolnił sprężyny',
    description: 'Po 2 impulsach Y3 siła na prętach nie osiągnęła 92% siły naciągniętych sprężyn, więc co najmniej jeden zaczep nadal trzyma. Płyta stoi przy S2 i podpiera popychacze, szczęki są zaciśnięte. Nie zdejmuj kotwicy: RESET wsuwa zawleczkę i cofa płytę, potem można ponowić DISCHARGE.',
  },
} satisfies Record<string, AlarmInfo>;

export type KnownAlarmCode = keyof typeof ALARMS;

export const KNOWN_ALARM_CODES = Object.keys(ALARMS) as KnownAlarmCode[];

export function alarmInfo(code: string): AlarmInfo {
  return (ALARMS as Record<string, AlarmInfo>)[code] ?? { title: `Alarm ${code}`, description: 'Kod spoza listy znanych alarmów; opis niedostępny.' };
}
