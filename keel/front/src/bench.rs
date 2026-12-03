//! keel-bench: N concurrent sessions, one keep-alive connection each, R sequential /exec calls each.
//! usage: keel-bench <url> <token-file> <sessions> <reqs-per-session> <session-prefix> <mode> <cmd> [<cmd>...]
//! prints one JSON line: calls/s, p50/p90/p99/max ms (client side), counts per "how", errors.
use bytes::Bytes;
use http_body_util::{BodyExt, Full};
use hyper::Request;
use hyper_util::client::legacy::{connect::HttpConnector, Client};
use hyper_util::rt::TokioExecutor;
use std::collections::BTreeMap;
use std::time::Instant;

#[tokio::main]
async fn main() {
    let a: Vec<String> = std::env::args().collect();
    if a.len() < 8 { eprintln!("usage: keel-bench <url> <token-file> <sessions> <reqs> <prefix> <mode> <cmd>..."); std::process::exit(2); }
    let (url, token) = (a[1].trim_end_matches('/').to_string(), std::fs::read_to_string(&a[2]).unwrap().trim().to_string());
    let (n, r): (usize, usize) = (a[3].parse().unwrap(), a[4].parse().unwrap());
    let (prefix, mode, cmds) = (a[5].clone(), a[6].clone(), a[7..].to_vec());
    let t0 = Instant::now();
    let mut hs = Vec::new();
    for i in 0..n {
        let (url, token, prefix, mode, cmds) = (url.clone(), token.clone(), prefix.clone(), mode.clone(), cmds.clone());
        hs.push(tokio::spawn(async move {
            let mut c = HttpConnector::new(); c.set_nodelay(true);
            let cl: Client<HttpConnector, Full<Bytes>> = Client::builder(TokioExecutor::new()).pool_max_idle_per_host(1).build(c);
            let mut lat = Vec::with_capacity(r); let mut hows: BTreeMap<String, u64> = BTreeMap::new(); let mut errs = 0u64;
            for j in 0..r {
                let cmd = &cmds[(i + j) % cmds.len()];
                let body = serde_json::json!({"session": format!("{}{}", prefix, i), "cmd": cmd, "cwd": ".", "delta": {}, "timeout_s": 600, "mode": mode}).to_string();
                let req = Request::builder().method("POST").uri(format!("{}/exec", url)).header("authorization", format!("Bearer {}", token)).header("content-type", "application/json").body(Full::new(Bytes::from(body))).unwrap();
                let t = Instant::now();
                match cl.request(req).await {
                    Ok(resp) => {
                        let ok = resp.status() == 200;
                        let b = resp.into_body().collect().await.map(|c| c.to_bytes()).unwrap_or_default();
                        lat.push(t.elapsed().as_micros() as u64);
                        if !ok { errs += 1; continue; }
                        let how = serde_json::from_slice::<serde_json::Value>(&b).ok().and_then(|v| v["how"].as_str().map(|s| s.to_string())).unwrap_or_else(|| "?".into());
                        *hows.entry(how).or_default() += 1;
                    }
                    Err(_) => { errs += 1; }
                }
            }
            (lat, hows, errs)
        }));
    }
    let (mut lat, mut hows, mut errs) = (Vec::new(), BTreeMap::new(), 0u64);
    for h in hs { let (l, hw, e) = h.await.unwrap(); lat.extend(l); errs += e; for (k, v) in hw { *hows.entry(k).or_insert(0u64) += v; } }
    let wall = t0.elapsed().as_secs_f64();
    lat.sort_unstable();
    let p = |q: f64| if lat.is_empty() { 0.0 } else { lat[((lat.len() as f64 * q) as usize).min(lat.len() - 1)] as f64 / 1000.0 };
    println!("{}", serde_json::json!({"sessions": n, "reqs_per_session": r, "calls": lat.len(), "errors": errs, "wall_s": (wall * 1000.0).round() / 1000.0,
        "calls_per_s": (lat.len() as f64 / wall).round(), "p50_ms": p(0.5), "p90_ms": p(0.9), "p99_ms": p(0.99), "max_ms": p(1.0), "how": hows, "url": url, "mode": mode}));
}
