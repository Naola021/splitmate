/**
 * SplitMate Supabase Postgres Repository
 *
 * Uses @supabase/supabase-js with SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY
 * from Vercel / server environment variables.
 */

import { createClient } from '@supabase/supabase-js';
import { buildSeedState, DEMO_PASSWORD_PLAIN, SCHEMA_VERSION } from '../js/seed.js';
import { hashPasswordServer } from './engine.js';

export function isSupabaseConfigured() {
  return Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

export function getSupabaseAdmin() {
  if (!isSupabaseConfigured()) {
    throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY environment variables.');
  }
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function mapUserRow(r) {
  return {
    id: r.id,
    name: r.name,
    shortName: r.short_name,
    email: r.email,
    phone: r.phone || '',
    cbeAccount: r.cbe_account || '',
    telebirrAccount: r.telebirr_account || '',
    passwordHash: r.password_hash,
    role: r.role,
    status: r.status,
    avatarColor: r.avatar_color,
    createdAt: r.created_at,
  };
}

function toUserRow(u) {
  return {
    id: u.id,
    name: u.name,
    short_name: u.shortName || u.name,
    email: u.email,
    phone: u.phone || '',
    cbe_account: u.cbeAccount || '',
    telebirr_account: u.telebirrAccount || '',
    password_hash: u.passwordHash,
    role: u.role || 'user',
    status: u.status || 'active',
    avatar_color: u.avatarColor || '#0F766E',
    created_at: u.createdAt || new Date().toISOString(),
  };
}

function toGroupRow(g) {
  return {
    id: g.id,
    name: g.name,
    description: g.description || '',
    category: g.category || 'general',
    invite_code: g.inviteCode,
    creator_id: g.creatorId,
    member_ids: g.memberIds || [],
    created_at: g.createdAt || new Date().toISOString(),
  };
}

function toExpenseRow(e) {
  return {
    id: e.id,
    group_id: e.groupId,
    description: e.description,
    amount: Number(e.amount),
    category: e.category || 'other',
    payer_id: e.payerId,
    created_by: e.createdBy,
    date: e.date,
    split_type: e.splitType || 'equal',
    participants: e.participants || [],
    shares: e.shares || {},
    notes: e.notes || '',
    created_at: e.createdAt || new Date().toISOString(),
    updated_at: e.updatedAt || null,
  };
}

function toRepaymentRow(r) {
  return {
    id: r.id,
    group_id: r.groupId,
    from_user_id: r.fromUserId,
    to_user_id: r.toUserId,
    amount: Number(r.amount),
    date: r.date,
    note: r.note || '',
    recorded_by: r.recordedBy,
    created_at: r.createdAt || new Date().toISOString(),
  };
}

function toNotifRow(n) {
  return {
    id: n.id,
    recipient_id: n.recipientId,
    actor_id: n.actorId || null,
    group_id: n.groupId || null,
    type: n.type || 'expense',
    title: n.title,
    message: n.message,
    read: Boolean(n.read),
    created_at: n.createdAt || new Date().toISOString(),
  };
}

export async function getRevision(sb) {
  const { data } = await sb.from('sm_meta').select('revision').eq('id', 1).maybeSingle();
  return data?.revision ?? 0;
}

export async function seedSupabase(sb) {
  const seed = buildSeedState(hashPasswordServer(DEMO_PASSWORD_PLAIN));

  await sb.from('sm_notifications').delete().neq('id', '');
  await sb.from('sm_repayments').delete().neq('id', '');
  await sb.from('sm_expenses').delete().neq('id', '');
  await sb.from('sm_groups').delete().neq('id', '');
  await sb.from('sm_users').delete().neq('id', '');

  if (seed.users.length) await sb.from('sm_users').insert(seed.users.map(toUserRow));
  if (seed.groups.length) await sb.from('sm_groups').insert(seed.groups.map(toGroupRow));
  if (seed.expenses.length) await sb.from('sm_expenses').insert(seed.expenses.map(toExpenseRow));
  if (seed.repayments.length) await sb.from('sm_repayments').insert(seed.repayments.map(toRepaymentRow));
  if (seed.notifications.length) await sb.from('sm_notifications').insert(seed.notifications.map(toNotifRow));

  await sb.from('sm_meta').upsert({ id: 1, version: SCHEMA_VERSION, revision: 1 });
  return seed;
}

export async function loadSupabaseState(sb) {
  const [metaRes, usersRes, groupsRes, expRes, repRes, notifRes] = await Promise.all([
    sb.from('sm_meta').select('*').eq('id', 1).maybeSingle(),
    sb.from('sm_users').select('*').order('created_at', { ascending: true }),
    sb.from('sm_groups').select('*').order('created_at', { ascending: false }),
    sb.from('sm_expenses').select('*').order('created_at', { ascending: false }),
    sb.from('sm_repayments').select('*').order('created_at', { ascending: false }),
    sb.from('sm_notifications').select('*').order('created_at', { ascending: false }).limit(300),
  ]);

  for (const r of [metaRes, usersRes, groupsRes, expRes, repRes, notifRes]) {
    if (r.error) throw new Error(`Supabase query failed: ${r.error.message}`);
  }

  if (!usersRes.data || usersRes.data.length === 0) {
    return seedSupabase(sb);
  }

  return {
    version: SCHEMA_VERSION,
    revision: metaRes.data?.revision ?? 1,
    users: usersRes.data.map(mapUserRow),
    groups: groupsRes.data.map((g) => ({
      id: g.id,
      name: g.name,
      description: g.description || '',
      category: g.category || 'general',
      inviteCode: g.invite_code,
      creatorId: g.creator_id,
      memberIds: g.member_ids || [],
      createdAt: g.created_at,
    })),
    expenses: expRes.data.map((e) => ({
      id: e.id,
      groupId: e.group_id,
      description: e.description,
      amount: Number(e.amount),
      category: e.category || 'other',
      payerId: e.payer_id,
      createdBy: e.created_by,
      date: e.date,
      splitType: e.split_type || 'equal',
      participants: e.participants || [],
      shares: e.shares || {},
      notes: e.notes || '',
      createdAt: e.created_at,
      updatedAt: e.updated_at || undefined,
    })),
    repayments: repRes.data.map((r) => ({
      id: r.id,
      groupId: r.group_id,
      fromUserId: r.from_user_id,
      toUserId: r.to_user_id,
      amount: Number(r.amount),
      date: r.date,
      note: r.note || '',
      recordedBy: r.recorded_by,
      createdAt: r.created_at,
    })),
    notifications: notifRes.data.map((n) => ({
      id: n.id,
      recipientId: n.recipient_id,
      actorId: n.actor_id,
      groupId: n.group_id,
      type: n.type,
      title: n.title,
      message: n.message,
      read: Boolean(n.read),
      createdAt: n.created_at,
    })),
  };
}

export async function saveSupabaseState(sb, state) {
  const nextRevision = (state.revision || 0) + 1;
  state.revision = nextRevision;

  // Replace collections cleanly in sync with the atomic state
  await sb.from('sm_users').upsert(state.users.map(toUserRow));
  if (state.groups.length) await sb.from('sm_groups').upsert(state.groups.map(toGroupRow));

  await sb.from('sm_expenses').delete().neq('id', '');
  if (state.expenses.length) await sb.from('sm_expenses').insert(state.expenses.map(toExpenseRow));

  await sb.from('sm_repayments').delete().neq('id', '');
  if (state.repayments.length) await sb.from('sm_repayments').insert(state.repayments.map(toRepaymentRow));

  await sb.from('sm_notifications').delete().neq('id', '');
  if (state.notifications.length) await sb.from('sm_notifications').insert(state.notifications.map(toNotifRow));

  await sb.from('sm_meta').upsert({ id: 1, version: SCHEMA_VERSION, revision: nextRevision });
  return state;
}
