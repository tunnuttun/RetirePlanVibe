import {
  collection, deleteDoc, doc, getDocs, limit, orderBy, query, runTransaction,
  serverTimestamp, startAfter, updateDoc, where,
  type DocumentReference, type DocumentSnapshot, type Firestore, type QueryDocumentSnapshot,
} from 'firebase/firestore/lite';
import type { FinancialPlan } from '../types';
import { planInputs, readPlan } from '../utils/plan';

export type SavedSet = { id: string; revision: number; plan: FinancialPlan };
export type SavedSetCursor = QueryDocumentSnapshot;
const pageSize = 25;

class SavedSetConflict extends Error {
  constructor() {
    super('The saved set has changed or been deleted');
    this.name = 'SavedSetConflict';
  }
}

function decode(snapshot: DocumentSnapshot): SavedSet {
  const data = snapshot.data();
  if (!data || typeof data.name !== 'string' || !data.name.trim() ||
    !Number.isSafeInteger(data.revision) || data.revision < 1 ||
    !data.inputs || typeof data.inputs !== 'object' || Array.isArray(data.inputs)) {
    throw new Error('Invalid saved set');
  }
  return {
    id: snapshot.id,
    revision: data.revision,
    plan: readPlan({ ...data.inputs, planName: data.name }).plan,
  };
}

export function savedSetsFor(db: Firestore, uid: string) {
  const sets = collection(db, 'users', uid, 'savedSets');
  const shares = collection(db, 'sharedPlans');
  const recentlyOpened = orderBy('lastOpenedAt', 'desc');

  async function findOwnedShareRefs(setId: string): Promise<DocumentReference[]> {
    try {
      const results = await getDocs(query(shares, where('ownerUid', '==', uid)));
      return results.docs
        .filter(item => item.data().sourceSetId === setId)
        .map(item => item.ref);
    } catch (error) {
      if ((error as { code?: string }).code === 'permission-denied') return [];
      throw error;
    }
  }

  return {
    newId: () => doc(sets).id,
    async latest() {
      const results = await getDocs(query(sets, recentlyOpened, limit(1)));
      return results.docs[0] ? decode(results.docs[0]) : null;
    },
    async page(cursor?: SavedSetCursor) {
      const constraints = cursor ? [recentlyOpened, startAfter(cursor)] : [recentlyOpened];
      const results = await getDocs(query(sets, ...constraints, limit(pageSize)));
      return {
        items: results.docs.map(decode),
        next: results.size === pageSize ? results.docs[pageSize - 1] : undefined,
      };
    },
    async open(id: string) {
      const reference = doc(sets, id);
      return runTransaction(db, async transaction => {
        const snapshot = await transaction.get(reference);
        if (!snapshot.exists()) throw new SavedSetConflict();
        const saved = decode(snapshot);
        transaction.update(reference, { lastOpenedAt: serverTimestamp() });
        return saved;
      });
    },
    async create(id: string, name: string, plan: FinancialPlan) {
      const reference = doc(sets, id);
      const inputs = planInputs(plan);
      return runTransaction(db, async transaction => {
        const snapshot = await transaction.get(reference);
        if (snapshot.exists()) return decode(snapshot);
        transaction.set(reference, { name, inputs, revision: 1, lastOpenedAt: serverTimestamp() });
        return { id, revision: 1, plan: { ...inputs, planName: name } };
      });
    },
    async save(id: string, baseRevision: number, plan: FinancialPlan) {
      const reference = doc(sets, id);
      const inputs = planInputs(plan);
      const sharedRefs = await findOwnedShareRefs(id);
      return runTransaction(db, async transaction => {
        const snapshot = await transaction.get(reference);
        const sharedSnapshots = await Promise.all(sharedRefs.map(sharedRef => transaction.get(sharedRef)));
        if (!snapshot.exists()) throw new SavedSetConflict();
        const saved = decode(snapshot);
        if (JSON.stringify(planInputs(saved.plan)) === JSON.stringify(inputs)) return saved;
        if (saved.revision !== baseRevision) throw new SavedSetConflict();
        const revision = saved.revision + 1;
        transaction.update(reference, { inputs, revision });
        for (const sharedSnapshot of sharedSnapshots) {
          if (sharedSnapshot.exists() && sharedSnapshot.data().ownerUid === uid) {
            transaction.update(sharedSnapshot.ref, { inputs, updatedAt: serverTimestamp() });
          }
        }
        return { id, revision, plan: { ...inputs, planName: saved.plan.planName } };
      });
    },
    async rename(id: string, name: string) {
      const reference = doc(sets, id);
      const sharedRefs = await findOwnedShareRefs(id);
      if (sharedRefs.length === 0) {
        await updateDoc(reference, { name });
        return;
      }
      const trimmed = name.trim().slice(0, 200);
      await runTransaction(db, async transaction => {
        const snapshot = await transaction.get(reference);
        const sharedSnapshots = await Promise.all(sharedRefs.map(sharedRef => transaction.get(sharedRef)));
        if (!snapshot.exists()) throw new SavedSetConflict();
        transaction.update(reference, { name });
        for (const sharedSnapshot of sharedSnapshots) {
          if (sharedSnapshot.exists() && sharedSnapshot.data().ownerUid === uid) {
            transaction.update(sharedSnapshot.ref, { name: trimmed, updatedAt: serverTimestamp() });
          }
        }
      });
    },
    async delete(id: string) {
      const reference = doc(sets, id);
      const sharedRefs = await findOwnedShareRefs(id);
      if (sharedRefs.length === 0) {
        await deleteDoc(reference);
        return;
      }
      await runTransaction(db, async transaction => {
        const sharedSnapshots = await Promise.all(sharedRefs.map(sharedRef => transaction.get(sharedRef)));
        transaction.delete(reference);
        for (const sharedSnapshot of sharedSnapshots) {
          if (sharedSnapshot.exists() && sharedSnapshot.data().ownerUid === uid) {
            transaction.delete(sharedSnapshot.ref);
          }
        }
      });
    },
  };
}

export type SavedSetsRepository = ReturnType<typeof savedSetsFor>;
