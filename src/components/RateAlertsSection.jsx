// "Rate alerts" on /alerts (handover 18/12/2026 (d); src 0068): every
// alert with its store, level, today's rate and when it last went off;
// on/off, edit and delete.

import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { BellRing, Pencil, Trash2 } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { useRateAlerts } from '@/hooks/useRateAlerts';
import { useSubscription } from '@/hooks/useSubscription';
import { FREE_LIMIT, PRO_LIMIT, lastAlertText, levelText, parseLevel, todayText } from '@/lib/rateAlerts';

function Row({ alert, isPro, counted, onChange, onRemove }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(String(alert.threshold));
  const [error, setError] = useState('');
  const unit = alert.kind === 'avios' ? 'Avios per £1' : '%';

  const save = async () => {
    const p = parseLevel(alert.kind, value);
    if (p.error) return setError(p.error);
    const err = await onChange(alert.id, { threshold: p.value });
    if (err) return setError('Could not save. Please try again.');
    setEditing(false);
    setError('');
  };
  const last = lastAlertText(alert.last_triggered_at);

  return (
    <li className="py-3 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 space-y-0.5">
        {alert.store_slug ? (
          <Link to={`/store/${alert.store_slug}`} className="font-semibold hover:text-primary">
            {alert.store_name}
          </Link>
        ) : (
          <span className="font-semibold">{alert.store_name}</span>
        )}
        {editing ? (
          <div className="flex flex-wrap items-center gap-2 text-sm pt-1">
            <span>Alert me at</span>
            <Input className="w-24 h-9" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} aria-label={unit} />
            <span>{unit} or more</span>
            <Button size="sm" onClick={save}>Save</Button>
            <Button size="sm" variant="outline" onClick={() => { setEditing(false); setError(''); }}>Cancel</Button>
          </div>
        ) : (
          <p className="text-sm">
            Alert at <strong>{levelText(alert.kind, alert.threshold)}</strong> or more · today {todayText(alert)}
          </p>
        )}
        {error && <p className="text-sm text-destructive">{error}</p>}
        <p className="text-xs text-muted-foreground">
          {last || 'Hasn’t gone off yet'}
          {alert.is_active && alert.is_above ? ' · waiting for the rate to drop below and come back' : ''}
          {!isPro && !counted ? ' · not checked: free accounts have 1 alert' : ''}
        </p>
      </div>
      <div className="flex items-center gap-2">
        <Switch
          checked={alert.is_active}
          onCheckedChange={(on) => onChange(alert.id, { is_active: on })}
          aria-label={`${alert.is_active ? 'Turn off' : 'Turn on'} the alert for ${alert.store_name}`}
        />
        <Button size="icon" variant="ghost" onClick={() => setEditing(true)} aria-label={`Edit the alert for ${alert.store_name}`}>
          <Pencil className="w-4 h-4" />
        </Button>
        <Button size="icon" variant="ghost" onClick={() => onRemove(alert)} aria-label={`Delete the alert for ${alert.store_name}`}>
          <Trash2 className="w-4 h-4" />
        </Button>
      </div>
    </li>
  );
}

export function RateAlertsSection() {
  const { alerts, loading, failed, change, remove } = useRateAlerts();
  const { isPremium, isAdmin } = useSubscription();
  const isPro = Boolean(isPremium || isAdmin);
  const location = useLocation();
  // /alerts#rate-alerts (the emails' "Manage your alerts", the store
  // page's link) scrolls here once the list has loaded.
  useEffect(() => {
    if (loading || location.hash !== '#rate-alerts') return;
    document.getElementById('rate-alerts')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [loading, location.hash]);
  if (failed) return null;
  const limit = isPro ? PRO_LIMIT : FREE_LIMIT;
  // A free account's oldest active alert is the one the morning run checks.
  const countedId = alerts.filter((a) => a.is_active)[0]?.id;

  return (
    <Card id="rate-alerts" className="scroll-mt-24">
      <CardHeader className="pb-2">
        <CardTitle className="text-lg flex items-center gap-2">
          <BellRing className="w-5 h-5 text-primary" />
          Rate alerts
        </CardTitle>
        <CardDescription>
          We email you the morning a store reaches your rate, once per rise. {alerts.length} of {limit} used.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {loading ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : alerts.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No rate alerts yet. Open a store and tap “Alert me when this store pays X% or more”, under Rate history.
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {alerts.map((a) => (
              <Row key={a.id} alert={a} isPro={isPro} counted={isPro || a.id === countedId} onChange={change} onRemove={remove} />
            ))}
          </ul>
        )}
        {!isPro && alerts.length >= FREE_LIMIT && (
          <div className="mt-3 rounded-lg border border-border bg-muted/40 p-3 text-sm space-y-2">
            <p>Free accounts have {FREE_LIMIT} rate alert. Start your free trial for up to {PRO_LIMIT}.</p>
            <Button asChild size="sm">
              <Link to="/pricing">Start your free trial</Link>
            </Button>
          </div>
        )}
        {isPro && alerts.length >= PRO_LIMIT && (
          <p className="mt-3 text-sm text-muted-foreground">
            You have {PRO_LIMIT} rate alerts, the most an account can have. Remove one to add another.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
