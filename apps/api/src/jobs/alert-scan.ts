/**
 * The daily scan of the monitoring alerts, at 04:15 Dhaka time on its own queue (jobs/queues.ts),
 * after the other jobs of the night, so the alerts and their notices are there when the day's
 * work starts (services/alert-scan.ts). A run that fails is tried again by the queue; a second
 * run on the same data writes nothing.
 */
export const ALERT_SCAN_CRON = '15 4 * * *';
export const ALERT_SCAN_QUEUE = 'alerts' as const;
