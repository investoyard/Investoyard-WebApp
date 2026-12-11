'use client';
/**
 * Edits one CampaignSettings object (IPO Campaign Module, 2026-12-11). Used by
 * the Plans screen now, and by each IPO's campaign form later, so a setting
 * looks and behaves the same in both places. Purely controlled: the parent
 * holds the value and saves it; the server checks it again with
 * campaignSettingsProblems() before anything is stored.
 *
 * `base` (optional) is the plan the value is compared against: a field that
 * differs from it is marked "changed from plan".
 */
import { useState } from 'react';
import {
  CAMPAIGN_LANG_LABEL, CAMPAIGN_PLATFORMS, CAMPAIGN_POST_TYPES, campaignSettingsDiff,
  type CampaignLang, type CampaignPlatform, type CampaignSettings,
} from '@investoyard/shared-types';
import { Toggle } from '@/components/ui/Form';

const STANDARD_MULTIPLES = [1, 2, 5, 10, 25, 50, 100];

function TimesInput({ value, onChange, disabled }: { value: string[]; onChange: (v: string[]) => void; disabled?: boolean }) {
  const [draft, setDraft] = useState('');
  const add = () => {
    if (!/^\d{2}:\d{2}$/.test(draft) || value.includes(draft)) return;
    onChange([...value, draft].sort());
    setDraft('');
  };
  return (
    <div className="cmp-times">
      {value.length === 0 && <span className="cmp-muted">None</span>}
      {value.map((t) => (
        <span key={t} className="cmp-time">
          {t}
          {!disabled && <button type="button" aria-label={`Remove ${t}`} onClick={() => onChange(value.filter((x) => x !== t))}>×</button>}
        </span>
      ))}
      {!disabled && (
        <span className="cmp-time-add">
          <input type="time" className="input" value={draft} onChange={(e) => setDraft(e.target.value)} aria-label="Add a time" />
          <button type="button" className="btn btn-ghost btn-sm" onClick={add} disabled={!draft}>Add</button>
        </span>
      )}
    </div>
  );
}

export function CampaignSettingsEditor({ value, onChange, base, disabled }: {
  value: CampaignSettings;
  onChange: (v: CampaignSettings) => void;
  base?: CampaignSettings;
  disabled?: boolean;
}) {
  const changed = new Set(base ? campaignSettingsDiff(base, value) : []);
  const mark = (path: string) => (changed.has(path) ? <span className="cmp-changed">changed from plan</span> : null);
  const set = (patch: Partial<CampaignSettings>) => onChange({ ...value, ...patch });

  const togglePlatform = (p: CampaignPlatform, on: boolean) => {
    const platforms = on ? [...value.platforms, p] : value.platforms.filter((x) => x !== p);
    const languages = { ...value.languages };
    if (on && !(languages[p] ?? []).length) languages[p] = ['en'];
    set({ platforms: CAMPAIGN_PLATFORMS.map((x) => x.key).filter((k) => platforms.includes(k)), languages });
  };
  const toggleLang = (p: CampaignPlatform, l: CampaignLang, on: boolean) => {
    const cur = value.languages[p] ?? [];
    const next = on ? [...cur, l] : cur.filter((x) => x !== l);
    set({ languages: { ...value.languages, [p]: (['en', 'gu'] as CampaignLang[]).filter((x) => next.includes(x)) } });
  };
  const toggleMultiple = (m: number, on: boolean) => {
    const overall = on ? [...value.milestones.overall, m] : value.milestones.overall.filter((x) => x !== m);
    set({ milestones: { ...value.milestones, overall: [...new Set(overall)].sort((a, b) => a - b) } });
  };

  return (
    <div className="cmp-editor">
      <section className="cmp-sec">
        <h3>Posts</h3>
        <div className="cmp-posts">
          {CAMPAIGN_POST_TYPES.map((p) => (
            <label key={p.key} className={`cmp-post${value.posts[p.key] ? ' on' : ''}`}>
              <input type="checkbox" checked={!!value.posts[p.key]} disabled={disabled}
                onChange={(e) => set({ posts: { ...value.posts, [p.key]: e.target.checked } })} />
              <span>
                <b>{p.label}</b>{p.live && <span className="cmp-live">live</span>}
                <small>{p.when}</small>
                {mark(`posts.${p.key}`)}
              </span>
            </label>
          ))}
        </div>
      </section>

      <section className="cmp-sec">
        <h3>Live subscription</h3>
        <div className="cmp-grid">
          <div className="field">
            <label>Snapshot times, each bid day except the last {mark('snapshots.bidDay')}</label>
            <TimesInput value={value.snapshots.bidDay} disabled={disabled} onChange={(bidDay) => set({ snapshots: { ...value.snapshots, bidDay } })} />
            <small className="cmp-muted">The last time is the day-end post.</small>
          </div>
          <div className="field">
            <label>Snapshot times, last bid day {mark('snapshots.lastDay')}</label>
            <TimesInput value={value.snapshots.lastDay} disabled={disabled} onChange={(lastDay) => set({ snapshots: { ...value.snapshots, lastDay } })} />
            <small className="cmp-muted">Before the final post.</small>
          </div>
          <div className="field">
            <label>Final post, last bid day {mark('finalTime')}</label>
            <input type="time" className="input cmp-narrow" value={value.finalTime} disabled={disabled} onChange={(e) => set({ finalTime: e.target.value })} />
          </div>
          <div className="field">
            <label>Most subscription posts per platform per day {mark('maxLivePerDay')}</label>
            <input type="number" min={0} max={8} className="input cmp-narrow" value={value.maxLivePerDay} disabled={disabled}
              onChange={(e) => set({ maxLivePerDay: Math.max(0, Math.min(8, Math.round(Number(e.target.value) || 0))) })} />
          </div>
        </div>
        <div className="field">
          <label>Milestones: overall subscription reaches {mark('milestones.overall')}</label>
          <div className="cmp-chips">
            {STANDARD_MULTIPLES.map((m) => (
              <label key={m} className={`cmp-chip${value.milestones.overall.includes(m) ? ' on' : ''}`}>
                <input type="checkbox" checked={value.milestones.overall.includes(m)} disabled={disabled} onChange={(e) => toggleMultiple(m, e.target.checked)} />
                {m}×
              </label>
            ))}
          </div>
        </div>
        <div className="cmp-row">
          <Toggle on={value.milestones.categories} disabled={disabled} onChange={(v) => set({ milestones: { ...value.milestones, categories: v } })}
            label="Announce when a category is fully subscribed" />
          <span>Announce when a category (Retail, NII, QIB) is fully subscribed</span>
          {mark('milestones.categories')}
        </div>
      </section>

      <section className="cmp-sec">
        <h3>Platforms and languages</h3>
        <div className="cmp-plats">
          {CAMPAIGN_PLATFORMS.map((p) => {
            const on = value.platforms.includes(p.key);
            return (
              <div key={p.key} className={`cmp-plat${on ? ' on' : ''}`}>
                <label className="cmp-plat-name">
                  <input type="checkbox" checked={on} disabled={disabled} onChange={(e) => togglePlatform(p.key, e.target.checked)} />
                  <b>{p.label}</b>
                </label>
                <div className="cmp-langs">
                  {p.langs.map((l) => (
                    <label key={l}>
                      <input type="checkbox" checked={on && (value.languages[p.key] ?? []).includes(l)} disabled={disabled || !on}
                        onChange={(e) => toggleLang(p.key, l, e.target.checked)} />
                      {CAMPAIGN_LANG_LABEL[l]}
                    </label>
                  ))}
                </div>
                {(mark(`languages.${p.key}`))}
              </div>
            );
          })}
        </div>
        {mark('platforms')}
      </section>

      <section className="cmp-sec">
        <h3>Ghost mode</h3>
        <div className="cmp-row">
          <Toggle on={value.ghost} disabled={disabled} onChange={(v) => set({ ghost: v })} label="Also make Ghost posts" />
          <span>Also make Ghost posts</span>
          {mark('ghost')}
        </div>
        <small className="cmp-muted">Only takes effect once Ghost mode is switched on for the whole module, after compliance signs off.</small>
      </section>
    </div>
  );
}
