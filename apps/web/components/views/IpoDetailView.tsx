import type { Metadata } from 'next';
import { getIpoDetail, getPipeline } from '@/lib/api';
import { PipelineJourney } from '@/components/PipelineJourney';
import type { PipelineRow } from '@/lib/pipeline';
import { inr, priceBand, closesInLabel } from '@/lib/format';
import { ApplyPanel, ApplyBar } from '@/components/IpoActions';
import { IpoLogo } from '@/components/IpoLogo';
import { CountdownDial } from '@/components/CountdownDial';
import { SectionTabs } from '@/components/SectionTabs';
import { LiveSubscription } from '@/components/LiveSubscription';
import { GmpTrend } from '@/components/GmpTrend';
import { Icon } from '@/components/Icon';
import * as calc from '@/lib/ipoCalc';
import { cleanRich } from '@/lib/richClean';
import { catColor, shC, fmtDate, relText, timelineStates, segLabel, segTextColor, pctStr } from '@/lib/catColor';
import { makeT, Lang } from '@investoyard/i18n';
import { LABEL, titleCase, exchangeLabels, toneOf, docLabel, isPublicDoc, istTodayMs } from '@investoyard/shared-types';

/** hreflang alternates shared by the en page and the /[lang]/ SEO routes. */
export function detailAlternates(symbol: string, lang: Lang): Metadata['alternates'] {
  return {
    canonical: lang === 'en' ? `/ipos/${symbol}/` : `/${lang}/ipos/${symbol}/`,
    languages: { en: `/ipos/${symbol}/`, hi: `/hi/ipos/${symbol}/`, 'x-default': `/ipos/${symbol}/` },
  };
}

/** Locale-parameterized detail view — rendered at /ipos/[symbol] (en) and /[lang]/ipos/[symbol]. */
export async function IpoDetailView({ lang, symbol }: { lang: Lang; symbol: string }) {
  const [ipo, pipeline] = await Promise.all([getIpoDetail(symbol), getPipeline()]);
  if (!ipo) {
    const tr0 = makeT(lang);
    const home0 = lang === 'en' ? '/' : `/${lang}/`;
    return <p className="muted">{tr0('detail.notFound')} <a className="linklike" href={home0}>← All IPOs</a></p>;
  }
  /* The pipeline list is one cached build-time request shared by every page;
     a record links to its IPO by symbol once the IPO is in the catalogue. */
  const journey = pipeline.rows.find((r) => r.ipoSymbol && r.ipoSymbol.toUpperCase() === String(ipo.symbol).toUpperCase()) ?? null;
  return <IpoDetailBody lang={lang} ipo={ipo} journey={journey} />;
}

/**
 * Pure presentational body — shared by the build-time page above and the client-side
 * fallback route (/ipos/live) that serves IPOs added AFTER the last static build.
 */
export function IpoDetailBody({ lang, ipo, journey }: { lang: Lang; ipo: NonNullable<Awaited<ReturnType<typeof getIpoDetail>>>; journey?: PipelineRow | null }) {
  const tr = makeT(lang);
  const q = lang === 'en' ? '' : `?lang=${lang}`; // app-page links keep the query form
  const home = lang === 'en' ? '/' : `/${lang}/`;

  const closes = ipo.status === 'open' ? closesInLabel(ipo.closeDate) : null;

  // operator-entered rich content (from the admin form's `extra`); prefer it when present.
  const ex: Record<string, any> = ipo.extra ?? {};
  const rich = (s?: string) => (typeof s === 'string' && s.replace(/<[^>]*>/g, '').trim().length > 0 ? s : null);
  const isHtml = (s?: string) => typeof s === 'string' && /<[a-z][\s\S]*>/i.test(s);
  const opFaqs: { q: string; a: string }[] = Array.isArray(ex.faqs) ? ex.faqs.filter((f: any) => f?.q?.trim()) : [];
  const faqList = opFaqs.length ? opFaqs : (ipo.faqs ?? []);

  const tlStates = timelineStates(calc.timeline(ipo));
  /* IST midnight. Was a UTC date reopened at LOCAL midnight — two zones in one expression. */
  const todayMs = istTodayMs();
  const resRows = calc.reservation(ipo);
  const subT = calc.subscriptionTable(ipo);
  /* RAW, and deliberately not formatted here. `LiveSubscription` prefers the
     live record it fetches itself and falls back to this one, so formatting
     at the call site put a pre-formatted date and a raw ISO string into the
     same variable — and the raw one is what reached the page. */
  const subAsOfRaw = ipo.subscription?.find((s) => s.asOf)?.asOf;

  // group the lot ladder by category (min → max lots)
  const lotGroups: { cat: string; sub: string; min: calc.LotRow; max: calc.LotRow }[] = [];
  for (const rr of calc.lotLadder(ipo)) {
    const gg = lotGroups.find((x) => x.cat === rr.cat);
    if (!gg) lotGroups.push({ cat: rr.cat, sub: rr.sub, min: rr, max: rr });
    else { if (rr.lots < gg.min.lots) gg.min = rr; if (rr.lots > gg.max.lots) gg.max = rr; }
  }
  const finMax = ipo.financialRows ? Math.max(1, ...ipo.financialRows[0].values) : 1;

  /* Public documents: everything except the internal ASBA print blanks
     (`asba_form_*`), which are operator assets and never shown publicly.
     Resolved once — it gates the section, the nav entry and the list, and three
     copies of the same filter is how those three drift apart. */
  const publicDocs = (ipo.documents ?? []).filter(isPublicDoc);

  // "How to apply" & "FAQs" intentionally omitted from the tab nav — their sections still render on scroll.
  const tabs = [
    { id: 'overview', label: 'Overview' },
    ...(ipo.subscription ? [{ id: 'subscription', label: 'Subscription' }] : []),
    { id: 'gmp', label: LABEL.gmp },
    ...(ipo.financialRows ? [{ id: 'financials', label: 'Financials' }] : []),
    ...(ipo.about ? [{ id: 'about', label: 'About' }] : []),
    /* Documents gets its own tab now that it is its own section. It is the one
       an investor goes looking for by name ("where's the RHP?"), and until
       today it was unreachable on 469 records. */
    ...(publicDocs.length > 0 ? [{ id: 'documents', label: 'Documents' }] : []),
  ];

  return (
    <article className="fade-up">
      <a href={home} className="back-link">← All IPOs</a>

      {/* the tone class carries --tone for the hero's left rail */}
      <div className={`detail-hero st-${ipo.status} t-${toneOf(ipo as any)}`}>
        <IpoLogo logo={ipo.logo} name={ipo.name} size={60} />
        <div className="grow">
          <h1 style={{ margin: 0 }}>{titleCase(ipo.name)}</h1>
          <div className="ic-meta" style={{ marginTop: 8 }}>
            <span className={`ic-tag ${ipo.type === 'sme' ? 'sme' : 'mb'}`}>{ipo.type === 'sme' ? 'SME' : 'Mainboard'}</span>
            <span className={`ic-dot ${ipo.status}`}>{tr(`status.${ipo.status}`)}</span>
            {ipo.exchanges && <span className="hero-ex">{exchangeLabels(ipo.exchanges)}</span>}
          </div>
          <div className="ic-dates" style={{ marginTop: 9 }}><Icon name="calendar" size={13} />{fmtDate(ipo.openDate)} – {fmtDate(ipo.closeDate)}</div>
        </div>
        <CountdownDial ipo={ipo} />
      </div>

      <div className="detail-layout" style={{ marginTop: 24 }}>
        <div>
          <SectionTabs items={tabs} title={titleCase(ipo.name)} logo={ipo.logo} status={ipo.status} statusLabel={tr(`status.${ipo.status}`)} autoFocusId={ipo.status === 'open' && ipo.subscription ? 'subscription' : undefined} />

          <section id="overview">
            <div className="metrics">
              <div className="metric hl"><div className="k">{LABEL.offerPrice}</div><div className="v mono">{priceBand(ipo.priceBandMin, ipo.priceBandMax)}</div></div>
              <div className="metric"><div className="k">Bid lot</div><div className="v mono">{ipo.lotSize ?? '—'}</div></div>
              <div className="metric hl"><div className="k">{LABEL.minApplication}</div><div className="v mono">{inr(ipo.minAmount)}</div></div>
              <div className="metric"><div className="k">{LABEL.issueSize}</div><div className="v mono">{ipo.issueSize ?? '—'}</div></div>
            </div>

            {/* Listing performance — only once the issue is listed */}
            {ipo.status === 'listed' && (() => {
              const ex: any = (ipo as any).extra ?? {};
              const issueP = ipo.priceBandMax ?? ipo.priceBandMin ?? 0;
              const price = Number(String(ex.nseListingPrice || ex.bseListingPrice || '').replace(/[^\d.]/g, '')) ||
                (ipo.listingGainPct != null && issueP ? Math.round(issueP * (1 + ipo.listingGainPct / 100)) : 0);
              const gain = ipo.listingGainPct ?? (price && issueP ? Math.round(((price - issueP) / issueP) * 1000) / 10 : undefined);
              if (!price && gain == null) return null;
              return (
                <div className="panel" style={{ marginTop: 18 }}>
                  <h3>Listing performance</h3>
                  <div className="metrics" style={{ marginTop: 12 }}>
                    <div className="metric"><div className="k">Issue price</div><div className="v mono">₹{issueP || '—'}</div></div>
                    <div className="metric hl"><div className="k">Listing price</div><div className="v mono">{price ? `₹${price}` : '—'}</div></div>
                    {gain != null && (
                      <div className="metric"><div className="k">Listing gain</div><div className="v mono" style={{ color: gain >= 0 ? 'var(--pos)' : 'var(--neg)' }}>{gain >= 0 ? '+' : ''}{gain}%</div></div>
                    )}
                  </div>
                </div>
              );
            })()}

            {journey && <PipelineJourney row={journey} openDate={ipo.openDate} />}

            <div className="panel" style={{ marginTop: 18 }}>
              <h3>{tr('detail.keyDates')}</h3>
              <div className="hstepper" style={{ marginTop: 16 }}>
                {tlStates.map(({ item, ms, state }) => (
                  <div className={`hstep ${state}`} key={item.label}>
                    <span className="hline" />
                    <span className="hnode">
                      {state === 'done' ? <Icon name="check" size={16} strokeWidth={3} /> : state === 'now' ? <Icon name="clock" size={15} strokeWidth={2.2} /> : null}
                    </span>
                    <div className="hlbl">{item.label}</div>
                    <div className="hdt">{fmtDate(item.date)}</div>
                    <div className="hrel">{relText(ms, todayMs, state === 'done')}</div>
                  </div>
                ))}
              </div>
            </div>

            {resRows.length > 0 && (
              <div className="panel" style={{ marginTop: 18 }}>
                <div className="between"><h3>Issue reservation</h3>{ipo.issueSize && <span className="muted mono" style={{ fontSize: 13 }}>{ipo.issueSize}</span>}</div>
                <div className="alloc" style={{ marginTop: 14 }}>
                  {resRows.map((r) => (
                    <span key={r.key} style={{ flex: Math.max(0.001, r.pct), background: catColor(r.cat), color: segTextColor(r.cat) }} title={`${r.cat} · ${pctStr(r.pct)}%`}>
                      {segLabel(r.cat, r.pct, false)}
                    </span>
                  ))}
                </div>
                <div className="alloc-legend" style={{ marginTop: 12 }}>
                  {resRows.map((r) => (
                    <div className="al" key={r.key}>
                      <span className="swatch" style={{ background: catColor(r.cat) }} />
                      <div className="al-txt"><div className="who">{r.cat}</div><div className="num">{shC(r.shares)} sh · {calc.crOrInr(r.amount)}</div></div>
                      <span className="pct">{pctStr(r.pct)}%</span>
                    </div>
                  ))}
                </div>
                {ipo.formsFor1x && (
                  <div className="f1x-box">
                    <div className="mini-h"><Icon name="users" size={14} /> Applications required for 1× subscription</div>
                    <div className="f1x">
                      {ipo.formsFor1x.retail != null && (
                        <div className="c" style={{ ['--cc' as string]: 'var(--c-retail)' } as React.CSSProperties}><div className="k">Retail (≤₹2L)</div><div className="v">{ipo.formsFor1x.retail.toLocaleString('en-IN')} <small>forms</small></div></div>
                      )}
                      {ipo.formsFor1x.sHni != null && (
                        <div className="c" style={{ ['--cc' as string]: 'var(--c-hni1)' } as React.CSSProperties}><div className="k">S-HNI (₹2–10L)</div><div className="v">{ipo.formsFor1x.sHni.toLocaleString('en-IN')} <small>forms</small></div></div>
                      )}
                      {ipo.formsFor1x.bHni != null && (
                        <div className="c" style={{ ['--cc' as string]: 'var(--c-hni2)' } as React.CSSProperties}><div className="k">B-HNI (&gt;₹10L)</div><div className="v">{ipo.formsFor1x.bHni.toLocaleString('en-IN')} <small>forms</small></div></div>
                      )}
                    </div>
                    <div className="hint" style={{ marginTop: 8 }}>
                      From this issue&apos;s reservation split and lot size — the minimum bid each category can place.
                    </div>
                  </div>
                )}
                {ipo.leadManagers && <div className="note-line">BRLM: {ipo.leadManagers.join(' · ')}</div>}
              </div>
            )}

            {lotGroups.length > 0 && (
              <div className="panel" style={{ marginTop: 18 }}>
                <div className="between"><h3>Lot ladder — how much to bid</h3>{ipo.lotSize && <span className="muted mono" style={{ fontSize: 13 }}>1 lot = {ipo.lotSize} shares</span>}</div>
                <div className="lots-grid" style={{ marginTop: 14 }}>
                  {lotGroups.map((g) => {
                    const single = g.min.lots === g.max.lots;
                    return (
                      <div className="lotcard" key={g.cat} style={{ ['--ccolor' as string]: catColor(g.cat) } as React.CSSProperties}>
                        <div className="lc-hdr"><span className="lc-who">{g.cat} <span className="lc-band">· {g.sub}</span></span><span className="lc-tag">{single ? `${g.min.lots}+ lots` : `${g.min.lots}–${g.max.lots} lots`}</span></div>
                        <div className="lc-grid">
                          <div className="lc-cell"><div className="k">Min · {g.min.lots} {g.min.lots > 1 ? 'lots' : 'lot'}</div><div className="v">{g.min.shares.toLocaleString('en-IN')} <small>sh · {calc.crOrInr(g.min.amount)}</small></div></div>
                          {single
                            ? <div className="lc-cell"><div className="k">Entry point</div><div className="v">{calc.crOrInr(g.min.amount)} <small>onward</small></div></div>
                            : <div className="lc-cell"><div className="k">Max · {g.max.lots} lots</div><div className="v">{g.max.shares.toLocaleString('en-IN')} <small>sh · {calc.crOrInr(g.max.amount)}</small></div></div>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="cols-2" style={{ marginTop: 18 }}>
              <div className="panel">
                <h3>Issue details</h3>
                <div style={{ marginTop: 8 }}>
                  <div className="kv"><span className="k">Lead managers</span><span className="v" style={{ fontSize: 14 }}>{ipo.leadManagers?.join(', ') ?? '—'}</span></div>
                  {ipo.freshIssue && (
                    <div className="kv"><span className="k">Fresh issue</span><span className="v mono">
                      {ipo.freshIssueShares ? `${ipo.freshIssueShares.toLocaleString('en-IN')} sh · ` : ''}{ipo.freshIssue}
                    </span></div>
                  )}
                  {ipo.offerForSale && (
                    <div className="kv"><span className="k">Offer for sale</span><span className="v mono">
                      {ipo.offerForSaleShares ? `${ipo.offerForSaleShares.toLocaleString('en-IN')} sh · ` : ''}{ipo.offerForSale}
                    </span></div>
                  )}
                  <div className="kv"><span className="k">Face value</span><span className="v mono">₹{ipo.faceValue ?? 10}</span></div>
                  <div className="kv"><span className="k">Listing on</span><span className="v">{ipo.exchanges?.join(' · ') ?? '—'}</span></div>
                  <div className="kv"><span className="k">Registrar</span><span className="v" style={{ fontSize: 14 }}>{ipo.registrar ?? '—'}</span></div>
                </div>
              </div>
              {/* Anchor investor identities are kept for the operator's own
                  report surface only (admin → IPO detail). Hidden from the
                  public detail page (operator decision 2026-09-09) — a listed
                  anchor list served no reader here and duplicated data
                  presented more usefully in the operator's report. */}
            </div>
          </section>

          {ipo.subscription && subT && (
            <section id="subscription">
              <div className="section-title">{tr('detail.liveSubscription')}</div>
              <LiveSubscription rows={subT.rows} total={subT.total} anchorDeducted={subT.anchorDeducted} anchorBasis={subT.anchorBasis} status={ipo.status} asOf={subAsOfRaw} priceMin={ipo.priceBandMin} priceMax={ipo.priceBandMax ?? ipo.priceBandMin} totalApps={ipo.totalApps} ipoType={ipo.type} symbol={ipo.symbol} qibSplit={(ipo as any)?.extra?.qibSplit} />
              {/* Day-wise + hourly drill-down moved to /subscription/v2 (2026-09-22).
                  Operator ask: keep the detail page slim; a "View detail" link on
                  the Live Subscription card sends the reader over to
                  /subscription/v2?symbol=<sym> for the fuller history. */}
              {/* The old app-wise panel here was a legacy renderer of
                  `ipo.appWise` that duplicated the ApplicationWise panel now
                  rendered INSIDE LiveSubscription. Removed 2026-09-22
                  (operator report: "extra application wise card panel
                  shown"). ipo.appWise is still populated on the API side —
                  harmless — but the detail page reads Application-wise only
                  through LiveSubscription's AppWisePanel. */}
            </section>
          )}

          <section id="gmp">
            <div className="section-title">{tr('detail.greyMarket')}</div>
            <GmpTrend ipo={ipo} />
          </section>

          {(rich(ex.companyFinancials) || (ipo.financialRows && ipo.financialYears)) && (
            <section id="financials">
              <div className="section-title">Financials</div>
              {rich(ex.companyFinancials) ? (
              <div className="panel"><div className="prose" dangerouslySetInnerHTML={{ __html: cleanRich(ex.companyFinancials) }} /></div>
              ) : (
              <div className="panel">
                <div className="between"><h3>Total income trend</h3><span className="muted mono" style={{ fontSize: 13 }}>₹ Crore</span></div>
                <div className="fin-bars">
                  {ipo.financialRows![0].values.slice().reverse().map((v, i) => (
                    <div className="fb" key={i}>
                      <div className="val">₹{Math.round(v)}</div>
                      <div className="bar" style={{ height: `${Math.max(8, (v / finMax) * 100)}%` }} />
                      <div className="yr">{ipo.financialYears!.slice().reverse()[i]}</div>
                    </div>
                  ))}
                </div>
                <div className="fin-scroll">
                  <table className="fin-tab">
                    <thead><tr><th>Metric</th>{ipo.financialYears!.map((y) => <th key={y}>{y}</th>)}</tr></thead>
                    <tbody>
                      {ipo.financialRows!.map((row) => (
                        <tr key={row.metric}>
                          <td>{row.metric}</td>
                          {row.values.map((v, i) => <td key={i} className={i === 0 ? 'up' : ''}>{v.toLocaleString('en-IN')}</td>)}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
              )}
            </section>
          )}

          {(isHtml(ipo.objectsOfIssue) || ipo.objects) && (
            <section id="objects">
              <div className="section-title">Objects of the issue</div>
              <div className="panel">
                {isHtml(ipo.objectsOfIssue) ? (
                  <div className="prose" dangerouslySetInnerHTML={{ __html: cleanRich(ipo.objectsOfIssue) }} />
                ) : (
                  <div className="obj-list">
                    {ipo.objects!.map((o, i) => (
                      <div className="obj-row" key={i}>
                        <span className="obj-n">{i + 1}</span>
                        <span className="obj-t">{o.text}</span>
                        {o.amount && <span className="obj-amt mono">{o.amount}</span>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>
          )}

          {(rich(ex.companyDescription) || rich(ex.companyStrength) || rich(ex.contactInfo) || ipo.about || ipo.strengths) && (
            <section id="about">
              <div className="section-title">About the company</div>
              <div className="panel">
                {rich(ex.companyDescription)
                  ? <div className="prose" dangerouslySetInnerHTML={{ __html: cleanRich(ex.companyDescription) }} />
                  : (ipo.about && <p className="muted" style={{ margin: 0, lineHeight: 1.6 }}>{ipo.about}</p>)}

                {rich(ex.companyStrength)
                  ? <div style={{ marginTop: 18 }}><h3 style={{ fontSize: 14 }}>Company strengths</h3><div className="prose" dangerouslySetInnerHTML={{ __html: cleanRich(ex.companyStrength) }} /></div>
                  : ((ipo.strengths || ipo.strategies) && (
                    <div className="cols-2" style={{ marginTop: 16 }}>
                      {ipo.strengths && (
                        <div>
                          <h3 style={{ fontSize: 14 }}>Competitive strengths</h3>
                          <ul className="chk str">{ipo.strengths.map((s) => <li key={s}><Icon name="check" size={15} strokeWidth={3} />{s}</li>)}</ul>
                        </div>
                      )}
                      {ipo.strategies && (
                        <div>
                          <h3 style={{ fontSize: 14 }}>Business strategies</h3>
                          <ul className="chk strat">{ipo.strategies.map((s) => <li key={s}><Icon name="arrow-right" size={15} strokeWidth={2.4} />{s}</li>)}</ul>
                        </div>
                      )}
                    </div>
                  ))}

                {(() => {
                  // Operators enter promoter names as a free-text string on the
                  // IPO form ("Alice, Bob, and Carol") — the whole string used
                  // to land in ONE chip, which then blew past the container
                  // width on issues with 5+ promoters (Prasol's ten was the
                  // trigger). Split on commas + trailing "and" so each name
                  // gets its own chip and the row wraps naturally.
                  const raw = ex.companyPromoter ? String(ex.companyPromoter) : null;
                  const names = raw
                    ? raw.split(/,\s*(?:and\s+)?|\s+and\s+/i).map((s) => s.trim()).filter(Boolean)
                    : (ipo.promoters ?? []);
                  if (!names.length) return null;
                  return (
                    <div style={{ marginTop: 18 }}>
                      <h3 style={{ fontSize: 14 }}>Promoters</h3>
                      <div className="row" style={{ marginTop: 8, gap: 8, flexWrap: 'wrap' }}>
                        {names.map((p) => <span className="chip" key={p}>{p}</span>)}
                      </div>
                    </div>
                  );
                })()}

                {rich(ex.contactInfo) && (
                  <div style={{ marginTop: 18 }}>
                    <h3 style={{ fontSize: 14 }}>Registered office &amp; contact</h3>
                    <div className="prose" dangerouslySetInnerHTML={{ __html: cleanRich(ex.contactInfo) }} />
                  </div>
                )}
              </div>

            </section>
          )}

          {/*
            * SME norms and Documents used to sit INSIDE `section#about`, whose
            * gate is the company description / strengths / contact info. So on
            * any record where the operator had not written that prose, both
            * panels were invisible even though the data was there — measured at
            * 469 records with public documents nobody could see (298 mainboard,
            * 171 SME) against 40 that rendered. It read as an SME fault only
            * because SME records rarely carry the rich About content.
            *
            * Each is now gated on ITS OWN data. A panel must never depend on
            * another panel's content being present.
            */}
          {ipo.type === 'sme' && ipo.smeCompliance && (
            <section id="sme-norms">
              <div className="section-title">SME norms</div>
              <div className="panel">
                <div className="between"><h3>{tr('detail.smeNorms')}</h3>{ipo.smeCompliance.meetsNorms && <span className="badge-ok">{tr('detail.meetsNorms')}</span>}</div>
                <div style={{ marginTop: 8 }}>
                  <div className="kv"><span className="k">₹1cr EBITDA test</span><span className="v">{ipo.smeCompliance.ebitdaTest ? 'Pass' : '—'}</span></div>
                  <div className="kv"><span className="k">OFS %</span><span className="v mono">{ipo.smeCompliance.ofsPct ?? '—'}%</span></div>
                  <div className="kv"><span className="k">GCP %</span><span className="v mono">{ipo.smeCompliance.gcpPct ?? '—'}%</span></div>
                </div>
              </div>
            </section>
          )}

          {publicDocs.length > 0 && (
            <section id="documents">
              <div className="section-title">Documents</div>
              <div className="panel">
                <div className="doc-list">
                  {publicDocs.map((d, i) => (
                    /* Key on url+index, not `type`: a record may carry two
                       documents of the same type (two RHP parts, say), and a
                       duplicate React key drops one of them from the list. */
                    <div className="kv" key={`${d.url}-${i}`}>
                      <span className="k">{docLabel(d.type)}</span>
                      <a href={d.url} className="linklike" target="_blank" rel="noreferrer">Open ↗</a>
                    </div>
                  ))}
                </div>
                <p className="faint" style={{ fontSize: 12, marginTop: 10, marginBottom: 0 }}>
                  Filed with SEBI / the exchange by the issuer. Opens on the issuer&apos;s or the regulator&apos;s site.
                </p>
              </div>
            </section>
          )}

          <section id="how">
            <div className="section-title">How to apply</div>
            <div className="panel">
              <div className="how-steps">
                <div className="how-step"><span className="num">1</span><span className="tx"><b>Create your account & log in</b>Sign up on Investoyard and complete a quick KYC.</span></div>
                <div className="how-step"><span className="num">2</span><span className="tx"><b>Pick the IPO & tap Apply</b>Open the live IPO and choose your investor category.</span></div>
                <div className="how-step"><span className="num">3</span><span className="tx"><b>Enter bid & quantity</b>Up to 3 bids · cut-off or price band · retail cap ₹2,00,000.</span></div>
                <div className="how-step"><span className="num">4</span><span className="tx"><b>Approve the UPI mandate</b>You receive a fund-block request on your UPI app.</span></div>
                <div className="how-step"><span className="num">5</span><span className="tx"><b>Done</b>Funds stay blocked until allotment, then auto-debited (or released).</span></div>
              </div>
            </div>
          </section>

          {faqList.length > 0 && (
            <section id="faq">
              <div className="section-title">Frequently asked questions</div>
              <div className="faq-acc">
                {faqList.map((f, i) => (
                  <details key={i} open={i === 0}>
                    <summary>{f.q}</summary>
                    {isHtml(f.a) ? <div className="prose" dangerouslySetInnerHTML={{ __html: f.a }} /> : <p>{f.a}</p>}
                  </details>
                ))}
              </div>
            </section>
          )}
        </div>

        {/* sticky apply sidebar (desktop) */}
        <aside className="desktop-only detail-aside">
          <ApplyPanel
            symbol={ipo.symbol} status={ipo.status}
            priceLabel={priceBand(ipo.priceBandMin, ipo.priceBandMax)}
            minAmount={ipo.minAmount} closesLabel={closes}
            lotSize={ipo.lotSize} priceMax={ipo.priceBandMax ?? ipo.priceBandMin}
            subscribedX={ipo.status === 'open' ? ipo.subscriptionTimes : undefined}
            bidOpen={(ipo as any).extra?.startBid === true}
            printOpen={(ipo as any).extra?.startPrint === true}
            lang={lang} langQuery={q}
          />
        </aside>
      </div>

      {/* sticky bottom bar (mobile) */}
      <ApplyBar
        symbol={ipo.symbol} status={ipo.status}
        priceLabel={priceBand(ipo.priceBandMin, ipo.priceBandMax)}
        bidOpen={(ipo as any).extra?.startBid === true}
        printOpen={(ipo as any).extra?.startPrint === true}
        lang={lang} langQuery={q}
      />
    </article>
  );
}

