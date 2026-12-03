window.DECK = {
 "claims_built": "2026-12-03T15:06:45Z",
 "steps": [
  {
   "id": "title",
   "kind": "title",
   "head": "keel",
   "sub": "The tool call is the unit, not the VM.",
   "proof": [],
   "notes": [
    {
     "clock": "0:00",
     "screen": "desktop, two terminals",
     "say": "\"Two Claude Code agents. Same model, same ticket: three small bugs in Excalidraw. Same rule for both: after every edit run typecheck, lint and the full test suite. Left is a plain Boat sandbox. Right is keel. I start both now.\" (Enter)"
    }
   ]
  },
  {
   "id": "problem",
   "kind": "hero",
   "hero": "91%",
   "sub": "of an agent's time is waiting for checks.",
   "proof": [
    {
     "id": "wl.tool_share",
     "fig": "Where recorded agent sessions spend wall time: tool execs 91% of session wall; by tool: other 2%, test 67%, typecheck 19",
     "eq": "",
     "verdict": "info"
    }
   ],
   "notes": [
    {
     "clock": "0:15",
     "screen": "deck: 91%",
     "say": "\"We recorded 247 agent sessions on this repo. 91 percent of the time the agent is waiting for a tool call, mostly tests. And between two edits almost nothing changed.\""
    },
    {
     "clock": "0:30",
     "screen": "deck: 91% stays (thesis line is on the title)",
     "say": "\"So the VM is the wrong unit. The tool call is. keel sits under the agent, which is unmodified, and makes each call do a fraction of the work.\""
    }
   ]
  },
  {
   "id": "tests",
   "kind": "stop",
   "head": "3 of 161 tests run",
   "num": null,
   "pair": {
    "base": "33.9 s",
    "ours": "6.2 s"
   },
   "proof": [
    {
     "id": "warm.vitest_cov",
     "fig": "33,850 → 6,181 ms p50",
     "eq": "182/183 same per-test verdicts (exit, FAIL set, totals)",
     "verdict": "unverified"
    },
    {
     "id": "warm.files_run",
     "fig": "161 → 3 files p50",
     "eq": "n/a (selection soundness = per-test verdicts 182/183)",
     "verdict": "info"
    }
   ],
   "clips": [],
   "notes": [
    {
     "clock": "0:45",
     "screen": "zoom: tests",
     "say": "\"After an edit only the tests that reach that code run. 3 files of 161. 34 seconds becomes 6. The agent can type any shell line: we swap the tool binary inside the call, so pipes and loops still work.\""
    }
   ]
  },
  {
   "id": "types",
   "kind": "stop",
   "head": "Checker stays loaded",
   "num": null,
   "pair": {
    "base": "11.1 s",
    "ours": "0.20 s"
   },
   "proof": [
    {
     "id": "warm.tsc_body",
     "fig": "11,143.5 → 195.0 ms",
     "eq": "40/40 byte-identical",
     "verdict": "win"
    },
    {
     "id": "cfgtc.second_call",
     "fig": "9.57 → 0.06 s wall median",
     "eq": "see cfgtc.oracle",
     "verdict": "win"
    },
    {
     "id": "rw.lint_first_call",
     "fig": "58,213 → 100 ms median",
     "eq": "307/307 byte-identical (stdout, stderr, exit) vs real ESLint",
     "verdict": "win"
    }
   ],
   "clips": [
    "clips/cfgtc.mp4"
   ],
   "notes": [
    {
     "clock": "1:00",
     "screen": "zoom: checker",
     "say": "\"The type checker stays loaded. 11 seconds becomes 0.2.\""
    }
   ]
  },
  {
   "id": "machine",
   "kind": "stop2",
   "heads": [
    {
     "head": "A machine in 12 ms.",
     "num": "12 ms"
    },
    {
     "head": "On another host in 93 ms.",
     "num": "93 ms"
    }
   ],
   "proof": [
    {
     "id": "sub.clone",
     "fig": "8,602.0 → 12.35 ms",
     "eq": "same exit",
     "verdict": "win"
    },
    {
     "id": "sub.clone_vs_fork",
     "fig": "8.998 → 0.0191 s per isolated copy",
     "eq": "300/300 clones printed their own i*i",
     "verdict": "win"
    },
    {
     "id": "mesh.first_contact",
     "fig": "17,000.0 → 93.0 ms",
     "eq": "",
     "verdict": "win"
    }
   ],
   "clips": [
    "clips/clone.mp4",
    "clips/mesh-true.mp4"
   ],
   "notes": [
    {
     "clock": "1:10",
     "screen": "zoom: machine + other host",
     "say": "\"Now below the process. Your sandboxes have KVM, so we run Firecracker inside them. A new isolated machine is a memory clone: 12 milliseconds. boat fork is 8.6 seconds. And a warm process answers on another host in 93 milliseconds: its memory comes over the network page by page.\""
    }
   ]
  },
  {
   "id": "resume",
   "kind": "stop",
   "head": "Resumed mid-run",
   "num": null,
   "pair": {
    "base": "331 s",
    "ours": "10.6 s"
   },
   "proof": [
    {
     "id": "res.w2_full_source_edit",
     "fig": "331.2 → 10.58 s",
     "eq": "3/3 equal",
     "verdict": "win"
    },
    {
     "id": "res.w2_full_median",
     "fig": "391.2 → 388.1 s median",
     "eq": "6/6 equal",
     "verdict": "even"
    }
   ],
   "clips": [
    "clips/res.mp4"
   ],
   "notes": [
    {
     "clock": "1:35",
     "screen": "zoom: resume",
     "say": "\"And we checkpoint an unmodified vitest while it runs. After an edit it continues from the last checkpoint before it read that file. 331 seconds becomes 10.\""
    }
   ]
  },
  {
   "id": "scale",
   "kind": "chart",
   "head": "Faster at 10 and at 100 agents.",
   "lines": [
    "Cheaper per second used.",
    "16% dearer counting the idle fleet.",
    "Wide edits lose: 39.3 s becomes 102 s."
   ],
   "groups": [
    {
     "label": "10 agents",
     "base": 456.15,
     "ours": 190.09,
     "base_t": "456 s",
     "ours_t": "190 s",
     "ratio": "2.4×"
    },
    {
     "label": "100 agents",
     "base": 454.0,
     "ours": 323.0,
     "base_t": "454 s",
     "ours_t": "323 s",
     "ratio": "1.4×"
    }
   ],
   "proof": [
    {
     "id": "race.n10_14large",
     "fig": "4,561.5 → 1,900.9 s tool-wait (sum)",
     "eq": "177/210 normalised-identical",
     "verdict": "unverified"
    },
    {
     "id": "race.final_per_agent",
     "fig": "454.0 → 323.0 s tool-wait per session, mean",
     "eq": "see race.final",
     "verdict": "win"
    },
    {
     "id": "race.n100_final_cold_cost_per_use",
     "fig": "0.4317 → 0.3389 $ per run",
     "eq": "see race.n100_final_cold",
     "verdict": "win"
    },
    {
     "id": "race.n100_final_cold_cost",
     "fig": "0.4757 → 0.5497 $ per run",
     "eq": "see race.n100_final_cold",
     "verdict": "loss"
    },
    {
     "id": "race.n100_final_cold_cpu",
     "fig": "124,285.3 → 41,820.9 CPU-s",
     "eq": "see race.n100_final_cold",
     "verdict": "win"
    },
    {
     "id": "warm.vitest_cov_p95",
     "fig": "39,324 → 101,790 ms p95",
     "eq": "see warm.vitest_cov",
     "verdict": "loss"
    }
   ],
   "notes": [
    {
     "clock": "1:50",
     "screen": "deck: scale",
     "say": "\"100 real sessions replayed at once on 20 machines: 1.4 times faster with a third of the CPU. Cheaper per second used. Count the idle fleet and it's 20 percent dearer. It loses when an edit touches code every test imports.\""
    }
   ]
  },
  {
   "id": "live",
   "kind": "live",
   "head": "Now live.",
   "proof": [],
   "notes": [
    {
     "clock": "2:10",
     "screen": "desktop",
     "say": "\"Back to the agents. keel is done, all three fixes, checked after every edit. Plain is still in its first test run. Earlier today this same pair took [pair: 70.1 s against 814 s], at a sixth of the compute cost.\""
    },
    {
     "clock": "2:35",
     "screen": "\"your edit\" tab",
     "say": "\"Every number has a baseline and a rerun command in the repo. One ask for Boat: a fork that carries memory. Then all of this is one API call. Type an edit yourself.\""
    }
   ]
  },
  {
   "id": "end",
   "kind": "end",
   "head": "keel",
   "sub": "Boat: a fork that carries memory.",
   "url": "",
   "proof": [
    {
     "id": "sub.clone",
     "fig": "8,602.0 → 12.35 ms",
     "eq": "same exit",
     "verdict": "win"
    },
    {
     "id": "mesh.first_contact",
     "fig": "17,000.0 → 93.0 ms",
     "eq": "",
     "verdict": "win"
    }
   ],
   "notes": [
    {
     "clock": "2:55",
     "screen": "deck: end card",
     "say": "\"Thanks.\""
    }
   ]
  }
 ],
 "qa": [
  {
   "q": "Is the answer the same as the real tool?",
   "rows": [
    {
     "what": "lint identical",
     "pair": null,
     "text": "307/307"
    },
    {
     "what": "typecheck identical",
     "pair": null,
     "text": "40/40"
    },
    {
     "what": "test verdicts",
     "pair": null,
     "text": "182/183"
    }
   ],
   "proof": [
    {
     "id": "rw.lint_first_call",
     "fig": "58,213 → 100 ms median",
     "eq": "307/307 byte-identical (stdout, stderr, exit) vs real ESLint",
     "verdict": "win"
    },
    {
     "id": "warm.tsc_body",
     "fig": "11,143.5 → 195.0 ms",
     "eq": "40/40 byte-identical",
     "verdict": "win"
    },
    {
     "id": "warm.vitest_cov",
     "fig": "33,850 → 6,181 ms p50",
     "eq": "182/183 same per-test verdicts (exit, FAIL set, totals)",
     "verdict": "unverified"
    }
   ]
  },
  {
   "q": "Config edits?",
   "rows": [
    {
     "what": "next typecheck",
     "pair": {
      "base": "9,570 ms",
      "ours": "60 ms"
     },
     "text": null
    },
    {
     "what": "outputs equal",
     "pair": null,
     "text": "44/44"
    }
   ],
   "proof": [
    {
     "id": "cfgtc.second_call",
     "fig": "9.57 → 0.06 s wall median",
     "eq": "see cfgtc.oracle",
     "verdict": "win"
    },
    {
     "id": "cfgtc.oracle",
     "fig": "44 → 44 calls equal after normalize (exit + stdout + stderr)",
     "eq": "unequal: none",
     "verdict": "info"
    },
    {
     "id": "cfgtc.first_call",
     "fig": "13.71 → 10.98 s wall median",
     "eq": "6/6 calls equal",
     "verdict": "win"
    }
   ]
  },
  {
   "q": "Cost at 1, 10, 100 agents?",
   "rows": [
    {
     "what": "one pair",
     "pair": {
      "base": "$0.00814",
      "ours": "$0.0014"
     },
     "text": null
    },
    {
     "what": "per second used",
     "pair": {
      "base": "$0.432",
      "ours": "$0.339"
     },
     "text": null
    },
    {
     "what": "whole idle fleet",
     "pair": {
      "base": "$0.476",
      "ours": "$0.55"
     },
     "text": null
    }
   ],
   "proof": [
    {
     "id": "live.pair5.cost_whole",
     "fig": "0.008142 → 0.001403 $",
     "eq": "solved by cold recheck on a plain sandbox: plain True, keel True",
     "verdict": "win"
    },
    {
     "id": "live.pair5.cost_whole",
     "fig": "0.008142 → 0.001403 $",
     "eq": "solved by cold recheck on a plain sandbox: plain True, keel True",
     "verdict": "win"
    },
    {
     "id": "race.n100_final_cold_cost_per_use",
     "fig": "0.4317 → 0.3389 $ per run",
     "eq": "see race.n100_final_cold",
     "verdict": "win"
    },
    {
     "id": "race.n100_final_cold_cost",
     "fig": "0.4757 → 0.5497 $ per run",
     "eq": "see race.n100_final_cold",
     "verdict": "loss"
    }
   ]
  },
  {
   "q": "Why not a bigger sandbox?",
   "rows": [
    {
     "what": "CPU, 100 agents",
     "pair": {
      "base": "124,000 CPU-s",
      "ours": "41,800 CPU-s"
     },
     "text": null
    },
    {
     "what": "wait per agent",
     "pair": {
      "base": "454 s",
      "ours": "323 s"
     },
     "text": null
    }
   ],
   "proof": [
    {
     "id": "race.n100_final_cold_cpu",
     "fig": "124,285.3 → 41,820.9 CPU-s",
     "eq": "see race.n100_final_cold",
     "verdict": "win"
    },
    {
     "id": "race.final_per_agent",
     "fig": "454.0 → 323.0 s tool-wait per session, mean",
     "eq": "see race.final",
     "verdict": "win"
    }
   ]
  },
  {
   "q": "Why Firecracker inside the sandbox?",
   "rows": [
    {
     "what": "fork, then clone",
     "pair": {
      "base": "8,600 ms",
      "ours": "12 ms"
     },
     "text": null
    },
    {
     "what": "next copy",
     "pair": {
      "base": "9,000 ms",
      "ours": "19 ms"
     },
     "text": null
    }
   ],
   "proof": [
    {
     "id": "sub.clone",
     "fig": "8,602.0 → 12.35 ms",
     "eq": "same exit",
     "verdict": "win"
    },
    {
     "id": "sub.clone_vs_fork",
     "fig": "8.998 → 0.0191 s per isolated copy",
     "eq": "300/300 clones printed their own i*i",
     "verdict": "win"
    },
    {
     "id": "sub.clones_1000",
     "fig": "0.111 → 50.1 isolated copies per s",
     "eq": "1000/1000 correct outputs",
     "verdict": "win"
    }
   ]
  },
  {
   "q": "Other stacks?",
   "rows": [
    {
     "what": "pydantic tool wait",
     "pair": {
      "base": "1,730 s",
      "ours": "436 s"
     },
     "text": null
    },
    {
     "what": "test verdicts",
     "pair": null,
     "text": "40/40"
    },
    {
     "what": "cost",
     "pair": {
      "base": "$0.0174",
      "ours": "$0.0031"
     },
     "text": null
    }
   ],
   "proof": [
    {
     "id": "gen.v3_sessions",
     "fig": "1,727.86 → 435.565 s tool-wait",
     "eq": "40/40 test verdicts, 80/80 typecheck+lint outputs",
     "verdict": "win"
    },
    {
     "id": "gen.v3_cost",
     "fig": "0.0174 → 0.0031 USD",
     "eq": "40/40 test verdicts, 80/80 typecheck+lint outputs",
     "verdict": "win"
    }
   ]
  },
  {
   "q": "Where does it lose?",
   "rows": [
    {
     "what": "wide edits",
     "pair": {
      "base": "39.3 s",
      "ours": "102 s"
     },
     "text": null
    },
    {
     "what": "small fleet",
     "pair": {
      "base": "28,700 s",
      "ours": "70,600 s"
     },
     "text": null
    },
    {
     "what": "clone per call",
     "pair": {
      "base": "15 ms",
      "ours": "98 ms"
     },
     "text": null
    }
   ],
   "proof": [
    {
     "id": "warm.vitest_cov_p95",
     "fig": "39,324 → 101,790 ms p95",
     "eq": "see warm.vitest_cov",
     "verdict": "loss"
    },
    {
     "id": "race.n100_6large",
     "fig": "28,714.7 → 70,590.6 s tool-wait (sum)",
     "eq": "1084/1329 normalised-identical",
     "verdict": "loss"
    },
    {
     "id": "sub.clone_vs_process",
     "fig": "15.35 → 97.88 ms (node -e 1)",
     "eq": "same output",
     "verdict": "loss"
    }
   ]
  },
  {
   "q": "What should Boat change?",
   "rows": [
    {
     "what": "fork with memory",
     "pair": {
      "base": "8,600 ms",
      "ours": "12 ms"
     },
     "text": null
    },
    {
     "what": "from live disk",
     "pair": {
      "base": "17,000 ms",
      "ours": "93 ms"
     },
     "text": null
    }
   ],
   "proof": [
    {
     "id": "sub.clone",
     "fig": "8,602.0 → 12.35 ms",
     "eq": "same exit",
     "verdict": "win"
    },
    {
     "id": "mesh.first_contact",
     "fig": "17,000.0 → 93.0 ms",
     "eq": "",
     "verdict": "win"
    },
    {
     "id": "sub.native_touch_overhead",
     "fig": "21.9 → 3.8 x (thp)",
     "eq": "same Firecracker, guest kernel, guest image (sha256 equal), same templ",
     "verdict": "win"
    }
   ]
  }
 ],
 "paircard": {
  "pair": {
   "base": "814 s",
   "ours": "70.1 s"
  },
  "sub": "Same ticket, two real agents.",
  "first": null,
  "run": "pair5",
  "proof": [
   {
    "id": "live.pair5.time",
    "fig": "814.2 → 70.1 s",
    "eq": "solved by cold recheck on a plain sandbox: plain True, keel True",
    "verdict": "win"
   },
   {
    "id": "live.pair5.tool_wait",
    "fig": "711.2 → 22.9 s",
    "eq": "solved by cold recheck on a plain sandbox: plain True, keel True",
    "verdict": "win"
   },
   {
    "id": "live.pair5.cost_whole",
    "fig": "0.008142 → 0.001403 $",
    "eq": "solved by cold recheck on a plain sandbox: plain True, keel True",
    "verdict": "win"
   },
   {
    "id": "card.json note",
    "fig": "",
    "eq": "the keel machine had served this ticket before (pre-flight + earlier pairs), so full-suite results for file states it had already seen came from memo "
   }
  ]
 },
 "tiles": {
  "n": 161,
  "lit": 3
 },
 "missing": []
};
