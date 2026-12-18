// "Get your daily email?" — the notice for existing users (handover
// 11/12/2026 (c), decision 1): shown on /home to a user with the daily
// email off and at least one favourite store or "I'm a student", until
// they switch it on or close it. No email asks for permission (that would
// itself be marketing email); this notice is the only ask.
import { useState } from 'react';
import { Mail, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import { useEmailPrefs } from '@/hooks/useEmailPrefs';
import { useUserFavourites } from '@/hooks/useUserState';
import { useSubscription } from '@/hooks/useSubscription';
import { shouldShowEmailPrompt, turnOnPatch } from '@/lib/emailPrefs';

const LOCAL_KEY = 'snapgain:daily-email-prompt-closed';

const closedHere = () => {
  try {
    return localStorage.getItem(LOCAL_KEY) === '1';
  } catch {
    return false;
  }
};

export function DailyEmailPrompt() {
  const { prefs, save } = useEmailPrefs();
  const { favourites, loading: favLoading } = useUserFavourites();
  const { isStudent, loading: subLoading } = useSubscription();
  const { toast } = useToast();
  const [hidden, setHidden] = useState(closedHere);
  const [busy, setBusy] = useState(false);

  if (hidden || favLoading || subLoading) return null;
  if (!shouldShowEmailPrompt({ prefs, favouritesCount: (favourites || []).length, isStudent })) return null;

  const close = async () => {
    setHidden(true);
    try {
      localStorage.setItem(LOCAL_KEY, '1');
    } catch {
      // private mode: the database keeps it
    }
    await save({ daily_email_prompt_dismissed_at: new Date().toISOString() });
  };

  const turnOn = async () => {
    setBusy(true);
    const error = await save(turnOnPatch(isStudent));
    setBusy(false);
    if (error) {
      toast({ title: "Couldn't switch it on", description: error.message, variant: 'destructive' });
      return;
    }
    setHidden(true);
    toast({ title: 'Daily email on.', description: 'Change it any time in Settings, or from any email.' });
  };

  return (
    <div className="relative rounded-lg border border-primary/30 bg-primary/5 p-4 pr-10 flex flex-col sm:flex-row sm:items-center gap-3">
      <Mail className="w-5 h-5 text-primary shrink-0 hidden sm:block" />
      <div className="flex-1 min-w-0">
        <p className="font-semibold text-sm">Get today&rsquo;s offers by email?</p>
        <p className="text-sm text-muted-foreground">
          One email a day: your favourite stores, today&rsquo;s boosts and top rates, a strategy and a tip
          {isStudent ? ', and your student discounts' : ''}. Turn it off in one click from any email.
        </p>
      </div>
      <Button size="sm" onClick={turnOn} disabled={busy} className="shrink-0">
        Send me the daily email
      </Button>
      <button
        type="button"
        onClick={close}
        aria-label="Close"
        className="absolute top-2 right-2 p-1 text-muted-foreground hover:text-foreground"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}

export default DailyEmailPrompt;
