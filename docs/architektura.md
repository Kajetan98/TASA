# Architektura TASA Monitor

Aplikacja statyczna (Vite + React + TypeScript), bez serwera. Build tworzy jeden plik `dist/index.html` ze skryptem, stylami i czcionkami, który działa także otwarty z dysku. Dane trafiają do przeglądarki przez wymienny transport, są parsowane do ramek, przetwarzane w warstwie domenowej i wyświetlane w panelach. Rekordy prób są zapisywane w IndexedDB.

```
 Transport (Web Serial | Web Bluetooth | WebSocket | Symulator)
        │  tekst (fragmenty linii)
        ▼
 LineSplitter ── linie ──► parser kotwicy (JSON)   parser stacji (LOG, STATUS, FAULT, IO)
                                   │                          │
                                   ▼                          ▼
                     AnchorModel (stan, IMU, łącze,   StationModel (etap, F(x), I/O,
                     detektor zdarzenia)              alarmy, analiza naciągu)
                                   │                          │
                                   └──────────► store ◄───────┘
                                                  │
                    panele: Stan kotwicy, Aktywacja, Stacja uzbrajania, Rejestr prób, Połączenia
                                                  │
                                       IndexedDB (rekordy prób), eksport CSV/JSON
```

## Struktura katalogów

```
docs/                    protokół, architektura, scenariusze testowe
src/
  config/tasa.ts         wszystkie stałe sprzętowe i progi; "do potwierdzenia" przy wartościach niepodanych w pracy
  protocol/
    lineSplitter.ts      składanie linii z fragmentów (BLE dzieli linie na powiadomienia)
    anchorFrames.ts      typy i parser ramek modułu kotwicy
    stationFrames.ts     parser wierszy sterownika stacji
  transport/
    Transport.ts         interfejs wspólny
    webSerial.ts         Web Serial API
    webBluetooth.ts      Web Bluetooth, Nordic UART Service (XIAO ESP32-S3)
    webSocket.ts         WebSocket
    simulator.ts         transport podłączony do symulatora
  sim/
    rng.ts               generator pseudolosowy z ziarnem (powtarzalne przebiegi)
    firmwareConfig.ts    parametry programu sterownika (kopia src/config.h)
    stationCore.ts       maszyna stanów sterownika (przeniesiony station.cpp)
    stationSim.ts        model mechaniki (sim_hal.h) i terminal sterownika (main.cpp)
    stationScenarios.ts  scenariusze T1–T14 i kalibracja, z oczekiwanym wynikiem
    anchorSim.ts         model modułu: zrzut, szczyt IMU, obrót tarczy, zwolnienie popychaczy
  domain/
    stats.ts             średnia, odchylenie standardowe, prosta MNK
    anchorState.ts       wyznaczanie stanu kotwicy z czujników
    activation.ts        detekcja zdarzenia, okno danych, obliczenia rozrzutu
    stationModel.ts      stan stacji z odebranych wierszy
    stationPolicy.ts     automatyczne LOG i STATUS
    stationAnalysis.ts   analiza naciągu: nachylenie, siła szczytowa, siła resztkowa, rozpoznanie cyklu
    alarms.ts            kody alarmów i opisy po polsku
  store/                 stan aplikacji (zustand), modele źródeł, rejestr prób (IndexedDB)
  export/                CSV (format PL i międzynarodowy) i JSON
  ui/                    komponenty i panele
```

## Zasady

1. Stan wyświetlany pochodzi z odebranych ramek. Gdy ramka jest starsza niż 500 ms, wartość jest oznaczona jako nieaktualna, a przyciski poleceń stacji są zablokowane.
2. Czasy zdarzeń kotwicy pochodzą z mikrokontrolera (`t_us`). Czas przeglądarki służy tylko do pomiaru wieku ostatniej ramki.
3. Aplikacja wysyła wyłącznie polecenia z listy sterownika. Blokady bezpieczeństwa realizuje sterownik i sprzęt.
4. Symulator jest podłączony jak sprzęt: generuje te same linie tekstowe, które przechodzą przez parsery. Dzięki temu tryb symulacji sprawdza całą ścieżkę danych.
5. Stałe niepodane w pracy są w jednym pliku `src/config/tasa.ts` z komentarzem "do potwierdzenia".

## Przepływ danych przy zdarzeniu wyzwolenia

1. Ramki kotwicy trafiają do bufora kołowego (domyślnie 10 s czasu mikrokontrolera).
2. Zbocze `disk` 0 → 1 otwiera rejestrację: aplikacja kopiuje ramki z okresu `pre` przed zboczem i zbiera ramki do `post` po zboczu oraz porcje okna `window`.
3. Po zamknięciu okna (czas mikrokontrolera lub limit czasu oczekiwania na porcje) liczone są wyniki i zapisywany jest rekord próby typu "zrzut".

## Rozpoznawanie cyklu uzbrajania

Rekord próby otwiera pierwszy wiersz LOG z etapem 1–9. Cykl zaczynający się od etapu 8 jest rozładowaniem, pozostałe są uzbrojeniem. Rekord zamyka powrót sterownika do `IDLE` albo alarm `FAULT`. Rekord jest oznaczany jako niezakończony po ponownym uruchomieniu sterownika (czas `t_ms` się cofa), rozłączeniu i zmianie scenariusza symulacji.

Rekord zawiera wiersze LOG, alarmy, impulsy Y3 (jeżeli sterownik wysyła wiersze IO) oraz dla każdej próby naciągu: dopasowanie prostej F(x) metodą najmniejszych kwadratów z tymi samymi granicami co w sterowniku (od 3 mm do 1,5 mm przed końcem skoku), siłę szczytową ze średniej ok. 100 ms, skok i siłę resztkową. Oczekiwane nachylenie w ponowionej próbie wynika z siły resztkowej poprzedniej próby (209,6 N na niezatrzaśnięty zaczep).

## Zgodność symulatora z programem sterownika

Symulator stacji jest przeniesieniem programu sterownika na TypeScript, a nie osobnym modelem. Dwa testy porównują go z oryginałem:

- `tests/firmwareParity.test.ts`: przejścia stanów w scenariuszach T1–T14 z programu w C++ (`tests/fixtures/firmware_transitions.json`, bez szumu czujnika). Wymagana jest ta sama kolejność stanów, czas przejścia z dokładnością do 20 ms i położenie do 0,06 mm.
- `tests/firmwareTerminal.test.ts`: zapis terminala z `main.cpp` skompilowanego z atrapą płytki (`tests/fixtures/firmware_terminal.log`).

Po zmianie w programie sterownika trzeba przenieść ją do `src/sim/firmwareConfig.ts` lub `src/sim/stationCore.ts` i wygenerować pliki odniesienia od nowa.

## Ocena scenariuszy w trybie symulacji

Panel stacji porównuje wynik z oczekiwanym, gdy wykonano wszystkie kroki operatora, sterownik zmienił stan po ostatnim poleceniu, jest w `IDLE` lub `FAULT`, a płyta stoi od 1 s. Porównanie korzysta wyłącznie z odebranych wierszy.
