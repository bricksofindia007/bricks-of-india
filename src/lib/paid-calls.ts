// Counts each model request (first try and retries, every provider). A job can set a cap: the request that would
// go past it is refused before it is sent. The dry-run job sets a cap of ten.
let count = 0;
let cap = Number.POSITIVE_INFINITY;

/** Raised, before a request is sent, when the cap is reached. */
export class PaidCallCapReached extends Error {
  constructor() {
    super('the paid-call cap is reached; no more model requests are sent');
    this.name = 'PaidCallCapReached';
  }
}

export function setPaidCallCap(n: number): void {
  cap = n;
}

/** Called right before each model request goes out. Throws when the cap is reached. */
export function countPaidCall(): void {
  if (count >= cap) throw new PaidCallCapReached();
  count += 1;
}

/** Model requests made in this process so far. */
export function paidCallCount(): number {
  return count;
}
