// Alerts go out only from a run of main. A run from any other branch (a test, a proof, a wrong-pin check)
// sends nothing and says so in its log. A local run with no GITHUB_REF is left as it was.
export function alertMayGoOut(env = process.env) {
  const ref = env.GITHUB_REF;
  return !ref || ref === 'refs/heads/main';
}
