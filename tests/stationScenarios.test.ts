import { describe, expect, it } from 'vitest';
import type { StationCycle } from '../src/domain/stationAnalysis';
import { StationModel } from '../src/domain/stationModel';
import { StationPolicy } from '../src/domain/stationPolicy';
import { parseStationLine } from '../src/protocol/stationFrames';
import { checkOutcome, isSettled, ScenarioDriver, STATION_SCENARIOS, scenarioById } from '../src/sim/stationScenarios';
import { cycleResultLabel } from '../src/store/trials';

/**
 * Pełna ścieżka aplikacji: symulator → wiersze tekstowe → parser → model. LOG i STATUS wysyła
 * StationPolicy, a operator działa wyłącznie na obserwacji z odebranych wierszy.
 */
function run(id: string, ioLines: boolean) {
  const sc = scenarioById(id)!;
  const drv = new ScenarioDriver(sc, { ioLines });
  const model = new StationModel();
  const policy = new StationPolicy(0);
  const cycles: StationCycle[] = [];
  const auto: string[] = [];
  const notices: string[] = [];
  let step = 0;
  let changesAtStep = 0;
  let settled = false;
  for (let t = 0; t < 900_000 && !settled; t += 20) {
    const doorWasClosed = drv.sim.s6;
    for (const l of drv.advance(20)) {
      const r = model.consume(parseStationLine(l));
      if (r.row) policy.noteRow(t);
      if (r.closedCycle) cycles.push(r.closedCycle);
      if (r.notice) notices.push(r.notice);
    }
    for (const c of policy.poll(t, model.needStatus, model.stateChanges)) {
      auto.push(c);
      drv.sim.command(c);
    }
    const o = model.observation();
    const op = sc.operator[step];
    if (op && model.stateChanges >= changesAtStep && op.when(o) && (op.command !== 'RESET' || doorWasClosed)) {
      drv.sim.command(op.command === 'CAL' ? 'CAL 100.0' : op.command);
      // ZERO i CAL nie zmieniają stanu sterownika
      changesAtStep = model.stateChanges + (op.command === 'ZERO' || op.command === 'CAL' ? 0 : 1);
      step++;
    }
    settled = step === sc.operator.length && model.stateChanges >= changesAtStep && isSettled(o) && o.stillMs > 3000;
  }
  return { sc, drv, model, cycles, settled, auto, notices };
}

describe('scenariusze stacji przez parser i model', () => {
  for (const s of STATION_SCENARIOS) {
    for (const io of [true, false]) {
      it(`${s.id} ${s.name}${io ? '' : ' (firmware bez wierszy IO)'}`, () => {
        const { drv, model, settled } = run(s.id, io);
        expect(settled, `nie osiągnięto stanu ustalonego: ${JSON.stringify(model.observation())}`).toBe(true);
        for (const c of checkOutcome(s.expected, model.observation())) {
          if (!io && c.label === 'Impulsy Y3') expect(c.ok).toBeNull();
          else expect(c.ok, `${c.label}: oczekiwano ${c.expected}, jest ${c.observed}`).toBe(true);
        }
        expect(drv.sim.safe).toBe(true);
      });
    }
  }

  it('T1: wyniki dopasowania i czas cyklu zgodne z pracą', () => {
    const { cycles } = run('T1', true);
    expect(cycles).toHaveLength(1);
    const c = cycles[0];
    const a = c.attempts[0];
    expect(cycleResultLabel(c)).toBe('UZBROJONA');
    expect(a.fit!.slope).toBeCloseTo(25.6, 1);
    expect(Math.abs(a.peakF! - 1380)).toBeLessThan(6);
    expect(Math.abs(a.residualF!)).toBeLessThan(2);
    expect(Math.abs(c.endT! - c.startT - 63)).toBeLessThan(0.5);
    expect(c.stagesVisited).toEqual([1, 2, 3, 4, 5, 6]);
    expect(c.partial).toBe(false);
  });

  it('T2: przerwanie w etapie 9, nachylenie ok. 21,3 N/mm', () => {
    const { cycles } = run('T2', true);
    const c = cycles[0];
    expect(c.stagesVisited).toEqual([1, 2, 3, 4, 9]);
    expect(c.alarms.map((a) => a.code)).toEqual(['SPRING_SLOPE']);
    expect(Math.abs(c.attempts[0].fit!.slope - 21.33)).toBeLessThan(0.3);
    expect(c.attempts[0].slopeOk).toBe(false);
    expect(cycleResultLabel(c)).toBe('PRZERWANE, SPRĘŻYNY ZWOLNIONE');
  });

  it('T3: druga próba z nachyleniem jednej sprężyny, potem rozładowanie', () => {
    const { cycles } = run('T3', true);
    const c = cycles[0];
    expect(c.attempts).toHaveLength(2);
    expect(Math.abs(c.attempts[0].residualF! - 210)).toBeLessThan(5);
    expect(c.attempts[1].expectedSlope).toBeCloseTo(25.6 / 6, 6);
    expect(c.attempts[1].slopeOk).toBe(true);
    expect(c.stagesVisited).toEqual([1, 2, 3, 4, 5, 7, 8]);
    expect(c.y3Pulses).toBe(1);
    expect(cycleResultLabel(c)).toBe('NIEUDANE, ROZŁADOWANA');
  });

  it('T9: alarm RELEASE_FAILED zapisany w rekordzie rozładowania z ostrzeżeniem o zaczepach', () => {
    const { cycles, model } = run('T9', true);
    expect(cycles.map((c) => c.kind)).toEqual(['uzbrojenie', 'rozładowanie', 'rozładowanie']);
    const failed = cycles[1];
    expect(failed.alarms.map((a) => a.code)).toEqual(['RELEASE_FAILED']);
    expect(failed.latchedWarning).toBe(true);
    expect(failed.y3Pulses).toBe(2);
    expect(cycleResultLabel(failed)).toBe('ROZŁADOWANIE PRZERWANE');
    expect(cycleResultLabel(cycles[2])).toBe('ROZŁADOWANA');
    expect(model.activeAlarm).toBeNull();
  });

  it('po RELEASE_FAILED i RESET kotwica nie jest zgłaszana jako uzbrojona, ale zaczepy nadal mogą trzymać', () => {
    const drv = new ScenarioDriver(scenarioById('T9')!, { ioLines: false });
    const model = new StationModel();
    const until = (state: string) => {
      for (let i = 0; i < 20_000 && !(drv.sim.core.state === state && drv.sim.stateMs > 500); i++) drv.advance(20);
      drv.sim.command('STATUS');
      for (const l of drv.sim.drain()) model.consume(parseStationLine(l));
      return [model.armed, model.latched];
    };
    until('IDLE');
    drv.sim.command('START');
    drv.advance(100);
    expect(until('IDLE')).toEqual([true, true]);
    drv.sim.command('DISCHARGE');
    drv.advance(100);
    expect(until('FAULT')).toEqual([false, true]);
    expect(model.activeAlarm).toBe('RELEASE_FAILED');
    drv.sim.command('RESET');
    drv.advance(100);
    expect(until('IDLE')).toEqual([false, true]);
  });

  it('T14: zanik zasilania zamyka rekord jako niezakończony, a LOG jest włączany ponownie', () => {
    const { cycles, auto } = run('T14', true);
    expect(cycles.map(cycleResultLabel)).toEqual(['NIEZAKOŃCZONE']);
    expect(cycles[0].partial).toBe(true);
    expect(auto.filter((c) => c === 'LOG').length).toBeGreaterThanOrEqual(2);
  });

  it('K: stałe kalibracji są odczytane z odpowiedzi ZERO i CAL', () => {
    const { model, notices } = run('K', false);
    expect(notices[0]).toMatch(/^BRAK KALIBRACJI/);
    expect(Number(model.calib.kForceZeroCounts)).toBeGreaterThan(0);
    expect(model.calib.kForceNPerCount).toMatch(/^0\.000\d{5}$/);
  });
});

describe('StationPolicy', () => {
  it('nie wysyła LOG, gdy wiersze przychodzą, i nie przekracza limitu prób', () => {
    const p = new StationPolicy(0);
    p.noteRow(500);
    expect(p.poll(1200, false, 0)).toEqual([]);
    expect(p.poll(2400, false, 0)).toEqual([]); // przerwa krótsza niż LOG_LOST_WAIT_MS (np. ZERO)
    expect(p.poll(2600, false, 0)).toEqual(['LOG']);
    expect(p.poll(2700, false, 0)).toEqual([]);
    const q = new StationPolicy(0);
    let n = 0;
    for (let t = 0; t < 60_000; t += 100) n += q.poll(t, false, 0).length;
    expect(n).toBe(3);
    expect(q.logFailed).toBe(true);
  });
});
