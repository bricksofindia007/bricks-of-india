// Data-file numbers: each named data fix carries a number that must be an issue or a pull request of this repository.
// Read only: one GET per number. A number that is neither (404) is refused; so is any read that fails (fail closed).

/** @returns {Promise<{ refused: { number: number, reason: string }[] }>} */
export async function checkNumbers(numbers, { repo, token, fetchFn = fetch }) {
  const refused = [];
  for (const n of [...new Set(numbers)]) {
    let status;
    try {
      const res = await fetchFn(`https://api.github.com/repos/${repo}/issues/${n}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
      });
      status = res.status;
    } catch (e) {
      refused.push({ number: n, reason: `could not check (${e.message})` });
      continue;
    }
    if (status === 200) continue; // an issue or a pull request of this repository
    if (status === 404) refused.push({ number: n, reason: 'neither an issue nor a pull request of this repository' });
    else refused.push({ number: n, reason: `could not check (HTTP ${status})` });
  }
  return { refused };
}
