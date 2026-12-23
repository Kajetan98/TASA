import type { ReactNode } from 'react';
import type { StationStateName } from '../../config/tasa';
import { STAGES, STATION_STATES } from '../../config/tasa';

/**
 * Sekwencja stacji w konwencji GRAFCET według programu sterownika (station.cpp): kroki 0–9 oraz
 * trzy stany bez numeru (bazowanie, zwolnienie szczęk, alarm) w ramkach przerywanych.
 */

const W = 960;
const H = 342;
const S = 46;
const X = (i: number) => 34 + i * 126;
const Y1 = 40;
const Y2 = 150;
const Y3 = 254;

const POS: Record<string, { x: number; y: number }> = {
  0: { x: X(0), y: Y1 }, 1: { x: X(1), y: Y1 }, 2: { x: X(2), y: Y1 }, 3: { x: X(3), y: Y1 },
  4: { x: X(4), y: Y1 }, 5: { x: X(5), y: Y1 }, 6: { x: X(6), y: Y1 },
  9: { x: X(4), y: Y2 }, 7: { x: X(5), y: Y2 }, 8: { x: X(6), y: Y2 },
};
const BOX_W = 104;
const BOX_H = 34;
const BOX: Partial<Record<StationStateName, { x: number; y: number }>> = {
  INIT: { x: X(1) - 29, y: Y3 }, FAULT: { x: X(2) + 45, y: Y3 }, RELEASE: { x: X(4) - 29, y: Y3 },
};

const CONDITIONS = ['START, S3, S6', 'S4', 'S5', 'F ≥ 20 N', 'S2', 'F < 20 N'];

export function Grafcet({ state, visited }: { state: string | null; visited: number[] }) {
  const info = state !== null && state in STATION_STATES ? STATION_STATES[state as StationStateName] : null;
  const stage = info?.stage ?? null;

  const step = (id: number) => {
    const p = POS[id];
    const active = stage === id;
    const txt = active ? 'var(--sheet)' : 'var(--ink)';
    const name = STAGES[id].short;
    // Podpisy etapów 8 i 9 odsunięte od linii wchodzących i wychodzących dołem.
    const lx = p.x + S / 2 + (id === 9 ? -9 : id === 8 ? -3 : 0);
    return (
      <g key={id}>
        <title>{`Etap ${id}: ${name}${active ? ' (aktywny)' : ''}`}</title>
        <rect x={p.x} y={p.y} width={S} height={S} fill={active ? 'var(--ink)' : 'var(--sheet)'} stroke="var(--ink)" strokeWidth={visited.includes(id) && !active ? 3 : 1.3} />
        {id === 0 && <rect x={p.x + 4} y={p.y + 4} width={S - 8} height={S - 8} fill="none" stroke={txt} strokeWidth={1.2} />}
        <text x={p.x + S / 2} y={p.y + S / 2 + 6} textAnchor="middle" fontSize="18" fontWeight="600" fill={txt} fontFamily="var(--f-display)">{id}</text>
        {active && <circle cx={p.x + S - 9} cy={p.y + 9} r={3.5} fill={txt} />}
        <text
          x={lx}
          y={p.y === Y1 ? p.y - 9 : p.y + S + 15}
          textAnchor={id === 9 ? 'end' : id === 8 ? 'start' : 'middle'}
          fontSize="11.5"
          fill={active ? 'var(--ink)' : 'var(--ink-2)'}
          fontWeight={active ? 600 : 400}
          fontFamily="var(--f-ui)"
          stroke="var(--sheet)"
          strokeWidth={4}
          paintOrder="stroke"
        >
          {name}
        </text>
      </g>
    );
  };

  const box = (id: 'INIT' | 'FAULT' | 'RELEASE') => {
    const p = BOX[id]!;
    const active = state === id;
    const alarm = id === 'FAULT';
    return (
      <g key={id}>
        <title>{`${id}: ${STATION_STATES[id].description}${active ? ' (aktywny)' : ''}`}</title>
        <rect
          x={p.x} y={p.y} width={BOX_W} height={BOX_H}
          fill={active ? (alarm ? 'var(--crit)' : 'var(--ink)') : 'var(--sheet)'}
          stroke={alarm ? 'var(--crit)' : 'var(--ink)'} strokeWidth={1.3} strokeDasharray={active ? undefined : '4 3'}
        />
        <text x={p.x + BOX_W / 2} y={p.y + BOX_H / 2 + 4} textAnchor="middle" fontSize="11.5" fontWeight={active ? 600 : 500} fill={active ? (alarm ? '#fff' : 'var(--sheet)') : 'var(--ink)'} fontFamily="var(--f-ui)">
          {STATION_STATES[id].short}
        </text>
      </g>
    );
  };

  const line = (d: string) => <path d={d} fill="none" stroke="var(--ink-2)" strokeWidth={1.2} markerEnd="url(#gf-arrow)" />;
  const label = (x: number, y: number, t: ReactNode, anchor: 'start' | 'middle' | 'end' = 'start') => (
    <text x={x} y={y} textAnchor={anchor} fontSize="10.5" fill="var(--ink-3)" fontFamily="var(--f-ui)" stroke="var(--sheet)" strokeWidth={3} paintOrder="stroke">{t}</text>
  );
  const bar = (x: number, y: number, dir: 'h' | 'v') =>
    dir === 'h' ? <line x1={x - 7} x2={x + 7} y1={y} y2={y} stroke="var(--ink)" strokeWidth={2.5} /> : <line x1={x} x2={x} y1={y - 7} y2={y + 7} stroke="var(--ink)" strokeWidth={2.5} />;

  const mid = S / 2;
  const cx = (i: number) => X(i) + mid;
  const b1 = Y1 + S;
  const b2 = Y2 + S;
  const rel = BOX.RELEASE!;
  const flt = BOX.FAULT!;
  const ini = BOX.INIT!;
  const yBox = Y3 + BOX_H / 2;
  const laneRetry = 118;
  const outer = X(6) + S + 50;

  return (
    <svg className="grafcet" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Sekwencja stacji, stan sterownika: ${state ?? 'brak danych'}`}>
      <defs>
        <marker id="gf-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0 0L8 4L0 8Z" fill="var(--ink-2)" />
        </marker>
      </defs>

      {/* 0 → 6 */}
      {CONDITIONS.map((c, i) => {
        const x1 = X(i) + S;
        const xm = (x1 + X(i + 1)) / 2;
        return (
          <g key={i}>
            {line(`M${x1} ${Y1 + mid} H${X(i + 1) - 2}`)}
            {bar(xm, Y1 + mid, 'v')}
            {label(xm, Y1 + mid - 11, c, 'middle')}
          </g>
        );
      })}

      {/* 4 → 9: przerwanie przed zatrzaśnięciem zaczepów */}
      {line(`M${cx(4)} ${b1} V${Y2 - 2}`)}
      {bar(cx(4), b1 + 12, 'h')}
      {label(cx(4) - 12, b1 + 16, 'odchyłka', 'end')}
      {/* 5 → 7 */}
      {line(`M${cx(5)} ${b1} V${Y2 - 2}`)}
      {bar(cx(5), b1 + 16, 'h')}
      {label(cx(5) + 11, b1 + 20, 'F ≥ 20 N')}
      {/* 7 → 3: ponowienie */}
      {line(`M${X(5)} ${Y2 + 10} H${X(5) - 26} V${laneRetry} H${cx(3)} V${b1 + 4}`)}
      {bar(X(5) - 26, laneRetry + 18, 'h')}
      {label(X(5) - 36, laneRetry + 22, 'S1, 1. próba', 'end')}
      {/* 7 → 8: druga nieudana próba */}
      {line(`M${X(5) + S} ${Y2 + mid} H${X(6) - 2}`)}
      {bar(X(5) + S + 36, Y2 + mid, 'v')}
      {label(X(5) + S + 40, Y2 + mid - 11, 'S1, 2. próba', 'middle')}

      {/* zakończenia → zwolnienie szczęk */}
      {line(`M${cx(4)} ${b2} V${Y3 - 2}`)}
      {label(cx(4) + 10, Y3 - 9, 'S1')}
      <path d={`M${X(6) + S} ${Y1 + mid} H${outer} V${yBox}`} fill="none" stroke="var(--ink-2)" strokeWidth={1.2} />
      <path d={`M${X(6) + S} ${Y2 + mid} H${outer}`} fill="none" stroke="var(--ink-2)" strokeWidth={1.2} />
      {line(`M${outer} ${yBox} H${rel.x + BOX_W + 2}`)}
      {label(outer - 8, yBox - 6, 'S1', 'end')}

      {/* zwolnienie szczęk → 0 albo alarm */}
      {line(`M${rel.x + 20} ${Y3} V${Y3 - 28} H${cx(0)} V${b1 + 4}`)}
      {label(cx(1) + 30, Y3 - 33, 'bez alarmu')}
      {line(`M${rel.x} ${yBox} H${flt.x + BOX_W + 2}`)}
      {label((rel.x + flt.x + BOX_W) / 2, yBox - 7, 'alarm', 'middle')}
      {/* RESET → bazowanie → zwolnienie szczęk */}
      {line(`M${flt.x} ${yBox} H${ini.x + BOX_W + 2}`)}
      {label((flt.x + ini.x + BOX_W) / 2, yBox - 7, 'RESET', 'middle')}
      {line(`M${ini.x + BOX_W / 2} ${Y3 + BOX_H} V${Y3 + BOX_H + 16} H${rel.x + BOX_W / 2} V${Y3 + BOX_H + 3}`)}
      {label(ini.x + BOX_W / 2 + 8, Y3 + BOX_H + 12, 'S1')}
      {/* DISCHARGE: 0 → 8 */}
      {line(`M${X(0) + 10} ${b1} V${H - 14} H${X(6) + 12} V${b2 + 3}`)}
      {label(X(0) + 18, H - 19, 'DISCHARGE, S3, S6')}

      {STAGES.map((s) => step(s.id))}
      {(['INIT', 'FAULT', 'RELEASE'] as const).map(box)}
    </svg>
  );
}
