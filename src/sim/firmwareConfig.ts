/**
 * Parametry programu sterownika stacji (kopia `src/config.h` z archiwum stacja_uzbrajania).
 * Używa ich tylko symulator stacji; po zmianie w firmware trzeba przenieść wartości tutaj
 * i odświeżyć dane odniesienia w tests/fixtures (patrz docs/architektura.md).
 */
export const FW = {
  // mechanika
  kVSlow: 3.0,
  kVFast: 10.0,
  kAccel: 50.0,
  // geometria płyty (x od krańcówki S1)
  kContactNom: 190.0,
  kContactTol: 10.0,
  kCockStroke: 43.3,
  kStrokeTol: 3.0,
  kBackoff: 5.0,
  kLatchMargin: 1.0,
  kXMax: 190.0 + 10.0 + 43.3 + 3.0,
  // siły [N]
  kFk: 20.0,
  kFSupport: 20.0,
  kFMax: 1600.0,
  kSlopeNom: 25.6,
  kSlopeTol: 0.1,
  kNomSprings: 6,
  kResidualPerSpring: 209.6,
  kFEndNom: 1386.0,
  kFEndTol: 0.08,
  kFitSkipMm: 3.0,
  kFitCheckMm: 15.0,
  kFitEndMargin: 1.5,
  // logika
  kMaxAttempts: 2,
  kSettleMs: 500,
  kY3PulseMs: 300,
  kY3WaitMs: 700,
  kY3MaxTries: 2,
  kSupportMs: 300,
  kSensorLossMs: 50,
  kTOutActuator: 5000,
  kTOutApproach: 60000,
  kTOutCock: 30000,
  kTOutMove: 90000,
  kForceAvgN: 32,
} as const;
