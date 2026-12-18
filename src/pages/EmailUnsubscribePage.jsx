import React, { useMemo, useState } from 'react';
import { Helmet } from 'react-helmet';
import { Link, useLocation } from 'react-router-dom';
import { MailX, CheckCircle2, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { supabase } from '@/lib/customSupabaseClient';
import { unsubscribeTarget } from '@/lib/emailPrefs';

/**
 * /email/unsubscribe?u=…&s=favourites|student|all|alert:<id>&t=… — the
 * "Turn off" links in the daily email (handover 11/12/2026 (c), task 3)
 * and "Turn off this alert" in a rate-alert email (0068). No sign-in:
 * the signed token is the proof (Edge Function email-unsubscribe). The
 * page asks first and switches off only on the button, so a mail scanner
 * that opens the link changes nothing.
 */
function EmailUnsubscribePage() {
  const { search } = useLocation();
  const target = useMemo(() => unsubscribeTarget(search), [search]);
  const [state, setState] = useState('ask'); // ask | busy | done | error
  const [message, setMessage] = useState('');

  const confirm = async () => {
    setState('busy');
    const q = new URLSearchParams({ u: target.u, s: target.s, t: target.t }).toString();
    const { data, error } = await supabase.functions.invoke(`email-unsubscribe?${q}`, { method: 'POST' });
    if (error || !data?.ok) {
      setState('error');
      setMessage(data?.error || 'Something went wrong. Please try again, or turn emails off in Settings.');
      return;
    }
    setState('done');
  };

  return (
    <>
      <Helmet>
        <title>Email preferences — SnapGain</title>
        <meta name="robots" content="noindex" />
      </Helmet>
      <div className="container mx-auto px-4 py-12 max-w-lg">
        <Card>
          <CardContent className="py-8 space-y-4 text-center">
            {!target ? (
              <>
                <MailX className="w-10 h-10 mx-auto text-muted-foreground" />
                <p className="font-semibold">This link is not complete.</p>
                <p className="text-sm text-muted-foreground">
                  Open the link from the email again, or turn emails off in{' '}
                  <Link to="/settings#daily-email" className="text-primary underline">Settings</Link>, or email
                  support@snapgain.uk.
                </p>
              </>
            ) : state === 'done' ? (
              <>
                <CheckCircle2 className="w-10 h-10 mx-auto text-green-600" />
                <p className="font-semibold">Done: {target.what} {target.alert ? 'is' : 'are'} off.</p>
                <p className="text-sm text-muted-foreground">
                  {target.alert ? 'You can switch it back on any time in ' : 'You can switch them back on any time in '}
                  {target.alert ? (
                    <Link to="/alerts" className="text-primary underline">Alerts</Link>
                  ) : (
                    <Link to="/settings#daily-email" className="text-primary underline">Settings</Link>
                  )}
                  .
                </p>
              </>
            ) : (
              <>
                <MailX className="w-10 h-10 mx-auto text-primary" />
                <p className="font-semibold">Turn off {target.what}?</p>
                <p className="text-sm text-muted-foreground">No sign-in needed.</p>
                <Button onClick={confirm} disabled={state === 'busy'}>
                  {state === 'busy' && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                  Turn off {target.what}
                </Button>
                {state === 'error' && <p className="text-sm text-destructive">{message}</p>}
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}

export default EmailUnsubscribePage;
