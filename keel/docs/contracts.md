# keel contracts (the build-time README: layout, Exec API, tool handler API, trace format)

Built at Arctic Express (3.12.2026) for the Boat challenge "Anti-SaaS: build something absurdly technical".

Claim: the VM is the wrong unit for coding agents, the tool call is. keel sits under unmodified agents and turns
every heavy tool call into (a) a fleet-memory hit, (b) a 25 ms memory clone of a machine that already has the tool
warm, or (c) a verified faster rewrite. Baseline: Boat's own recipe, one sandbox per agent, every call cold.

## Layout (one owner per directory)
- `substrate/`  celld: Firecracker microVM templates, memory-clone per call, vsock jobs, page accounting
- `warm/`       warm tools: typecheck and tests served from clones of a machine that has them in memory
- `memo/`       keeld: exec API, router, read-set tracer, fleet memo, content store, fast exec transport
- `resume/`     resumable tools: snapshot a tool mid-run, after an edit resume from before the first read of that file
- `rewrite/`    agent-written faster tool with a differential oracle and shadow mode
- `workload/`   pinned repo, mutants (injected bugs), recorded agent sessions as traces, output normaliser
- `race/`       trace replayer, baseline executor on Boat, race runner, live dashboard, numbers table
- `status/`     one short status file per workstream
- `contract/`   shared schemas

## Target workload
Repo: excalidraw/excalidraw at 548eff0c3dedbee7a1839f66940098e65d9446a2 (pnpm, node >=22.13). In sandboxes at /home/user/excalidraw.
Heavy calls: `pnpm test:typecheck` (tsc), `pnpm test:app --watch=false` (vitest), `pnpm test:code` (eslint), `pnpm test:other` (prettier), `pnpm install`.

## Contracts
Workspace = base commit + delta. delta is a map path -> sha256 of content (null = deleted); blobs live in a content store.

Exec API (keeld and the baseline executor both serve it, HTTP JSON, header `Authorization: Bearer <.keel-token>`):
- `PUT /blob/<sha256>` body = bytes
- `POST /exec {"session":"s017","cmd":"pnpm test:typecheck","cwd":".","delta":{"path":"sha"|null},"timeout_s":600}`
  -> `{"exit":0,"stdout":"…","stderr":"…","ms":412,"how":"cold|memo|warm-clone|native|resume","detail":{}}`
- `GET /stats` -> counters per `how`, cpu seconds, calls, bytes

Tool handler API (warm/, rewrite/, resume/ serve it; keeld calls it):
- `POST /run {"tool":"typecheck|test|lint|…","argv":[…],"delta":{"path":"sha"|null},"blob_url":"http://…/blob/"}`
  -> same result shape as /exec. Output must equal the real command run cold in base+delta after `workload/normalize.py`.

Trace format (`workload/traces/<session>.jsonl`, blobs in `workload/blobs/<sha>`):
- `{"kind":"meta","session":"s017","mutant":"m017","base":"548eff0c…","model":"…"}`
- `{"kind":"think","ms":4200}` `{"kind":"read","path":"…"}` `{"kind":"write","path":"…","sha":"…"}`
- `{"kind":"exec","cmd":"…","cwd":".","ms":61234,"exit":1,"out_sha":"…"}` (normalised stdout+stderr in blobs)
Mutants: `workload/mutants/<id>/delta.json` (path -> sha) plus `meta.json` (file, description, failing tests).

Every number in status files comes with the command that reproduces it.
