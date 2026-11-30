// Sends the one alert for a run, if any check was blocked. Reads the entries the audit wrote to a JSON file.
// Uses the checked sender: inside GitHub Actions, missing configuration or a failed send throws (visible, not silent).
import { readFileSync, existsSync } from 'node:fs';
import { sendAlertChecked } from '../lib/alert.mjs';
import { blockedAlert } from './live-check-outcome.mjs';

const file = process.argv[2];
if (!file || !existsSync(file)) { console.log('no live-check log; nothing to alert'); process.exit(0); }
const entries = JSON.parse(readFileSync(file, 'utf8'));
const alert = blockedAlert(entries);
if (!alert) { console.log('no blocked live checks; no alert'); process.exit(0); }
await sendAlertChecked(alert.subject, alert.body);
console.log(`one alert sent for ${entries.filter((e) => e.status === 403 || e.status === '403').length} blocked check(s)`);