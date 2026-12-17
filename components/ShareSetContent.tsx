import { useEffect, useId, useRef, useState } from 'react';
import type { SharedPlansControls } from '../hooks/useSharedPlans';
import type { SavedSet } from '../services/savedSets';
import type { Language } from '../types';
import { t } from '../utils/locales';
import { buildShareUrl } from '../utils/shareLink';

const button = 'rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50';
const primary = 'rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50';
const dangerOutline = 'rounded-lg border border-red-200 bg-white px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50';

function legacyCopy(text: string): boolean {
  const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const field = Object.assign(document.createElement('textarea'), { value: text });
  field.setAttribute('readonly', '');
  field.style.cssText = 'position:fixed;inset-block-start:0;opacity:0';
  document.body.append(field);
  field.select();
  try {
    return document.execCommand('copy');
  } finally {
    field.remove();
    previousFocus?.focus({ preventScroll: true });
  }
}

export function ShareSetContent({
  set,
  hasUnsavedChanges,
  shared,
  lang,
}: {
  set: SavedSet;
  hasUnsavedChanges: boolean;
  shared: SharedPlansControls;
  lang: Language;
}) {
  const [email, setEmail] = useState('');
  const [copyStatus, setCopyStatus] = useState<{ text: string; ok: boolean } | null>(null);
  const copyTimer = useRef<number | undefined>(undefined);
  const lastAnnouncement = useRef('');
  const emailId = useId();
  const hintId = useId();
  const errorId = useId();
  const linkId = useId();

  const label = (key: Parameters<typeof t>[0]) => t(key, lang);
  const record = shared.ownedBySetId[set.id];
  const shareUrl = record ? buildShareUrl(record.id) : '';
  const errorMessage = shared.shareError ? label(shared.shareError) : null;

  useEffect(() => () => { window.clearTimeout(copyTimer.current); }, []);

  async function handleCopy() {
    if (!shareUrl) return;
    let ok = false;
    try {
      await navigator.clipboard.writeText(shareUrl);
      ok = true;
    } catch {
      ok = legacyCopy(shareUrl);
    }
    window.clearTimeout(copyTimer.current);
    let text = ok ? label('share_copied') : label('share_copy_failed');
    if (text === lastAnnouncement.current) text += '\u00A0';
    lastAnnouncement.current = text;
    setCopyStatus({ text, ok });
    copyTimer.current = window.setTimeout(() => setCopyStatus(null), 2200);
  }

  return (
    <div className="space-y-4">
      {hasUnsavedChanges && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900" role="status">
          {label('share_unsaved_note')}
        </p>
      )}

      <form
        className="space-y-2"
        noValidate
        onSubmit={async event => {
          event.preventDefault();
          if (shared.busy) return;
          const added = await shared.addRecipient(set, email);
          if (added) setEmail('');
        }}
      >
        <label htmlFor={emailId} className="block text-sm font-medium text-slate-800">
          {label('share_email_label')}
        </label>
        <p id={hintId} className="text-xs text-slate-500">
          {label('share_email_hint')}
        </p>
        <div className="flex flex-wrap gap-2">
          <input
            id={emailId}
            type="email"
            autoComplete="email"
            autoFocus
            required
            disabled={shared.busy}
            placeholder={label('share_email_placeholder')}
            aria-invalid={errorMessage ? 'true' : 'false'}
            aria-describedby={errorMessage ? `${hintId} ${errorId}` : hintId}
            value={email}
            onChange={event => {
              setEmail(event.target.value);
              if (shared.shareError) shared.clearShareError();
            }}
            className="share-email-input min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <button type="submit" className={primary} disabled={shared.busy || !email.trim()}>
            {label('share_add')}
          </button>
        </div>
        {errorMessage && (
          <p id={errorId} className="text-sm text-red-700" role="alert">
            {errorMessage}
          </p>
        )}
      </form>

      <div className="space-y-2">
        <h3 className="text-sm font-semibold text-slate-800">{label('share_people_heading')}</h3>
        {!record || record.sharedWith.length === 0 ? (
          <p className="text-sm text-slate-600">{label('share_people_empty')}</p>
        ) : (
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 px-3">
            {record.sharedWith.map(recipient => (
              <li key={recipient} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                <span className="min-w-0 break-all text-slate-800">{recipient}</span>
                <button
                  type="button"
                  className={button}
                  disabled={shared.busy}
                  onClick={() => void shared.removeRecipient(set, recipient)}
                >
                  {label('share_remove')}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {record && (
        <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
          <label htmlFor={linkId} className="block text-sm font-medium text-slate-800">
            {label('share_link_label')}
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <input
              id={linkId}
              type="text"
              readOnly
              value={shareUrl}
              onFocus={event => event.currentTarget.select()}
              className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-700"
            />
            <button
              type="button"
              className={button}
              onClick={() => void handleCopy()}
            >
              {label('share_copy_link')}
            </button>
          </div>
          <p
            role="status"
            className={`min-h-5 text-xs font-medium ${copyStatus ? (copyStatus.ok ? 'text-emerald-700' : 'text-red-700') : 'opacity-0'}`}
          >
            {copyStatus?.text ?? ''}
          </p>
          <p className="text-xs text-slate-600">{label('share_live_note')}</p>
          <div className="pt-1">
            <button
              type="button"
              className={dangerOutline}
              disabled={shared.busy}
              onClick={() => void shared.stopSharing(set.id)}
            >
              {label('share_stop')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
