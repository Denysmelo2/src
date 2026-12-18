// "Get alerts on your phone" (handover 18/12/2026 (e); src 0070): install
// the app, turn push on (always from a tap: iPhone asks only then), the
// two switches, every device with "Remove", and "Send a test".
// On /alerts and in Settings. Hidden until the VAPID public key is set
// (VITE_VAPID_PUBLIC_KEY) and 0070 is applied.

import React, { useEffect, useState } from 'react';
import { Smartphone, Download, Share } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { usePush } from '@/hooks/usePush';
import { deviceName, pushCardState } from '@/lib/pushState';
import { isIos, isStandalone, onInstallAvailable, promptInstall } from '@/lib/pwa';

const fmtDate = (iso) =>
  iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '';

function IosSteps() {
  return (
    <div className="rounded-lg border border-border bg-muted/40 p-3 text-sm space-y-2">
      <p className="font-medium">On iPhone, alerts only work once SnapGain is on your Home Screen.</p>
      <ol className="list-decimal pl-5 space-y-1">
        <li>
          In Safari, tap Share <Share className="inline w-4 h-4 -mt-0.5" aria-label="the Share button" />.
        </li>
        <li>Tap “Add to Home Screen”, then “Add”.</li>
        <li>Open SnapGain from your Home Screen and come back here to tap “Turn on”.</li>
      </ol>
    </div>
  );
}

function DeniedHelp() {
  return (
    <div className="rounded-lg border border-border bg-muted/40 p-3 text-sm space-y-1">
      <p className="font-medium">Alerts are blocked for SnapGain on this device.</p>
      <p>To allow them again:</p>
      <ul className="list-disc pl-5 space-y-0.5">
        <li>iPhone: Settings → Notifications → SnapGain → Allow Notifications.</li>
        <li>Android: hold the SnapGain icon → App info → Notifications.</li>
        <li>Computer: click the padlock next to the web address → Notifications → Allow.</li>
      </ul>
      <p className="text-muted-foreground">Then come back here and tap “Turn on”.</p>
    </div>
  );
}

function ToggleLine({ id, label, description, checked, onChange }) {
  return (
    <div className="flex items-start justify-between gap-3 py-1.5">
      <label htmlFor={id} className="text-sm cursor-pointer">
        <span className="font-medium">{label}</span>
        <span className="block text-xs text-muted-foreground">{description}</span>
      </label>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </div>
  );
}

export function PushAlertsCard({ id }) {
  const push = usePush();
  const [canInstall, setCanInstall] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const standalone = isStandalone();
  const ios = isIos();

  useEffect(() => onInstallAvailable(setCanInstall), []);

  if (!push.ready || push.loading) return null;

  const state = pushCardState({
    supported: push.supported,
    ios,
    standalone,
    permission: push.permission,
    subscribed: push.subscribed,
  });

  const run = async (fn) => {
    setBusy(true);
    setMessage('');
    const out = await fn();
    setBusy(false);
    if (typeof out === 'string') setMessage(out);
    else if (out && out.text) setMessage(out.text);
  };

  return (
    <Card id={id} className="scroll-mt-24">
      <CardHeader className="pb-2">
        <CardTitle className="text-lg flex items-center gap-2">
          <Smartphone className="w-5 h-5 text-primary" />
          Get alerts on your phone
        </CardTitle>
        <CardDescription>
          Boosts on your favourite stores (at most one a day, around 8am) and your rate alerts, straight to your phone.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {!standalone && canInstall && (
          <Button variant="outline" size="sm" onClick={() => promptInstall()}>
            <Download className="w-4 h-4 mr-2" />
            Install the app
          </Button>
        )}

        {state === 'ios_install' && <IosSteps />}
        {state === 'unsupported' && (
          <p className="text-sm text-muted-foreground">
            This browser can’t show alerts. Try Chrome on Android or on a computer, or Safari on iPhone once SnapGain is on your Home Screen.
          </p>
        )}
        {state === 'denied' && <DeniedHelp />}
        {state === 'off' && (
          // Straight from the tap: iPhone asks for permission only then.
          <Button size="sm" disabled={busy} onClick={() => run(push.turnOn)}>
            Turn on
          </Button>
        )}
        {state === 'on' && <p className="text-sm font-medium text-primary">Alerts are on for this device.</p>}

        {message && <p className="text-sm" role="status">{message}</p>}

        {push.devices.length > 0 && (
          <>
            <div className="divide-y divide-border border-t border-border">
              <ToggleLine
                id="push-boosts"
                label="Boosts on my favourites"
                description="One alert a day at most, when a favourite store is boosted."
                checked={push.prefs.push_boost_enabled !== false}
                onChange={(v) => run(() => push.setPref({ push_boost_enabled: v }))}
              />
              <ToggleLine
                id="push-rate-alerts"
                label="My rate alerts"
                description="With the email, the morning a store reaches your rate."
                checked={push.prefs.push_rate_alert_enabled !== false}
                onChange={(v) => run(() => push.setPref({ push_rate_alert_enabled: v }))}
              />
            </div>
            <div>
              <p className="text-sm font-medium">Devices with alerts on</p>
              <ul className="mt-1 divide-y divide-border">
                {push.devices.map((d) => (
                  <li key={d.id} className="py-2 flex items-center justify-between gap-3 text-sm">
                    <span>
                      {deviceName(d.user_agent)}
                      {d.endpoint === push.thisEndpoint ? ' (this device)' : ''}
                      <span className="text-muted-foreground"> · added {fmtDate(d.created_at)}</span>
                    </span>
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(() => push.removeDevice(d))}>
                      Remove
                    </Button>
                  </li>
                ))}
              </ul>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => run(push.sendTest)}>
                Send a test
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
