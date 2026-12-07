// pnpm load:smoke: the distribution day for 5 volunteers in one minute, before any full run. Every
// check must pass and no request may fail; the times are reported, not judged. It takes the last
// accounts of the data set, so the full run's own volunteers keep their rows (LOAD_FIRST_ACCOUNT
// picks others).
import {
  playDay,
  scenarioOf,
  settingsFrom,
  summaryOf,
  thresholdsOf,
} from './scenarios/distribution-day.js';
import { accounts } from './lib/session.js';

const VUS = Number(__ENV.LOAD_VUS || 5);
const SETTINGS = settingsFrom(__ENV, {
  vus: VUS,
  rampS: 5,
  dayS: 60,
  firstAccount: accounts.length - VUS,
});

export const options = {
  scenarios: { day: scenarioOf(SETTINGS) },
  thresholds: thresholdsOf(false),
  summaryTrendStats: ['avg', 'med', 'p(95)', 'max'],
};

export default function () {
  return playDay(SETTINGS);
}

export function handleSummary(data) {
  return summaryOf(data, 'smoke');
}
