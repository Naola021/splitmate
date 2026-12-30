/**
 * SplitMate Application Controller
 * Bootstraps store, handles routing, real-time sync status, live notifications,
 * event delegation, forms, toasts, and rendering.
 */

import { esc, icon, relativeTime } from './icons.js';
import { calculateUserOverview } from './math.js';
import {
  openAddMemberModal,
  openConfirmModal,
  openCreateGroupModal,
  openExpenseDetailModal,
  openExpenseModal,
  openJoinGroupModal,
  openRepaymentModal,
} from './modals.js';
import {
  changePassword,
  clearNotifications,
  deleteExpense,
  deleteRepayment,
  exportUserTransactionsCSV,
  getCurrentUser,
  getGroupById,
  getState,
  getSyncInfo,
  getUnreadNotificationCount,
  getUserNotifications,
  initStore,
  isDesktopNotifsEnabled,
  login,
  logout,
  markAllNotificationsRead,
  markNotificationRead,
  onLiveNotification,
  quickDemoLogin,
  register,
  removeMemberFromGroup,
  resetDemoData,
  setDesktopNotifsEnabled,
  subscribe,
  toggleUserStatus,
  updateProfile,
} from './store.js';
import {
  renderActivityView,
  renderAdminView,
  renderAuthView,
  renderAvatar,
  renderDashboardView,
  renderGroupDetailView,
  renderGroupsView,
  renderProfileView,
  renderSettleUpView,
} from './views.js';

const ui = {
  route: 'dashboard', // 'dashboard' | 'groups' | 'group' | 'settle' | 'activity' | 'profile' | 'admin'
  selectedGroupId: null,
  notifOpen: false,
  auth: {
    mode: 'login',
    email: '',
    error: '',
    showPassword: false,
  },
  filters: {
    groupSearch: '',
    groupFilter: 'all',
    groupTab: 'expenses',
    expenseCat: 'all',
    groupHistoryFilter: 'all',
    activitySearch: '',
    activityType: 'all',
    activityGroup: 'all',
  },
};

function showToast(message, type = 'info') {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  const iconName = type === 'success' ? 'checkCircle' : type === 'error' ? 'alertCircle' : type === 'live' ? 'bell' : 'info';
  el.innerHTML = `${icon(iconName, 17)}<span>${esc(message)}</span>`;
  root.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 0.25s ease';
    setTimeout(() => el.remove(), 260);
  }, 4000);
}

function navigate(route, opts = {}) {
  ui.route = route;
  ui.notifOpen = false;
  if (opts.groupId) {
    ui.selectedGroupId = opts.groupId;
    ui.filters.groupTab = opts.tab || 'expenses';
    ui.filters.expenseCat = 'all';
  }
  window.scrollTo({ top: 0, behavior: 'instant' });
  render();
}

function renderSyncPill(compact = false) {
  const sync = getSyncInfo();
  const isLive = sync.status === 'live';
  const isReconn = sync.status === 'reconnecting';
  const dotCls = isLive ? 'live' : isReconn ? 'reconn' : 'offline';
  const label = isLive
    ? (sync.mode === 'vercel-supabase'
      ? 'Supabase Live'
      : sync.mode === 'firebase'
        ? 'Cloud Live'
        : compact
          ? `Live (${sync.connectedDevices})`
          : `Live · ${sync.connectedDevices} ${sync.connectedDevices === 1 ? 'device' : 'devices'}`)
    : isReconn
      ? 'Reconnecting'
      : 'Offline local';
  return `
    <span class="sync-pill ${dotCls}" title="Real-time sync status (${esc(sync.mode)})">
      <span class="sync-dot" aria-hidden="true"></span>
      <span>${esc(label)}</span>
    </span>
  `;
}

function renderNotificationsPanel(user) {
  if (!ui.notifOpen) return '';
  const items = getUserNotifications(user.id);
  const unread = items.filter((n) => !n.read).length;
  const desktopOn = isDesktopNotifsEnabled();

  const iconForType = (type) => {
    if (type === 'repayment') return { name: 'repeat', bg: 'var(--positive-bg)', color: 'var(--positive)' };
    if (type === 'member' || type === 'group') return { name: 'users', bg: '#EEF2FF', color: '#4F46E5' };
    return { name: 'receipt', bg: 'var(--brand-soft)', color: 'var(--brand)' };
  };

  return `
    <div class="notif-panel" role="dialog" aria-label="Notifications">
      <div class="notif-header">
        <div>
          <strong>Notifications</strong>
          ${unread > 0 ? `<span class="badge badge-brand" style="margin-left:6px;padding:1px 7px;font-size:0.68rem;">${unread} new</span>` : ''}
        </div>
        <div style="display:flex;gap:4px;">
          ${unread > 0 ? `<button type="button" class="btn btn-ghost btn-sm" style="padding:4px 8px;font-size:0.74rem;" data-action="mark-all-read">${icon('checkCheck', 13)} Read all</button>` : ''}
          ${items.length > 0 ? `<button type="button" class="btn btn-ghost btn-sm" style="padding:4px 8px;font-size:0.74rem;color:var(--text-muted);" data-action="clear-notifs">Clear</button>` : ''}
        </div>
      </div>

      <div class="notif-list">
        ${items.length === 0 ? `
          <div class="empty-state" style="padding:28px 16px;">
            <div class="empty-icon" style="width:42px;height:42px;">${icon('bell', 19)}</div>
            <p style="margin:0;font-size:0.83rem;">You're all caught up! Live expense and repayment alerts will appear here.</p>
          </div>
        ` : items.slice(0, 20).map((n) => {
          const ic = iconForType(n.type);
          return `
            <button type="button" class="notif-item ${n.read ? '' : 'unread'}" data-action="open-notif" data-notif-id="${esc(n.id)}" data-group-id="${esc(n.groupId || '')}">
              <span class="tx-icon" style="width:34px;height:34px;border-radius:10px;background:${ic.bg};color:${ic.color};">${icon(ic.name, 16)}</span>
              <span class="notif-item-body">
                <strong>${esc(n.title)}</strong>
                <span>${esc(n.message)}</span>
                <small>${esc(relativeTime(n.createdAt))}</small>
              </span>
              ${n.read ? '' : '<span class="notif-unread-dot" aria-label="Unread"></span>'}
            </button>
          `;
        }).join('')}
      </div>

      <div class="notif-footer">
        <button type="button" class="btn ${desktopOn ? 'btn-soft' : 'btn-secondary'} btn-sm btn-block" data-action="toggle-desktop-notifs">
          ${icon('bell', 14)}
          ${desktopOn ? 'Browser push alerts enabled' : 'Enable browser push alerts'}
        </button>
      </div>
    </div>
  `;
}

function renderShell(user, mainContent) {
  const state = getState();
  const isAdmin = user.role === 'admin';
  const overview = isAdmin
    ? { pendingSettlementsCount: 0, youOwe: 0 }
    : calculateUserOverview(user.id, state.groups, state.expenses, state.repayments);
  const unreadCount = getUnreadNotificationCount(user.id);

  const navItems = isAdmin
    ? [
        { id: 'admin', label: 'Admin Console', icon: 'shield' },
        { id: 'profile', label: 'Profile', icon: 'user' },
      ]
    : [
        { id: 'dashboard', label: 'Dashboard', icon: 'home' },
        { id: 'groups', label: 'Groups', icon: 'users' },
        { id: 'settle', label: 'Settle Up', icon: 'repeat', badge: overview.youOwe > 0 ? '!' : '' },
        { id: 'activity', label: 'Activity', icon: 'activity' },
        { id: 'profile', label: 'Profile', icon: 'settings' },
      ];

  const isActive = (id) => ui.route === id || (id === 'groups' && ui.route === 'group');

  return `
    <div class="app-layout">
      <aside class="sidebar" aria-label="Main navigation">
        <div class="sidebar-brand">
          <button type="button" class="brand-mark" style="border:none;background:none;padding:0;cursor:pointer;" data-action="navigate" data-route="${isAdmin ? 'admin' : 'dashboard'}">
            <span class="brand-logo">${icon('wallet', 20)}</span>
            <span>SplitMate</span>
          </button>
        </div>

        ${!isAdmin ? `
          <div class="sidebar-cta">
            <button type="button" class="btn btn-primary btn-block" data-action="open-add-expense">
              ${icon('plus', 17)} Add Expense
            </button>
          </div>
        ` : ''}

        <nav class="sidebar-nav">
          ${navItems.map((item) => `
            <button type="button" class="nav-item ${isActive(item.id) ? 'active' : ''}" data-action="navigate" data-route="${item.id}">
              ${icon(item.icon, 18)}
              <span>${esc(item.label)}</span>
              ${item.badge ? `<span class="nav-badge" aria-label="Balances owed">${item.badge}</span>` : ''}
            </button>
          `).join('')}
        </nav>

        <div class="sidebar-sync-row">
          ${renderSyncPill(false)}
        </div>

        <div class="sidebar-user">
          ${renderAvatar(user, 'sm')}
          <div class="sidebar-user-meta">
            <strong>${esc(user.shortName)}</strong>
            <span>${esc(user.email)}</span>
          </div>
          <button type="button" class="icon-btn" data-action="logout" title="Sign out" aria-label="Sign out">
            ${icon('logOut', 16)}
          </button>
        </div>
      </aside>

      <div class="main-area">
        <div class="desktop-topbar">
          <div>${renderSyncPill(false)}</div>
          <div class="topbar-right">
            <div class="notif-anchor">
              <button type="button" class="icon-btn notif-bell-btn ${ui.notifOpen ? 'active' : ''}" data-action="toggle-notifs" aria-label="Notifications${unreadCount ? ` (${unreadCount} unread)` : ''}">
                ${icon('bell', 19)}
                ${unreadCount > 0 ? `<span class="bell-badge">${unreadCount > 9 ? '9+' : unreadCount}</span>` : ''}
              </button>
              ${renderNotificationsPanel(user)}
            </div>
            <button type="button" class="topbar-user-btn" data-action="navigate" data-route="profile">
              ${renderAvatar(user, 'sm')}
              <span>${esc(user.shortName)}</span>
            </button>
          </div>
        </div>

        <header class="mobile-header">
          <button type="button" class="brand-mark" style="border:none;background:none;padding:0;cursor:pointer;font-size:1.05rem;" data-action="navigate" data-route="${isAdmin ? 'admin' : 'dashboard'}">
            <span class="brand-logo" style="width:32px;height:32px;border-radius:10px;">${icon('wallet', 17)}</span>
            <span>SplitMate</span>
          </button>
          <div style="display:flex;align-items:center;gap:6px;">
            ${renderSyncPill(true)}
            <div class="notif-anchor">
              <button type="button" class="icon-btn notif-bell-btn ${ui.notifOpen ? 'active' : ''}" data-action="toggle-notifs" aria-label="Notifications">
                ${icon('bell', 19)}
                ${unreadCount > 0 ? `<span class="bell-badge">${unreadCount > 9 ? '9+' : unreadCount}</span>` : ''}
              </button>
              ${renderNotificationsPanel(user)}
            </div>
            <button type="button" class="icon-btn" data-action="navigate" data-route="profile" aria-label="Profile">
              ${renderAvatar(user, 'sm')}
            </button>
          </div>
        </header>

        <main class="page-content">
          ${mainContent}
        </main>
      </div>

      ${!isAdmin ? `
        <nav class="bottom-nav" aria-label="Mobile navigation">
          <button type="button" class="bottom-nav-btn ${isActive('dashboard') ? 'active' : ''}" data-action="navigate" data-route="dashboard">
            ${icon('home', 20)}<span>Home</span>
          </button>
          <button type="button" class="bottom-nav-btn ${isActive('groups') ? 'active' : ''}" data-action="navigate" data-route="groups">
            ${icon('users', 20)}<span>Groups</span>
          </button>
          <button type="button" class="bottom-fab" data-action="open-add-expense" aria-label="Add Expense">
            ${icon('plus', 24)}
          </button>
          <button type="button" class="bottom-nav-btn ${isActive('settle') ? 'active' : ''}" data-action="navigate" data-route="settle">
            ${icon('repeat', 20)}<span>Settle</span>
          </button>
          <button type="button" class="bottom-nav-btn ${isActive('activity') ? 'active' : ''}" data-action="navigate" data-route="activity">
            ${icon('activity', 20)}<span>History</span>
          </button>
        </nav>
      ` : ''}
    </div>
  `;
}

function render() {
  const app = document.getElementById('app');
  if (!app) return;

  const activeEl = document.activeElement;
  const preserveFilter = activeEl?.getAttribute?.('data-filter');
  const caretPos = preserveFilter && 'selectionStart' in activeEl ? activeEl.selectionStart : null;

  const user = getCurrentUser();
  if (!user) {
    app.innerHTML = renderAuthView(ui.auth);
    bindAuthForm();
    return;
  }

  if (user.role === 'admin' && ui.route !== 'admin' && ui.route !== 'profile') ui.route = 'admin';
  if (user.role !== 'admin' && ui.route === 'admin') ui.route = 'dashboard';

  let content = '';
  switch (ui.route) {
    case 'dashboard': content = renderDashboardView(user); break;
    case 'groups': content = renderGroupsView(user, ui.filters); break;
    case 'group': content = renderGroupDetailView(user, ui.selectedGroupId, ui.filters); break;
    case 'settle': content = renderSettleUpView(user); break;
    case 'activity': content = renderActivityView(user, ui.filters); break;
    case 'profile': content = renderProfileView(user); break;
    case 'admin': content = renderAdminView(user); break;
    default: content = renderDashboardView(user);
  }

  app.innerHTML = renderShell(user, content);
  bindPageForms();

  if (preserveFilter) {
    const nextInput = app.querySelector(`[data-filter="${preserveFilter}"]`);
    if (nextInput) {
      nextInput.focus();
      if (caretPos !== null && nextInput.setSelectionRange) {
        try { nextInput.setSelectionRange(caretPos, caretPos); } catch {}
      }
    }
  }
}

function bindAuthForm() {
  const form = document.getElementById('auth-form');
  if (!form) return;

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    ui.auth.error = '';
    const email = form.querySelector('[name="email"]')?.value || '';
    const password = form.querySelector('[name="password"]')?.value || '';
    ui.auth.email = email;

    try {
      if (ui.auth.mode === 'register') {
        const nickname = form.querySelector('[name="nickname"]')?.value || '';
        const cbeAccount = form.querySelector('[name="cbeAccount"]')?.value || '';
        const telebirrAccount = form.querySelector('[name="telebirrAccount"]')?.value || '';
        const confirm = form.querySelector('[name="confirmPassword"]')?.value || '';
        if (password !== confirm) throw new Error('Passwords do not match.');
        const newUser = await register({ nickname, email, cbeAccount, telebirrAccount, password });
        ui.route = 'dashboard';
        showToast(`Welcome to SplitMate, ${newUser.shortName}!`, 'success');
      } else {
        const signedIn = await login(email, password);
        ui.route = signedIn.role === 'admin' ? 'admin' : 'dashboard';
        showToast(`Signed in as ${signedIn.shortName}.`, 'success');
      }
    } catch (err) {
      ui.auth.error = err.message;
      render();
    }
  });
}

function bindPageForms() {
  const profileForm = document.getElementById('profile-form');
  if (profileForm) {
    profileForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await updateProfile({
          nickname: profileForm.querySelector('[name="nickname"]').value,
          phone: profileForm.querySelector('[name="phone"]').value,
          cbeAccount: profileForm.querySelector('[name="cbeAccount"]').value,
          telebirrAccount: profileForm.querySelector('[name="telebirrAccount"]').value,
          avatarColor: profileForm.querySelector('[name="avatarColor"]').value,
        });
        showToast('Profile & payout accounts saved.', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  }

  const passwordForm = document.getElementById('password-form');
  if (passwordForm) {
    passwordForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await changePassword(
          passwordForm.querySelector('[name="currentPassword"]').value,
          passwordForm.querySelector('[name="newPassword"]').value,
        );
        passwordForm.reset();
        showToast('Password updated successfully.', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  }
}

async function copyToClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    showToast(`Copied invite code: ${text}`, 'success');
  } catch {
    showToast(`Invite code: ${text}`, 'info');
  }
}

function downloadCSV() {
  const user = getCurrentUser();
  if (!user) return;
  const csv = exportUserTransactionsCSV(user.id);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `splitmate-history-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  showToast('Transaction history exported to CSV.', 'success');
}

// ============================================================================
// Global Event Delegation
// ============================================================================

document.addEventListener('click', async (e) => {
  // Close notifications popover when clicking outside
  if (ui.notifOpen && !e.target.closest('.notif-anchor')) {
    ui.notifOpen = false;
    render();
  }

  const target = e.target.closest('[data-action]');
  if (!target) return;

  const action = target.getAttribute('data-action');
  if (['copy-code', 'edit-expense', 'delete-expense', 'delete-repayment'].includes(action)) {
    e.stopPropagation();
  }

  switch (action) {
    case 'toggle-notifs':
      ui.notifOpen = !ui.notifOpen;
      render();
      break;

    case 'open-notif': {
      const notifId = target.getAttribute('data-notif-id');
      const gId = target.getAttribute('data-group-id');
      await markNotificationRead(notifId);
      ui.notifOpen = false;
      if (gId && getGroupById(gId)?.memberIds.includes(getCurrentUser()?.id)) {
        navigate('group', { groupId: gId });
      } else {
        render();
      }
      break;
    }

    case 'mark-all-read':
      try {
        await markAllNotificationsRead();
        showToast('All notifications marked as read.', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
      break;

    case 'clear-notifs':
      try {
        await clearNotifications();
        showToast('Notifications cleared.', 'info');
      } catch (err) {
        showToast(err.message, 'error');
      }
      break;

    case 'toggle-desktop-notifs':
      try {
        const next = !isDesktopNotifsEnabled();
        await setDesktopNotifsEnabled(next);
        showToast(next ? 'Browser push alerts enabled!' : 'Browser push alerts turned off.', next ? 'success' : 'info');
        render();
      } catch (err) {
        showToast(err.message, 'error');
      }
      break;

    case 'auth-mode':
      ui.auth.mode = target.getAttribute('data-mode');
      ui.auth.error = '';
      render();
      break;

    case 'toggle-auth-pass':
      ui.auth.showPassword = !ui.auth.showPassword;
      render();
      break;

    case 'demo-login':
      try {
        const u = await quickDemoLogin(target.getAttribute('data-user-id'));
        ui.route = u.role === 'admin' ? 'admin' : 'dashboard';
        ui.auth.error = '';
        ui.notifOpen = false;
        showToast(`Signed in as ${u.shortName}.`, 'success');
      } catch (err) {
        ui.auth.error = err.message;
        render();
      }
      break;

    case 'logout':
      logout();
      ui.selectedGroupId = null;
      ui.notifOpen = false;
      ui.auth.error = '';
      ui.auth.mode = 'login';
      showToast('Signed out.', 'info');
      break;

    case 'navigate':
      navigate(target.getAttribute('data-route'));
      break;

    case 'open-group':
      navigate('group', { groupId: target.getAttribute('data-group-id') });
      break;

    case 'set-group-filter':
      ui.filters.groupFilter = target.getAttribute('data-value');
      render();
      break;

    case 'set-group-tab':
      ui.filters.groupTab = target.getAttribute('data-tab');
      render();
      break;

    case 'set-expense-cat':
      ui.filters.expenseCat = target.getAttribute('data-value');
      render();
      break;

    case 'set-group-history-filter':
      ui.filters.groupHistoryFilter = target.getAttribute('data-value');
      render();
      break;

    case 'set-activity-type':
      ui.filters.activityType = target.getAttribute('data-value');
      render();
      break;

    case 'copy-code':
      await copyToClipboard(target.getAttribute('data-code'));
      break;

    case 'copy-payout': {
      const val = target.getAttribute('data-value');
      const lbl = target.getAttribute('data-label');
      try { await navigator.clipboard.writeText(val); } catch {}
      showToast(`Copied ${lbl}: ${val}`, 'success');
      break;
    }

    case 'open-create-group':
      openCreateGroupModal({
        toast: showToast,
        onSuccess: (newGroupId) => navigate('group', { groupId: newGroupId }),
      });
      break;

    case 'open-edit-group': {
      const g = getGroupById(target.getAttribute('data-group-id'));
      if (g) openCreateGroupModal({ group: g, toast: showToast, onSuccess: () => render() });
      break;
    }

    case 'open-join-group':
      openJoinGroupModal({
        toast: showToast,
        onSuccess: (groupId) => navigate('group', { groupId }),
      });
      break;

    case 'open-add-member':
      openAddMemberModal({
        groupId: target.getAttribute('data-group-id'),
        toast: showToast,
        onSuccess: () => render(),
      });
      break;

    case 'remove-member': {
      const gId = target.getAttribute('data-group-id');
      const uId = target.getAttribute('data-user-id');
      openConfirmModal({
        title: 'Remove member?',
        message: 'This member has a settled balance (0.00 ETB). Are you sure you want to remove them from the group?',
        confirmLabel: 'Remove',
        danger: true,
        onConfirm: async () => {
          try {
            await removeMemberFromGroup(gId, uId);
            showToast('Member removed from group.', 'success');
          } catch (err) {
            showToast(err.message, 'error');
          }
        },
      });
      break;
    }

    case 'open-add-expense':
      openExpenseModal({
        groupId: target.getAttribute('data-group-id') || (ui.route === 'group' ? ui.selectedGroupId : null),
        toast: showToast,
        onSuccess: (groupId) => {
          if (ui.route === 'group' && ui.selectedGroupId === groupId) render();
        },
      });
      break;

    case 'view-expense': {
      const expId = target.getAttribute('data-expense-id');
      openExpenseDetailModal({
        expenseId: expId,
        onEdit: (exp) => openExpenseModal({ expense: exp, toast: showToast }),
        onDelete: (exp) => {
          openConfirmModal({
            title: 'Delete expense?',
            message: `Delete "${exp.description}" and recalculate all group balances?`,
            confirmLabel: 'Delete',
            danger: true,
            onConfirm: async () => {
              try {
                await deleteExpense(exp.id);
                showToast('Expense deleted.', 'success');
              } catch (err) {
                showToast(err.message, 'error');
              }
            },
          });
        },
      });
      break;
    }

    case 'edit-expense': {
      const exp = getState().expenses.find((x) => x.id === target.getAttribute('data-expense-id'));
      if (exp) openExpenseModal({ expense: exp, toast: showToast });
      break;
    }

    case 'delete-expense': {
      const exp = getState().expenses.find((x) => x.id === target.getAttribute('data-expense-id'));
      if (exp) {
        openConfirmModal({
          title: 'Delete expense?',
          message: `Delete "${exp.description}" and recalculate all group balances?`,
          confirmLabel: 'Delete',
          danger: true,
          onConfirm: async () => {
            try {
              await deleteExpense(exp.id);
              showToast('Expense deleted.', 'success');
            } catch (err) {
              showToast(err.message, 'error');
            }
          },
        });
      }
      break;
    }

    case 'open-repayment':
      openRepaymentModal({
        groupId: target.getAttribute('data-group-id') || (ui.route === 'group' ? ui.selectedGroupId : null),
        fromUserId: target.getAttribute('data-from') || null,
        toUserId: target.getAttribute('data-to') || null,
        amount: target.getAttribute('data-amount') || '',
        toast: showToast,
      });
      break;

    case 'delete-repayment': {
      const rId = target.getAttribute('data-repayment-id');
      openConfirmModal({
        title: 'Remove repayment record?',
        message: 'Balances will update to reflect that this repayment has been removed.',
        confirmLabel: 'Remove',
        danger: true,
        onConfirm: async () => {
          try {
            await deleteRepayment(rId);
            showToast('Repayment removed.', 'success');
          } catch (err) {
            showToast(err.message, 'error');
          }
        },
      });
      break;
    }

    case 'pick-avatar-color': {
      const color = target.getAttribute('data-color');
      const hidden = document.getElementById('prof-color');
      if (hidden) hidden.value = color;
      document.querySelectorAll('.swatch-btn').forEach((b) => b.classList.toggle('active', b === target));
      break;
    }

    case 'export-csv':
      downloadCSV();
      break;

    case 'reset-demo':
      openConfirmModal({
        title: 'Reset demo data?',
        message: 'This restores the original SplitMate proposal groups, members, expenses, and repayments across all connected devices.',
        confirmLabel: 'Reset Data',
        danger: true,
        onConfirm: async () => {
          const cur = getCurrentUser();
          await resetDemoData(cur?.id || null);
          showToast('Demo data restored to defaults.', 'success');
        },
      });
      break;

    case 'toggle-user-status': {
      try {
        const updated = await toggleUserStatus(target.getAttribute('data-user-id'));
        showToast(`${updated.shortName}'s account is now ${updated.status}.`, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
      break;
    }

    default:
      break;
  }
});

// Keyboard activation for clickable cards/rows
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && ui.notifOpen) {
    ui.notifOpen = false;
    render();
    return;
  }
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const target = e.target.closest?.('[role="button"][data-action]');
  if (target && target.tagName !== 'BUTTON') {
    e.preventDefault();
    target.click();
  }
});

document.addEventListener('input', (e) => {
  const filterKey = e.target.getAttribute?.('data-filter');
  if (!filterKey || e.target.tagName === 'SELECT') return;
  ui.filters[filterKey] = e.target.value;
  render();
});

document.addEventListener('change', (e) => {
  const filterKey = e.target.getAttribute?.('data-filter');
  if (!filterKey || e.target.tagName !== 'SELECT') return;
  ui.filters[filterKey] = e.target.value;
  render();
});

// Subscribe to live notifications pushed from other devices/users
onLiveNotification((notif) => {
  showToast(`${notif.title}: ${notif.message}`, 'live');
  if (isDesktopNotifsEnabled() && typeof Notification !== 'undefined') {
    try {
      new Notification(`SplitMate — ${notif.title}`, {
        body: notif.message,
        icon: '/favicon.svg',
      });
    } catch {}
  }
});

// Boot application
subscribe(render);
initStore().then(() => {
  const cur = getCurrentUser();
  if (cur?.role === 'admin') ui.route = 'admin';
  render();
});
