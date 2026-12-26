// The alert sender's test input (release 4). When the health-check workflow is dispatched with alert_test set, it sends
// one email through the same sender (sendAlert in alert.mjs) and exits. It reads and writes no alert state.

export function alertTestRequested(env) {
  return env.ALERT_TEST === 'true';
}

export function alertTestMessage(now) {
  return {
    subject: 'TEST — BOI health alert sender check',
    body: `This is a test email from the health-check alert sender, sent at ${now.toISOString()} by a manual run with alert_test set. ` +
      'No alert state was read or written, and no other check ran.',
  };
}
