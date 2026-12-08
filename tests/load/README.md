# Load scenarios (k6)

The distribution day of NFR-01 and NFR-02 played by k6 against the API: 2,000 volunteers, each with
one phone, over 30 minutes. The method, the data set and the results are in
`docs/testing/LOAD_TEST.md`; this file holds the mix and how to run it.

k6 is a program on the machine, not a dependency of a package (D-218). Install it once:

```powershell
winget install --id GrafanaLabs.k6 --exact
```

## The scripts

| File | What it plays |
| --- | --- |
| `scenarios/distribution-day.js` | The full run: 2,000 volunteers, the sign-ins spread over 10 minutes, the day over 30 (`pnpm load:run`) |
| `smoke.js` | The same day for 5 volunteers in one minute; every check must pass and no request fail (`pnpm load:smoke`) |
| `shared-address.js` | 50 volunteers behind one address for 3 minutes, signing in and looking families up; it counts the answers a limit refused instead of failing on them (`pnpm load:shared-address`). The settings below play a union's morning instead: the sign-ins spread, some passwords mistyped, a slower pace of lookups |
| `lib/client.js` | The address check, the headers of every call, the check of each answer |
| `lib/session.js` | The accounts, the sign-in and the token refresh |
| `lib/photo.js` | The row's photo through an upload session |
| `lib/ids.js` | The ids, the day's date and the new identity numbers a phone makes |

## The mix of one volunteer

| Step | How many | Where the number comes from |
| --- | --- | --- |
| Sign in | once, during the 10-minute ramp | Every phone signs in that morning: the worst case, since a phone signed in the day before only refreshes |
| The cached data set (`GET /sync/snapshot`, every page) | at the start, then twice more | The phone takes it when the app opens and when it comes back to the front (`docs/architecture/OFFLINE_SYNC.md` section 3) |
| The day's screens (`/me/projects`, the dispatches, the stock) | once | The receipt page and its remaining card (`apps/web/src/features/distribution/`) |
| Distribution rows through `POST /sync/batch` | 20 | The packages the load data set gives each volunteer: the families of one union (`apps/api/scripts/load-seed.ts`). The first 10 go one batch each, as a phone online sends each row at once; the other 10 go in one batch after a stretch without network (NFR-18), within the 50 a batch of section 4 |
| A photo of each row (create, 256 KB parts, finalize) | 20 | One photo per family on a door-to-door day (BD-21, the session's photo rule `individual`); the photo is 240 to 300 KB at 1,600 × 1,200 pixels (NFR-25), one part each |
| Identity lookups of known families | 3 | An assumption: a volunteer checks a few families of the list at their door |
| New applications, each after a lookup that finds nobody | 2 | An assumption, one sent through the batch (a draft and its send) and one online (create, then send); the session's limit of 50 per volunteer leaves 30 after the 20 of the data set |
| Token refresh | once, and whenever the token ends within the minute | The access token lasts 15 minutes (`docs/architecture/AUTH.md`); the run is 30 |

That is about 87 requests per volunteer, about 174,000 in the full run, close to 100 a second on
average. The work between the sign-in and the end of the run is spread evenly, with some spread
per step, so the load holds steady after the ramp.

The p95 targets are those of section 2 of `docs/NON_FUNCTIONAL_REQUIREMENTS.md`: the lookup 300 ms
(NFR-04), an application's send 500 ms (NFR-05, the batch of a draft and its send and the online
send), a batch of rows 1 s (NFR-07, within the 2 s of NFR-06), and an error rate below 0.5 %
(NFR-02). The other requests are reported without a target.

## Running it

The load server and its data set first (`docs/testing/LOAD_TEST.md` sections 2 and 3.2):

```powershell
pnpm --filter @css/shared build
```

```powershell
pnpm --filter @css/api build
```

```powershell
pnpm --filter @css/api load:server
```

It runs with production's defaults: 10 database connections and one photo every 2 s. Other settings are named on the command line, as the report's section 6.4 did: `load:server --pool 20 --photo-jobs 4 --photo-poll 0.5`; they are printed and kept with the run's logs.

Then, in another shell, with the password the data set was built with:

```powershell
$env:LOAD_PASSWORD = Read-Host -MaskInput 'Load password'
```

```powershell
pnpm load:smoke
```

```powershell
pnpm load:run
```

```powershell
pnpm load:shared-address
```

Stop the server with Ctrl+C or `pnpm --filter @css/api load:server --stop`.

| Setting | Default | Meaning |
| --- | --- | --- |
| `BASE_URL` | `http://127.0.0.1:4200` | The API's address. A host other than this machine stops the run before its first request |
| `LOAD_ALLOW_HOST` | none | The one other host a run may go to, named exactly (the staging run after T3.0) |
| `LOAD_PASSWORD` | none, required | The accounts' password; never written to a file or printed |
| `LOAD_ORIGIN` | `http://127.0.0.1:3000` | The app's origin, which every write names |
| `LOAD_VUS`, `LOAD_RAMP_S`, `LOAD_DURATION_S` | 2,000, 600, 1,800 (smoke: 5, 5, 60; shared address: 50, 0, 180) | The size of the run; in the shared-address run each phone signs in at a random moment of `LOAD_RAMP_S`, 0 being all at once |
| `LOAD_TYPO_EVERY` | 0 (shared address only) | Every n-th phone sends a wrong password once, 5 s before the right one; 0 is nobody |
| `LOAD_LOOKUP_EVERY_S` | 5 (shared address only) | The seconds between one phone's lookups |
| `LOAD_FIRST_ACCOUNT` | 0 (smoke: the last 5; shared address: 1,000) | The first account of `tests/load/.data/accounts.json` the run uses |

Each run writes its summary to `test-results/load/<time>-<script>.json` (ignored by git) and
prints each request's count and p95 against its target. A failed check prints the request's name,
its status and its error code, never a body or a header.

Every call names its virtual user's own address in `X-Forwarded-For`. The load server trusts that
header from this machine (`TRUST_PROXY=loopback`), so the windows counted per address see one phone
each, as 2,000 phones behind the proxy would. A run against staging goes through its proxy, which
sets the header from the connection: there every virtual user arrives from the one machine k6 runs
on, and the report of that run says so (or the machine is listed among the office addresses for it).

A row saved in one run is not saved again in the next: the snapshot no longer lists its family,
so a volunteer of a later run saves only the rows still waiting. The smoke run takes the last 5
accounts for that reason; a second full run needs the day written again
(`pnpm --filter @css/api load:seed --fresh`).

The photos of a full run take about 10 GB with their thumbnails; the load server refuses to start
with less than 15 GB free where it keeps its files (`LOAD_STORAGE_DIR`, the system's temporary
folder by default).
