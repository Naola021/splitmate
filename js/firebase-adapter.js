/**
 * SplitMate Firebase Cloud Sync Adapter (Optional Cloud Backend)
 *
 * Activates automatically when `js/firebase-config.js` exists with a real Firebase
 * web config. Uses Firebase Authentication + Cloud Firestore real-time `onSnapshot`
 * listeners for multi-device cloud sync and live notifications.
 *
 * No npm build step required: loads Firebase v10 modular SDK directly from gstatic CDN
 * only when Firebase mode is explicitly configured.
 */

const FIREBASE_SDK_VERSION = '10.14.1';

/**
 * Attempt to load user-provided Firebase config from `js/firebase-config.js`.
 * Returns null if not configured yet (so SplitMate seamlessly uses Live Server Sync).
 */
export async function detectFirebaseConfig() {
  try {
    const res = await fetch('/js/firebase-config.js', { cache: 'no-store' });
    if (!res.ok) return null;
    const mod = await import('/js/firebase-config.js');
    const cfg = mod?.FIREBASE_CONFIG;
    if (!cfg || !cfg.apiKey || !cfg.projectId || cfg.apiKey.startsWith('YOUR_')) {
      return null;
    }
    return cfg;
  } catch {
    return null;
  }
}

/**
 * Dynamically initialize Firebase Auth & Cloud Firestore SDKs.
 */
export async function createFirebaseClient(config) {
  const base = `https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}`;
  const [appMod, authMod, fsMod] = await Promise.all([
    import(`${base}/firebase-app.js`),
    import(`${base}/firebase-auth.js`),
    import(`${base}/firebase-firestore.js`),
  ]);

  const app = appMod.initializeApp(config);
  const auth = authMod.getAuth(app);
  const db = fsMod.getFirestore(app);

  return { app, auth, db, authMod, fsMod, projectId: config.projectId };
}

/**
 * Subscribe to real-time Cloud Firestore collections for an authenticated user:
 *   - users
 *   - groups (filtered to memberIds array-contains uid, or all for admin)
 *   - expenses & repayments subcollections per group
 *   - notifications (filtered to recipientId == uid)
 */
export function subscribeFirestoreRealtime(client, user, callbacks) {
  const { db, fsMod } = client;
  const { collection, query, where, onSnapshot } = fsMod;
  const unsubs = [];

  const usersUnsub = onSnapshot(collection(db, 'users'), (snap) => {
    callbacks.onUsers?.(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
  });
  unsubs.push(usersUnsub);

  const groupsQuery = user.role === 'admin'
    ? collection(db, 'groups')
    : query(collection(db, 'groups'), where('memberIds', 'array-contains', user.uid));

  const subUnsubs = new Map();
  const groupExpensesMap = new Map();
  const groupRepaymentsMap = new Map();

  const emitAllExpenses = () => {
    callbacks.onExpenses?.(Array.from(groupExpensesMap.values()).flat());
  };
  const emitAllRepayments = () => {
    callbacks.onRepayments?.(Array.from(groupRepaymentsMap.values()).flat());
  };

  const groupsUnsub = onSnapshot(groupsQuery, (snap) => {
    const groups = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    callbacks.onGroups?.(groups);

    if (user.role === 'admin') return;

    const activeIds = new Set(groups.map((g) => g.id));
    for (const [gid, cleanup] of subUnsubs.entries()) {
      if (!activeIds.has(gid)) {
        cleanup();
        subUnsubs.delete(gid);
        groupExpensesMap.delete(gid);
        groupRepaymentsMap.delete(gid);
      }
    }
    for (const g of groups) {
      if (subUnsubs.has(g.id)) continue;
      const u1 = onSnapshot(collection(db, 'groups', g.id, 'expenses'), (eSnap) => {
        groupExpensesMap.set(g.id, eSnap.docs.map((d) => ({ id: d.id, groupId: g.id, ...d.data() })));
        emitAllExpenses();
      });
      const u2 = onSnapshot(collection(db, 'groups', g.id, 'repayments'), (rSnap) => {
        groupRepaymentsMap.set(g.id, rSnap.docs.map((d) => ({ id: d.id, groupId: g.id, ...d.data() })));
        emitAllRepayments();
      });
      subUnsubs.set(g.id, () => { u1(); u2(); });
    }
    emitAllExpenses();
    emitAllRepayments();
  });
  unsubs.push(groupsUnsub);

  const notifQuery = query(collection(db, 'notifications'), where('recipientId', '==', user.uid));
  let initialNotifLoaded = false;
  const notifUnsub = onSnapshot(notifQuery, (snap) => {
    const list = snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    callbacks.onNotifications?.(list);

    if (initialNotifLoaded) {
      snap.docChanges().forEach((change) => {
        if (change.type === 'added') {
          callbacks.onLiveNotification?.({ id: change.doc.id, ...change.doc.data() });
        }
      });
    }
    initialNotifLoaded = true;
  });
  unsubs.push(notifUnsub);

  return () => {
    unsubs.forEach((fn) => fn());
    subUnsubs.forEach((fn) => fn());
  };
}
