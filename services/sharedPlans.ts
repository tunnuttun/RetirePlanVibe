import {
  collection, deleteDoc, doc, getDoc, getDocs, query, serverTimestamp, setDoc, updateDoc, where,
  type DocumentSnapshot, type Firestore, type Timestamp,
} from 'firebase/firestore/lite';
import type { FinancialPlan } from '../types';
import { planInputs, readPlan } from '../utils/plan';
import { normalizeEmail, normalizeRecipients } from '../utils/shareLink';

export type SharedPlan = {
  id: string;
  ownerUid: string;
  ownerEmail: string;
  ownerName: string;
  sourceSetId: string;
  sharedWith: string[];
  updatedAtMs: number;
  plan: FinancialPlan;
};

export type ShareOwner = {
  uid: string;
  email: string;
  displayName?: string | null;
};

function updatedAtMillis(value: unknown): number {
  if (value && typeof value === 'object' && 'toMillis' in value && typeof (value as Timestamp).toMillis === 'function') {
    return (value as Timestamp).toMillis();
  }
  return 0;
}

function decodeSharedPlan(snapshot: DocumentSnapshot): SharedPlan {
  const data = snapshot.data();
  if (
    !data ||
    typeof data.ownerUid !== 'string' || !data.ownerUid ||
    typeof data.ownerEmail !== 'string' || !data.ownerEmail ||
    typeof data.ownerName !== 'string' ||
    typeof data.sourceSetId !== 'string' || !data.sourceSetId ||
    typeof data.name !== 'string' || !data.name.trim() ||
    !Array.isArray(data.sharedWith) ||
    !data.inputs || typeof data.inputs !== 'object' || Array.isArray(data.inputs)
  ) {
    throw new Error('Invalid shared plan');
  }

  return {
    id: snapshot.id,
    ownerUid: data.ownerUid,
    ownerEmail: data.ownerEmail,
    ownerName: data.ownerName,
    sourceSetId: data.sourceSetId,
    sharedWith: data.sharedWith.filter((item): item is string => typeof item === 'string'),
    updatedAtMs: updatedAtMillis(data.updatedAt),
    plan: readPlan({ ...data.inputs, planName: data.name }).plan,
  };
}

function sortRecent(plans: SharedPlan[]): SharedPlan[] {
  return [...plans].sort((left, right) => right.updatedAtMs - left.updatedAtMs);
}

export function sharedPlansFor(db: Firestore, owner: ShareOwner) {
  const shares = collection(db, 'sharedPlans');
  const ownerEmail = normalizeEmail(owner.email);
  const ownerName = (owner.displayName ?? '').trim().slice(0, 120);

  async function listOwned(): Promise<SharedPlan[]> {
    const results = await getDocs(query(shares, where('ownerUid', '==', owner.uid)));
    return sortRecent(results.docs.map(decodeSharedPlan));
  }

  async function listSharedWithMe(): Promise<SharedPlan[]> {
    if (!ownerEmail) return [];
    const results = await getDocs(query(shares, where('sharedWith', 'array-contains', ownerEmail)));
    return sortRecent(results.docs.map(decodeSharedPlan));
  }

  async function getById(shareId: string): Promise<SharedPlan | null> {
    const snapshot = await getDoc(doc(shares, shareId));
    return snapshot.exists() ? decodeSharedPlan(snapshot) : null;
  }

  async function saveShare(setId: string, plan: FinancialPlan, recipients: string[], existingShareId?: string): Promise<SharedPlan> {
    if (!ownerEmail) throw new Error('Account email is required to share a plan');
    const sharedWith = normalizeRecipients(recipients, ownerEmail);
    if (sharedWith.length === 0) throw new Error('At least one recipient email is required');

    const name = plan.planName.trim().slice(0, 200);
    if (!name) throw new Error('Plan name is required');
    const inputs = planInputs(plan);

    let shareId = existingShareId;
    if (!shareId) {
      const owned = await listOwned();
      shareId = owned.find(item => item.sourceSetId === setId)?.id;
    }

    if (shareId) {
      const reference = doc(shares, shareId);
      await updateDoc(reference, {
        ownerEmail,
        ownerName,
        name,
        inputs,
        sharedWith,
        updatedAt: serverTimestamp(),
      });
      return {
        id: shareId,
        ownerUid: owner.uid,
        ownerEmail,
        ownerName,
        sourceSetId: setId,
        sharedWith,
        updatedAtMs: Date.now(),
        plan: { ...inputs, planName: name },
      };
    }

    const reference = doc(shares);
    await setDoc(reference, {
      ownerUid: owner.uid,
      ownerEmail,
      ownerName,
      sourceSetId: setId,
      name,
      inputs,
      sharedWith,
      updatedAt: serverTimestamp(),
    });

    return {
      id: reference.id,
      ownerUid: owner.uid,
      ownerEmail,
      ownerName,
      sourceSetId: setId,
      sharedWith,
      updatedAtMs: Date.now(),
      plan: { ...inputs, planName: name },
    };
  }

  async function stopSharing(shareId: string): Promise<void> {
    await deleteDoc(doc(shares, shareId));
  }

  return {
    listOwned,
    listSharedWithMe,
    getById,
    saveShare,
    stopSharing,
  };
}

export type SharedPlansRepository = ReturnType<typeof sharedPlansFor>;
