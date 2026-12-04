import type { StudioStats } from '../types';
import type { Biz, Extras } from '../data/portal';
import type { Order } from '../data/sheet';
import type { Numbers } from '../data/world';
import { Bars, Card, dayTime, host, n0, usd } from './bits';

interface MoneyProps {
  list: Biz[];
  stats: StudioStats;
  extras: Extras;
  orders: Order[];
  numbers: Numbers | null;
  onPick: (slug: string) => void;
}

/** Payments, requests, cost per ad and the machines. Test payments are labelled as test payments. */
export function Money({ list, stats, extras, orders, numbers, onPick }: MoneyProps) {
  const paid = list.filter((b) => b.snap?.paid).sort((a, b) => (b.snap?.paid?.at || '').localeCompare(a.snap?.paid?.at || ''));
  const real = paid.filter((b) => !b.snap?.paid?.test);
  const cost = numbers?.tokens?.COST_PER_AD?.value || null;
  const gpu = numbers?.tokens?.GPU_COST?.value || null;
  const events = stats.events || [];
  const funnel = [
    { label: 'Page opened', type: 'open' },
    { label: 'Film played', type: 'play' },
    { label: 'Checkout started', type: 'checkout_start' },
    { label: 'Paid', type: 'paid' },
  ].map((s) => ({ label: s.label, n: events.find((e) => e.type === s.type)?.n ?? 0 }));
  const fleet = extras.fleet;
  const up = (fleet?.machines || []).filter((m) => m.up);

  return (
    <div className="po-money">
      <dl className="po-figures">
        <div>
          <dt>Revenue, real</dt>
          <dd>{n0(real.length * 99)} €</dd>
        </div>
        <div>
          <dt>Paid by an owner</dt>
          <dd>{n0(real.length)}</dd>
        </div>
        <div>
          <dt>Test payments</dt>
          <dd>{n0(paid.length - real.length)}</dd>
        </div>
        <div>
          <dt>Requests</dt>
          <dd>{n0(orders.length)}</dd>
        </div>
        {cost && (
          <div>
            <dt>Cost per film</dt>
            <dd>{cost}</dd>
          </div>
        )}
        <div>
          <dt>Price</dt>
          <dd>99 €</dd>
        </div>
        {gpu && (
          <div>
            <dt>GPU, metered</dt>
            <dd>{gpu}</dd>
          </div>
        )}
        {fleet && (
          <div>
            <dt>Machines, per hour</dt>
            <dd>{usd(up.reduce((n, m) => n + m.usd_per_h, 0))}</dd>
          </div>
        )}
      </dl>

      <div className="po-two">
        <Card title="Payments" aside="CREEM">
          <table className="po-table">
            <thead>
              <tr>
                <th>Business</th>
                <th>When</th>
                <th className="num">Amount</th>
                <th>Kind</th>
              </tr>
            </thead>
            <tbody>
              {paid.map((b) => (
                <tr key={b.slug} onClick={() => onPick(b.slug)} tabIndex={0}>
                  <td>
                    <b>{b.name}</b>
                  </td>
                  <td className="nw">{dayTime(b.snap?.paid?.at)}</td>
                  <td className="num">99 €</td>
                  <td className="nw">{b.snap?.paid?.test ? 'Test payment' : 'Payment'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>

        {events.length > 0 && (
          <Card title="Owner-page events" aside="live site, to 14:08 · all our own">
            <Bars wide rows={funnel} lit="Paid" />

          </Card>
        )}

        <Card title="Requests" aside="landing form · sheet service, live">
          <table className="po-table">
            <thead>
              <tr>
                <th>When</th>
                <th>Website</th>
                <th>Answer to</th>
                <th>Note</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((o) => (
                <tr key={o.at + o.url}>
                  <td className="nw">{dayTime(o.at)}</td>
                  <td>{host(o.url)}</td>
                  <td>
                    <a className="po-link" href={`mailto:${o.contact}`}>
                      {o.contact}
                    </a>
                  </td>
                  <td>{o.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {orders.length === 0 ? <p className="po-quiet">None.</p> : <p className="po-foot">Not wired: a request does not start a film.</p>}
        </Card>

        {extras.orders.length > 0 && (
          <Card title="Agent orders" aside="agent API, sandbox · snapshot">
            <table className="po-table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Website</th>
                  <th>Order</th>
                  <th>Payment</th>
                  <th className="num">Credits left</th>
                </tr>
              </thead>
              <tbody>
                {extras.orders.map((o) => (
                  <tr key={o.id}>
                    <td className="nw">{dayTime(o.created_at)}</td>
                    <td>{host(o.url)}</td>
                    <td>{o.status}</td>
                    <td className="nw">
                      {o.payment_state}
                      {o.sandbox ? ', sandbox' : ''}
                    </td>
                    <td className="num">{o.credits_left}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        )}
      </div>

      {fleet && (
        <section className="po-section">
          <header className="po-sechead">
            <div>
              <h2>Machines</h2>
              <p>Verda, as recorded {dayTime(fleet.at)}. Not live; several have since been deleted.</p>
            </div>
          </header>
          <table className="po-table">
            <thead>
              <tr>
                <th>Machine</th>
                <th>Job</th>
                <th>GPU</th>
                <th>State</th>
                <th className="num">In use</th>
                <th className="num">Memory</th>
                <th className="num">An hour</th>
              </tr>
            </thead>
            <tbody>
              {fleet.machines.map((m) => (
                <tr key={m.name}>
                  <td>
                    <b>{m.name}</b>
                  </td>
                  <td>{m.role}</td>
                  <td>{m.gpu}</td>
                  <td className="nw">{m.up ? (m.serving ? `Serving ${m.engine || ''}` : m.util >= 50 ? 'Working' : 'Idle') : 'Down'}</td>
                  <td className="num">{Math.round(m.util)}%</td>
                  <td className="num">{m.mem_total > 0 ? `${Math.round((m.mem_used / m.mem_total) * 100)}%` : ''}</td>
                  <td className="num">{usd(m.usd_per_h)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
