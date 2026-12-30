/**
 * SplitMate Shared Backend Action Engine
 *
 * Used identically by:
 *   - `server.js` (Local Live Sync Server + SSE)
 *   - `api/*.js` (Vercel Serverless Functions + Supabase Postgres)
 */

import crypto from 'node:crypto';
import {
  calculateEqualShares,
  calculateGroupBalances,
  formatMoney,
  fromSantim,
  toSantim,
  validateCustomShares,
} from '../js/math.js';
import { DEMO_PASSWORD_PLAIN } from '../js/seed.js';

const AVATAR_PALETTE = [
  '#0F766E', '#2563EB', '#7C3AED', '#DB2777',
  '#D97706', '#059669', '#DC2626', '#0891B2',
];

export function hashPasswordServer(plain) {
  return crypto.createHash('sha256').update(`splitmate:${plain}`).digest('hex');
}

export function uid(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
}

export function sanitizeUser(user) {
  if (!user) return null;
  const { passwordHash, ...safe } = user;
  return safe;
}

export function sanitizeState(s) {
  return {
    version: s.version,
    revision: s.revision,
    users: s.users.map(sanitizeUser),
    groups: s.groups,
    expenses: s.expenses,
    repayments: s.repayments,
    notifications: s.notifications || [],
  };
}

function generateInviteCode(name, groups) {
  const alpha = String(name || 'GRP').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4) || 'MATE';
  const existing = new Set(groups.map((g) => g.inviteCode));
  for (let i = 0; i < 50; i += 1) {
    const num = Math.floor(100 + Math.random() * 899);
    const code = `${alpha}-${num}`;
    if (!existing.has(code)) return code;
  }
  return `SM-${Math.floor(1000 + Math.random() * 8999)}`;
}

function getUserName(db, userId) {
  const u = db.users.find((x) => x.id === userId);
  return u ? (u.shortName || u.name.split(' ')[0]) : 'Someone';
}

function addNotifications(db, { groupId, recipientIds, actorId, type, title, message }) {
  if (!Array.isArray(db.notifications)) db.notifications = [];
  const created = [];
  const timestamp = new Date().toISOString();
  const uniqueRecipients = [...new Set(recipientIds)].filter((id) => id && id !== actorId);
  for (const recipientId of uniqueRecipients) {
    const n = {
      id: uid('n'),
      recipientId,
      actorId,
      groupId,
      type,
      title,
      message,
      read: false,
      createdAt: timestamp,
    };
    db.notifications.unshift(n);
    created.push(n);
  }
  if (db.notifications.length > 300) {
    db.notifications.length = 300;
  }
  return created;
}

function validateExpensePayload(group, payload) {
  const description = String(payload.description || '').trim();
  if (description.length < 2) throw new Error('Enter a clear expense description.');

  const amountSantim = toSantim(payload.amount);
  if (amountSantim === null || amountSantim <= 0) {
    throw new Error('Expense amount must be greater than 0.00 Birr.');
  }
  const amount = fromSantim(amountSantim);

  const payerId = payload.payerId;
  if (!group.memberIds.includes(payerId)) {
    throw new Error('Select a valid group member as the payer.');
  }

  const splitType = payload.splitType === 'custom' ? 'custom' : 'equal';
  let participants = [];
  let shares = {};

  if (splitType === 'equal') {
    participants = [...new Set((payload.participants || []).filter((id) => group.memberIds.includes(id)))];
    shares = calculateEqualShares(amount, participants);
  } else {
    const check = validateCustomShares(amount, payload.customShares || {});
    if (!check.valid) throw new Error(check.error);
    shares = check.shares;
    participants = Object.keys(shares).filter((id) => group.memberIds.includes(id));
    if (participants.length === 0) throw new Error('Assign custom shares to valid group members.');
  }

  return {
    description,
    amount,
    category: payload.category || 'other',
    payerId,
    date: payload.date || new Date().toISOString().slice(0, 10),
    splitType,
    participants,
    shares,
    notes: String(payload.notes || '').trim(),
  };
}

/**
 * Execute an atomic SplitMate action against a mutable `db` state object.
 * Returns `{ result, newNotifications, mutated, reset }`.
 */
export function applyAction(db, action, payload = {}, actorId = null) {
  const actor = actorId ? db.users.find((u) => u.id === actorId) : null;
  const requireActor = () => {
    if (!actor) throw new Error('Please sign in first.');
    if (actor.status === 'suspended') throw new Error('This account has been suspended.');
    return actor;
  };

  let newNotifications = [];
  let result = null;
  let mutated = true;
  let reset = false;

  switch (action) {
    case 'login': {
      const email = String(payload.email || '').trim().toLowerCase();
      const password = String(payload.password || '');
      if (!email || !password) throw new Error('Please enter both your email address and password.');
      const user = db.users.find((u) => u.email.toLowerCase() === email);
      if (!user) throw new Error('No account found with that email address.');
      if (user.status === 'suspended') throw new Error('This account has been suspended by a system administrator.');
      if (user.passwordHash !== hashPasswordServer(password)) throw new Error('Incorrect password. Please try again.');
      mutated = false;
      result = { user: sanitizeUser(user) };
      break;
    }

    case 'quickDemoLogin': {
      const user = db.users.find((u) => u.id === payload.userId);
      if (!user) throw new Error('Demo account not found.');
      if (user.status === 'suspended') throw new Error('This demo account is currently suspended.');
      mutated = false;
      result = { user: sanitizeUser(user) };
      break;
    }

    case 'register': {
      const cleanName = String(payload.nickname ?? payload.name ?? '').trim();
      const cleanEmail = String(payload.email || '').trim().toLowerCase();
      const cleanPhone = String(payload.phone || '').trim();
      const cleanCbe = String(payload.cbeAccount || '').trim();
      const cleanTelebirr = String(payload.telebirrAccount || '').trim();
      const password = String(payload.password || '');
      if (cleanName.length < 2) throw new Error('Please enter a nickname (at least 2 characters).');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) throw new Error('Please enter a valid email address.');
      if (password.length < 6) throw new Error('Password must be at least 6 characters.');
      if (db.users.some((u) => u.email.toLowerCase() === cleanEmail)) {
        throw new Error('An account with that email already exists.');
      }
      const user = {
        id: uid('u'),
        name: cleanName,
        shortName: cleanName,
        email: cleanEmail,
        phone: cleanPhone,
        cbeAccount: cleanCbe,
        telebirrAccount: cleanTelebirr,
        passwordHash: hashPasswordServer(password),
        role: 'user',
        status: 'active',
        avatarColor: AVATAR_PALETTE[db.users.length % AVATAR_PALETTE.length],
        createdAt: new Date().toISOString(),
      };
      db.users.push(user);
      result = { user: sanitizeUser(user) };
      break;
    }

    case 'updateProfile': {
      const u = requireActor();
      const cleanName = String(payload.nickname ?? payload.name ?? '').trim();
      if (cleanName.length < 2) throw new Error('Nickname must be at least 2 characters.');
      u.name = cleanName;
      u.shortName = cleanName;
      u.phone = String(payload.phone || '').trim();
      if (payload.cbeAccount !== undefined) u.cbeAccount = String(payload.cbeAccount || '').trim();
      if (payload.telebirrAccount !== undefined) u.telebirrAccount = String(payload.telebirrAccount || '').trim();
      if (payload.avatarColor) u.avatarColor = payload.avatarColor;
      result = { user: sanitizeUser(u) };
      break;
    }

    case 'changePassword': {
      const u = requireActor();
      if (u.passwordHash !== hashPasswordServer(String(payload.currentPassword || ''))) {
        throw new Error('Current password is incorrect.');
      }
      if (String(payload.newPassword || '').length < 6) {
        throw new Error('New password must be at least 6 characters.');
      }
      u.passwordHash = hashPasswordServer(payload.newPassword);
      result = { ok: true };
      break;
    }

    case 'toggleUserStatus': {
      const u = requireActor();
      if (u.role !== 'admin') throw new Error('Only system administrators can manage account status.');
      const target = db.users.find((x) => x.id === payload.targetUserId);
      if (!target) throw new Error('User not found.');
      if (target.id === u.id) throw new Error('You cannot suspend your own administrator account.');
      target.status = target.status === 'active' ? 'suspended' : 'active';
      result = { user: sanitizeUser(target) };
      break;
    }

    case 'createGroup': {
      const u = requireActor();
      if (u.role === 'admin') throw new Error('System administrators do not create or modify expense groups.');
      const cleanName = String(payload.name || '').trim();
      if (cleanName.length < 2) throw new Error('Group name must be at least 2 characters.');
      const members = [...new Set([u.id, ...(payload.memberIds || []).filter((id) => db.users.some((x) => x.id === id && x.role !== 'admin'))])];
      const group = {
        id: uid('g'),
        name: cleanName,
        description: String(payload.description || '').trim(),
        category: payload.category || 'general',
        inviteCode: generateInviteCode(cleanName, db.groups),
        creatorId: u.id,
        memberIds: members,
        createdAt: new Date().toISOString(),
      };
      db.groups.unshift(group);
      newNotifications = addNotifications(db, {
        groupId: group.id,
        recipientIds: group.memberIds,
        actorId: u.id,
        type: 'group',
        title: 'Added to new group',
        message: `${u.shortName} created "${group.name}" (Code: ${group.inviteCode}).`,
      });
      result = { group };
      break;
    }

    case 'updateGroup': {
      const u = requireActor();
      const group = db.groups.find((g) => g.id === payload.groupId);
      if (!group) throw new Error('Group not found.');
      if (group.creatorId !== u.id) throw new Error('Only the group creator can edit group details.');
      const cleanName = String(payload.name || '').trim();
      if (cleanName.length < 2) throw new Error('Group name must be at least 2 characters.');
      group.name = cleanName;
      group.description = String(payload.description || '').trim();
      if (payload.category) group.category = payload.category;
      newNotifications = addNotifications(db, {
        groupId: group.id,
        recipientIds: group.memberIds,
        actorId: u.id,
        type: 'group',
        title: 'Group updated',
        message: `${u.shortName} updated details for "${group.name}".`,
      });
      result = { group };
      break;
    }

    case 'joinGroupByCode': {
      const u = requireActor();
      if (u.role === 'admin') throw new Error('System administrators cannot join expense groups.');
      const normalized = String(payload.code || '').trim().toUpperCase();
      if (!normalized) throw new Error('Enter a valid group invite code.');
      const group = db.groups.find((g) => g.inviteCode.toUpperCase() === normalized);
      if (!group) throw new Error(`No group found with invite code "${normalized}".`);
      if (group.memberIds.includes(u.id)) throw new Error(`You are already a member of "${group.name}".`);
      group.memberIds.push(u.id);
      newNotifications = addNotifications(db, {
        groupId: group.id,
        recipientIds: group.memberIds,
        actorId: u.id,
        type: 'member',
        title: 'New group member',
        message: `${u.shortName} joined "${group.name}" using invite code ${group.inviteCode}.`,
      });
      result = { group };
      break;
    }

    case 'addMemberToGroup': {
      const u = requireActor();
      const group = db.groups.find((g) => g.id === payload.groupId);
      if (!group) throw new Error('Group not found.');
      if (group.creatorId !== u.id) throw new Error('Only the group creator can add members.');

      let targetUser = null;
      if (payload.existingUserId) {
        targetUser = db.users.find((x) => x.id === payload.existingUserId);
        if (!targetUser) throw new Error('Selected user does not exist.');
      } else {
        const cleanName = String(payload.name || '').trim();
        const cleanEmail = String(payload.email || '').trim().toLowerCase();
        if (cleanName.length < 2) throw new Error('Enter the member nickname (at least 2 characters).');
        if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
          throw new Error('Enter a valid email address.');
        }
        if (cleanEmail) {
          targetUser = db.users.find((x) => x.email.toLowerCase() === cleanEmail);
        }
        if (!targetUser) {
          const placeholderEmail = cleanEmail || `${cleanName.toLowerCase().replace(/[^a-z0-9]/g, '')}.${Math.floor(100 + Math.random() * 899)}@invited.splitmate.et`;
          targetUser = {
            id: uid('u'),
            name: cleanName,
            shortName: cleanName,
            email: placeholderEmail,
            phone: '',
            cbeAccount: '',
            telebirrAccount: '',
            passwordHash: hashPasswordServer(DEMO_PASSWORD_PLAIN),
            role: 'user',
            status: 'active',
            avatarColor: AVATAR_PALETTE[db.users.length % AVATAR_PALETTE.length],
            createdAt: new Date().toISOString(),
          };
          db.users.push(targetUser);
        }
      }
      if (targetUser.role === 'admin') throw new Error('System administrator accounts cannot be added to expense groups.');
      if (group.memberIds.includes(targetUser.id)) throw new Error(`${targetUser.shortName} is already in "${group.name}".`);
      group.memberIds.push(targetUser.id);
      newNotifications = addNotifications(db, {
        groupId: group.id,
        recipientIds: group.memberIds,
        actorId: u.id,
        type: 'member',
        title: 'Member added',
        message: `${u.shortName} added ${targetUser.shortName} to "${group.name}".`,
      });
      result = { user: sanitizeUser(targetUser) };
      break;
    }

    case 'removeMemberFromGroup': {
      const u = requireActor();
      const group = db.groups.find((g) => g.id === payload.groupId);
      if (!group) throw new Error('Group not found.');
      if (group.creatorId !== u.id) throw new Error('Only the group creator can remove members.');
      if (payload.targetUserId === group.creatorId) throw new Error('The group creator cannot be removed from the group.');
      if (!group.memberIds.includes(payload.targetUserId)) throw new Error('Member not found in this group.');
      const gExps = db.expenses.filter((e) => e.groupId === group.id);
      const gReps = db.repayments.filter((r) => r.groupId === group.id);
      const calc = calculateGroupBalances(group.memberIds, gExps, gReps);
      if (calc.members[payload.targetUserId]?.balanceSantim !== 0) {
        throw new Error('Cannot remove a member with an unsettled balance. Record repayments first.');
      }
      group.memberIds = group.memberIds.filter((id) => id !== payload.targetUserId);
      result = { ok: true };
      break;
    }

    case 'addExpense': {
      const u = requireActor();
      if (u.role === 'admin') throw new Error('System administrators cannot record group expenses.');
      const group = db.groups.find((g) => g.id === payload.groupId);
      if (!group || !group.memberIds.includes(u.id)) {
        throw new Error('You must belong to this group to record expenses.');
      }
      const norm = validateExpensePayload(group, payload);
      const expense = {
        id: uid('e'),
        groupId: group.id,
        createdBy: u.id,
        createdAt: new Date().toISOString(),
        ...norm,
      };
      db.expenses.unshift(expense);
      newNotifications = addNotifications(db, {
        groupId: group.id,
        recipientIds: group.memberIds,
        actorId: u.id,
        type: 'expense',
        title: 'New shared expense',
        message: `${u.shortName} added "${expense.description}" (${formatMoney(expense.amount, { unit: 'ETB' })}) in ${group.name}.`,
      });
      result = { expense };
      break;
    }

    case 'updateExpense': {
      const u = requireActor();
      const expense = db.expenses.find((e) => e.id === payload.expenseId);
      if (!expense) throw new Error('Expense not found.');
      if (expense.createdBy !== u.id) throw new Error('Only the member who recorded this expense can edit it.');
      const group = db.groups.find((g) => g.id === expense.groupId);
      if (!group) throw new Error('Group not found.');
      const norm = validateExpensePayload(group, payload);
      Object.assign(expense, norm, { updatedAt: new Date().toISOString() });
      newNotifications = addNotifications(db, {
        groupId: group.id,
        recipientIds: group.memberIds,
        actorId: u.id,
        type: 'expense',
        title: 'Expense updated',
        message: `${u.shortName} updated "${expense.description}" (${formatMoney(expense.amount, { unit: 'ETB' })}) in ${group.name}.`,
      });
      result = { expense };
      break;
    }

    case 'deleteExpense': {
      const u = requireActor();
      const idx = db.expenses.findIndex((e) => e.id === payload.expenseId);
      if (idx === -1) throw new Error('Expense not found.');
      const expense = db.expenses[idx];
      if (expense.createdBy !== u.id) throw new Error('Only the member who recorded this expense can delete it.');
      const group = db.groups.find((g) => g.id === expense.groupId);
      db.expenses.splice(idx, 1);
      if (group) {
        newNotifications = addNotifications(db, {
          groupId: group.id,
          recipientIds: group.memberIds,
          actorId: u.id,
          type: 'expense',
          title: 'Expense removed',
          message: `${u.shortName} deleted "${expense.description}" in ${group.name}.`,
        });
      }
      result = { ok: true };
      break;
    }

    case 'addRepayment': {
      const u = requireActor();
      if (u.role === 'admin') throw new Error('System administrators cannot alter group repayment records.');
      const group = db.groups.find((g) => g.id === payload.groupId);
      if (!group || !group.memberIds.includes(u.id)) {
        throw new Error('You must belong to this group to record repayments.');
      }
      if (!group.memberIds.includes(payload.fromUserId) || !group.memberIds.includes(payload.toUserId)) {
        throw new Error('Select valid group members for the repayment.');
      }
      if (payload.fromUserId === payload.toUserId) {
        throw new Error('Payer and receiver must be two different members.');
      }
      const amountSantim = toSantim(payload.amount);
      if (amountSantim === null || amountSantim <= 0) {
        throw new Error('Repayment amount must be greater than 0.00 Birr.');
      }
      const repayment = {
        id: uid('r'),
        groupId: group.id,
        fromUserId: payload.fromUserId,
        toUserId: payload.toUserId,
        amount: fromSantim(amountSantim),
        date: payload.date || new Date().toISOString().slice(0, 10),
        note: String(payload.note || '').trim(),
        recordedBy: u.id,
        createdAt: new Date().toISOString(),
      };
      db.repayments.unshift(repayment);
      newNotifications = addNotifications(db, {
        groupId: group.id,
        recipientIds: group.memberIds,
        actorId: u.id,
        type: 'repayment',
        title: 'Repayment recorded',
        message: `${getUserName(db, repayment.fromUserId)} paid ${getUserName(db, repayment.toUserId)} ${formatMoney(repayment.amount, { unit: 'ETB' })} in ${group.name}.`,
      });
      result = { repayment };
      break;
    }

    case 'deleteRepayment': {
      const u = requireActor();
      const idx = db.repayments.findIndex((r) => r.id === payload.repaymentId);
      if (idx === -1) throw new Error('Repayment not found.');
      const rep = db.repayments[idx];
      const group = db.groups.find((g) => g.id === rep.groupId);
      if (rep.recordedBy !== u.id && group?.creatorId !== u.id) {
        throw new Error('Only the recorder or group creator can delete this repayment.');
      }
      db.repayments.splice(idx, 1);
      result = { ok: true };
      break;
    }

    case 'markNotificationRead': {
      const u = requireActor();
      const n = (db.notifications || []).find((x) => x.id === payload.notificationId && x.recipientId === u.id);
      if (n) n.read = true;
      result = { ok: true };
      break;
    }

    case 'markAllNotificationsRead': {
      const u = requireActor();
      (db.notifications || []).forEach((n) => {
        if (n.recipientId === u.id) n.read = true;
      });
      result = { ok: true };
      break;
    }

    case 'clearNotifications': {
      const u = requireActor();
      db.notifications = (db.notifications || []).filter((n) => n.recipientId !== u.id);
      result = { ok: true };
      break;
    }

    case 'resetDemoData': {
      reset = true;
      result = { ok: true };
      break;
    }

    default:
      throw new Error(`Unknown action: ${action}`);
  }

  return { result, newNotifications, mutated, reset };
}
