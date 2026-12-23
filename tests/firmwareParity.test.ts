import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ScenarioDriver, STATION_SCENARIOS } from '../src/sim/stationScenarios';

/**
 * Zgodność symulatora z programem sterownika. Plik odniesienia zawiera przejścia stanów programu
 * w C++ (station.cpp + sim_hal.h, bez szumu czujnika) w scenariuszach T1–T14.
 */

type Step = [ms: number, state: string, x: number, F: number];
interface Ref {
  steps: Step[];
  fault: string;
  armed: boolean;
  latched: boolean;
  y3: number;
  peak: number;
  slope: number;
  unsafe: number;
}
const REF = JSON.parse(readFileSync(new URL('./fixtures/firmware_transitions.json', import.meta.url), 'utf8')) as Record<string, Ref>;

function run(id: string) {
  const sc = STATION_SCENARIOS.find((s) => s.id === id)!;
  const drv = new ScenarioDriver(sc, { noiseN: 0, xBoot: 120 });
  const sim = drv.sim;
  const ops = sc.operator.map((o) => o.command);
  const steps: Step[] = [];
  let last: string = sim.core.state;
  let quiet = 0;
  for (let ms = 1; ms < 900_000 && quiet < 6000; ms++) {
    drv.advance(1);
    const c = sim.core;
    if (c.state !== last) {
      steps.push([sim.elapsedMs, c.state, c.positionMm, c.forceN]);
      last = c.state;
    }
    const op = ops[0];
    const ready =
      op === 'START' ? c.state === 'IDLE' && sim.s3 && sim.stateMs >= 500
      : op === 'DISCHARGE' ? c.state === 'IDLE' && c.latched && sim.stateMs >= 500
      : op === 'RESET' ? c.state === 'FAULT' && sim.stateMs >= 4000
      : false;
    if (ready) sim.command(ops.shift()!);
    quiet = ops.length === 0 && (c.state === 'IDLE' || c.state === 'FAULT') ? quiet + 1 : 0;
  }
  return { sim, steps };
}

describe('zgodność symulatora z programem sterownika (C++)', () => {
  it('plik odniesienia obejmuje wszystkie scenariusze programu', () => {
    expect(Object.keys(REF).sort()).toEqual(STATION_SCENARIOS.map((s) => s.id).filter((i) => i !== 'K').sort());
  });

  for (const id of Object.keys(REF)) {
    it(`${id}: ta sama kolejność stanów, czasy, położenia i wynik`, () => {
      const ref = REF[id];
      const { sim, steps } = run(id);
      expect(steps.map((s) => s[1])).toEqual(ref.steps.map((s) => s[1]));
      ref.steps.forEach((r, i) => {
        expect(Math.abs(steps[i][0] - r[0]), `${r[1]}: czas przejścia [ms]`).toBeLessThanOrEqual(20);
        expect(Math.abs(steps[i][2] - r[2]), `${r[1]}: położenie [mm]`).toBeLessThanOrEqual(0.06);
      });
      expect(sim.core.fault).toBe(ref.fault);
      expect(sim.core.armed).toBe(ref.armed);
      expect(sim.core.latched).toBe(ref.latched);
      expect(sim.y3Pulses).toBe(ref.y3);
      expect(Math.abs(sim.core.peakForce - ref.peak)).toBeLessThan(2);
      expect(Math.abs(sim.core.slope - ref.slope)).toBeLessThan(0.02);
      expect(ref.unsafe).toBe(0);
      expect(sim.unsafe).toEqual({ y3: 0, arrows: 0, pin: 0, unclamp: 0, move: 0 });
    });
  }
});
