/**
 * SplitMate Dual-Mode Data Store & Real-Time Sync Repository
 *
 * Modes (auto-selected on startup):
 *   1. 'server-sse' (default when running `npm start`):
 *      Atomic REST mutations (`POST /api/action`) + persistent `.data/splitmate-db.json`
 *      + instant multi-device Server-Sent Events (`GET /api/events`) + live presence!
 *   2. 'firebase' (when `js/firebase-config.js` is present):
 *      Firebase Auth + Cloud Firestore real-time `onSnapshot` listeners.
 *   3. 'local' (fallback if opened offline without a server):
 *      Per-browser `localStorage` persistence.
 *
 * Each browser/device stores its own `currentUserId` session independently so
 * Device A can be signed in as Nahum while Device B is signed in as Sara!
 */

import { AVATAR_PALETTE } from './icons.js';
import {
  calculateEqualShares,
  calculateGroupBalances,
  formatMoney,
  fromSantim,
  toSantim,
  validateCustomShares,
} from './math.js';
import { detectFirebaseConfig } from './firebase-adapter.js';
import { buildSeedState, DEMO_PASSWORD_PLAIN, SCHEMA_VERSION } from './seed.js';

const STORAGE_KEY = 'splitmate_state_v2';
const SESSION_KEY = 'splitmate_session_user_id';
const DESKTOP_NOTIF_KEY = 'splitmate_desktop_notifs';

/** @type {Set<() => void>} */
const listeners = new Set();
/** @type {Set<(notif: any) => void>} */
const liveNotifListeners = new Set();

/** @type {any} */
let state = null;
/** @type {string | null} */
let currentUserId = null;
/** @type {EventSource | null} */
let eventSource = null;

const syncInfo = {
  mode: 'local', // 'server-sse' | 'firebase' | 'local'
  status: 'offline', // 'live' | 'reconnecting' | 'offline'
  connectedDevices: 1,
  revision: 0,
  firebaseProjectId: null,
};

function uid(prefix) {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

export async function hashPassword(plain) {
  const input = `splitmate:${plain}`;
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle) {
    const data = new TextEncoder().encode(input);
    const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `fb-${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0).toString(16).padStart(8, '0')}`;
}

function saveSession() {
  try {
    if (currentUserId) localStorage.setItem(SESSION_KEY, currentUserId);
    else localStorage.removeItem(SESSION_KEY);
  } catch {}
}

function loadSession() {
  try {
    return localStorage.getItem(SESSION_KEY) || null;
  } catch {
    return null;
  }
}

function persistLocal() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {}
}

function emit() {
  persistLocal();
  listeners.forEach((fn) => fn());
}

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function onLiveNotification(listener) {
  liveNotifListeners.add(listener);
  return () => liveNotifListeners.delete(listener);
}

export function getSyncInfo() {
  return { ...syncInfo };
}

export function isDesktopNotifsEnabled() {
  try {
    return localStorage.getItem(DESKTOP_NOTIF_KEY) === 'true' && typeof Notification !== 'undefined' && Notification.permission === 'granted';
  } catch {
    return false;
  }
}

export async function setDesktopNotifsEnabled(enabled) {
  if (!enabled) {
    try { localStorage.setItem(DESKTOP_NOTIF_KEY, 'false'); } catch {}
    return false;
  }
  if (typeof Notification === 'undefined') {
    throw new Error('This browser does not support desktop notifications.');
  }
  const perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
  if (perm !== 'granted') {
    throw new Error('Notification permission was declined in your browser.');
  }
  try { localStorage.setItem(DESKTOP_NOTIF_KEY, 'true'); } catch {}
  return true;
}

function connectServerSSE() {
  if (typeof EventSource === 'undefined') return;
  if (eventSource) {
    eventSource.close();
    eventSource = null;
  }

  const url = `/api/events${currentUserId ? `?userId=${encodeURIComponent(currentUserId)}` : ''}`;
  const es = new EventSource(url);
  eventSource = es;

  es.addEventListener('connected', (ev) => {
    try {
      const data = JSON.parse(ev.data);
      syncInfo.status = 'live';
      syncInfo.connectedDevices = data.connectedDevices || 1;
      syncInfo.revision = data.revision ?? syncInfo.revision;
      emit();
    } catch {}
  });

  es.addEventListener('presence', (ev) => {
    try {
      const data = JSON.parse(ev.data);
      syncInfo.status = 'live';
      syncInfo.connectedDevices = data.connectedDevices || 1;
      emit();
    } catch {}
  });

  es.addEventListener('sync', (ev) => {
    try {
      const data = JSON.parse(ev.data);
      if (data.state && typeof data.revision === 'number' && data.revision >= (state?.revision || 0)) {
        state = {
          ...data.state,
          notifications: Array.isArray(data.state.notifications) ? data.state.notifications : [],
        };
        syncInfo.revision = data.revision;
      }
      if (typeof data.connectedDevices === 'number') {
        syncInfo.connectedDevices = data.connectedDevices;
      }
      syncInfo.status = 'live';
      emit();

      // Surface live notifications intended for THIS user when triggered by another user/device
      if (currentUserId && data.actorId !== currentUserId && Array.isArray(data.notifications)) {
        for (const notif of data.notifications) {
          if (notif.recipientId === currentUserId) {
            liveNotifListeners.forEach((fn) => fn(notif));
          }
        }
      }
    } catch {}
  });

  es.onerror = () => {
    syncInfo.status = 'reconnecting';
    emit();
  };
}

export async function initStore() {
  currentUserId = loadSession();

  // 1. Check optional Firebase cloud config
  const fbCfg = await detectFirebaseConfig();
  if (fbCfg) {
    syncInfo.firebaseProjectId = fbCfg.projectId;
  }

  // 2. Try built-in Live Sync Server API first
  try {
    const res = await fetch('/api/state', { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      if (data?.ok && data.state) {
        state = {
          ...data.state,
          notifications: Array.isArray(data.state.notifications) ? data.state.notifications : [],
        };
        syncInfo.mode = data.mode === 'vercel-supabase'
          ? 'vercel-supabase'
          : (fbCfg ? 'firebase' : 'server-sse');
        syncInfo.status = 'live';
        syncInfo.connectedDevices = data.connectedDevices || 1;
        syncInfo.revision = data.state.revision || 1;
        // Validate session user still exists
        if (currentUserId && !state.users.some((u) => u.id === currentUserId)) {
          currentUserId = null;
          saveSession();
        }
        persistLocal();
        if (syncInfo.mode === 'vercel-supabase') {
          startVercelSupabasePolling();
        } else {
          connectServerSSE();
        }
        return state;
      }
    }
  } catch {
    // Fall back to local offline storage
  }

  // 3. Offline / static local fallback
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.version === SCHEMA_VERSION && Array.isArray(parsed.users) && Array.isArray(parsed.groups)) {
        if (!Array.isArray(parsed.notifications)) parsed.notifications = [];
        state = parsed;
        syncInfo.mode = 'local';
        syncInfo.status = 'offline';
        return state;
      }
    }
  } catch {}

  const demoHash = await hashPassword(DEMO_PASSWORD_PLAIN);
  state = buildSeedState(demoHash);
  syncInfo.mode = 'local';
  syncInfo.status = 'offline';
  persistLocal();
  return state;
}

async function serverAction(action, payload = {}) {
  const res = await fetch('/api/action', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, payload, actorId: currentUserId }),
  });
  const data = await res.json();
  if (!res.ok || !data.ok) {
    throw new Error(data?.error || 'Request failed.');
  }
  if (data.state) {
    state = {
      ...data.state,
      notifications: Array.isArray(data.state.notifications) ? data.state.notifications : [],
    };
    syncInfo.revision = state.revision || syncInfo.revision;
  }
  if (typeof data.connectedDevices === 'number') {
    syncInfo.connectedDevices = data.connectedDevices;
  }
  emit();
  return data.result;
}

function isServerMode() {
  return syncInfo.mode === 'server-sse' || syncInfo.mode === 'vercel-supabase' || (syncInfo.mode === 'firebase' && syncInfo.status === 'live');
}

let pollTimer = null;

function startVercelSupabasePolling() {
  if (pollTimer) clearInterval(pollTimer);
  const poll = async () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    try {
      const rev = state?.revision || 0;
      const res = await fetch(`/api/state?since=${rev}`, { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      if (!data?.ok || data.unchanged || !data.state) return;

      const prevNotifIds = new Set((state?.notifications || []).map((n) => n.id));
      state = {
        ...data.state,
        notifications: Array.isArray(data.state.notifications) ? data.state.notifications : [],
      };
      syncInfo.revision = state.revision || syncInfo.revision;
      syncInfo.status = 'live';
      emit();

      if (currentUserId) {
        for (const n of state.notifications) {
          if (n.recipientId === currentUserId && !n.read && !prevNotifIds.has(n.id)) {
            liveNotifListeners.forEach((fn) => fn(n));
          }
        }
      }
    } catch {
      syncInfo.status = 'reconnecting';
      emit();
    }
  };

  pollTimer = setInterval(poll, 4500);
  if (typeof window !== 'undefined') {
    window.addEventListener('focus', poll);
  }
}

function addLocalNotifications({ groupId, recipientIds, actorId, type, title, message }) {
  if (!Array.isArray(state.notifications)) state.notifications = [];
  const ts = new Date().toISOString();
  [...new Set(recipientIds)].filter((id) => id && id !== actorId).forEach((recipientId) => {
    state.notifications.unshift({
      id: uid('n'),
      recipientId,
      actorId,
      groupId,
      type,
      title,
      message,
      read: false,
      createdAt: ts,
    });
  });
}

// ============================================================================
// Selectors
// ============================================================================

export function getState() { return state; }

export function getCurrentUser() {
  if (!state || !currentUserId) return null;
  return state.users.find((u) => u.id === currentUserId) || null;
}

export function getUserById(userId) {
  return state?.users.find((u) => u.id === userId) || null;
}

export function getUserDisplayName(userId) {
  const u = getUserById(userId);
  return u ? (u.shortName || u.name.split(' ')[0]) : 'Unknown';
}

export function getGroupById(groupId) {
  return state?.groups.find((g) => g.id === groupId) || null;
}

export function getUserGroups(userId) {
  if (!state || !userId) return [];
  return state.groups.filter((g) => g.memberIds.includes(userId));
}

export function getGroupExpenses(groupId) {
  return (state?.expenses || [])
    .filter((e) => e.groupId === groupId)
    .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || '').localeCompare(a.createdAt || ''));
}

export function getGroupRepayments(groupId) {
  return (state?.repayments || [])
    .filter((r) => r.groupId === groupId)
    .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || '').localeCompare(a.createdAt || ''));
}

export function getGroupHistory(groupId) {
  const exps = getGroupExpenses(groupId).map((e) => ({ kind: 'expense', ...e }));
  const reps = getGroupRepayments(groupId).map((r) => ({ kind: 'repayment', ...r }));
  return [...exps, ...reps].sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || '').localeCompare(a.createdAt || ''));
}

export function getAllUserHistory(userId) {
  const gIds = new Set(getUserGroups(userId).map((g) => g.id));
  const exps = (state?.expenses || []).filter((e) => gIds.has(e.groupId)).map((e) => ({ kind: 'expense', ...e }));
  const reps = (state?.repayments || []).filter((r) => gIds.has(r.groupId)).map((r) => ({ kind: 'repayment', ...r }));
  return [...exps, ...reps].sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || '').localeCompare(a.createdAt || ''));
}

export function getUserNotifications(userId) {
  if (!state || !userId) return [];
  return (state.notifications || [])
    .filter((n) => n.recipientId === userId)
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
}

export function getUnreadNotificationCount(userId) {
  return getUserNotifications(userId).filter((n) => !n.read).length;
}

// ============================================================================
// Authentication & Profile Actions
// ============================================================================

export async function login(email, password) {
  if (isServerMode()) {
    const out = await serverAction('login', { email, password });
    currentUserId = out.user.id;
    saveSession();
    connectServerSSE();
    emit();
    return out.user;
  }
  const normalized = String(email || '').trim().toLowerCase();
  const user = state.users.find((u) => u.email.toLowerCase() === normalized);
  if (!user) throw new Error('No account found with that email address.');
  if (user.status === 'suspended') throw new Error('This account has been suspended by a system administrator.');
  const hashed = await hashPassword(password);
  if (user.passwordHash !== hashed) throw new Error('Incorrect password. Please try again.');
  currentUserId = user.id;
  saveSession();
  emit();
  return user;
}

export async function quickDemoLogin(userId) {
  if (isServerMode()) {
    const out = await serverAction('quickDemoLogin', { userId });
    currentUserId = out.user.id;
    saveSession();
    connectServerSSE();
    emit();
    return out.user;
  }
  const user = state.users.find((u) => u.id === userId);
  if (!user) throw new Error('Demo account not found.');
  if (user.status === 'suspended') throw new Error('This demo account is currently suspended.');
  currentUserId = user.id;
  saveSession();
  emit();
  return user;
}

export async function register(payload) {
  if (isServerMode()) {
    const out = await serverAction('register', payload);
    currentUserId = out.user.id;
    saveSession();
    connectServerSSE();
    emit();
    return out.user;
  }
  const cleanName = String(payload.nickname ?? payload.name ?? '').trim();
  const cleanEmail = String(payload.email || '').trim().toLowerCase();
  if (cleanName.length < 2) throw new Error('Please enter a nickname (at least 2 characters).');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) throw new Error('Please enter a valid email address.');
  if (String(payload.password || '').length < 6) throw new Error('Password must be at least 6 characters.');
  if (state.users.some((u) => u.email.toLowerCase() === cleanEmail)) throw new Error('An account with that email already exists.');
  const user = {
    id: uid('u'),
    name: cleanName,
    shortName: cleanName,
    email: cleanEmail,
    phone: String(payload.phone || '').trim(),
    cbeAccount: String(payload.cbeAccount || '').trim(),
    telebirrAccount: String(payload.telebirrAccount || '').trim(),
    passwordHash: await hashPassword(payload.password),
    role: 'user',
    status: 'active',
    avatarColor: AVATAR_PALETTE[state.users.length % AVATAR_PALETTE.length],
    createdAt: new Date().toISOString(),
  };
  state.users.push(user);
  currentUserId = user.id;
  saveSession();
  emit();
  return user;
}

export function logout() {
  currentUserId = null;
  saveSession();
  if (isServerMode()) connectServerSSE();
  emit();
}

export async function updateProfile(payload) {
  if (isServerMode()) return (await serverAction('updateProfile', payload)).user;
  const user = getCurrentUser();
  if (!user) throw new Error('You must be signed in.');
  const cleanName = String(payload.nickname ?? payload.name ?? '').trim();
  if (cleanName.length < 2) throw new Error('Nickname must be at least 2 characters.');
  user.name = cleanName;
  user.shortName = cleanName;
  user.phone = String(payload.phone || '').trim();
  if (payload.cbeAccount !== undefined) user.cbeAccount = String(payload.cbeAccount || '').trim();
  if (payload.telebirrAccount !== undefined) user.telebirrAccount = String(payload.telebirrAccount || '').trim();
  if (payload.avatarColor) user.avatarColor = payload.avatarColor;
  emit();
  return user;
}

export async function changePassword(currentPassword, newPassword) {
  if (isServerMode()) return serverAction('changePassword', { currentPassword, newPassword });
  const user = getCurrentUser();
  if (!user) throw new Error('You must be signed in.');
  if (user.passwordHash !== await hashPassword(currentPassword)) throw new Error('Current password is incorrect.');
  if (String(newPassword || '').length < 6) throw new Error('New password must be at least 6 characters.');
  user.passwordHash = await hashPassword(newPassword);
  emit();
}

export async function toggleUserStatus(targetUserId) {
  if (isServerMode()) return (await serverAction('toggleUserStatus', { targetUserId })).user;
  const current = getCurrentUser();
  if (!current || current.role !== 'admin') throw new Error('Only system administrators can manage account status.');
  const target = getUserById(targetUserId);
  if (!target) throw new Error('User not found.');
  if (target.id === current.id) throw new Error('You cannot suspend your own administrator account.');
  target.status = target.status === 'active' ? 'suspended' : 'active';
  emit();
  return target;
}

// ============================================================================
// Group Actions
// ============================================================================

export async function createGroup(payload) {
  if (isServerMode()) return (await serverAction('createGroup', payload)).group;
  const user = getCurrentUser();
  if (!user) throw new Error('Sign in to create a group.');
  if (user.role === 'admin') throw new Error('System administrators do not create or modify expense groups.');
  const cleanName = String(payload.name || '').trim();
  if (cleanName.length < 2) throw new Error('Group name must be at least 2 characters.');
  const uniqueMembers = [...new Set([user.id, ...(payload.memberIds || []).filter((id) => state.users.some((u) => u.id === id))])];
  const group = {
    id: uid('g'),
    name: cleanName,
    description: String(payload.description || '').trim(),
    category: payload.category || 'general',
    inviteCode: `SM-${Math.floor(100 + Math.random() * 899)}`,
    creatorId: user.id,
    memberIds: uniqueMembers,
    createdAt: new Date().toISOString(),
  };
  state.groups.unshift(group);
  addLocalNotifications({
    groupId: group.id,
    recipientIds: group.memberIds,
    actorId: user.id,
    type: 'group',
    title: 'Added to new group',
    message: `${user.shortName} created "${group.name}".`,
  });
  emit();
  return group;
}

export async function updateGroup(groupId, payload) {
  if (isServerMode()) return (await serverAction('updateGroup', { groupId, ...payload })).group;
  const user = getCurrentUser();
  const group = getGroupById(groupId);
  if (!user || !group) throw new Error('Group not found.');
  if (group.creatorId !== user.id) throw new Error('Only the group creator can edit group details.');
  group.name = String(payload.name || '').trim();
  group.description = String(payload.description || '').trim();
  if (payload.category) group.category = payload.category;
  emit();
  return group;
}

export async function joinGroupByCode(code) {
  if (isServerMode()) return (await serverAction('joinGroupByCode', { code })).group;
  const user = getCurrentUser();
  const normalized = String(code || '').trim().toUpperCase();
  const group = state.groups.find((g) => g.inviteCode.toUpperCase() === normalized);
  if (!group) throw new Error(`No group found with invite code "${normalized}".`);
  if (group.memberIds.includes(user.id)) throw new Error(`You are already a member of "${group.name}".`);
  group.memberIds.push(user.id);
  emit();
  return group;
}

export async function addMemberToGroup(groupId, payload) {
  if (isServerMode()) return (await serverAction('addMemberToGroup', { groupId, ...payload })).user;
  const user = getCurrentUser();
  const group = getGroupById(groupId);
  if (!user || !group || group.creatorId !== user.id) throw new Error('Only the group creator can add members.');
  let target = payload.existingUserId ? getUserById(payload.existingUserId) : null;
  if (!target) {
    const cleanName = String(payload.name || '').trim();
    if (cleanName.length < 2) throw new Error('Enter the member name.');
    target = {
      id: uid('u'),
      name: cleanName,
      shortName: cleanName.split(/\s+/)[0],
      email: String(payload.email || '').trim().toLowerCase() || `${cleanName.toLowerCase().replace(/[^a-z0-9]/g, '')}@invited.splitmate.et`,
      phone: '',
      passwordHash: await hashPassword(DEMO_PASSWORD_PLAIN),
      role: 'user',
      status: 'active',
      avatarColor: AVATAR_PALETTE[state.users.length % AVATAR_PALETTE.length],
      createdAt: new Date().toISOString(),
    };
    state.users.push(target);
  }
  if (!group.memberIds.includes(target.id)) group.memberIds.push(target.id);
  emit();
  return target;
}

export async function removeMemberFromGroup(groupId, targetUserId) {
  if (isServerMode()) return serverAction('removeMemberFromGroup', { groupId, targetUserId });
  const group = getGroupById(groupId);
  if (!group) throw new Error('Group not found.');
  const calc = calculateGroupBalances(group.memberIds, getGroupExpenses(groupId), getGroupRepayments(groupId));
  if (calc.members[targetUserId]?.balanceSantim !== 0) {
    throw new Error('Cannot remove a member with an unsettled balance.');
  }
  group.memberIds = group.memberIds.filter((id) => id !== targetUserId);
  emit();
}

// ============================================================================
// Expense & Repayment Actions
// ============================================================================

export async function addExpense(payload) {
  if (isServerMode()) return (await serverAction('addExpense', payload)).expense;
  const user = getCurrentUser();
  const group = getGroupById(payload.groupId);
  const amount = fromSantim(toSantim(payload.amount));
  const shares = payload.splitType === 'custom'
    ? (() => { const c = validateCustomShares(amount, payload.customShares); if (!c.valid) throw new Error(c.error); return c.shares; })()
    : calculateEqualShares(amount, payload.participants);
  const expense = {
    id: uid('e'),
    groupId: group.id,
    description: String(payload.description).trim(),
    amount,
    category: payload.category || 'other',
    payerId: payload.payerId,
    createdBy: user.id,
    date: payload.date,
    splitType: payload.splitType,
    participants: Object.keys(shares),
    shares,
    notes: String(payload.notes || '').trim(),
    createdAt: new Date().toISOString(),
  };
  state.expenses.unshift(expense);
  addLocalNotifications({
    groupId: group.id,
    recipientIds: group.memberIds,
    actorId: user.id,
    type: 'expense',
    title: 'New shared expense',
    message: `${user.shortName} added "${expense.description}" (${formatMoney(expense.amount, { unit: 'ETB' })}) in ${group.name}.`,
  });
  emit();
  return expense;
}

export async function updateExpense(expenseId, payload) {
  if (isServerMode()) return (await serverAction('updateExpense', { expenseId, ...payload })).expense;
  const expense = state.expenses.find((e) => e.id === expenseId);
  if (!expense) throw new Error('Expense not found.');
  const amount = fromSantim(toSantim(payload.amount));
  const shares = payload.splitType === 'custom'
    ? (() => { const c = validateCustomShares(amount, payload.customShares); if (!c.valid) throw new Error(c.error); return c.shares; })()
    : calculateEqualShares(amount, payload.participants);
  Object.assign(expense, {
    description: String(payload.description).trim(),
    amount,
    category: payload.category,
    payerId: payload.payerId,
    date: payload.date,
    splitType: payload.splitType,
    participants: Object.keys(shares),
    shares,
    notes: String(payload.notes || '').trim(),
  });
  emit();
  return expense;
}

export async function deleteExpense(expenseId) {
  if (isServerMode()) return serverAction('deleteExpense', { expenseId });
  state.expenses = state.expenses.filter((e) => e.id !== expenseId);
  emit();
}

export async function addRepayment(payload) {
  if (isServerMode()) return (await serverAction('addRepayment', payload)).repayment;
  const user = getCurrentUser();
  const group = getGroupById(payload.groupId);
  if (payload.fromUserId === payload.toUserId) throw new Error('Payer and receiver must be different members.');
  const amount = fromSantim(toSantim(payload.amount));
  if (!amount || amount <= 0) throw new Error('Amount must be greater than zero.');
  const rep = {
    id: uid('r'),
    groupId: group.id,
    fromUserId: payload.fromUserId,
    toUserId: payload.toUserId,
    amount,
    date: payload.date,
    note: String(payload.note || '').trim(),
    recordedBy: user.id,
    createdAt: new Date().toISOString(),
  };
  state.repayments.unshift(rep);
  emit();
  return rep;
}

export async function deleteRepayment(repaymentId) {
  if (isServerMode()) return serverAction('deleteRepayment', { repaymentId });
  state.repayments = state.repayments.filter((r) => r.id !== repaymentId);
  emit();
}

// ============================================================================
// Notification Actions
// ============================================================================

export async function markNotificationRead(notificationId) {
  if (isServerMode()) return serverAction('markNotificationRead', { notificationId });
  const n = (state.notifications || []).find((x) => x.id === notificationId && x.recipientId === currentUserId);
  if (n) n.read = true;
  emit();
}

export async function markAllNotificationsRead() {
  if (isServerMode()) return serverAction('markAllNotificationsRead');
  (state.notifications || []).forEach((n) => {
    if (n.recipientId === currentUserId) n.read = true;
  });
  emit();
}

export async function clearNotifications() {
  if (isServerMode()) return serverAction('clearNotifications');
  state.notifications = (state.notifications || []).filter((n) => n.recipientId !== currentUserId);
  emit();
}

export async function resetDemoData(keepSignedInAs = null) {
  if (isServerMode()) {
    await serverAction('resetDemoData');
    if (keepSignedInAs && !state.users.some((u) => u.id === keepSignedInAs)) {
      currentUserId = null;
      saveSession();
    }
    emit();
    return;
  }
  const demoHash = await hashPassword(DEMO_PASSWORD_PLAIN);
  state = buildSeedState(demoHash);
  if (keepSignedInAs && state.users.some((u) => u.id === keepSignedInAs)) {
    currentUserId = keepSignedInAs;
    saveSession();
  }
  emit();
}

// ============================================================================
// CSV Export
// ============================================================================

export function exportUserTransactionsCSV(userId) {
  const rows = getAllUserHistory(userId);
  const escapeCsv = (val) => `"${String(val ?? '').replaceAll('"', '""')}"`;
  const header = ['Date', 'Type', 'Group', 'Description', 'Category', 'Paid By', 'Paid To / Split', 'Amount (ETB)', 'Notes'];
  const lines = [header.map(escapeCsv).join(',')];

  for (const item of rows) {
    const groupName = getGroupById(item.groupId)?.name || 'Group';
    if (item.kind === 'expense') {
      lines.push([
        item.date, 'Expense', groupName, item.description, item.category,
        getUserDisplayName(item.payerId),
        `${item.splitType === 'custom' ? 'Custom' : 'Equal'} (${Object.keys(item.shares || {}).length} members)`,
        item.amount.toFixed(2), item.notes || '',
      ].map(escapeCsv).join(','));
    } else {
      lines.push([
        item.date, 'Repayment', groupName, 'Repayment Recorded', 'repayment',
        getUserDisplayName(item.fromUserId), getUserDisplayName(item.toUserId),
        item.amount.toFixed(2), item.note || '',
      ].map(escapeCsv).join(','));
    }
  }
  return lines.join('\r\n');
}
