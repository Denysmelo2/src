// "Alert me when this store pays X% or more" on the store page, next to
// Rate history (handover 18/12/2026 (d); src 0068). The level starts at
// the best rate seen in the last 90 days; a second, optional level in
// Avios per £1 when the store is on the Avios eStore. An alert already
// set reads "Alert on at 8% · Edit · Remove".

import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, BellOff } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useRateAlerts } from '@/hooks/useRateAlerts';
import { useSubscription } from '@/hooks/useSubscription';
import { levelText, limitInfo, parseLevel, todayText } from '@/lib/rateAlerts';

const KINDS = [
  { kind: 'pct', unit: '%', label: (v) => `Alert me when this store pays ${v || 'X'}% or more` },
  { kind: 'avios', unit: 'Avios per £1', label: (v) => `Alert me at ${v || 'X'} Avios per £1 or more` },
];

function LimitNote({ info }) {
  if (!info) return null;
  return (
    <div className="rounded-lg border border-border bg-muted/40 p-3 text-sm space-y-2">
      <p>{info.text}</p>
      {info.trial && (
        <Button asChild size="sm">
          <Link to="/pricing">Start your free trial</Link>
        </Button>
      )}
    </div>
  );
}

/** One existing alert: "Alert on at 8% · Edit · Remove", or its edit form. */
function AlertLine({ alert, onChange, onRemove }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(String(alert.threshold));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const save = async () => {
    const p = parseLevel(alert.kind, value);
    if (p.error) return setError(p.error);
    setBusy(true);
    const err = await onChange(alert.id, { threshold: p.value, is_active: true });
    setBusy(false);
    if (err) return setError('Could not save. Please try again.');
    setEditing(false);
    setError('');
  };

  if (editing) {
    return (
      <div className="space-y-2">
        <label className="text-sm flex flex-wrap items-center gap-2">
          <span>Alert me at</span>
          <Input
            className="w-24 h-9"
            inputMode="decimal"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            aria-label={alert.kind === 'avios' ? 'Avios per £1' : 'Rate in %'}
          />
          <span>{alert.kind === 'avios' ? 'Avios per £1' : '%'} or more</span>
        </label>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <div className="flex gap-2">
          <Button size="sm" onClick={save} disabled={busy}>Save</Button>
          <Button size="sm" variant="outline" onClick={() => { setEditing(false); setError(''); }}>Cancel</Button>
        </div>
      </div>
    );
  }
  const on = alert.is_active;
  return (
    <p className="text-sm flex flex-wrap items-center gap-x-2 gap-y-1">
      {on ? <Bell className="w-4 h-4 text-primary" /> : <BellOff className="w-4 h-4 text-muted-foreground" />}
      <span className="font-medium">{on ? 'Alert on' : 'Alert off'} at {levelText(alert.kind, alert.threshold)}</span>
      <span className="text-muted-foreground">· today {todayText(alert)}</span>
      <span aria-hidden="true">·</span>
      <button type="button" className="text-primary underline" onClick={() => setEditing(true)}>Edit</button>
      {!on && (
        <>
          <span aria-hidden="true">·</span>
          <button type="button" className="text-primary underline" onClick={() => onChange(alert.id, { is_active: true })}>Turn on</button>
        </>
      )}
      <span aria-hidden="true">·</span>
      <button type="button" className="text-primary underline" onClick={() => onRemove(alert)}>Remove</button>
    </p>
  );
}

/**
 * store: { id }; suggested: { pct, avios } (lib/rateAlerts suggestedLevels);
 * hasAvios: the store has an Avios eStore offer.
 */
export function RateAlertBox({ store, suggested, hasAvios }) {
  const { alerts, loading, failed, add, change, remove } = useRateAlerts();
  const { isPremium, isAdmin } = useSubscription();
  const isPro = Boolean(isPremium || isAdmin);
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState({ pct: '', avios: '' });
  const [error, setError] = useState('');
  const [limit, setLimit] = useState(null);
  const [busy, setBusy] = useState(false);

  const mine = useMemo(() => alerts.filter((a) => a.store_id === store?.id), [alerts, store?.id]);
  const kinds = KINDS.filter((k) => k.kind === 'pct' || hasAvios);
  const missing = kinds.filter((k) => !mine.some((a) => a.kind === k.kind));

  if (!store?.id || loading || failed) return null;

  const start = () => {
    const before = limitInfo({ count: alerts.length, isPro });
    if (before) return setLimit(before);
    setValues({ pct: suggested?.pct ? String(suggested.pct) : '', avios: '' });
    setError('');
    setOpen(true);
  };

  const save = async () => {
    const todo = [];
    for (const k of missing) {
      const raw = values[k.kind];
      if (k.kind === 'avios' && !String(raw).trim()) continue; // optional
      const p = parseLevel(k.kind, raw);
      if (p.error) return setError(k.kind === 'avios' ? `Avios: ${p.error}` : p.error);
      todo.push({ kind: k.kind, threshold: p.value });
    }
    if (!todo.length) return setError('Enter a rate.');
    setBusy(true);
    for (const t of todo) {
      const err = await add({ storeId: store.id, ...t });
      if (err) {
        setBusy(false);
        const info = limitInfo({ error: err });
        if (info) {
          setLimit(info);
          setOpen(false);
        } else {
          setError('Could not save. Please try again.');
        }
        return;
      }
    }
    setBusy(false);
    setOpen(false);
    setError('');
  };

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-lg flex items-center gap-2">
          <Bell className="w-5 h-5 text-primary" />
          Rate alert
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {mine.map((a) => (
          <AlertLine key={a.id} alert={a} onChange={change} onRemove={remove} />
        ))}

        {open ? (
          <div className="space-y-3">
            {missing.map((k) => (
              <label key={k.kind} className="text-sm flex flex-wrap items-center gap-2">
                <span>{k.kind === 'pct' ? 'Alert me when this store pays' : 'Optional: or when it pays'}</span>
                <Input
                  className="w-24 h-9"
                  inputMode="decimal"
                  value={values[k.kind]}
                  placeholder={k.kind === 'avios' && suggested?.avios ? String(suggested.avios) : ''}
                  onChange={(e) => setValues((v) => ({ ...v, [k.kind]: e.target.value }))}
                  aria-label={k.kind === 'avios' ? 'Avios per £1' : 'Rate in %'}
                />
                <span>{k.unit} or more</span>
              </label>
            ))}
            {suggested?.pct && missing.some((k) => k.kind === 'pct') && (
              <p className="text-xs text-muted-foreground">Starts at the best rate seen in the last 90 days.</p>
            )}
            {error && <p className="text-sm text-destructive">{error}</p>}
            <div className="flex gap-2">
              <Button size="sm" onClick={save} disabled={busy}>Save alert</Button>
              <Button size="sm" variant="outline" onClick={() => { setOpen(false); setError(''); }}>Cancel</Button>
            </div>
            <p className="text-xs text-muted-foreground">
              We email you the morning the rate gets there, once. You’ll hear again only after it drops and comes back.
            </p>
          </div>
        ) : (
          missing.length > 0 && (
            <Button variant="outline" size="sm" onClick={start}>
              <Bell className="w-4 h-4 mr-2" />
              {missing[0].label(missing[0].kind === 'pct' ? suggested?.pct : suggested?.avios)}
            </Button>
          )
        )}

        <LimitNote info={limit} />
        {mine.length > 0 && (
          <p className="text-xs text-muted-foreground">
            All your alerts: <Link to="/alerts#rate-alerts" className="text-primary underline">Alerts</Link>
          </p>
        )}
      </CardContent>
    </Card>
  );
}
