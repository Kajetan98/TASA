# TASA Monitor

Aplikacja webowa do monitorowania stanu, działania i aktywacji kotwicy TASA (Tensegrity Automatic System for Anchoring, nazwa robocza Tensinigryt) oraz stacji uzbrajania. Dotyczy demonstratora i stanowiska badawczego; wersja lotna kotwicy nie ma elektroniki.

Dwa źródła danych:

- moduł pomiarowy kotwicy (STM32, IMU, 12 czujników Halla, czujnik tarczy) połączony przez Bluetooth LE z XIAO ESP32-S3,
- sterownik stacji uzbrajania (STM32 Nucleo-L476RG) przez USB-serial, w formacie wierszy programu sterownika.

Aplikacja jest statyczną stroną (Vite + React + TypeScript) bez serwera. Rekordy prób są przechowywane w przeglądarce (IndexedDB).

## Uruchomienie

Plik `index.html` w katalogu głównym jest plikiem źródłowym: otwarty bezpośrednio w przeglądarce pokazuje tylko komunikat z instrukcją. Aplikację uruchamia się na jeden z trzech sposobów:

- serwer deweloperski (`npm run dev`),
- zbudowany plik `dist/index.html` (`npm run build`), który zawiera skrypt, style i czcionki i otwiera się dwuklikiem w Chrome lub Edge, także bez internetu,
- GitHub Pages (opis niżej).

Wymagany Node.js 20 lub nowszy (sprawdzone na 22).

```bash
npm install
```

```bash
npm run dev
```

Strona działa pod adresem http://localhost:5173. Web Serial i Web Bluetooth wymagają Chrome lub Edge oraz adresu `localhost` albo `https`.

```bash
npm run build
```

Wynik to jeden plik `dist/index.html` (ok. 640 kB). Można go otworzyć z dysku albo serwować dowolnym serwerem plików, np.:

```bash
npm run preview
```

### Gotowy plik w repozytorium

`TASA_Monitor.html` w katalogu głównym to zbudowana aplikacja w jednym pliku: można ją pobrać i otworzyć dwuklikiem. Gdy serwer statyczny poda plik źródłowy `index.html` (np. GitHub Pages w trybie "Deploy from a branch"), strona sama przechodzi na `TASA_Monitor.html`. Po zmianach w kodzie plik odświeża polecenie:

```bash
npm run build:standalone
```

### GitHub Pages

Workflow `.github/workflows/pages.yml` buduje i publikuje stronę po każdym pushu na `main` (lub ręcznie z zakładki Actions). Jednorazowo trzeba włączyć Pages: Settings → Pages → Source: GitHub Actions (ustawienie "Deploy from a branch" serwuje plik źródłowy i strona się nie uruchomi). Workflow publikuje też z gałęzi `claude/awesome-darwin-q3xlas`; jeśli deployment jest odrzucony, dopuść gałąź w Settings → Environments → github-pages → Deployment branches. Strona będzie pod adresem `https://<użytkownik>.github.io/TASA/`. Web Serial i Web Bluetooth działają na tej stronie, bo jest serwowana przez https.

Testy jednostkowe (Vitest):

```bash
npm test
```

## Tryb symulacji

Sprzęt jeszcze nie działa, więc każde źródło można połączyć z symulatorem. Symulator wysyła te same linie tekstowe co sprzęt, a aplikacja przetwarza je tym samym parserem.

1. W panelu "Stan kotwicy" kliknij "Połącz z symulatorem" (moduł kotwicy), w panelu "Stacja uzbrajania" tak samo (sterownik stacji). Nagłówek pokazuje oznaczenie "Symulacja".
2. W panelu "Połączenia" ustaw tempo czasu symulacji (1×, 5×, 20×, 50×). Pełny cykl uzbrajania trwa ok. 63 s czasu symulacji.
3. Stacja: wybierz scenariusz T1–T14 lub K w ramce "Scenariusz symulacji" i wykonaj kroki operatora (START, RESET, DISCHARGE, ZERO, CAL) przyciskami w panelu poleceń. Zdarzenia środowiska (otwarcie osłony, usterka czujnika) wykonuje symulator. Po zatrzymaniu płyty ramka pokazuje porównanie wyniku z oczekiwanym.
4. Kotwica: w panelu "Aktywacja" ustaw parametry zrzutu (wysokość, rozrzut zadany, opóźnienie kontakt → tarcza, czas skoku, przechył, zablokowany popychacz) i kliknij "Zrzut". Po zrzucie kotwicę trzeba ponownie uzbroić przyciskiem "Uzbrój kotwicę ponownie".
5. Test utraty łączności: w panelu "Połączenia" zaznacz "Przerwij łącze". Po 500 ms bez ramki pojawia się komunikat, a przyciski poleceń stacji są zablokowane.

| Scenariusz | Opis | Oczekiwany wynik |
|---|---|---|
| T1 | uzbrajanie bez usterek | `IDLE`, uzbrojona, nachylenie 25,6 N/mm, siła resztkowa < 20 N |
| T2 | brak jednej sprężyny | przerwanie w etapie 4, etap 9, `SPRING_SLOPE` |
| T3 | trwale niezatrzaśnięty zaczep | 2 próby, rozładowanie, `ARM_FAILED` |
| T4 | przejściowa usterka zaczepu | uzbrojona w 2. próbie |
| T5 | otwarcie osłony w trakcie naciągu | `DOOR`, po RESET bazowanie |
| T6a, T6b | utrata czujnika siły; przeciążenie | `SENSOR`; `OVERLOAD` |
| T7 | rozładowanie na rozkaz (B11) | jeden impuls Y3, `IDLE`, brak alarmu |
| T8 | siła szczytowa poza tolerancją | rozładowanie, `SPRING_FORCE` |
| T9 | zaczep nie zwalnia sprężyny | `RELEASE_FAILED` po 2 impulsach Y3, po RESET ponowne rozładowanie |
| T10 | otwarcie osłony po uzbrojeniu | `DOOR`, po RESET nadal uzbrojona |
| T11 | przytrzymany przycisk START | jeden cykl, brak samoczynnego powtórzenia |
| T12 | awaria krańcówki S2 | `BAD_STROKE`, po RESET zgłoszone napięte sprężyny |
| T13 | utrata czujnika siły przed Y3 | `SENSOR`, brak impulsu Y3 |
| T14 | zanik zasilania w trakcie naciągu | wolne cofnięcie do S1, `IDLE` |
| K | pierwsze uruchomienie z kalibracją | `SENSOR`, po ZERO, CAL i RESET `IDLE` |

Scenariusze T1–T14 pochodzą z testów programu sterownika (`test/run_tests.cpp`; T0 dotyczy generatora impulsów i nie ma odpowiednika w aplikacji). Symulator stacji jest przeniesieniem tego programu i jego modelu mechaniki, a testy porównują go z wersją w C++. Parametry symulatora kotwicy (szczyt przyspieszenia, czas impulsu) są założeniami opisanymi w `src/sim/anchorSim.ts`.

## Podłączenie stacji uzbrajania przez USB

1. Podłącz Nucleo-L476RG kablem USB (port ST-LINK). Płytka udostępnia wirtualny port szeregowy.
2. Na Linuksie użytkownik musi mieć prawo dostępu do portu (zwykle grupa `dialout`).
3. W panelu "Połączenia" wybierz "USB (Web Serial)" dla sterownika stacji i kliknij "Połącz", a następnie wskaż port w oknie przeglądarki.
4. Prędkość portu wynosi 115200 b/s. Po połączeniu aplikacja sama włącza tryb LOG (wiersz co 20 ms), bo po starcie sterownika jest on wyłączony. Brak wiersza dłużej niż 500 ms blokuje przyciski poleceń.
5. Przy pierwszym uruchomieniu sterownik zgłasza `SENSOR`, bo czujnik siły nie jest skalibrowany. Wyślij ZERO przy nieobciążonym czujniku, CAL przy znanej sile, a potem RESET. Stałe kalibracji pokazane w panelu poleceń wpisz do `src/config.h` programu sterownika.
6. Lampki S1–S6 i wyjść działają po uzupełnieniu `main.cpp` opisanym w [docs/protokol.md](docs/protokol.md), B.5. Bez niego pokazują "brak".

Aplikacja wysyła wyłącznie polecenia z listy sterownika: `START`, `DISCHARGE`, `RESET`, `STATUS`, `ZERO`, `CAL <siła>`, `LOG`. START i DISCHARGE wymagają potwierdzenia w oknie z bieżącym stanem S3–S6. Blokady (osłona S6, STOP, przekaźnik K1, warunki zwolnienia Y3) realizują sterownik i sprzęt; aplikacja nie ma poleceń omijających blokady ani trybu sterowania wyjściami.

## Podłączenie modułu kotwicy przez Bluetooth

Moduł udostępnia profil Nordic UART Service na XIAO ESP32-S3 (usługa `6E400001-B5A3-F393-E0A9-E50E24DCCA9E`, nazwa urządzenia z prefiksem `TASA`, do potwierdzenia). W panelu "Połączenia" wybierz "Bluetooth LE (XIAO ESP32-S3)" i wskaż urządzenie. Na Linuksie Web Bluetooth wymaga włączenia flagi w przeglądarce. Ten sam format linii działa przez USB (XIAO USB CDC) i WebSocket (mostek radiowy lub przyszły mostek Python).

## Format ramek

Pełny opis: [docs/protokol.md](docs/protokol.md).

Moduł kotwicy wysyła jeden obiekt JSON w linii. Znaczniki czasu `t_us` nadaje mikrokontroler; rozrzut chwil zwolnienia i opóźnienia aplikacja liczy wyłącznie z tych znaczników, nie z czasu odbioru ramek.

```json
{"type":"telemetry","seq":1042,"t_us":20845123,"acc":[0.012,-0.034,0.998],"hs":63,"he":0,"disk":0,"pin":1}
{"type":"event","seq":1043,"t_us":20845991,"src":"hall","ch":3,"pos":"start","val":0}
{"type":"status","seq":1100,"t_us":21000000,"vbat":3.87,"rssi":-62,"fw":"0.1.0","err":0,"cap":1}
{"type":"window","seq":1201,"t_us":21500000,"id":7,"ch":"az","t0_us":20795120,"dt_us":100,"n":2000,"i":0,"v":[1.01,0.99]}
```

Sterownik stacji wysyła wiersze LOG z nazwą stanu, odpowiedź na STATUS i alarmy:

```
12340,COCK,201.35,512.7
IDLE NONE armed=1 latched=1 x=0.00 F=0.3
FAULT RELEASE_FAILED (zaczepy moga byc zatrzasniete)
```

## Panele

- Stan kotwicy: stan logiczny (ROZBROJONA, UZBROJONA, UZBROJONA Z ZAWLECZKĄ, WYZWOLONA, NIEPEŁNE WYZWOLENIE oraz BRAK DANYCH i NIEOKREŚLONY), widok z góry z 6 rurami i 12 czujnikami Halla, przyspieszenie osiowe na żywo, przechył z alarmem przy 28,8°, akumulator, RSSI, wiek ostatniej ramki.
- Aktywacja: automatyczna rejestracja po obrocie tarczy (okno ramek przed i po zdarzeniu oraz okno szybkie z modułu), oś czasu kontakt → tarcza → START/KONIEC P1–P6, opóźnienie kontakt → tarcza, rozrzut max−min, odchylenie standardowe, czasy skoku i prędkości, oznaczenie popychaczy bez KONIEC.
- Stacja uzbrajania: diagram GRAFCET 0–9 z etapem aktywnym oraz bazowaniem, zwolnieniem szczęk i alarmem, stan kotwicy z STATUS (uzbrojona, napięte sprężyny), wykres F(x) z charakterystyką oczekiwaną, pasem ±10% i liniami 20 N i 1600 N, lampki S1–S6, STOP, START, M1, Y1A–Y3, stałe kalibracji, lista alarmów z opisem po polsku, polecenia.
- Rejestr prób: rekord każdego cyklu uzbrajania, rozładowania i zrzutu z parametrami (badanie, wysokość, uwagi) i wynikami; eksport CSV i JSON.
- Połączenia: wybór transportu dla każdego źródła, ustawienia symulacji.

## Rejestr prób i eksport

- CSV podsumowania: jeden wiersz na próbę, kolumny zdefiniowane w `src/export/summaryColumns.ts`.
- CSV próby: komplet danych jednej próby w sekcjach (metadane, wyniki, próby naciągu, alarmy, wiersze LOG albo popychacze, zdarzenia, telemetria i okno szybkie).
- JSON: pełny rekord próby lub wszystkich prób.
- Format CSV "PL" (średnik, przecinek dziesiętny, znacznik BOM UTF-8) otwiera się w arkuszu z polskimi ustawieniami regionalnymi; format "międzynarodowy" używa przecinka i kropki.

W repozytorium nie ma pliku `Karta_Pomiarowa_Tensinigryt.xlsx`, więc kolumny podsumowania ułożono według programu badań (Tab. 34 pracy: B3, B3a, B3c, B10, B11). Po dodaniu pliku karty wystarczy dopasować etykiety i kolejność w `src/export/summaryColumns.ts`.

## Konfiguracja

Wszystkie stałe sprzętowe i progi są w `src/config/tasa.ts`, a parametry programu sterownika używane przez symulator w `src/sim/firmwareConfig.ts`. Wartości niepodane w pracy mają komentarz "do potwierdzenia", m.in.:

- prędkość portu szeregowego modułu kotwicy,
- częstotliwość telemetrii (50 Hz) i okna szybkiego (10 kHz), długości okien,
- odległość punktów przełączania czujników Halla (nominalnie 50 mm),
- progi akumulatora i RSSI, prefiks nazwy BLE.

## Struktura projektu

```
docs/            protokół ramek i architektura
src/config/      stałe sprzętowe (tasa.ts)
src/protocol/    składanie linii, parsery ramek kotwicy i stacji
src/transport/   Web Serial, Web Bluetooth (NUS), WebSocket, symulator
src/sim/         symulatory stacji (T1–T14) i modułu kotwicy
src/domain/      stan kotwicy, statystyki i MNK, rejestracja zdarzenia, analiza naciągu, model stacji
src/store/       stan aplikacji, rejestr prób (IndexedDB)
src/export/      CSV i JSON
src/ui/          komponenty i panele
tests/           testy Vitest
```

## Testy

91 testów obejmuje parsery (w tym niepoprawne ramki), wyznaczanie stanu kotwicy, statystyki i dopasowanie prostej MNK, obliczenia rozrzutu (zgodność z wartością zadaną w symulatorze), eksport CSV oraz stację: zgodność symulatora z programem sterownika w C++, odczyt zapisu jego terminala i scenariusze T1–T14 przez pełną ścieżkę symulator → parser → model, z wierszami IO i bez nich.

## Logotypy

`TASA.jfif` zwektoryzowano (potrace) do `src/assets/tasa-wordmark.svg`; nagłówek używa go jako maski, więc logo zmienia kolor w trybie ciemnym. `TASA_A.svg` jest ikoną strony (wbudowaną w `index.html`) i interaktywnym komponentem `src/ui/components/TasaMark.tsx`: najechanie skręca górny trójkąt pryzmatu tensegrity, kliknięcie odtwarza wyzwolenie (pręty układają się w gwiazdę zgodną z kierunkami sześciu grotów, groty wystrzeliwują, struktura wraca z tłumionymi drganiami). Przy ustawieniu "ogranicz ruch" animacja jest wyłączona.

## Licencja

MIT, patrz `LICENSE`.
