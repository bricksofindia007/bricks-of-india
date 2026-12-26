// The year of today in Indian time, for page titles. Made when the page is built: no other word changes.
export function titleYear(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', year: 'numeric' }).format(now);
}
