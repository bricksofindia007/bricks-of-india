// Reserve line for the morning brief. Pure: the counts come in, the text comes out.
// The text matches scripts/video/generation_bank.py reserve_line().

function part(label, c) {
  const approved = c?.approved ?? 0;
  const waiting = c?.waiting ?? 0;
  return `${label} reserve ${approved + waiting} (${approved} approved, ${waiting} waiting for review)`;
}

export function formatReserveLine({ vidp4, vidqp }) {
  return `${part('VID-P4', vidp4)}; ${part('Quiet Panic', vidqp)}.`;
}
