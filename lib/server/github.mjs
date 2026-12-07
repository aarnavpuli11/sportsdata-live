// Starts a job of the GitHub Actions "jobs" workflow (workflow_dispatch). Used by
// the admin "Refresh now" button and the Vercel backup schedule; the jobs run on
// GitHub because cdn.nba.com refuses Vercel's servers (403). Needs, in Vercel:
//   GITHUB_DISPATCH_TOKEN  fine-grained token, only this repo, Actions: read and write
//   GITHUB_REPO            optional, default aarnavpuli11/sportsdata-live
export const REPO = () => process.env.GITHUB_REPO || 'aarnavpuli11/sportsdata-live';
export const canDispatch = () => !!process.env.GITHUB_DISPATCH_TOKEN;

export async function dispatchJob(job, { by = 'admin' } = {}) {
  const r = await fetch(`https://api.github.com/repos/${REPO()}/actions/workflows/jobs.yml/dispatches`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.GITHUB_DISPATCH_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': `SportsData Live ${by}`,
    },
    body: JSON.stringify({ ref: 'main', inputs: { job } }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!r.ok) {
    const why = r.status === 401 ? 'token rejected (expired or wrong)'
      : r.status === 403 || r.status === 404 ? 'token lacks Actions write access to the repo'
      : `GitHub answered ${r.status}`;
    throw new Error(`Could not start the GitHub job: ${why}.`);
  }
  return { started: job, repo: REPO(), workflow: 'jobs.yml' };
}
