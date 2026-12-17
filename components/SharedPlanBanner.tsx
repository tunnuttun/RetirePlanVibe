import type { SharedPlan } from '../services/sharedPlans';
import type { ShareLinkErrorKey } from '../hooks/useSharedPlans';
import type { Language } from '../types';
import { t } from '../utils/locales';

const button = 'rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50';
const primary = 'rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50';

function ownerDisplay(plan: SharedPlan): string {
  return plan.ownerName && plan.ownerName !== plan.ownerEmail
    ? `${plan.ownerName} (${plan.ownerEmail})`
    : plan.ownerEmail;
}

export function SharedPlanBanner({
  signedIn,
  userEmail,
  pendingShareId,
  viewing,
  loadingLink,
  linkError,
  authWorking,
  authReady,
  lang,
  onSignIn,
  onDismissPending,
  onImportCopy,
  onRefresh,
  onBack,
}: {
  signedIn: boolean;
  userEmail: string;
  pendingShareId: string | null;
  viewing: SharedPlan | null;
  loadingLink: boolean;
  linkError: ShareLinkErrorKey | null;
  authWorking: boolean;
  authReady: boolean;
  lang: Language;
  onSignIn: () => void;
  onDismissPending: () => void;
  onImportCopy: (plan: SharedPlan) => void;
  onRefresh: () => void;
  onBack: () => void;
}) {
  const label = (key: Parameters<typeof t>[0]) => t(key, lang);

  if (!signedIn) {
    if (!pendingShareId) return null;
    return (
      <section
        aria-label={label('shared_with_me')}
        className="mx-auto mb-4 flex max-w-6xl flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-950"
      >
        <p className="min-w-0 flex-1 font-medium">{label('shared_sign_in_prompt')}</p>
        <div className="flex flex-wrap gap-2">
          {authReady && (
            <button type="button" className={primary} disabled={authWorking} onClick={onSignIn}>
              {label('sign_in_google')}
            </button>
          )}
          <button type="button" className={button} onClick={onDismissPending}>
            {label('shared_dismiss')}
          </button>
        </div>
      </section>
    );
  }

  if (loadingLink && !viewing) {
    return (
      <div
        role="status"
        className="mx-auto mb-4 max-w-6xl rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-950"
      >
        {label('shared_opening')}
      </div>
    );
  }

  if (linkError) {
    const message = linkError === 'share_unavailable'
      ? label('share_unavailable').replace('{email}', () => userEmail || 'this account')
      : label('share_load_error');
    return (
      <div
        role="alert"
        className="mx-auto mb-4 flex max-w-6xl flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900"
      >
        <span className="min-w-0 flex-1 break-words">{message}</span>
        <button type="button" className={button} onClick={onBack}>
          {label('shared_back')}
        </button>
      </div>
    );
  }

  if (!viewing) return null;

  return (
    <section
      aria-label={label('shared_live_badge')}
      className="mx-auto mb-4 flex max-w-6xl flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3"
    >
      <div className="min-w-0 space-y-0.5">
        <div className="flex flex-wrap items-center gap-2">
          <p className="break-words font-semibold text-slate-900">{viewing.plan.planName}</p>
          <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs font-medium text-blue-800">
            {label('shared_live_badge')}
          </span>
        </div>
        <p className="break-all text-xs text-slate-600">
          {label('shared_by').replace('{owner}', () => ownerDisplay(viewing))}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={primary} disabled={loadingLink} onClick={() => onImportCopy(viewing)}>
          {label('shared_import_copy')}
        </button>
        <button type="button" className={button} disabled={loadingLink} onClick={onRefresh}>
          {label('shared_refresh')}
        </button>
        <button type="button" className={button} disabled={loadingLink} onClick={onBack}>
          {label('shared_back')}
        </button>
      </div>
    </section>
  );
}
