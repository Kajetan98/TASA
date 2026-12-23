import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { StationCycle } from '../src/domain/stationAnalysis';
import { StationModel } from '../src/domain/stationModel';
import { LineSplitter } from '../src/protocol/lineSplitter';
import { parseStationLine } from '../src/protocol/stationFrames';
import { cycleResultLabel } from '../src/store/trials';

/**
 * Zapis terminala programu sterownika: `src/main.cpp` i `station.cpp` skompilowane z atrapą płytki
 * i modelem mechaniki `test/sim_hal.h` (uzbrojenie, STATUS, rozładowanie). Co ósmy wiersz LOG;
 * wiersze IO pochodzą z uzupełnienia opisanego w docs/protokol.md, B.5.
 */
const LOG = readFileSync(new URL('./fixtures/firmware_terminal.log', import.meta.url), 'utf8').replace(/\r?\n/g, '\r\n');

describe('zapis terminala programu sterownika', () => {
  it('każdy wiersz jest rozpoznany, a cykle i flagi odczytane', () => {
    const model = new StationModel();
    const splitter = new LineSplitter();
    const cycles: StationCycle[] = [];
    const armed: boolean[] = [];
    for (let i = 0; i < LOG.length; i += 37) {
      for (const l of splitter.push(LOG.slice(i, i + 37))) {
        const line = parseStationLine(l);
        expect(line.kind, l).not.toBe('text');
        const r = model.consume(line);
        if (line.kind === 'status') armed.push(line.armed);
        if (r.closedCycle) cycles.push(r.closedCycle);
      }
    }
    expect(armed).toEqual([false, true, false]);
    expect(cycles.map(cycleResultLabel)).toEqual(['UZBROJONA', 'ROZŁADOWANA']);
    expect(Math.abs(cycles[0].attempts[0].fit!.slope - 25.6)).toBeLessThan(0.1);
    expect(cycles[1].y3Pulses).toBe(1);
    expect(model.lastRow!.state).toBe('IDLE');
    expect(model.alarms).toHaveLength(0);
  });
});
