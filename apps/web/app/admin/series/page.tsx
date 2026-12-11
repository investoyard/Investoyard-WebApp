'use client';
/**
 * Admin → IPO Management → Series (2026-12-10).
 *
 * Brokers who use our application numbers in their own software. Sir enters the
 * full blocks he received for an IPO, then gives a broker a count: the system
 * takes the next free continuous run — never our own printing / online numbers,
 * never another broker's — emails it, and keeps the record. Our team only.
 */
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { SERIES_KINDS, SERIES_KIND_LABEL, formatSeriesNo, isSeriesKind, pipelineDate } from '@investoyard/shared-types';
import { useOperator } from '@/lib/operator-context';
import { operatorCan } from '@/lib/operator';
import { NoAccess } from '@/components/AdminUI';
import { PageHead } from '@/components/ui/Form';
import { Loader } from '@/components/ui/Loader';
import { Modal } from '@/components/ui/Modal';
import { SearchSelect } from '@/components/ui/SearchSelect';
import { Toasts, useToast } from '@/components/ui/Toast';
import * as api from '@/lib/tenants-admin';
import type { MasterRow, SeriesAllocationRow, SeriesBroker, SeriesIpoDetail, SeriesIpoOption, SeriesPartner, SeriesStockRow, SeriesUsageRow } from '@/lib/tenants-admin';

type Push = (text: string, tone?: 'ok' | 'err') => void;
type Tab = 'allocate' | 'records' | 'brokers' | 'usage';

const kindLabel = (k: string) => (isSeriesKind(k) ? SERIES_KIND_LABEL[k] : k);
const n = (v: number) => v.toLocaleString('en-IN');
const range = (from: number, to: number, w = 0) => `${formatSeriesNo(from, w)} – ${formatSeriesNo(to, w)}`;
const when = (d?: string | null) => (d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—');
const REPLY_KEY = 'iy.series.replyTo';
/** Pre-filled as the default CC when adding a broker; can be changed or cleared. */
const NEW_BROKER_CC = 'safalcapital@gmail.com';
const readReply = () => { try { return localStorage.getItem(REPLY_KEY) ?? ''; } catch { return ''; } };
const saveReply = (v: string) => { try { localStorage.setItem(REPLY_KEY, v); } catch { /* not available */ } };

function EmailChip({ a }: { a: SeriesAllocationRow }) {
  if (a.status === 'cancelled') return <span className="st mut">Cancelled{a.returnedToPool ? ' · returned' : ''}</span>;
  if (a.emailStatus === 'sent') return <span className="st ok" title={`Sent ${when(a.sentAt)}${a.sendCount > 1 ? ` · ${a.sendCount} times` : ''}`}>Email sent</span>;
  if (a.emailStatus === 'failed') return <span className="st bad" title={a.emailError ?? ''}>Email failed</span>;
  if (a.emailStatus === 'dev') return <span className="st warn" title={a.emailError ?? ''}>Email not set up</span>;
  return <span className="st mut">Not emailed</span>;
}

export default function SeriesAdmin() {
  const me = useOperator();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>('allocate');
  const [brokers, setBrokers] = useState<SeriesBroker[] | null>(null);
  const [partners, setPartners] = useState<SeriesPartner[]>([]);
  const [printers, setPrinters] = useState<MasterRow[]>([]);
  const [ipos, setIpos] = useState<SeriesIpoOption[]>([]);
  const [ipoQ, setIpoQ] = useState('');
  const [ipoId, setIpoId] = useState('');
  const [detail, setDetail] = useState<SeriesIpoDetail | null>(null);
  const [loadingIpo, setLoadingIpo] = useState(false);

  const loadBrokers = useCallback(() => api.fetchSeriesBrokers().then(setBrokers).catch((e) => toast.push(e.message, 'err')), [toast.push]);
  const loadIpo = useCallback((id: string) => {
    if (!id) { setDetail(null); return; }
    setLoadingIpo(true);
    api.fetchSeriesIpo(id).then(setDetail).catch((e) => toast.push(e.message, 'err')).finally(() => setLoadingIpo(false));
  }, [toast.push]);

  useEffect(() => { loadBrokers(); }, [loadBrokers]);
  useEffect(() => {
    api.fetchSeriesPartners().then(setPartners).catch((e) => toast.push(e.message, 'err'));
    api.fetchMaster('printers').then(setPrinters).catch(() => setPrinters([]));
  }, [toast.push]);
  useEffect(() => {
    const t = setTimeout(() => api.fetchSeriesIpos(ipoQ).then(setIpos).catch(() => setIpos([])), ipoQ ? 250 : 0);
    return () => clearTimeout(t);
  }, [ipoQ]);
  useEffect(() => { loadIpo(ipoId); }, [ipoId, loadIpo]);

  if (!operatorCan(me, 'series.manage')) return <NoAccess />;

  const ipoOptions = ipos.map((i) => ({
    value: i.id, label: `${i.symbol} — ${i.name}`,
    sub: [i.type === 'sme' ? 'SME' : 'Mainboard', i.openDate ? `${pipelineDate(i.openDate)} – ${pipelineDate(i.closeDate)}` : null, i.stockCount ? `${i.stockCount} block${i.stockCount === 1 ? '' : 's'}` : null, i.allocationCount ? `${i.allocationCount} given` : null].filter(Boolean).join(' · '),
  }));
  if (detail && !ipoOptions.some((o) => o.value === detail.ipo.id)) ipoOptions.unshift({ value: detail.ipo.id, label: `${detail.ipo.symbol} — ${detail.ipo.name}`, sub: '' });

  return (
    <div>
      <PageHead title="Series" sub="Give brokers and partners blocks of our application numbers for an IPO, email them, and keep the record." />
      <div className="seg" role="tablist" style={{ marginBottom: 16 }}>
        {([['allocate', 'Allocate'], ['records', 'Records'], ['brokers', `Brokers${brokers ? ` (${brokers.length})` : ''}`], ['usage', 'Usage']] as [Tab, string][]).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>

      {(tab === 'allocate' || tab === 'usage') && (
        <div className="filter-row">
          <div className="field" style={{ flex: 1, minWidth: 260, maxWidth: 520 }}>
            <label>IPO</label>
            <SearchSelect options={ipoOptions} value={ipoId} onChange={setIpoId} placeholder="Pick an IPO (type 2+ letters to search all)" />
          </div>
          <div className="field" style={{ minWidth: 200 }}>
            <label>Search all IPOs</label>
            <input className="input" value={ipoQ} placeholder="Symbol or name" onChange={(e) => setIpoQ(e.target.value)} />
          </div>
        </div>
      )}

      {tab === 'allocate' && (!ipoId
        ? <div className="banner info">Pick an IPO to see its series and give numbers to a broker.</div>
        : loadingIpo && !detail ? <Loader />
        : detail && <AllocateView d={detail} brokers={brokers ?? []} partners={partners} printers={printers} push={toast.push} reload={() => loadIpo(ipoId)} reloadBrokers={loadBrokers} />)}
      {tab === 'records' && <RecordsView brokers={brokers ?? []} partners={partners} ipos={ipos} push={toast.push} />}
      {tab === 'brokers' && <BrokersView brokers={brokers} push={toast.push} reload={loadBrokers} />}
      {tab === 'usage' && (ipoId ? <UsageView ipoId={ipoId} /> : <div className="banner info">Pick an IPO to see how many of each broker’s and partner’s numbers were used.</div>)}
      <Toasts toasts={toast.toasts} />
    </div>
  );
}

/* ── Allocate ─────────────────────────────────────────────────────────── */

function AllocateView({ d, brokers, partners, printers, push, reload, reloadBrokers }: {
  d: SeriesIpoDetail; brokers: SeriesBroker[]; partners: SeriesPartner[]; printers: MasterRow[]; push: Push; reload: () => void; reloadBrokers: () => Promise<unknown> | void;
}) {
  const [resend, setResend] = useState<SeriesAllocationRow | null>(null);
  const [cancel, setCancel] = useState<SeriesAllocationRow | null>(null);
  const ipo = d.ipo;
  return (
    <>
      <div className="card" style={{ padding: '14px 20px', marginBottom: 16 }}>
        <b>{ipo.name} ({ipo.symbol})</b>
        <span className="muted" style={{ marginLeft: 10, fontSize: 13 }}>
          {[ipo.type === 'sme' ? 'SME' : 'Mainboard', ipo.openDate ? `${pipelineDate(ipo.openDate)} – ${pipelineDate(ipo.closeDate)}` : null, ipo.exchanges.join(', ') || null].filter(Boolean).join(' · ')}
        </span>
      </div>

      {d.conflicts.length > 0 && (
        <div className="banner bad" style={{ marginBottom: 16 }}>
          <div>
            <b>Our own range runs into numbers a broker already holds.</b> Our forms would reuse these numbers. Change the IPO’s printing / online series, or cancel the broker’s block.
            <ul style={{ margin: '6px 0 0 18px' }}>
              {d.conflicts.map((c, i) => <li key={i}>{c.ours} overlaps {c.given}: {range(c.range.from, c.range.to)}</li>)}
            </ul>
          </div>
        </div>
      )}

      <StockCard d={d} printers={printers} push={push} reload={reload} />
      <GiveCard d={d} brokers={brokers} partners={partners} push={push} reload={reload} reloadBrokers={reloadBrokers} />

      <div className="card">
        <div className="card-head">
          <h3>Given for {ipo.symbol}</h3>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <span className="count-badge" title={`${d.allocations.length} lines`}>{new Set(d.allocations.map((a) => a.batchId || a.id)).size}</span>
            {d.allocations.length > 0 && <button className="btn btn-secondary btn-sm" onClick={() => api.exportSeriesAllocationsCsv({ ipoId: ipo.id }, ipo.symbol).catch((e) => push(e.message, 'err'))}>Export to Excel</button>}
          </div>
        </div>
        <AllocTable rows={d.allocations} showIpo={false} onResend={setResend} onCancel={setCancel} />
      </div>
      {resend && <ResendModal a={resend} all={d.allocations} onClose={() => setResend(null)} push={push} onDone={() => { setResend(null); reload(); }} />}
      {cancel && <CancelModal a={cancel} onClose={() => setCancel(null)} push={push} onDone={() => { setCancel(null); reload(); }} />}
    </>
  );
}

function StockCard({ d, printers, push, reload }: { d: SeriesIpoDetail; printers: MasterRow[]; push: Push; reload: () => void }) {
  const [member, setMember] = useState(d.members[0] ?? '');
  const [printerId, setPrinterId] = useState('');
  const [edit, setEdit] = useState<SeriesStockRow | null>(null);
  const activePrinters = printers.filter((p) => p.active !== false);
  const [kind, setKind] = useState<string>('syndicate');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const count = /^\d+$/.test(from) && /^\d+$/.test(to) && Number(to) >= Number(from) ? Number(to) - Number(from) + 1 : 0;

  const add = async () => {
    setBusy(true);
    try {
      await api.addSeriesStock({ ipoId: d.ipo.id, member, kind, from, to, note, printerId: printerId || undefined });
      push('Block added.');
      setFrom(''); setTo(''); setNote('');
      reload();
    } catch (e: any) { push(e.message, 'err'); } finally { setBusy(false); }
  };
  const remove = async (id: string) => {
    if (!confirm('Remove this block? Only possible while no broker holds numbers from it.')) return;
    try { await api.deleteSeriesStock(id); push('Block removed.'); reload(); } catch (e: any) { push(e.message, 'err'); }
  };

  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="card-head"><h3>Blocks received</h3><span className="count-badge">{d.stock.length}</span></div>
      <div style={{ overflowX: 'auto' }}>
        <table className="table ser-tbl">
          <thead><tr><th>Syndicate member</th><th>Type</th><th>Printer</th><th>From – To</th><th className="num">Total</th><th className="num">Ours</th><th className="num">Given</th><th className="num">Free</th><th>Next free</th><th /></tr></thead>
          <tbody>
            {d.stock.map((s) => (
              <tr key={s.id}>
                <td>{s.member}{s.note && <div className="muted" style={{ fontSize: 12 }}>{s.note}</div>}</td>
                <td>{kindLabel(s.kind)}</td>
                <td>{s.printerName ?? <span className="muted">—</span>}</td>
                <td className="mono">{range(s.from, s.to, s.width)}</td>
                <td className="num">{n(s.total)}</td>
                <td className="num" title="Our own printing / online numbers inside this block — never given to brokers">{n(s.ours)}</td>
                <td className="num">{n(s.given)}</td>
                <td className="num"><b>{n(s.free)}</b>{s.largestFree < s.free && <div className="muted" style={{ fontSize: 11.5 }}>largest run {n(s.largestFree)}</div>}</td>
                <td className="mono">{s.nextFrom !== null ? formatSeriesNo(s.nextFrom, s.width) : '—'}</td>
                <td style={{ whiteSpace: 'nowrap' }}>
                  <button className="btn btn-ghost btn-sm" onClick={() => setEdit(s)}>Edit</button>
                  <button className="btn btn-ghost btn-sm" onClick={() => remove(s.id)} aria-label="Remove block">Remove</button>
                </td>
              </tr>
            ))}
            {!d.stock.length && <tr><td colSpan={10} className="muted">No block entered yet. Add the full range Sir received below.</td></tr>}
          </tbody>
        </table>
      </div>
      <div style={{ padding: '14px 20px', borderTop: '1px solid var(--border)' }}>
        <div className="filter-row" style={{ marginBottom: 8 }}>
          <div className="field" style={{ minWidth: 220, flex: 1 }}>
            <label>Syndicate member</label>
            {d.members.length
              ? <select className="input" value={member} onChange={(e) => setMember(e.target.value)}>{d.members.map((m) => <option key={m}>{m}</option>)}</select>
              : <input className="input" value={member} placeholder="Add IPO partners on the IPO form first, or type it" onChange={(e) => setMember(e.target.value)} />}
          </div>
          <div className="field" style={{ minWidth: 180 }}>
            <label>Type</label>
            <select className="input" value={kind} onChange={(e) => setKind(e.target.value)}>{SERIES_KINDS.map((k) => <option key={k} value={k}>{SERIES_KIND_LABEL[k]}</option>)}</select>
          </div>
          <div className="field" style={{ minWidth: 130 }}>
            <label>Printer (optional)</label>
            <select className="input" value={printerId} onChange={(e) => setPrinterId(e.target.value)}>
              <option value="">—</option>
              {activePrinters.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
          <div className="field" style={{ width: 150 }}>
            <label>From</label>
            <input className="input mono" inputMode="numeric" value={from} onChange={(e) => setFrom(e.target.value.replace(/\D/g, ''))} />
          </div>
          <div className="field" style={{ width: 150 }}>
            <label>To</label>
            <input className="input mono" inputMode="numeric" value={to} onChange={(e) => setTo(e.target.value.replace(/\D/g, ''))} />
          </div>
          <div className="field" style={{ minWidth: 160, flex: 1 }}>
            <label>Note (optional)</label>
            <input className="input" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <button className="btn btn-primary" disabled={busy || !member.trim() || !count} onClick={add}>Add block</button>
        </div>
        <div className="muted" style={{ fontSize: 12.5 }}>
          {count ? <>{n(count)} numbers. </> : null}
          Enter the whole block from the merchant banker. Our own ranges inside it are kept out automatically:
          {d.ours.length
            ? d.ours.map((o, i) => <span key={i} className="mono" style={{ marginLeft: 8 }}>{o.label}: {range(o.range.from, Math.min(o.range.to, 999_999_999_999_999))}</span>)
            : <span style={{ marginLeft: 6 }}>none entered on the IPO form.</span>}
          {!printers.length && <> Printers are listed under <a href="/admin/masters/printers">Masters → Printers</a>.</>}
        </div>
      </div>
      {edit && <StockEditModal s={edit} printers={printers} onClose={() => setEdit(null)} push={push} onDone={() => { setEdit(null); reload(); }} />}
    </div>
  );
}

/** Change a block's printer or note. The numbers of a block never change; remove and re-add it for that. */
function StockEditModal({ s, printers, onClose, push, onDone }: { s: SeriesStockRow; printers: MasterRow[]; onClose: () => void; push: Push; onDone: () => void }) {
  const [printerId, setPrinterId] = useState(s.printerId ?? '');
  const [note, setNote] = useState(s.note ?? '');
  const [busy, setBusy] = useState(false);
  // the block's current printer stays offered even if it has been switched off since
  const options = printers.filter((p) => p.active !== false || p.id === s.printerId);
  const save = async () => {
    setBusy(true);
    try { await api.updateSeriesStock({ id: s.id, printerId, note }); push('Block saved.'); onDone(); }
    catch (e: any) { push(e.message, 'err'); } finally { setBusy(false); }
  };
  return (
    <Modal title="Edit block" sub={`${s.member} · ${kindLabel(s.kind)} · ${range(s.from, s.to, s.width)}`} onClose={onClose}>
      <div className="form-grid one">
        <div className="field">
          <label>Printer</label>
          <select className="input" value={printerId} onChange={(e) => setPrinterId(e.target.value)}>
            <option value="">—</option>
            {options.map((p) => <option key={p.id} value={p.id}>{p.name}{p.active === false ? ' (switched off)' : ''}</option>)}
          </select>
        </div>
        <div className="field"><label>Note (optional)</label><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></div>
      </div>
      <div className="muted" style={{ fontSize: 12.5, marginTop: 8 }}>The printer is for internal reference only and is never shown in the email. To change the numbers, remove the block and add it again.</div>
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 14 }}>
        <button className="btn btn-secondary" onClick={onClose}>Close</button>
        <button className="btn btn-primary" disabled={busy} onClick={save}>Save</button>
      </div>
    </Modal>
  );
}

/** One line on the Give card: which series (member + form type) and how many. */
interface GiveLine { key: number; series: string; count: string }
const seriesKey = (s: { member: string; kind: string }) => `${s.member}\u0000${s.kind}`;

function GiveCard({ d, brokers, partners, push, reload, reloadBrokers }: {
  d: SeriesIpoDetail; brokers: SeriesBroker[]; partners: SeriesPartner[]; push: Push; reload: () => void; reloadBrokers: () => Promise<unknown> | void;
}) {
  const active = brokers.filter((b) => b.active);
  const [recipType, setRecipType] = useState<'broker' | 'partner'>('broker');
  const [brokerId, setBrokerId] = useState('');
  const [tenantId, setTenantId] = useState('');
  const [addBroker, setAddBroker] = useState(false);
  const [lines, setLines] = useState<GiveLine[]>(() => [{ key: 1, series: d.series[0] ? seriesKey(d.series[0]) : '', count: '' }]);
  const [to, setTo] = useState('');
  const [cc, setCc] = useState('');
  const [replyTo, setReplyTo] = useState('');
  const [note, setNote] = useState('');
  const [subject, setSubject] = useState('');
  const [send, setSend] = useState(true);
  const [preview, setPreview] = useState<api.SeriesPreview | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { setReplyTo(readReply()); }, []);
  // whoever the numbers go to: a broker from our list, or one of our partners / branches
  const chosenBroker = recipType === 'broker' ? active.find((b) => b.id === brokerId) ?? null : null;
  const chosenPartner = recipType === 'partner' ? partners.find((t) => t.id === tenantId) ?? null : null;
  const recipientKey = chosenBroker ? `b:${chosenBroker.id}` : chosenPartner ? `t:${chosenPartner.id}` : '';
  const broker = chosenBroker || chosenPartner;
  useEffect(() => {
    setTo(chosenBroker?.emails ?? chosenPartner?.emails ?? '');
    setCc(chosenBroker?.defaultCc ?? '');
    setPreview(null);
  }, [recipientKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const linesSig = lines.map((l) => `${l.series}|${l.count}`).join(',');
  useEffect(() => { setPreview(null); }, [linesSig, note, subject]);

  const byKey = new Map(d.series.map((s) => [seriesKey(s), s]));
  const kindOf = (key: string) => byKey.get(key)?.kind ?? '';
  // Each form type may appear on one line only: a type already used elsewhere is not offered.
  const usedKinds = (except: number) => new Set(lines.filter((l) => l.key !== except).map((l) => kindOf(l.series)).filter(Boolean));
  const freeSeries = (except: number) => d.series.filter((s) => !usedKinds(except).has(s.kind));
  const canAdd = freeSeries(-1).length > 0 && lines.length < SERIES_KINDS.length;
  const addLine = () => {
    const next = freeSeries(-1)[0];
    if (!next) return;
    setLines((ls) => [...ls, { key: Math.max(0, ...ls.map((l) => l.key)) + 1, series: seriesKey(next), count: '' }]);
  };
  const setLine = (key: number, part: Partial<GiveLine>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...part } : l)));
  const removeLine = (key: number) => setLines((ls) => (ls.length > 1 ? ls.filter((l) => l.key !== key) : ls));

  const body = (): api.SeriesAllocateBody | null => {
    if (!broker) return null;
    const out: api.SeriesAllocateLine[] = [];
    for (const l of lines) {
      const s = byKey.get(l.series);
      const c = /^\d+$/.test(l.count) ? Number(l.count) : 0;
      if (!s || !c) return null;
      out.push({ member: s.member, kind: s.kind, count: c });
    }
    return {
      ipoId: d.ipo.id, ...(chosenBroker ? { brokerId: chosenBroker.id } : { tenantId: chosenPartner!.id }),
      lines: out, to, cc, replyTo, note, subject: subject.trim() || undefined, send,
    };
  };
  const total = lines.reduce((n, l) => n + (/^\d+$/.test(l.count) ? Number(l.count) : 0), 0);

  const doPreview = async () => {
    const b = body(); if (!b) return;
    setBusy(true);
    try { setPreview(await api.previewSeriesAllocation(b)); } catch (e: any) { push(e.message, 'err'); } finally { setBusy(false); }
  };
  const doAllocate = async () => {
    const b = body(); if (!b) return;
    setBusy(true);
    try {
      const rows = await api.allocateSeries(b);
      saveReply(replyTo.trim());
      const what = rows.map((a) => `${kindLabel(a.kind)} ${range(a.from, a.to, a.width)}`).join('; ');
      const st = rows[0]?.emailStatus;
      push(!send ? `Given to ${rows[0]?.brokerName}: ${what}. Not emailed.`
        : st === 'sent' ? `Given to ${rows[0]?.brokerName}: ${what}. Email sent.`
        : `Given to ${rows[0]?.brokerName}: ${what}. The email did not go: ${rows[0]?.emailError ?? 'unknown'}. Use Resend.`, st === 'sent' || !send ? 'ok' : 'err');
      setLines([{ key: 1, series: d.series[0] ? seriesKey(d.series[0]) : '', count: '' }]);
      setNote(''); setSubject(''); setPreview(null);
      reload();
    } catch (e: any) { push(e.message, 'err'); } finally { setBusy(false); }
  };

  if (!d.series.length) {
    return <div className="banner info" style={{ marginBottom: 16 }}>Add a block above before giving numbers to a broker.</div>;
  }
  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="card-head"><h3>Give numbers to a broker or partner</h3></div>
      <div style={{ padding: '14px 20px' }}>
        <div className="seg" role="tablist" aria-label="Send to" style={{ marginBottom: 12 }}>
          {([['broker', 'Broker'], ['partner', 'Partner']] as const).map(([k, l]) => (
            <button key={k} role="tab" aria-selected={recipType === k} className={recipType === k ? 'on' : ''} onClick={() => setRecipType(k)}>{l}</button>
          ))}
        </div>
        {recipType === 'broker' && !active.length && <div className="banner info" style={{ marginBottom: 12 }}>No active broker yet. Use + Add to create one.</div>}
        {recipType === 'partner' && !partners.length && <div className="banner info" style={{ marginBottom: 12 }}>No active partner or branch found.</div>}
        <div className="filter-row" style={{ alignItems: 'flex-end' }}>
          {recipType === 'broker' ? (
            <>
              <div className="field" style={{ minWidth: 260, flex: 1, maxWidth: 520 }}>
                <label>Broker</label>
                <SearchSelect options={active.map((b) => ({ value: b.id, label: b.name, sub: b.emails }))} value={brokerId} onChange={setBrokerId} placeholder="Pick a broker" />
              </div>
              <button className="btn btn-secondary" onClick={() => setAddBroker(true)} title="Add a broker who is not in the list">+ Add</button>
            </>
          ) : (
            <div className="field" style={{ minWidth: 260, flex: 1, maxWidth: 520 }}>
              <label>Partner</label>
              <SearchSelect
                options={partners.map((t) => ({
                  value: t.id,
                  label: t.code ? `${t.name} (${t.code})` : t.name,
                  sub: [t.type === 'branch' ? `Branch${t.parentName ? ` of ${t.parentName}` : ''}` : 'Partner', t.emails || 'no email on file'].join(' · '),
                }))}
                value={tenantId} onChange={setTenantId} placeholder="Pick a partner or branch"
              />
            </div>
          )}
        </div>
        {chosenPartner && !chosenPartner.emails && (
          <div className="banner warn" style={{ marginBottom: 12 }}>This partner has no email address on file. Enter one in To below.</div>
        )}
        {addBroker && (
          <BrokerModal b={null} onClose={() => setAddBroker(false)} push={push}
            onDone={async (saved) => { setAddBroker(false); await reloadBrokers(); if (saved) { setRecipType('broker'); setBrokerId(saved.id); } }} />
        )}

        <div style={{ overflowX: 'auto', marginBottom: 6 }}>
          <table className="table ser-tbl">
            <thead><tr><th>Series (form type)</th><th style={{ width: 150 }}>How many</th><th>Next free · largest run</th><th style={{ width: 60 }} /></tr></thead>
            <tbody>
              {lines.map((l) => {
                const s = byKey.get(l.series);
                const opts = freeSeries(l.key);
                return (
                  <tr key={l.key}>
                    <td>
                      <select className="input" value={l.series} onChange={(e) => setLine(l.key, { series: e.target.value })}>
                        {opts.map((o) => <option key={seriesKey(o)} value={seriesKey(o)}>{kindLabel(o.kind)} · {o.member} — {n(o.free)} free</option>)}
                      </select>
                    </td>
                    <td><input className="input mono" inputMode="numeric" value={l.count} onChange={(e) => setLine(l.key, { count: e.target.value.replace(/\D/g, '') })} /></td>
                    <td className="muted" style={{ fontSize: 12.5 }}>
                      {s ? (s.free ? <><span className="mono">{s.next !== null ? formatSeriesNo(s.next, s.width) : '—'}</span> · {n(s.largest)}</> : 'No free numbers left') : '—'}
                    </td>
                    <td>{lines.length > 1 && <button className="btn btn-ghost btn-sm" onClick={() => removeLine(l.key)} aria-label="Remove line">Remove</button>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 14, flexWrap: 'wrap' }}>
          <button className="btn btn-secondary btn-sm" disabled={!canAdd} onClick={addLine} title={canAdd ? 'Add another form type to this email' : 'Every form type with a block is already on a line'}>Add line</button>
          <span className="muted" style={{ fontSize: 12.5 }}>One line per form type; all lines go in one email.{total ? ` Total ${n(total)} numbers.` : ''}</span>
        </div>

        {broker && (
          <div className="form-grid" style={{ marginBottom: 12 }}>
            <div className="field"><label>To</label><input className="input" value={to} onChange={(e) => setTo(e.target.value)} /></div>
            <div className="field"><label>CC (optional)</label><input className="input" value={cc} placeholder="comma-separated" onChange={(e) => setCc(e.target.value)} /></div>
            <div className="field"><label>Reply-To (optional)</label><input className="input" value={replyTo} placeholder="where the reply goes" onChange={(e) => setReplyTo(e.target.value)} /></div>
            <div className="field full"><label>Subject (optional)</label><input className="input" value={subject} placeholder={preview?.standardSubject ?? 'Leave blank for the standard subject'} onChange={(e) => setSubject(e.target.value)} /></div>
            <div className="field full"><label>Note in the email (optional)</label><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></div>
          </div>
        )}

        <div style={{ marginBottom: 12 }}>
          <button className="btn btn-secondary" disabled={busy || !body()} onClick={doPreview}>Preview</button>
          {!body() && <span className="muted" style={{ fontSize: 12.5, marginLeft: 10 }}>Pick a {recipType} and enter how many on every line.</span>}
        </div>

        {preview && (preview.ok ? (
          <div className="card" style={{ padding: 14, marginBottom: 12, background: 'var(--bg-2)' }}>
            <div style={{ marginBottom: 8 }}>{preview.broker.name} gets:</div>
            <ul style={{ margin: '0 0 10px 18px' }}>
              {preview.lines.map((l) => <li key={l.kind}>{kindLabel(l.kind)}: <b className="mono">{l.block!.fromText} – {l.block!.toText}</b> ({n(l.count)} numbers)</li>)}
            </ul>
            {preview.email && <>
              <div style={{ fontSize: 13.5, marginBottom: 8 }}><span className="muted">Subject:</span> <b>{preview.email.subject}</b></div>
              <iframe title="Email preview" srcDoc={preview.email.html} sandbox="" style={{ width: '100%', height: 480, border: '1px solid var(--border)', borderRadius: 8, background: '#fff' }} />
            </>}
          </div>
        ) : (
          <div className="banner warn" style={{ marginBottom: 12 }}>
            <div>
              Not every line fits, so nothing would be given:
              <ul style={{ margin: '6px 0 0 18px' }}>
                {preview.lines.filter((l) => !l.block).map((l) => (
                  <li key={l.kind}>{kindLabel(l.kind)}: {!l.hasStock ? 'no block is entered for this series' : l.largest ? `no continuous run of ${n(l.count)} free numbers (the largest is ${n(l.largest)})` : 'no free numbers left'}</li>
                ))}
              </ul>
            </div>
          </div>
        ))}

        <div style={{ display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap' }}>
          <button className="btn btn-primary" disabled={busy || !body() || !preview?.ok} onClick={doAllocate}>
            {send ? 'Give numbers and send email' : 'Give numbers (no email)'}
          </button>
          <label style={{ display: 'inline-flex', gap: 6, alignItems: 'center', fontSize: 13 }}>
            <input type="checkbox" checked={send} onChange={(e) => setSend(e.target.checked)} /> Send the email now
          </label>
          {!preview?.ok && body() && <span className="muted" style={{ fontSize: 12.5 }}>Preview first to see the exact numbers.</span>}
        </div>
      </div>
    </div>
  );
}

/**
 * The "Given" grid, on the Allocate tab and the Records tab (rebuilt 2026-12-11).
 *
 * ONE ROW PER EMAIL, not per line: the lines given in one email share a batch and
 * Resend sends them together, so that is the unit the operator acts on. The
 * addresses, member, printer and per-line Cancel live in the row's expanded
 * panel; the row itself carries only who, what numbers, and whether the email went.
 */
interface GivenBatch {
  key: string; lines: SeriesAllocationRow[]; head: SeriesAllocationRow;
  name: string; partner: boolean; partnerCode: string | null; ipos: string[];
  createdAt: string; createdByName: string | null; held: number; active: number;
}

const KIND_ORDER = new Map<string, number>(SERIES_KINDS.map((k, i) => [k as string, i]));
const dayOnly = (d: string) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const timeOnly = (d: string) => new Date(d).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });

function batchesOf(rows: SeriesAllocationRow[]): GivenBatch[] {
  const map = new Map<string, SeriesAllocationRow[]>();
  for (const r of rows) {
    const k = r.batchId || r.id;
    map.set(k, [...(map.get(k) ?? []), r]);
  }
  return [...map.entries()].map(([key, ls]) => {
    const lines = [...ls].sort((a, b) => (KIND_ORDER.get(a.kind) ?? 99) - (KIND_ORDER.get(b.kind) ?? 99) || a.from - b.from);
    const live = lines.filter((l) => l.status !== 'cancelled');
    const head = live[0] ?? lines[0];
    return {
      key, lines, head,
      name: head.brokerName ?? '—', partner: head.recipientType === 'partner', partnerCode: head.partnerCode,
      ipos: [...new Set(lines.map((l) => l.ipoSymbol).filter(Boolean) as string[])],
      createdAt: lines.reduce((m, l) => (l.createdAt < m ? l.createdAt : m), lines[0].createdAt),
      createdByName: head.createdByName,
      held: live.reduce((s, l) => s + l.count, 0), active: live.length,
    };
  }).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

/** Does a search box entry match this email? A number matches a line whose range holds it. */
function batchMatches(b: GivenBatch, q: string) {
  const t = q.trim().toLowerCase();
  if (!t) return true;
  if (/^\d+$/.test(t)) {
    const v = Number(t);
    if (b.lines.some((l) => v >= l.from && v <= l.to)) return true;
  }
  const hay = [b.name, b.partnerCode, b.head.toEmails, b.head.ccEmails, ...b.ipos, ...b.lines.map((l) => kindLabel(l.kind))].filter(Boolean).join(' ').toLowerCase();
  return hay.includes(t);
}

function AllocTable({ rows, showIpo, onResend, onCancel }: { rows: SeriesAllocationRow[]; showIpo: boolean; onResend: (a: SeriesAllocationRow) => void; onCancel: (a: SeriesAllocationRow) => void }) {
  const [who, setWho] = useState<'all' | 'broker' | 'partner'>('all');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const all = useMemo(() => batchesOf(rows), [rows]);

  if (!rows.length) return <div className="sga-empty">Nothing given yet. Numbers given above appear here, one row per email.</div>;

  const brokersN = all.filter((b) => !b.partner).length;
  const partnersN = all.length - brokersN;
  const shown = all.filter((b) => (who === 'all' || (who === 'partner') === b.partner) && batchMatches(b, q));

  // One chip per recipient: how many emails and how many numbers they still hold.
  const people = new Map<string, { name: string; partner: boolean; emails: number; held: number }>();
  for (const b of shown) {
    const k = `${b.partner ? 't' : 'b'}:${b.name}`;
    const p = people.get(k) ?? { name: b.name, partner: b.partner, emails: 0, held: 0 };
    p.emails += 1; p.held += b.held;
    people.set(k, p);
  }
  const cols = showIpo ? 7 : 6;

  return (
    <div className="sga">
      <div className="sga-bar">
        <div className="seg" role="group" aria-label="Show">
          <button type="button" className={who === 'all' ? 'on' : ''} onClick={() => setWho('all')}>All <span className="sga-n">{all.length}</span></button>
          <button type="button" className={who === 'broker' ? 'on' : ''} onClick={() => setWho('broker')} disabled={!brokersN}>Brokers <span className="sga-n">{brokersN}</span></button>
          <button type="button" className={who === 'partner' ? 'on' : ''} onClick={() => setWho('partner')} disabled={!partnersN}>Partners <span className="sga-n">{partnersN}</span></button>
        </div>
        <input className="input sga-search" type="search" placeholder="Search name, email or an application number" aria-label="Search" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      {/* only when it says something the rows do not: someone holds more than one email */}
      {people.size > 0 && people.size < shown.length && (
        <div className="sga-people" aria-label="Numbers held by each recipient">
          {[...people.values()].sort((a, b) => b.held - a.held).map((p) => (
            <span key={`${p.partner}${p.name}`} className="sga-person">
              <b>{p.name}</b>
              <span className={`sga-tag${p.partner ? ' partner' : ''}`}>{p.partner ? 'Partner' : 'Broker'}</span>
              <span className="sga-person-n">{p.emails} {p.emails === 1 ? 'email' : 'emails'} · {n(p.held)} numbers</span>
            </span>
          ))}
        </div>
      )}

      <div className="sga-wrap">
        <table className="table sga-tbl">
          <thead>
            <tr>
              <th className="sga-chev-h" aria-label="Details" />
              <th>Date</th>
              {showIpo && <th>IPO</th>}
              <th>Given to</th>
              <th>Numbers given</th>
              <th className="num">Total</th>
              <th>Email</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((b) => {
              const isOpen = open === b.key;
              const allCancelled = b.active === 0;
              return (
                <Fragment key={b.key}>
                  <tr className={`sga-row${isOpen ? ' open' : ''}${allCancelled ? ' gone' : ''}`} onClick={() => setOpen(isOpen ? null : b.key)}>
                    <td className="sga-chev">
                      <button type="button" aria-expanded={isOpen} aria-label={isOpen ? 'Hide details' : 'Show details'} onClick={(e) => { e.stopPropagation(); setOpen(isOpen ? null : b.key); }}>
                        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M6 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
                      </button>
                    </td>
                    <td className="sga-date">{dayOnly(b.createdAt)}<small>{timeOnly(b.createdAt)}</small></td>
                    {showIpo && <td className="sga-ipo">{b.ipos.join(', ') || '—'}</td>}
                    <td className="sga-who">
                      <b>{b.name}</b>
                      <span className={`sga-tag${b.partner ? ' partner' : ''}`}>{b.partner ? `Partner${b.partnerCode ? ` · ${b.partnerCode}` : ''}` : 'Broker'}</span>
                    </td>
                    <td className="sga-lines">
                      {b.lines.map((l) => (
                        <div key={l.id} className={`sga-line${l.status === 'cancelled' ? ' gone' : ''}`}>
                          <span className="sga-kind">{kindLabel(l.kind)}</span>
                          <span className="sga-rng">{range(l.from, l.to, l.width)}</span>
                          <span className="sga-cnt">{n(l.count)}</span>
                        </div>
                      ))}
                    </td>
                    <td className="num sga-total">{allCancelled ? <span className="muted">0</span> : n(b.held)}</td>
                    <td className="sga-mail" onClick={(e) => e.stopPropagation()}>
                      <EmailChip a={b.head} />
                      {!allCancelled && <button type="button" className="btn btn-ghost btn-sm" onClick={() => onResend(b.head)}>{b.head.emailStatus === 'sent' ? 'Resend' : 'Send'}</button>}
                    </td>
                  </tr>
                  {isOpen && (
                    <tr className="sga-detail">
                      <td colSpan={cols}>
                        <div className="sga-panel">
                          <dl className="sga-dl">
                            <div><dt>To</dt><dd>{b.head.toEmails || '—'}</dd></div>
                            <div><dt>CC</dt><dd>{b.head.ccEmails || '—'}</dd></div>
                            <div><dt>Reply-To</dt><dd>{b.head.replyTo || '—'}</dd></div>
                            <div><dt>Subject</dt><dd>{b.head.subject || 'Standard subject'}</dd></div>
                            <div><dt>Sent</dt><dd>{b.head.sentAt ? `${when(b.head.sentAt)}${b.head.sendCount > 1 ? ` · ${b.head.sendCount} times` : ''}` : '—'}{b.head.emailError && <span className="sga-err">{b.head.emailError}</span>}</dd></div>
                            <div><dt>Given by</dt><dd>{b.createdByName ?? '—'} · {when(b.createdAt)}</dd></div>
                            {new Set(b.lines.map((l) => l.member)).size === 1 && <div><dt>Member</dt><dd>{b.lines[0].member || '—'}</dd></div>}
                            {b.head.note && <div><dt>Note</dt><dd>{b.head.note}</dd></div>}
                          </dl>
                          <div className="sga-sub-wrap">
                            <table className="table sga-sub">
                              <thead><tr><th>Form type</th>{new Set(b.lines.map((l) => l.member)).size > 1 && <th>Member</th>}<th>Printer</th><th>From – To</th><th className="num">Count</th><th>Status</th><th /></tr></thead>
                              <tbody>
                                {b.lines.map((l) => (
                                  <tr key={l.id} className={l.status === 'cancelled' ? 'gone' : undefined}>
                                    <td className="sga-nw">{kindLabel(l.kind)}</td>
                                    {new Set(b.lines.map((x) => x.member)).size > 1 && <td>{l.member || '—'}</td>}
                                    <td>{l.printerName || '—'}</td>
                                    <td className="mono">{range(l.from, l.to, l.width)}</td>
                                    <td className="num">{n(l.count)}</td>
                                    <td>
                                      {l.status === 'cancelled'
                                        ? <><span className="st mut">Cancelled{l.returnedToPool ? ' · returned to pool' : ''}</span>{(l.cancelReason || l.cancelledByName) && <small className="sga-why">{[l.cancelReason, l.cancelledByName && `by ${l.cancelledByName}`].filter(Boolean).join(' · ')}</small>}</>
                                        : <span className="st ok">Held</span>}
                                    </td>
                                    <td className="sga-act">{l.status !== 'cancelled' && <button type="button" className="btn btn-ghost btn-sm" onClick={() => onCancel(l)}>Cancel line</button>}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
            {!shown.length && <tr><td colSpan={cols} className="sga-none">Nothing matches. Clear the search or pick All.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ResendModal({ a, all, onClose, push, onDone }: { a: SeriesAllocationRow; all: SeriesAllocationRow[]; onClose: () => void; push: Push; onDone: () => void }) {
  const lines = all.filter((r) => r.batchId === a.batchId && r.status !== 'cancelled');
  const [to, setTo] = useState(a.toEmails);
  const [cc, setCc] = useState(a.ccEmails ?? '');
  const [replyTo, setReplyTo] = useState(a.replyTo ?? '');
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      const rs = await api.resendSeriesAllocation({ id: a.id, to, cc, replyTo });
      const r = rs.find((x) => x.status !== 'cancelled') ?? rs[0];
      push(r?.emailStatus === 'sent' ? 'Email sent.' : `The email did not go: ${r?.emailError ?? 'unknown'}`, r?.emailStatus === 'sent' ? 'ok' : 'err');
      onDone();
    } catch (e: any) { push(e.message, 'err'); } finally { setBusy(false); }
  };
  return (
    <Modal title={`${a.emailStatus === 'sent' ? 'Resend' : 'Send'} email — ${a.brokerName}`} sub="Sends the whole email again, with every line in it that is not cancelled." onClose={onClose}>
      <ul style={{ margin: '0 0 12px 18px', fontSize: 13.5 }}>
        {(lines.length ? lines : [a]).map((r) => <li key={r.id}>{kindLabel(r.kind)}: <span className="mono">{range(r.from, r.to, r.width)}</span> ({n(r.count)} numbers)</li>)}
      </ul>
      <div className="form-grid one">
        <div className="field"><label>To</label><input className="input" value={to} onChange={(e) => setTo(e.target.value)} /></div>
        <div className="field"><label>CC</label><input className="input" value={cc} onChange={(e) => setCc(e.target.value)} /></div>
        <div className="field"><label>Reply-To</label><input className="input" value={replyTo} onChange={(e) => setReplyTo(e.target.value)} /></div>
      </div>
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 14 }}>
        <button className="btn btn-secondary" onClick={onClose}>Close</button>
        <button className="btn btn-primary" disabled={busy} onClick={go}>Send email</button>
      </div>
    </Modal>
  );
}

function CancelModal({ a, onClose, push, onDone }: { a: SeriesAllocationRow; onClose: () => void; push: Push; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [back, setBack] = useState(false);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try { await api.cancelSeriesAllocation({ id: a.id, reason, returnToPool: back }); push('Allocation cancelled.'); onDone(); }
    catch (e: any) { push(e.message, 'err'); } finally { setBusy(false); }
  };
  return (
    <Modal title={`Cancel — ${a.brokerName}`} sub={`${kindLabel(a.kind)} ${range(a.from, a.to, a.width)} (${n(a.count)} numbers)`} onClose={onClose}>
      <div className="field"><label>Reason (optional)</label><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} /></div>
      <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 13.5, marginTop: 6 }}>
        <input type="checkbox" checked={back} onChange={(e) => setBack(e.target.checked)} style={{ marginTop: 3 }} />
        <span>Return these numbers to the free pool so they can be given again. <span className="muted">Only tick this if you are sure the broker has not printed or used any of them.</span></span>
      </label>
      <div className="muted" style={{ fontSize: 12.5, marginTop: 10 }}>The broker is not emailed about a cancellation. The record stays in the log.</div>
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 14 }}>
        <button className="btn btn-secondary" onClick={onClose}>Keep it</button>
        <button className="btn btn-danger" disabled={busy} onClick={go}>Cancel allocation</button>
      </div>
    </Modal>
  );
}

/* ── Records ──────────────────────────────────────────────────────────── */

function RecordsView({ brokers, partners, ipos, push }: { brokers: SeriesBroker[]; partners: SeriesPartner[]; ipos: SeriesIpoOption[]; push: Push }) {
  // one filter for both: 'b:<id>' a broker, 't:<id>' a partner
  const [who, setWho] = useState('');
  const brokerId = who.startsWith('b:') ? who.slice(2) : '';
  const tenantId = who.startsWith('t:') ? who.slice(2) : '';
  const [ipoId, setIpoId] = useState('');
  const [rows, setRows] = useState<SeriesAllocationRow[] | null>(null);
  const [resend, setResend] = useState<SeriesAllocationRow | null>(null);
  const [cancel, setCancel] = useState<SeriesAllocationRow | null>(null);
  const load = useCallback(() => {
    setRows(null);
    api.fetchSeriesAllocations({ ipoId, brokerId, tenantId }).then(setRows).catch((e) => { push(e.message, 'err'); setRows([]); });
  }, [ipoId, brokerId, tenantId, push]);
  useEffect(() => { load(); }, [load]);
  const withGiven = ipos.filter((i) => i.allocationCount > 0);
  const totals = useMemo(() => (rows ?? []).filter((r) => r.status === 'active').reduce((s, r) => s + r.count, 0), [rows]);
  return (
    <>
      <div className="filter-row">
        <div className="field" style={{ minWidth: 240 }}>
          <label>Broker / partner</label>
          <select className="input" value={who} onChange={(e) => setWho(e.target.value)}>
            <option value="">All brokers and partners</option>
            <optgroup label="Brokers">{brokers.map((b) => <option key={b.id} value={`b:${b.id}`}>{b.name}</option>)}</optgroup>
            {partners.some((t) => t.allocationCount > 0) && (
              <optgroup label="Partners">{partners.filter((t) => t.allocationCount > 0).map((t) => <option key={t.id} value={`t:${t.id}`}>{t.name}{t.code ? ` (${t.code})` : ''}</option>)}</optgroup>
            )}
          </select>
        </div>
        <div className="field" style={{ minWidth: 240 }}>
          <label>IPO</label>
          <select className="input" value={ipoId} onChange={(e) => setIpoId(e.target.value)}>
            <option value="">All IPOs</option>
            {withGiven.map((i) => <option key={i.id} value={i.id}>{i.symbol} — {i.name}</option>)}
          </select>
        </div>
        <button className="btn btn-secondary" disabled={!rows?.length} onClick={() => api.exportSeriesAllocationsCsv({ ipoId, brokerId, tenantId }, 'series').catch((e) => push(e.message, 'err'))}>Export to Excel</button>
      </div>
      <div className="card">
        <div className="card-head">
          <h3>Allocations</h3>
          <span className="muted" style={{ fontSize: 13 }}>{rows ? `${n(new Set(rows.map((r) => r.batchId || r.id)).size)} emails · ${n(rows.length)} lines · ${n(totals)} numbers held` : ''}</span>
        </div>
        {!rows ? <Loader /> : <AllocTable rows={rows} showIpo onResend={setResend} onCancel={setCancel} />}
      </div>
      {resend && <ResendModal a={resend} all={rows ?? []} onClose={() => setResend(null)} push={push} onDone={() => { setResend(null); load(); }} />}
      {cancel && <CancelModal a={cancel} onClose={() => setCancel(null)} push={push} onDone={() => { setCancel(null); load(); }} />}
    </>
  );
}

/* ── Brokers ──────────────────────────────────────────────────────────── */

function BrokersView({ brokers, push, reload }: { brokers: SeriesBroker[] | null; push: Push; reload: () => void }) {
  const [edit, setEdit] = useState<SeriesBroker | 'new' | null>(null);
  return (
    <div className="card">
      <div className="card-head">
        <h3>Brokers</h3>
        <button className="btn btn-primary btn-sm" onClick={() => setEdit('new')}>Add broker</button>
      </div>
      {!brokers ? <Loader /> : (
        <div style={{ overflowX: 'auto' }}>
          <table className="table ser-tbl">
            <thead><tr><th>Name</th><th>Contact</th><th>Email</th><th>Default CC</th><th className="num">Allocations</th><th>Status</th><th /></tr></thead>
            <tbody>
              {brokers.map((b) => (
                <tr key={b.id}>
                  <td><b>{b.name}</b>{b.notes && <div className="muted" style={{ fontSize: 12 }}>{b.notes}</div>}</td>
                  <td>{b.contactPerson ?? '—'}<div className="muted" style={{ fontSize: 12 }}>{b.mobile ?? ''}</div></td>
                  <td>{b.emails}</td>
                  <td>{b.defaultCc ?? '—'}</td>
                  <td className="num">{b._count?.allocations ?? 0}</td>
                  <td>{b.active ? <span className="st ok">Active</span> : <span className="st mut">Inactive</span>}</td>
                  <td><button className="btn btn-ghost btn-sm" onClick={() => setEdit(b)}>Edit</button></td>
                </tr>
              ))}
              {!brokers.length && <tr><td colSpan={7} className="muted">No broker yet.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      {edit && <BrokerModal b={edit === 'new' ? null : edit} onClose={() => setEdit(null)} push={push} onDone={() => { setEdit(null); reload(); }} />}
    </div>
  );
}

function BrokerModal({ b, onClose, push, onDone }: { b: SeriesBroker | null; onClose: () => void; push: Push; onDone: (saved?: SeriesBroker) => void }) {
  const [f, setF] = useState({
    name: b?.name ?? '', contactPerson: b?.contactPerson ?? '', mobile: b?.mobile ?? '',
    // a NEW broker starts with our own address in CC (Sir, 2026-12-11); editing keeps whatever the broker has
    emails: b?.emails ?? '', defaultCc: b ? (b.defaultCc ?? '') : NEW_BROKER_CC, notes: b?.notes ?? '', active: b?.active ?? true,
  });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f, v: any) => setF((x) => ({ ...x, [k]: v }));
  const save = async () => {
    setBusy(true);
    try {
      const saved = b ? await api.updateSeriesBroker({ id: b.id, ...f }) : await api.createSeriesBroker(f);
      push(b ? 'Broker saved.' : 'Broker added.');
      onDone(saved);
    } catch (e: any) { push(e.message, 'err'); } finally { setBusy(false); }
  };
  return (
    <Modal title={b ? `Edit ${b.name}` : 'Add broker'} onClose={onClose}>
      <div className="form-grid two">
        <div className="field full"><label>Broker name</label><input className="input" value={f.name} onChange={(e) => set('name', e.target.value)} /></div>
        <div className="field"><label>Contact person</label><input className="input" value={f.contactPerson} onChange={(e) => set('contactPerson', e.target.value)} /></div>
        <div className="field"><label>Mobile</label><input className="input" inputMode="tel" value={f.mobile} onChange={(e) => set('mobile', e.target.value)} /></div>
        <div className="field full"><label>Email</label><input className="input" value={f.emails} placeholder="one or more, comma-separated" onChange={(e) => set('emails', e.target.value)} /></div>
        <div className="field full"><label>Default CC (optional)</label><input className="input" value={f.defaultCc} placeholder="pre-filled on every email; can be changed each time" onChange={(e) => set('defaultCc', e.target.value)} /></div>
        <div className="field full"><label>Notes (optional)</label><input className="input" value={f.notes} onChange={(e) => set('notes', e.target.value)} /></div>
      </div>
      <label style={{ display: 'inline-flex', gap: 6, alignItems: 'center', fontSize: 13.5, marginTop: 4 }}>
        <input type="checkbox" checked={f.active} onChange={(e) => set('active', e.target.checked)} /> Active (only active brokers can be given numbers)
      </label>
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 14 }}>
        <button className="btn btn-secondary" onClick={onClose}>Close</button>
        <button className="btn btn-primary" disabled={busy || !f.name.trim() || !f.emails.trim()} onClick={save}>{b ? 'Save' : 'Add broker'}</button>
      </div>
    </Modal>
  );
}

/* ── Usage ────────────────────────────────────────────────────────────── */

function UsageView({ ipoId }: { ipoId: string }) {
  const [d, setD] = useState<{ registrarFileImported: boolean; rows: SeriesUsageRow[]; ipo: { symbol: string } } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { setD(null); setErr(null); api.fetchSeriesUsage(ipoId).then(setD).catch((e) => setErr(e.message)); }, [ipoId]);
  if (err) return <div className="banner bad">{err}</div>;
  if (!d) return <Loader />;
  const tot = d.rows.reduce((s, r) => ({ count: s.count + r.count, used: s.used + r.used, allotted: s.allotted + r.allotted, rejected: s.rejected + r.rejected }), { count: 0, used: 0, allotted: 0, rejected: 0 });
  return (
    <>
      {!d.registrarFileImported && <div className="banner info" style={{ marginBottom: 16 }}>The registrar’s allotment file for {d.ipo.symbol} has not been imported yet, so no number shows as used. Import it under Allotment → Import Allotment.</div>}
      <div className="card">
        <div className="card-head"><h3>Numbers given and used — {d.ipo.symbol}</h3></div>
        {!d.rows.length ? <div className="muted" style={{ padding: '14px 20px' }}>No numbers were given for this IPO.</div> : (
          <div style={{ overflowX: 'auto' }}>
            <table className="table ser-tbl">
              <thead><tr><th>Given to</th><th>Type</th><th>From – To</th><th className="num">Given</th><th className="num">Used</th><th className="num">Not used</th><th className="num">Allotted</th><th className="num">Rejected</th></tr></thead>
              <tbody>
                {d.rows.map((r) => (
                  <tr key={r.id} style={r.status === 'cancelled' ? { opacity: 0.6 } : undefined}>
                    <td>{r.brokerName}{r.recipientType === 'partner' && <span className="st brand" style={{ marginLeft: 6 }}>Partner</span>}{r.status === 'cancelled' && <span className="st mut" style={{ marginLeft: 6 }}>Cancelled</span>}</td>
                    <td>{kindLabel(r.kind)}</td>
                    <td className="mono" style={{ whiteSpace: 'nowrap' }}>{range(r.from, r.to, r.width)}</td>
                    <td className="num">{n(r.count)}</td>
                    <td className="num">{n(r.used)}</td>
                    <td className="num">{n(r.unused)}</td>
                    <td className="num">{n(r.allotted)}</td>
                    <td className="num">{n(r.rejected)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr className="tbl-total">
                <td colSpan={3}>Total</td><td className="num">{n(tot.count)}</td><td className="num">{n(tot.used)}</td>
                <td className="num">{n(Math.max(tot.count - tot.used, 0))}</td><td className="num">{n(tot.allotted)}</td><td className="num">{n(tot.rejected)}</td>
              </tr></tfoot>
            </table>
          </div>
        )}
        <div className="muted" style={{ fontSize: 12.5, padding: '10px 20px' }}>
          Used = the number appears in the registrar’s file for this IPO (as written, or zero-padded). A number the registrar wrote with a bank prefix is not counted.
        </div>
      </div>
    </>
  );
}
