# Mac storage and performance audit

December 13, 2026, Denver · [Source revision](https://github.com/jimmytheghost/worklog/commit/79341251112cdd3877f18ca7bda2207be17dd448) · [Build plan](dashboard-build-plan.md#build-and-acceptance-order)

**Keep the ledger. Reuse the daily token and agent calculations within each website report first.** A private experiment cut median report generation by 36.8% with identical output. Rebuilding from current Codex files alone lost historical evidence.

The audit used a read-only online backup, fresh databases, ordinary read requests and one existing automatic publication. All test writes stayed on private copies. No release, service restart, new schedule, Windows change or history cleanup occurred. Dates below use Denver time. Closed activity ends on December 12. The open day is included in whole-database measurements and live timings.

## What the Mac stores

| SQLite backup | File bytes | Events | Session-minutes |
| --- | ---: | ---: | ---: |
| Before archive recovery | 42,029,056 | 27,739 | 695 |
| After archive recovery | 56,082,432 | 35,628 | 15,642 |
| After turn verification | 56,668,160 | 35,817 | 17,189 |
| Audit baseline | 56,676,352 | 35,824 | 17,191 |

The 54.05 MiB baseline comprised 38,404,096 bytes of tables and schema pages plus 18,272,256 bytes of separate indexes. SQLite `dbstat` showed no free pages. The 6,018,767 unused bytes inside allocated pages are included in those totals. These are standalone file sizes excluding transient write logs. The large increase coincided with [historical recovery](macos-token-recovery.md#verified-outcome). The short sample cannot establish a normal monthly growth rate.

The event table and its indexes occupied 54,956,032 bytes, or 97.0% of the file. Minute readings used 1,384,448 bytes and correction records used 122,880 bytes. The two event uniqueness indexes used 6,766,592 bytes each. All 35,824 event IDs matched their replay keys on this Mac. The [schema](../packages/storage/drizzle/0000_initial.sql) enforces both independently and [ingestion](../packages/storage/src/storage.ts) uses the replay key for conflict handling. Equality in this sample cannot establish that one constraint is safe to remove.

## What can be rebuilt

**From retained evidence.** Create a fresh database through migration 0005, insert all 11 application tables in dependency order and let SQLite recreate indexes. Compare every column in sorted rows, run integrity and foreign key checks, and use one fixed clock per comparison. The rebuilt database was 56,578,048 bytes, just 96 KiB smaller. The [public projection](../apps/service/src/public-activity.ts) matched across all 12 months. [Monthly history](../apps/service/src/history.ts) matched for every closed month from January through November, including an empty May, 83 project entries, 2,831 commits and 3,021 pushes. A separately reopened backup reproduced all 12 monthly responses including December. The original backup and reopened baseline compared byte for byte.

**From current Codex files.** Seed only sources and projects in another fresh database. Replay the same collection as on the full copy. Compare only local Codex measures, excluding Git and official account totals. All 16,913 closed minute rows and daily agent counts matched. The scan could not recreate 5,977 historical Codex event IDs or the original values behind 92 corrected minutes.

| Evidence on the disposable copy | Closed observed tokens | Tokens linked to named public projects | Dates with different project rows |
| --- | ---: | ---: | ---: |
| Current files and project catalog | 9,037,483,061 | 691,090,641 | 6 |
| Restore two September 2 usage checkpoints | 9,039,480,584 | 691,090,641 | 5 |
| Restore the other 5,975 historical Codex events | 9,039,480,584 | 768,496,333 | 3 |
| Restore 200 missing event-to-project links from the ledger | 9,039,480,584 | 812,983,216 | 0 |

The two checkpoints supplied 1,997,523 tokens for a session without minute readings that day. The other changes show why matching totals alone cannot verify a rebuild. All 120 token dates, 120 agent dates and 152 project rows including Unattributed agreed between the preserved baseline and live report. Four public projects accounted for 9.0% of observed tokens. Private or ambiguous associations must remain unnamed. That share measures public attribution only.

## Refresh costs

Use the [Codex](../apps/service/src/codex-sync.ts), [account](../apps/service/src/codex-account-sync.ts) and [GitHub](../apps/service/src/github-sync.ts) coordinators on disposable copies. Take SQLite `total_changes()` differences on the writing connection. Record the write-ahead log size after a fresh checkpoint on the copy. Count source and freshness updates separately from new historical rows. These log sizes measure the isolated test transactions. They do not predict permanent growth or physical disk writes.

| Unchanged values with a later observation time | Row updates | New rows | Log bytes |
| --- | ---: | ---: | ---: |
| Local Codex, frozen collection | 4 | 0 | 32,992 |
| Account, one matching allowance window | 4 | 0 | 32,992 |
| Successful GitHub fixture, 41 existing projects, no new events | 46 | 0 | 214,272 |

Five advancing Codex replays each ignored 22,082 existing events and changed only the source, two coverage records and one cursor. Median persistence took 95.2 ms. An exact timestamp replay touched three rows and skipped the cursor. The account fixture advanced the latest snapshot and extended an allowance observation. The GitHub fixture rewrote every project plus five bookkeeping rows. These fixtures bypassed upstream calls. The live GitHub check was initially partial and later succeeded.

A new collector instance read 910 files for 892 indexed sessions in 25.17 seconds. Four subsequent scans on the same instance took 940, 861, 758 and 759 ms, reading one, three, zero and zero files. Each scan reported one warning. This measures collector cache state without flushing operating system caches.

Five local GETs per route gave median response times of 46 ms for the day summary, 267 ms for all time, 123 ms for November history and 376 ms for the website report. These include serialization and loopback transfer.

### Report generation experiment

The [project query](../packages/storage/src/storage.ts) reads the same full-range token and agent evidence that the top-level report reads. On the private copy, reuse each result inside one report only, keyed by query, time zone, start, end and repository filter. Keep the four rolling windows distinct. Alternate execution order, discard one warm-up pair and compare every complete output at a fixed clock.

Across 11 measured pairs, median generation fell from **323.1 ms to 204.3 ms**. Every report matched. This experiment excluded JSON serialization and network time. A production change should share these calculations explicitly within a request and test that the next request sees new evidence.

## Transfer and visible delay

On three compressed public GETs per file, the median bodies were 324,628 bytes for the primary feed and 289,452 for the companion. Decoded sizes were 1,309,789 and 1,166,717 bytes. Conditional reads with the same ETags returned HTTP 304 and zero body bytes for both. The primary feed devoted 1,249,627 uncompressed bytes to monthly Git project lists.

Replaying the [publisher’s packing functions](../apps/website/publish-activity.py) offline with a dummy binding produced a 2,717-byte metadata-only body. A synthetic one-token change to the open day, its project and month used 74,006 bytes. The observed live update packed to 74,376 bytes with one changed month. All three unpacked exactly. These are application payloads before SSH compression. The 953-byte hash offer, 17,418-byte installer source, command quoting and protocol overhead are separate.

On December 13 the Mac day rose from 191,180,227 to 201,034,941 partial tokens. All 9,854,714 additional tokens reconciled to 23 changed session-minutes. The Mac filter stayed selected without reloading.

| Observation | Denver time |
| --- | --- |
| Local collection started | 22:40:10.334 |
| New total seen in the local API | 22:40:12.975 |
| Primary report generated | 22:40:14.068 |
| Hosted response received, 324,602 compressed bytes | 22:40:16.740 |
| Changed daily subtotal visible in the open tab | 22:40:34.615 |

This one update reached the browser 24.3 seconds after collection began. Four newly observed usage checkpoints in changed minutes were 27.4 to 151.0 seconds old by then. The service checks Codex every five minutes by default and the [visible tab](../apps/website/src/feed-refresh.js) checks each minute. The observation includes waiting for those checks. Other updates can have different delays.

## Recommended order

1. Reuse identical daily queries within the report. Repeat the full comparison above after a new sync and test quality, private projects, time boundaries and exports.
2. Measure skipping unchanged project updates or batching them. Check the [native snapshot](../apps/service/src/snapshot.ts) first because quiet projects can fall back to their update time.
3. Evaluate separating freshness from historical payloads if network cost grows. Keep conditional reads, independent device timestamps, offline recovery and existing URLs.

Retain the verified backup, existing ledger, corrections and historical links. Keep any future schema or retention decision separate from these performance changes.
