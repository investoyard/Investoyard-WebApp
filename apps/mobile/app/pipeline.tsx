/**
 * IPO Pipeline (2026-12-08) — companies on their way to an IPO: DRHP filed,
 * under SEBI (Mainboard) or NSE Emerge (SME) review, approved, RHP filed.
 *
 * The vocabulary is the web's, from @investoyard/shared-types (`pipelineStatus`,
 * `PIPELINE_GROUPS`), so a status reads the same on both. Issues that have
 * already opened are left out — they live on Home and their own IPO page.
 *
 * Statuses are OUTLINE chips, deliberately not the `Chip` tones: those are the
 * live-IPO status legend, and a pipeline stage wearing one would read as a
 * stage of an open issue.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Image, Linking, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import {
  PIPELINE_GROUPS, companyInitials, istToday, pipelineDate, pipelineGroupOf, pipelineOpened, pipelineSizeText, pipelineStatus,
  type PipelineList, type PipelineRow,
} from '@investoyard/shared-types';
import { API_BASE } from '../lib/api';
import { fonts, microLabel, ui } from '../lib/theme';
import { titleCase } from '../lib/format';
import { tapLight, tapSelect } from '../lib/haptics';
import { Card } from '../components/ui/Card';
import { OfflineState } from '../components/ui/OfflineState';
import { EmptyState } from '../components/ui/EmptyState';
import { SkeletonCard } from '../components/ui/Skeleton';

const BOARDS = [{ key: 'all', label: 'All' }, { key: 'mainboard', label: 'Mainboard' }, { key: 'sme', label: 'SME' }];
/** Upcoming only: the groups a reader is looking ahead with. */
const GROUPS = [{ key: 'upcoming', label: 'All upcoming' }, ...PIPELINE_GROUPS.filter((g) => ['review', 'approved', 'rhp', 'filed'].includes(g.key))];
const PAGE = 40;

const TONE: Record<string, string> = { muted: ui.slate, info: ui.indigo, brand: ui.indigo, warn: ui.amber, ok: ui.green, bad: ui.red };

/** The date that matters for the row's status. */
function keyDate(r: PipelineRow): { label: string; on: string | null } {
  if (r.status === 'rhp_filed') return { label: 'RHP filed', on: r.rhpFiledOn };
  if (r.status === 'approved') return { label: 'Approved', on: r.approvedOn };
  if (r.drhpFiledOn) return { label: 'DRHP filed', on: r.drhpFiledOn };
  return { label: 'Last update', on: r.statusOn };
}
const activity = (r: PipelineRow) => [r.statusOn, r.drhpFiledOn, r.approvedOn, r.rhpFiledOn].filter(Boolean).sort().pop() ?? '';

export default function PipelineScreen() {
  const router = useRouter();
  const [data, setData] = useState<PipelineList | null>(null);
  const [offline, setOffline] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [board, setBoard] = useState('all');
  const [group, setGroup] = useState('upcoming');
  const [shown, setShown] = useState(PAGE);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE}/ipo-pipeline`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setData(await res.json());
      setOffline(false);
    } catch {
      // Keep what is on screen; with nothing yet, say we are offline — never an empty pipeline.
      setOffline(true);
    }
  }, []);
  useEffect(() => { load(); }, [load]);
  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try { await load(); } finally { setRefreshing(false); }
  }, [load]);
  useEffect(() => { setShown(PAGE); }, [board, group]);

  const today = istToday();
  const upcoming = useMemo(() => (data?.rows ?? [])
    .filter((r) => !pipelineOpened(r, today))
    .filter((r) => !['withdrawn', 'returned'].includes(r.status)), [data, today]);
  const onBoard = board === 'all' ? upcoming : upcoming.filter((r) => r.board === board);
  const count = (g: string) => (g === 'upcoming' ? onBoard.length : onBoard.filter((r) => pipelineGroupOf(r, today) === g).length);
  const rows = onBoard
    .filter((r) => group === 'upcoming' || pipelineGroupOf(r, today) === group)
    .sort((a, b) => activity(b).localeCompare(activity(a)) || a.company.localeCompare(b.company));

  if (!data && offline) return <OfflineState onRetry={load} />;

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={ui.indigo} />}
    >
      <Text style={styles.lead}>
        Companies that have filed their draft prospectus — Mainboard with SEBI, SME with NSE Emerge — and where each one stands.
      </Text>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
        {BOARDS.map((b) => (
          <Pressable key={b.key} onPress={() => { tapSelect(); setBoard(b.key); }} style={[styles.seg, board === b.key && styles.segOn]}
            accessibilityRole="button" accessibilityState={{ selected: board === b.key }}>
            <Text style={[styles.segTxt, board === b.key && styles.segTxtOn]}>{b.label}</Text>
          </Pressable>
        ))}
      </ScrollView>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.chipRow, { marginTop: 8 }]}>
        {GROUPS.map((g) => (
          <Pressable key={g.key} onPress={() => { tapSelect(); setGroup(g.key); }} style={[styles.seg, group === g.key && styles.segOn]}
            accessibilityRole="button" accessibilityState={{ selected: group === g.key }}>
            <Text style={[styles.segTxt, group === g.key && styles.segTxtOn]}>{g.label} · {data ? count(g.key) : '…'}</Text>
          </Pressable>
        ))}
      </ScrollView>

      {offline && data && <Text style={styles.stale}>Could not refresh — showing the list as of the last load.</Text>}

      {!data ? (
        <View style={{ marginTop: 14, gap: 10 }}><SkeletonCard /><SkeletonCard /><SkeletonCard /></View>
      ) : rows.length === 0 ? (
        <EmptyState title="No company matches" body="Try another board or stage." />
      ) : (
        <View style={{ marginTop: 14, gap: 10 }}>
          {rows.slice(0, shown).map((r) => {
            const st = pipelineStatus(r.status, r.board);
            const kd = keyDate(r);
            const draft = r.documents.find((d) => d.kind === 'drhp' || d.kind === 'udrhp');
            const offer = r.documents.find((d) => d.kind === 'rhp') ?? r.documents.find((d) => d.kind === 'prospectus');
            const colour = TONE[st.tone] ?? ui.slate;
            return (
              <Card key={r.id}>
                <View style={styles.idRow}>
                  <CompanyMark r={r} />
                  <Text style={[styles.name, { flex: 1 }]} numberOfLines={2}>{titleCase(r.company)}</Text>
                </View>
                <View style={styles.metaRow}>
                  <Text style={[styles.board, r.board === 'sme' && styles.boardSme]}>{r.board === 'sme' ? 'SME' : 'MAINBOARD'}</Text>
                  <View style={[styles.status, { borderColor: colour }]} accessible accessibilityLabel={`${st.label}. ${st.explain}`}>
                    <Text style={[styles.statusTxt, { color: colour }]}>{st.label}</Text>
                  </View>
                </View>
                <Text style={styles.date}>{kd.label} · {pipelineDate(kd.on)}</Text>
                {(r.brlms?.length || r.leadManager) ? <Text style={styles.sub} numberOfLines={2}>{r.brlms?.length ? r.brlms.join(', ') : r.leadManager}</Text> : null}
                {pipelineSizeText(r.size) ? <Text style={styles.sub}>Issue size · {pipelineSizeText(r.size)}</Text> : null}
                {(draft || offer || r.ipoSymbol) && (
                  <View style={styles.actRow}>
                    {draft && <DocButton label={draft.kind === 'udrhp' ? 'UDRHP' : 'DRHP'} url={draft.url} />}
                    {offer && <DocButton label={offer.kind === 'rhp' ? 'RHP' : 'Prospectus'} url={offer.url} />}
                    {r.ipoSymbol && (
                      <Pressable onPress={() => { tapLight(); router.push(`/ipo/${r.ipoSymbol}`); }} style={styles.act} accessibilityRole="link">
                        <Text style={styles.actTxt}>View IPO ›</Text>
                      </Pressable>
                    )}
                  </View>
                )}
              </Card>
            );
          })}
          {rows.length > shown && (
            <Pressable onPress={() => { tapLight(); setShown((n) => n + PAGE); }} style={styles.more} accessibilityRole="button">
              <Text style={styles.moreTxt}>Show more ({rows.length - shown} left)</Text>
            </Pressable>
          )}
        </View>
      )}

      <Text style={styles.foot}>
        Source: SEBI filings and weekly processing status (Mainboard), NSE Emerge offer documents (SME). “Approved” means
        SEBI has issued its observations or NSE has given in-principle approval — not an endorsement of the issue.
        Information, not a recommendation to apply.
      </Text>
    </ScrollView>
  );
}

/** The company's logo (2026-12-09), or its initials — the web's rule, from shared-types. */
function CompanyMark({ r }: { r: PipelineRow }) {
  const [broken, setBroken] = useState(false);
  if (r.logoUrl && !broken) {
    return (
      <View style={styles.logo}>
        <Image source={{ uri: r.logoUrl }} style={styles.logoImg} resizeMode="contain" onError={() => setBroken(true)} accessibilityIgnoresInvertColors />
      </View>
    );
  }
  return <View style={[styles.logo, styles.logoIni]}><Text style={styles.logoIniTxt}>{companyInitials(r.company)}</Text></View>;
}

function DocButton({ label, url }: { label: string; url: string }) {
  return (
    <Pressable onPress={() => { tapLight(); Linking.openURL(url).catch(() => {}); }} style={styles.act} accessibilityRole="link" accessibilityLabel={`Open the ${label}`}>
      <Text style={styles.actTxt}>{label} ↗</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: ui.canvas },
  lead: { fontSize: 13.5, fontFamily: fonts.regular, color: ui.slate, lineHeight: 20, marginBottom: 12 },
  chipRow: { gap: 8, paddingRight: 8 },
  /* minHeight, not height (A7) */
  seg: { minHeight: 36, paddingHorizontal: 14, borderRadius: 999, justifyContent: 'center', backgroundColor: ui.card },
  segOn: { backgroundColor: ui.indigo },
  segTxt: { fontSize: 12.5, fontFamily: fonts.bold, fontWeight: '700', color: ui.slate, textAlign: 'center', alignSelf: 'stretch' },
  segTxtOn: { color: '#ffffff' },
  stale: { marginTop: 10, fontSize: 12, fontFamily: fonts.semibold, fontWeight: '600', color: ui.amber },
  idRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  /* a header wordmark is wide, so the plate is a rectangle that also holds a square icon */
  logo: { width: 56, height: 36, borderRadius: 8, borderWidth: 1, borderColor: ui.divider, backgroundColor: '#ffffff', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', padding: 3 },
  logoImg: { width: '100%', height: '100%' },
  logoIni: { width: 36, backgroundColor: ui.indigoTint, borderColor: ui.indigoTint },
  logoIniTxt: { fontSize: 12.5, fontFamily: fonts.bold, fontWeight: '700', color: ui.indigo },
  sub: { marginTop: 4, fontSize: 12.5, fontFamily: fonts.regular, color: ui.slate },
  name: { fontSize: 15, fontFamily: fonts.extrabold, fontWeight: '800', color: ui.title, letterSpacing: -0.2 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 7, flexWrap: 'wrap' },
  board: { ...microLabel, fontSize: 11, color: ui.slate },
  boardSme: { color: ui.indigo },
  status: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 9, minHeight: 24, justifyContent: 'center' },
  statusTxt: { fontSize: 11.5, fontFamily: fonts.bold, fontWeight: '700' },
  date: { marginTop: 7, fontSize: 12.5, fontFamily: fonts.semibold, fontWeight: '600', color: ui.slate },
  actRow: { flexDirection: 'row', gap: 16, marginTop: 6, flexWrap: 'wrap' },
  /* 44dp tall by its own box, so no hitSlop is needed and none can reach a neighbour */
  act: { minHeight: 44, justifyContent: 'center' },
  actTxt: { fontSize: 13, fontFamily: fonts.bold, fontWeight: '700', color: ui.indigo },
  more: { minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: ui.card },
  moreTxt: { fontSize: 13.5, fontFamily: fonts.bold, fontWeight: '700', color: ui.indigo },
  foot: { marginTop: 18, fontSize: 11, fontFamily: fonts.regular, color: ui.slate, lineHeight: 16 },
});
