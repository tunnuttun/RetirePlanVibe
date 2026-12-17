import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, beforeEach, test } from 'node:test';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import {
  collection, deleteDoc, doc, getDoc, getDocs, limit, orderBy, query, setDoc,
  serverTimestamp, Timestamp, updateDoc, where,
} from 'firebase/firestore';

const projectId = 'demo-retireplan-vibe';
let environment;
const inputs = {
  currentAge: 30, retirementAge: 60, maxAge: 90, currency: 'THB',
  inflation: [], assets: [], debts: [], incomes: [], expenses: [], debtPayments: [],
};
const setData = () => ({ name: 'Retirement', inputs, revision: 1, lastOpenedAt: serverTimestamp() });
const setRef = (db, owner = 'owner', id = 'retirement') => doc(db, 'users', owner, 'savedSets', id);
const shareData = (overrides = {}) => ({
  ownerUid: 'owner',
  ownerEmail: 'owner@example.com',
  ownerName: 'Owner',
  sourceSetId: 'retirement',
  name: 'Family Plan',
  inputs,
  sharedWith: ['wife@example.com'],
  updatedAt: serverTimestamp(),
  ...overrides,
});
const shareRef = (db, id = 'share-1') => doc(db, 'sharedPlans', id);

before(async () => {
  environment = await initializeTestEnvironment({
    projectId,
    firestore: { rules: await readFile(new URL('../firestore.rules', import.meta.url), 'utf8') },
  });
});
beforeEach(async () => environment.clearFirestore());
after(async () => environment?.cleanup());

test('owner can create, list, open, rename, save, and delete a set', async () => {
  const db = environment.authenticatedContext('owner').firestore();
  const reference = setRef(db);
  await assertSucceeds(setDoc(reference, setData()));
  const savedSets = await assertSucceeds(getDocs(query(collection(db, 'users', 'owner', 'savedSets'),
    orderBy('lastOpenedAt', 'desc'), limit(25))));
  assert.equal(savedSets.size, 1);
  await assertSucceeds(updateDoc(reference, { lastOpenedAt: serverTimestamp() }));
  await assertSucceeds(updateDoc(reference, { name: 'แผนเกษียณ' }));
  await assertSucceeds(updateDoc(reference, { inputs: { ...inputs, retirementAge: 62 }, revision: 2 }));
  const saved = await assertSucceeds(getDoc(reference));
  assert.equal(saved.data().name, 'แผนเกษียณ');
  assert.equal(saved.data().revision, 2);
  await assertSucceeds(deleteDoc(reference));
});

test('guest and another account cannot read, list, create, modify, or delete the owner’s sets', async () => {
  const owner = environment.authenticatedContext('owner').firestore();
  await assertSucceeds(setDoc(setRef(owner), setData()));
  for (const context of [environment.unauthenticatedContext(), environment.authenticatedContext('other')]) {
    const db = context.firestore();
    await assertFails(getDoc(setRef(db)));
    await assertFails(getDocs(collection(db, 'users', 'owner', 'savedSets')));
    await assertFails(setDoc(setRef(db, 'owner', 'new'), setData()));
    await assertFails(updateDoc(setRef(db), { name: 'Other account' }));
    await assertFails(deleteDoc(setRef(db)));
  }
  await assertFails(setDoc(doc(owner, 'users', 'owner'), { private: 'data' }));
});

test('rejects invalid fields, client-selected recency, and incorrect revisions', async () => {
  const db = environment.authenticatedContext('owner').firestore();
  const reference = setRef(db);
  await assertFails(setDoc(reference, { ...setData(), extra: true }));
  await assertFails(setDoc(reference, { ...setData(), revision: 2 }));
  await assertFails(setDoc(reference, { ...setData(), name: '   ' }));
  await assertFails(setDoc(reference, { ...setData(), lastOpenedAt: Timestamp.fromMillis(0) }));
  await assertFails(setDoc(reference, { ...setData(), inputs: { ...inputs, maxAge: 20 } }));
  await assertFails(setDoc(reference, { ...setData(), inputs: { ...inputs, assets: {} } }));
  await assertSucceeds(setDoc(reference, setData()));
  await assertFails(updateDoc(reference, { name: '' }));
  await assertFails(updateDoc(reference, { 'inputs.retirementAge': 65 }));
  await assertFails(updateDoc(reference, { 'inputs.retirementAge': 65, revision: 4 }));
  await assertFails(updateDoc(reference, { lastOpenedAt: Timestamp.fromMillis(0) }));
});

test('owner can create, list, update, and delete a shared plan and invited verified users can read it', async () => {
  const owner = environment.authenticatedContext('owner', {
    email: 'Owner@Example.com',
    email_verified: true,
  }).firestore();
  const wife = environment.authenticatedContext('wife', {
    email: 'Wife@Example.com',
    email_verified: true,
  }).firestore();

  const ref = shareRef(owner);
  await assertSucceeds(setDoc(ref, shareData()));

  const owned = await assertSucceeds(getDocs(query(collection(owner, 'sharedPlans'), where('ownerUid', '==', 'owner'))));
  assert.equal(owned.size, 1);

  const sharedWithWife = await assertSucceeds(getDocs(query(
    collection(wife, 'sharedPlans'),
    where('sharedWith', 'array-contains', 'wife@example.com'),
  )));
  assert.equal(sharedWithWife.size, 1);
  const direct = await assertSucceeds(getDoc(shareRef(wife)));
  assert.equal(direct.data().name, 'Family Plan');

  await assertSucceeds(updateDoc(ref, {
    inputs: { ...inputs, retirementAge: 62 },
    sharedWith: ['wife@example.com', 'friend@example.com'],
    updatedAt: serverTimestamp(),
  }));
  await assertSucceeds(updateDoc(ref, { name: 'Updated Family Plan', updatedAt: serverTimestamp() }));
  const refreshed = await assertSucceeds(getDoc(shareRef(wife)));
  assert.equal(refreshed.data().name, 'Updated Family Plan');
  assert.equal(refreshed.data().inputs.retirementAge, 62);

  await assertFails(updateDoc(shareRef(wife), { name: 'Hijacked', updatedAt: serverTimestamp() }));
  await assertFails(deleteDoc(shareRef(wife)));

  await assertSucceeds(deleteDoc(ref));
});

test('unauthorized, unverified, and unauthenticated users cannot read or write shared plans', async () => {
  const owner = environment.authenticatedContext('owner', {
    email: 'owner@example.com',
    email_verified: true,
  }).firestore();
  await assertSucceeds(setDoc(shareRef(owner), shareData()));

  const contexts = [
    environment.unauthenticatedContext(),
    environment.authenticatedContext('stranger', { email: 'stranger@example.com', email_verified: true }),
    environment.authenticatedContext('unverified-wife', { email: 'wife@example.com', email_verified: false }),
  ];

  for (const context of contexts) {
    const db = context.firestore();
    await assertFails(getDoc(shareRef(db)));
    await assertFails(getDocs(query(collection(db, 'sharedPlans'), where('sharedWith', 'array-contains', 'wife@example.com'))));
    await assertFails(updateDoc(shareRef(db), { name: 'Tampered', updatedAt: serverTimestamp() }));
    await assertFails(deleteDoc(shareRef(db)));
  }
});

test('rejects invalid shared plan payloads and immutable field changes', async () => {
  const owner = environment.authenticatedContext('owner', {
    email: 'owner@example.com',
    email_verified: true,
  }).firestore();

  await assertFails(setDoc(shareRef(owner, 'extra'), shareData({ extra: true })));
  await assertFails(setDoc(shareRef(owner, 'empty-list'), shareData({ sharedWith: [] })));
  await assertFails(setDoc(shareRef(owner, 'self-share'), shareData({ sharedWith: ['owner@example.com'] })));
  await assertFails(setDoc(shareRef(owner, 'uppercase-recipient'), shareData({ sharedWith: ['Wife@example.com'] })));
  await assertFails(setDoc(shareRef(owner, 'bad-email'), shareData({ sharedWith: ['not-an-email'] })));
  await assertFails(setDoc(shareRef(owner, 'too-many'), shareData({
    sharedWith: Array.from({ length: 21 }, (_, i) => `user${i}@example.com`),
  })));
  await assertFails(setDoc(shareRef(owner, 'client-time'), shareData({ updatedAt: Timestamp.fromMillis(0) })));
  await assertFails(setDoc(shareRef(owner, 'wrong-owner'), shareData({ ownerUid: 'someone-else' })));
  await assertFails(setDoc(shareRef(owner, 'wrong-email'), shareData({ ownerEmail: 'fake@example.com' })));

  const valid = shareRef(owner, 'valid');
  await assertSucceeds(setDoc(valid, shareData()));
  await assertFails(updateDoc(valid, { ownerUid: 'other', updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(valid, { sourceSetId: 'other-set', updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(valid, { name: '   ', updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(valid, { updatedAt: Timestamp.fromMillis(0) }));
});
