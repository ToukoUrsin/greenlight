#!/usr/bin/env python3
"""mk-nvn.py: merge results/nvn/{boat,native}-*.json (written by nvn.sh on each host) into results/nested-vs-native.json and
print the table. No number is typed here. usage: python3 substrate/mk-nvn.py"""
import json, os, time
R = os.path.join(os.path.dirname(os.path.abspath(__file__)), "results"); N = R + "/nvn"
def L(n):
    p = "%s/%s.json" % (N, n); return json.load(open(p)) if os.path.exists(p) else None
b, n = L("boat-small"), L("native-small"); rows = []
def row(id, bench, unit, backing, nested, native, higher_is_better=False):
    g = None
    if nested and native: g = round((native / nested) if higher_is_better else (nested / native), 2)
    rows.append({"id": id, "bench": bench, "unit": unit, "backing": backing, "nested_boat": nested, "native": native, "native_gain_x": g, "higher_is_better": higher_is_better})
for c in ("true", "node -e 1", "tsc --version"):
    for k in ("thp", "hugetlb"): row("cmd.%s.%s" % (c.split()[0], k), "`%s` in a fresh clone, end to end p50" % c, "ms", k, b["cmds"][c][k]["e2e_ms_p50"], n["cmds"][c][k]["e2e_ms_p50"])
for k in ("thp", "hugetlb"): row("touch." + k, "first touch of clone memory per 4 KiB page (dd 136 MB minus dd 8 MB in a clone)", "us", k, b["first_touch"][k]["us_per_4k_page"], n["first_touch"][k]["us_per_4k_page"])
bh, nh = b["first_touch"]["host_itself"]["us_per_4k_page"], n["first_touch"]["host_itself"]["us_per_4k_page"]
row("touch.host", "the same dd on the host itself, no clone (how fast each machine is at this)", "us", "-", bh, nh)
for k in ("thp", "hugetlb"): row("touch.overhead." + k, "clone first touch / the host's own first touch (hardware speed divided out)", "x", k, round(b["first_touch"][k]["us_per_4k_page"] / bh, 1), round(n["first_touch"][k]["us_per_4k_page"] / nh, 1))
for k in ("thp", "hugetlb"):
    pb, pn = b["first_touch"][k]["dd_136mb_parallel"], n["first_touch"][k]["dd_136mb_parallel"]
    row("par." + k, "136 MB first touch in %d clones at once: speed-up over one clone" % pb["parallel"], "x", k, b["first_touch"][k]["parallel_speedup_vs_1"], n["first_touch"][k]["parallel_speedup_vs_1"], True)
zy = {}
for k in ("thp", "hugetlb"):
    zb, zn = L("boat-zyg-" + k), L("native-zyg-" + k)
    if not (zb and zn): continue
    sb, sn = zb["summary"], zn["summary"]; zy[k] = {"nested_same_verdicts_as_stock": sum(1 for r in zb["rows"] if r[k]["same_as_stock"]), "native_same_verdicts_as_stock": sum(1 for r in zn["rows"] if r[k]["same_as_stock"]), "files": len(zb["rows"])}
    row("zyg.p50." + k, "vitest zygote, one test file per clone, 12 files: end to end p50", "ms", k, sb[k]["e2e_p50_ms"], sn[k]["e2e_p50_ms"])
    row("zyg.sum." + k, "the same 12 files, one after the other: sum", "s", k, sb[k + "_sum_s"], sn[k + "_sum_s"])
    row("zyg.tests." + k, "the same: time inside the test functions, p50 per file", "ms", k, sb[k]["in_guest_tests_ms_p50"], sn[k]["in_guest_tests_ms_p50"])
wt = {}
for k in ("thp", "hugetlb", "4k"):
    wb, wn = L("boat-wtsc-" + k), L("native-wtsc-" + k)
    for tag, w in (("nested", wb), ("native", wn)):
        if w: wt.setdefault(k, {})[tag + "_backing_got"] = w["backing_got_by_probe"]
    g = lambda w: (w["bench_clones"]["1"]["e2e_p50"] if w and w["backing_got_by_probe"] == k else None)
    if g(wb) or g(wn): row("wtsc." + k, "warm tsc, body-only edit, one clone per call (12 calls): end to end p50", "ms", k, g(wb), g(wn))
same = {x: b["host"]["sha256_first16"][x] == n["host"]["sha256_first16"][x] for x in b["host"]["sha256_first16"]}
by = {r["id"]: r for r in rows}
out = {"what": "The same celld benches on a Boat sandbox (a KVM guest: clone page faults are nested) and on a bare-metal KVM host. Same Firecracker binary, guest kernel, guest image and template recipe (sha256 compared below); celld, nvn.py, zbench.py and bench_clones.py are the same files.",
       "measured_at": b["measured_at"], "hosts": {"nested_boat": b["host"], "native": n["host"]}, "same_sha256": same, "guest": {"nested_boat": b.get("guest"), "native": n.get("guest")},
       "template": {"nested_boat": b["template"], "native": n["template"]}, "rows": rows, "zygote_verdicts": zy, "warm_tsc_backing_seen": wt,
       "reading": ["With 4 KiB copy-on-write (thp backing) one first-touched page costs %.1f us in a clone on Boat and %.1f us on bare metal (%.1fx), although that bare-metal machine is %.1fx SLOWER at the same write outside a clone (%.2f vs %.2f us)."
                   % (by["touch.thp"]["nested_boat"], by["touch.thp"]["native"], by["touch.thp"]["native_gain_x"], nh / bh, nh, bh),
                   "Hardware divided out: a clone's first touch costs %.1fx the host's own on Boat and %.1fx on bare metal." % (by["touch.overhead.thp"]["nested_boat"], by["touch.overhead.thp"]["native"]),
                   "Parallel clones: %d at once give %.2fx the pages/s of one on Boat and %.2fx on bare metal." % (b["first_touch"]["thp"]["dd_136mb_parallel"]["parallel"], by["par.thp"]["nested_boat"], by["par.thp"]["native"]),
                   "With 2 MiB copies (hugetlb backing) the nested cost is already gone on Boat (%.2f us per 4 KiB) and the slower bare-metal CPU loses (%.2f us): there the platform has nothing to add except the RAM (hugetlb writes %.0f MB per node -e clone, thp %.1f MB)."
                   % (by["touch.hugetlb"]["nested_boat"], by["touch.hugetlb"]["native"], b["cmds"]["node -e 1"]["hugetlb"]["mb_written_p50"], b["cmds"]["node -e 1"]["thp"]["mb_written_p50"])],
       "caveats": ["Different CPUs and host kernels (see hosts): the bare-metal box is a small %d-thread machine with %d MB RAM; row touch.host shows its raw speed. The thp rows understate what the platform's own hardware would gain, the hugetlb rows are a hardware comparison."
                   % (n["host"]["nproc"], n["host"]["mem_total_mb"]),
                   "Bare-metal run: celld under nice 5 on 8 threads, one big template at a time, 1024 spare 2 MiB pages (Boat: 3072); calls where celld fell back to another backing are not counted (see calls_that_got_another_backing_not_counted in nvn/native-small.json).",
                   "No vitest checkout on the bare-metal host: zygote verdicts there are compared with the stock run made on Boat; stock vitest was not timed there.",
                   "One run per host, sequential calls, p50 of 30 (commands), 7 (dd) or 12 (zygote, tsc) calls."],
       "raw_files": sorted("substrate/results/nvn/" + f for f in os.listdir(N))}
json.dump(out, open(R + "/nested-vs-native.json", "w"), indent=1)
print("| bench | backing | Boat (nested) | bare metal | gain |"); print("|---|---|---|---|---|")
v = lambda x, u: "-" if x is None else "%s %s" % (x, u)
for r in rows: print("| %s | %s | %s | %s | %s |" % (r["bench"], r["backing"], v(r["nested_boat"], r["unit"]), v(r["native"], r["unit"]), ("%.2fx" % r["native_gain_x"]) if r["native_gain_x"] else "-"))
for s in out["reading"]: print("-", s)
