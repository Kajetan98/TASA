import { describe, expect, it } from 'vitest';
import { LineSplitter } from '../src/protocol/lineSplitter';
import { anchorCommand, parseAnchorLine } from '../src/protocol/anchorFrames';
import { parseStationLine } from '../src/protocol/stationFrames';

describe('LineSplitter', () => {
  it('składa linie z fragmentów i rozdziela kilka linii w jednym fragmencie', () => {
    const s = new LineSplitter();
    expect(s.push('{"a":1')).toEqual([]);
    expect(s.push('}\r\n{"b":2}\n{"c"')).toEqual(['{"a":1}', '{"b":2}']);
    expect(s.push(':3}\n\n')).toEqual(['{"c":3}']);
  });

  it('odrzuca linię dłuższą niż limit', () => {
    const s = new LineSplitter(10);
    s.push('x'.repeat(20));
    expect(s.overflows).toBe(1);
    expect(s.push('ok\n')).toEqual(['ok']);
  });
});

describe('parser ramek modułu kotwicy', () => {
  it('parsuje telemetry z polami opcjonalnymi', () => {
    const r = parseAnchorLine('{"type":"telemetry","seq":5,"t_us":1000,"acc":[0,0.1,0.99],"hs":63,"he":0,"disk":0,"pin":1}');
    expect(r.ok).toBe(true);
    if (r.ok && r.frame.type === 'telemetry') {
      expect(r.frame.hs).toBe(63);
      expect(r.frame.pin).toBe(1);
      expect(r.frame.tilt).toBeNull();
      expect(r.frame.acc).toEqual([0, 0.1, 0.99]);
    }
  });

  it('telemetry bez pola pin daje pin = null', () => {
    const r = parseAnchorLine('{"type":"telemetry","t_us":1,"hs":0,"he":63,"disk":1}');
    expect(r.ok && r.frame.type === 'telemetry' && r.frame.pin).toBeNull();
  });

  it('parsuje zdarzenia hall, disk, imu_peak', () => {
    const h = parseAnchorLine('{"type":"event","seq":1,"t_us":2000,"src":"hall","ch":3,"pos":"start","val":0}');
    expect(h.ok && h.frame.type === 'event' && h.frame.ch).toBe(3);
    const d = parseAnchorLine('{"type":"event","t_us":2500,"src":"disk","val":1}');
    expect(d.ok && d.frame.type === 'event' && d.frame.src).toBe('disk');
    const p = parseAnchorLine('{"type":"event","t_us":2400,"src":"imu_peak","val":38.5}');
    expect(p.ok && p.frame.type === 'event' && p.frame.val).toBe(38.5);
  });

  it('parsuje status, window, hello, ack', () => {
    expect(parseAnchorLine('{"type":"status","t_us":1,"vbat":3.9,"rssi":-60}').ok).toBe(true);
    const w = parseAnchorLine('{"type":"window","t_us":9,"id":1,"ch":"az","t0_us":100,"dt_us":100,"n":4,"i":2,"v":[1,2]}');
    expect(w.ok).toBe(true);
    expect(parseAnchorLine('{"type":"hello","t_us":0,"dev":"X","proto":1}').ok).toBe(true);
    expect(parseAnchorLine('{"type":"ack","t_us":0,"cmd":"rearm","ok":true}').ok).toBe(true);
  });

  it('odrzuca ramki niepoprawne', () => {
    const bad = [
      'nie json',
      '[1,2]',
      '{"type":"telemetry","hs":63,"he":0,"disk":0}', // brak t_us
      '{"type":"telemetry","t_us":1.5,"hs":63,"he":0,"disk":0}', // t_us niecałkowite
      '{"type":"telemetry","t_us":1,"hs":64,"he":0,"disk":0}', // maska poza zakresem
      '{"type":"telemetry","t_us":1,"hs":1,"he":0,"disk":2}',
      '{"type":"telemetry","t_us":1,"hs":1,"he":0,"disk":0,"acc":[1,2]}',
      '{"type":"event","t_us":1,"src":"hall","ch":7,"pos":"start","val":0}',
      '{"type":"event","t_us":1,"src":"hall","ch":1,"pos":"mid","val":0}',
      '{"type":"event","t_us":1,"src":"laser","val":0}',
      '{"type":"window","t_us":1,"id":1,"ch":"az","t0_us":0,"dt_us":100,"n":2,"i":1,"v":[1,2]}',
      '{"type":"xyz","t_us":1}',
    ];
    for (const b of bad) expect(parseAnchorLine(b).ok, b).toBe(false);
  });

  it('tworzy polecenia JSON', () => {
    expect(anchorCommand('rearm')).toBe('{"cmd":"rearm"}');
    expect(anchorCommand('ping', 3)).toBe('{"cmd":"ping","id":3}');
  });
});

describe('parser wierszy stacji', () => {
  it('LOG: t_ms,STAN,x,F z nazwą stanu', () => {
    expect(parseStationLine('12340,COCK,201.35,512.7')).toEqual({ kind: 'log', tMs: 12340, state: 'COCK', x: 201.35, F: 512.7 });
    expect(parseStationLine('99,ABORT_RETRACT,-0.00,-0.4')).toMatchObject({ kind: 'log', state: 'ABORT_RETRACT', F: -0.4 });
    expect(parseStationLine('99,D_RELEASE,233.16,nan')).toMatchObject({ kind: 'log', F: null });
    expect(parseStationLine('99,NOWY_STAN,1,2')).toMatchObject({ kind: 'log', state: 'NOWY_STAN' });
  });

  it('STATUS nie jest mylony ze zgłoszeniem alarmu', () => {
    expect(parseStationLine('IDLE NONE armed=1 latched=1 x=0.00 F=0.3')).toEqual({ kind: 'status', state: 'IDLE', fault: null, armed: true, latched: true, x: 0, F: 0.3 });
    expect(parseStationLine('FAULT RELEASE_FAILED armed=1 latched=1 x=233.40 F=1155.0')).toMatchObject({ kind: 'status', state: 'FAULT', fault: 'RELEASE_FAILED' });
  });

  it('alarm z ostrzeżeniem o zaczepach i bez', () => {
    expect(parseStationLine('FAULT RELEASE_FAILED (zaczepy moga byc zatrzasniete)')).toMatchObject({ kind: 'alarm', code: 'RELEASE_FAILED', latched: true });
    expect(parseStationLine('FAULT SPRING_SLOPE')).toMatchObject({ kind: 'alarm', code: 'SPRING_SLOPE', latched: false });
    expect(parseStationLine('FAULT NOWY_KOD')).toMatchObject({ kind: 'alarm', code: 'NOWY_KOD' });
  });

  it('komunikaty tekstowe i stałe kalibracji', () => {
    for (const l of ['BRAK KALIBRACJI SILY: ZERO, CAL <N>, potem RESET', 'BLAD: brak NAU7802', 'ODRZUCONO: plyta w ruchu', 'START odrzucony: kotwica ma napiete sprezyny, uzyj DISCHARGE']) {
      expect(parseStationLine(l), l).toEqual({ kind: 'notice', text: l });
    }
    expect(parseStationLine('kForceNPerCount=0.00023842')).toEqual({ kind: 'calib', name: 'kForceNPerCount', value: '0.00023842' });
    expect(parseStationLine('cokolwiek').kind).toBe('text');
  });

  it('wiersz IO (proponowane rozszerzenie)', () => {
    const io = parseStationLine('IO S=00111100 Y=10001 M=1');
    expect(io).toMatchObject({ kind: 'io', io: { S1: false, S3: true, S6: true, STOP: false, Y1A: true, Y1B: false, Y3: true, M1: true } });
  });
});
