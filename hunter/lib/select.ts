// Keenable SELECT (SQL over live web search with semantic functions) over MCP streamable HTTP.
import { readFileSync } from 'fs'; import { homedir } from 'os';
const KEY = process.env.KEENABLE_API_KEY || JSON.parse(readFileSync(homedir() + '/.keenable/config.json', 'utf8')).api_key;
const URL_ = 'https://select.keenable.ai/mcp';
const H = { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'X-API-Key': KEY };
async function rpc(method: string, params: any, id: number) {
  const r = await fetch(URL_, { method: 'POST', headers: H, body: JSON.stringify({ jsonrpc: '2.0', id, method, params }), signal: AbortSignal.timeout(300000) });
  const t = await r.text(); const line = t.split('\n').filter(l => l.startsWith('data:')).pop(); const j = JSON.parse(line ? line.slice(5) : t);
  if (j.error) throw new Error('SELECT ' + JSON.stringify(j.error).slice(0, 400)); return j.result;
}
export async function selectSchema() { await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'greenlight', version: '0.1' } }, 1); const t = await rpc('tools/list', {}, 2); return t.tools.find((x: any) => x.name === 'select'); }
export async function runSelect(sql: string) {
  await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'greenlight', version: '0.1' } }, 1);
  const r = await rpc('tools/call', { name: 'select', arguments: { query: sql } }, 3);
  const txt = (r.content || []).map((c: any) => c.text).join('\n'); let data: any = r.structuredContent; if (!data) { try { data = JSON.parse(txt); } catch { data = txt; } }
  return { isError: r.isError, data, text: txt };
}
