import { useCallback, useEffect, useRef, useState } from 'react';
import type { SavedSet } from '../services/savedSets';
import type { SharedPlan, SharedPlansRepository } from '../services/sharedPlans';
import { isValidEmail, MAX_SHARED_RECIPIENTS, normalizeEmail, setShareIdInUrl } from '../utils/shareLink';

export type ShareErrorKey =
  | 'share_error'
  | 'share_email_invalid'
  | 'share_email_self'
  | 'share_email_duplicate'
  | 'share_limit_reached';

export type ShareLinkErrorKey = 'share_unavailable' | 'share_load_error';

function isAccessDenied(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code;
  return code === 'permission-denied' || code === 'not-found';
}

export function useSharedPlans(
  repository: SharedPlansRepository | null,
  userEmail: string,
  initialShareId: string | null,
  listVersion: number,
) {
  const [ownedBySetId, setOwnedBySetId] = useState<Record<string, SharedPlan>>({});
  const [sharedWithMe, setSharedWithMe] = useState<SharedPlan[]>([]);
  const [loadingSharedWithMe, setLoadingSharedWithMe] = useState(false);
  const [sharedWithMeError, setSharedWithMeError] = useState(false);
  const [viewing, setViewing] = useState<SharedPlan | null>(null);
  const [loadingLink, setLoadingLink] = useState(Boolean(repository && initialShareId));
  const [linkError, setLinkError] = useState<ShareLinkErrorKey | null>(null);
  const [busy, setBusy] = useState(false);
  const [shareError, setShareError] = useState<ShareErrorKey | null>(null);
  const linkRequest = useRef(0);
  const normalizedOwner = normalizeEmail(userEmail);

  const refreshOwned = useCallback(async () => {
    if (!repository) return;
    try {
      const items = await repository.listOwned();
      const map: Record<string, SharedPlan> = {};
      for (const item of items) map[item.sourceSetId] = item;
      setOwnedBySetId(map);
    } catch {
      // Non-blocking: share indicators simply stay empty if rules aren't enabled yet.
    }
  }, [repository]);

  const refreshSharedWithMe = useCallback(async () => {
    if (!repository) return;
    setLoadingSharedWithMe(true);
    setSharedWithMeError(false);
    try {
      const items = await repository.listSharedWithMe();
      setSharedWithMe(items);
    } catch {
      setSharedWithMeError(true);
    } finally {
      setLoadingSharedWithMe(false);
    }
  }, [repository]);

  useEffect(() => {
    if (!repository) return;
    void refreshOwned();
  }, [repository, listVersion, refreshOwned]);

  const openShareById = useCallback(async (shareId: string) => {
    if (!repository) return false;
    const request = ++linkRequest.current;
    setLoadingLink(true);
    setLinkError(null);
    try {
      const found = await repository.getById(shareId);
      if (request !== linkRequest.current) return false;
      if (!found) {
        setViewing(null);
        setLinkError('share_unavailable');
        return false;
      }
      setViewing(found);
      setShareIdInUrl(found.id);
      return true;
    } catch (error) {
      if (request !== linkRequest.current) return false;
      setViewing(null);
      setLinkError(isAccessDenied(error) ? 'share_unavailable' : 'share_load_error');
      return false;
    } finally {
      if (request === linkRequest.current) setLoadingLink(false);
    }
  }, [repository]);

  useEffect(() => {
    if (!repository || !initialShareId) return;
    void openShareById(initialShareId);
    return () => { linkRequest.current++; };
  }, [repository, initialShareId, openShareById]);

  const viewSharedPlan = useCallback((plan: SharedPlan) => {
    linkRequest.current++;
    setLinkError(null);
    setLoadingLink(false);
    setViewing(plan);
    setShareIdInUrl(plan.id);
    // Refresh from Firestore in case the owner updated it after the list was loaded.
    void openShareById(plan.id);
  }, [openShareById]);

  const refreshViewing = useCallback(async () => {
    if (!viewing) return false;
    return openShareById(viewing.id);
  }, [openShareById, viewing]);

  const closeViewing = useCallback(() => {
    linkRequest.current++;
    setViewing(null);
    setLinkError(null);
    setLoadingLink(false);
    setShareIdInUrl(null);
  }, []);

  const addRecipient = useCallback(async (set: SavedSet, rawEmail: string): Promise<boolean> => {
    if (!repository || busy) return false;
    setShareError(null);
    const email = normalizeEmail(rawEmail);
    if (!isValidEmail(email)) {
      setShareError('share_email_invalid');
      return false;
    }
    if (email === normalizedOwner) {
      setShareError('share_email_self');
      return false;
    }
    const existing = ownedBySetId[set.id];
    const currentRecipients = existing?.sharedWith ?? [];
    if (currentRecipients.includes(email)) {
      setShareError('share_email_duplicate');
      return false;
    }
    if (currentRecipients.length >= MAX_SHARED_RECIPIENTS) {
      setShareError('share_limit_reached');
      return false;
    }

    setBusy(true);
    try {
      const updated = await repository.saveShare(set.id, set.plan, [...currentRecipients, email], existing?.id);
      setOwnedBySetId(previous => ({ ...previous, [set.id]: updated }));
      return true;
    } catch {
      setShareError('share_error');
      return false;
    } finally {
      setBusy(false);
    }
  }, [busy, normalizedOwner, ownedBySetId, repository]);

  const removeRecipient = useCallback(async (set: SavedSet, emailToRemove: string): Promise<boolean> => {
    if (!repository || busy) return false;
    const existing = ownedBySetId[set.id];
    if (!existing) return false;
    setShareError(null);
    const remaining = existing.sharedWith.filter(email => email !== emailToRemove);

    setBusy(true);
    try {
      if (remaining.length === 0) {
        await repository.stopSharing(existing.id);
        setOwnedBySetId(previous => {
          const next = { ...previous };
          delete next[set.id];
          return next;
        });
      } else {
        const updated = await repository.saveShare(set.id, set.plan, remaining, existing.id);
        setOwnedBySetId(previous => ({ ...previous, [set.id]: updated }));
      }
      return true;
    } catch {
      setShareError('share_error');
      return false;
    } finally {
      setBusy(false);
    }
  }, [busy, ownedBySetId, repository]);

  const stopSharing = useCallback(async (setId: string): Promise<boolean> => {
    if (!repository || busy) return false;
    const existing = ownedBySetId[setId];
    if (!existing) return false;
    setShareError(null);
    setBusy(true);
    try {
      await repository.stopSharing(existing.id);
      setOwnedBySetId(previous => {
        const next = { ...previous };
        delete next[setId];
        return next;
      });
      return true;
    } catch {
      setShareError('share_error');
      return false;
    } finally {
      setBusy(false);
    }
  }, [busy, ownedBySetId, repository]);

  return {
    ownedBySetId,
    sharedWithMe,
    loadingSharedWithMe,
    sharedWithMeError,
    viewing,
    loadingLink,
    linkError,
    busy,
    shareError,
    clearShareError: () => setShareError(null),
    refreshOwned,
    refreshSharedWithMe,
    openShareById,
    viewSharedPlan,
    refreshViewing,
    closeViewing,
    addRecipient,
    removeRecipient,
    stopSharing,
  };
}

export type SharedPlansControls = ReturnType<typeof useSharedPlans>;
