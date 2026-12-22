import { LocalStorage } from './localStorageManager';
import { recalculateCycleLengths, calculateStatistics, STANDARD_LUTEAL_DAYS } from './cycleCalculations';

// Single source of cycle inputs for the Dashboard-synced Phase Predictor and the notification scheduler
export const getCycleInputs = () => {
  const profile = LocalStorage.getPartnerProfile();
  if (!profile?.cycleStartDate) return null;

  const recalc = recalculateCycleLengths(LocalStorage.getCycleHistory());
  const stats = calculateStatistics(recalc);
  const cs = LocalStorage.getCycleSettings();
  const latest = recalc[recalc.length - 1]?.cycle_start_date;

  return {
    cycleStartDate: latest || profile.cycleStartDate,
    avgLen: stats.ewma_length || 28,
    mLen: cs.menstrualLength || 5,
    lConst: STANDARD_LUTEAL_DAYS,
    isEstimate: stats.total_cycles_tracked === 0,
    partnerName: profile.partnerName,
  };
};
