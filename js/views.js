/**
 * SplitMate View Renderers
 * Pure HTML template generators driven by store data and UI filter state.
 */

import { renderBalanceBars, renderCategoryDonut } from './charts.js';
import {
  AVATAR_PALETTE,
  EXPENSE_CATEGORIES,
  esc,
  formatShortDate,
  getExpenseCategory,
  getGroupCategory,
  getInitials,
  icon,
} from './icons.js';
import {
  calculateGroupBalances,
  calculateUserOverview,
  formatMoney,
  getUserExpenseImpact,
} from './math.js';
import {
  getAllUserHistory,
  getGroupById,
  getGroupExpenses,
  getGroupHistory,
  getGroupRepayments,
  getState,
  getSyncInfo,
  getUserById,
  getUserDisplayName,
  isDesktopNotifsEnabled,
} from './store.js';

export function renderAvatar(user, size = 'sm') {
  const name = user?.name || user?.shortName || '?';
  const color = user?.avatarColor || '#0F766E';
  return `<span class="avatar avatar-${size}" style="background:${esc(color)}" title="${esc(name)}">${esc(getInitials(user?.shortName || name))}</span>`;
}

export function renderAvatarStack(memberIds, max = 4) {
  const shown = memberIds.slice(0, max);
  const extra = memberIds.length - shown.length;
  return `
    <div class="avatar-stack">
      ${shown.map((id) => renderAvatar(getUserById(id), 'xs')).join('')}
      ${extra > 0 ? `<span class="avatar avatar-xs avatar-more">+${extra}</span>` : ''}
    </div>
  `;
}

function renderBalanceBadge(balanceSantim, balanceDecimal) {
  if (balanceSantim > 0) {
    return `<span class="badge badge-positive tabular">${esc(formatMoney(balanceDecimal, { showSign: true, unit: 'ETB' }))}</span>`;
  }
  if (balanceSantim < 0) {
    return `<span class="badge badge-negative tabular">${esc(formatMoney(balanceDecimal, { showSign: true, unit: 'ETB' }))}</span>`;
  }
  return `<span class="badge badge-neutral">${icon('check', 13)} Settled</span>`;
}

function renderPayoutChips(receiverUser) {
  if (!receiverUser) return '';
  const cbe = receiverUser.cbeAccount?.trim();
  const telebirr = receiverUser.telebirrAccount?.trim();
  if (!cbe && !telebirr) {
    return `<span class="payout-empty">No CBE / Telebirr added yet</span>`;
  }
  return `
    <div class="payout-row">
      ${cbe ? `
        <button type="button" class="payout-chip cbe" data-action="copy-payout" data-label="${esc(`${receiverUser.shortName}'s CBE`)}" data-value="${esc(cbe)}" title="Copy CBE account number">
          <span>CBE: <strong>${esc(cbe)}</strong></span>
          ${icon('copy', 11)}
        </button>
      ` : ''}
      ${telebirr ? `
        <button type="button" class="payout-chip telebirr" data-action="copy-payout" data-label="${esc(`${receiverUser.shortName}'s Telebirr`)}" data-value="${esc(telebirr)}" title="Copy Telebirr number">
          <span>Telebirr: <strong>${esc(telebirr)}</strong></span>
          ${icon('copy', 11)}
        </button>
      ` : ''}
    </div>
  `;
}

function greetingText() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

// ============================================================================
// Auth Screen (Login / Register)
// ============================================================================

export function renderAuthView(authState) {
  const isRegister = authState.mode === 'register';
  const showPass = Boolean(authState.showPassword);

  return `
    <div class="auth-shell">
      <aside class="auth-showcase">
        <div>
          <div class="brand-mark">
            <span class="brand-logo">${icon('wallet', 20)}</span>
            <span>SplitMate</span>
          </div>
          <h2 class="auth-headline">Shared expenses,<br />zero confusion.</h2>
          <p class="auth-lead">
            Organize group bills for campus life, roommates, trips, and dining.
            Split equally or by custom amounts and instantly see who owes whom in Birr.
          </p>

          <div class="preview-card" aria-label="Proposal calculation preview">
            <div class="preview-card-header">
              <span><strong>University Friends</strong> · Total 1,200.00 Birr</span>
              <span class="badge" style="background:rgba(16,185,129,0.22);color:#a7f3d0;border-color:rgba(16,185,129,0.35);">400 ETB / each</span>
            </div>
            <div class="preview-rows">
              <div class="preview-row">
                <div class="preview-row-left">
                  <span class="avatar avatar-sm" style="background:#0f766e">N</span>
                  <div><strong>Nahum</strong><small>Paid 900 Birr · Groceries</small></div>
                </div>
                <strong class="tabular" style="color:#6ee7b7">+500.00 ETB</strong>
              </div>
              <div class="preview-row">
                <div class="preview-row-left">
                  <span class="avatar avatar-sm" style="background:#2563eb">D</span>
                  <div><strong>Dawit (Friend A)</strong><small>Paid 300 Birr · Transport</small></div>
                </div>
                <strong class="tabular" style="color:#fca5a5">−100.00 ETB</strong>
              </div>
              <div class="preview-row">
                <div class="preview-row-left">
                  <span class="avatar avatar-sm" style="background:#db2777">S</span>
                  <div><strong>Sara (Friend B)</strong><small>Paid 0 Birr</small></div>
                </div>
                <strong class="tabular" style="color:#fca5a5">−400.00 ETB</strong>
              </div>
            </div>
          </div>
        </div>

        <div class="auth-trust">
          <span>${icon('checkCircle', 15)} Equal &amp; custom splits</span>
          <span>${icon('checkCircle', 15)} Automatic debt simplification</span>
          <span>${icon('shield', 15)} Tracks only — never holds money</span>
        </div>
      </aside>

      <main class="auth-panel">
        <div class="auth-card">
          <div class="auth-card-brand">
            <div class="brand-mark">
              <span class="brand-logo">${icon('wallet', 20)}</span>
              <span>SplitMate</span>
            </div>
          </div>

          <h1>${isRegister ? 'Create your account' : 'Welcome back'}</h1>
          <p class="auth-sub">${isRegister ? 'Start organizing shared expenses in seconds.' : 'Sign in to view your groups and balances.'}</p>

          <div class="segmented" role="tablist" aria-label="Authentication mode">
            <button type="button" role="tab" aria-selected="${!isRegister}" class="${!isRegister ? 'active' : ''}" data-action="auth-mode" data-mode="login">Sign In</button>
            <button type="button" role="tab" aria-selected="${isRegister}" class="${isRegister ? 'active' : ''}" data-action="auth-mode" data-mode="register">Create Account</button>
          </div>

          ${authState.error ? `<div class="form-error" role="alert" style="margin-bottom:14px;">${icon('alertCircle', 16)}<span>${esc(authState.error)}</span></div>` : ''}

          <form id="auth-form" class="form-stack" novalidate>
            ${isRegister ? `
              <div class="field">
                <label for="auth-nickname">Nickname</label>
                <div class="input-wrap">
                  <span class="input-icon">${icon('user', 16)}</span>
                  <input id="auth-nickname" name="nickname" type="text" class="input has-icon" placeholder="e.g. Nahum, Abe, Sami" autocomplete="nickname" required />
                </div>
              </div>
            ` : ''}

            <div class="field">
              <label for="auth-email">Email Address</label>
              <div class="input-wrap">
                <span class="input-icon">${icon('mail', 16)}</span>
                <input id="auth-email" name="email" type="email" class="input has-icon" placeholder="you@example.com" value="${esc(authState.email || '')}" autocomplete="email" required />
              </div>
            </div>

            ${isRegister ? `
              <div class="form-row">
                <div class="field">
                  <label for="auth-cbe">CBE Account <span class="opt">Optional</span></label>
                  <input id="auth-cbe" name="cbeAccount" type="text" inputmode="numeric" class="input tabular" placeholder="1000xxxxxxxxx" />
                </div>
                <div class="field">
                  <label for="auth-telebirr">Telebirr <span class="opt">Optional</span></label>
                  <input id="auth-telebirr" name="telebirrAccount" type="tel" class="input tabular" placeholder="09xxxxxxxx" />
                </div>
              </div>
            ` : ''}

            <div class="field">
              <label for="auth-password">Password</label>
              <div class="input-wrap">
                <span class="input-icon">${icon('lock', 16)}</span>
                <input id="auth-password" name="password" type="${showPass ? 'text' : 'password'}" class="input has-icon has-action" placeholder="${isRegister ? 'At least 6 characters' : 'Enter your password'}" autocomplete="${isRegister ? 'new-password' : 'current-password'}" required />
                <button type="button" class="input-action" data-action="toggle-auth-pass" aria-label="${showPass ? 'Hide password' : 'Show password'}">
                  ${icon(showPass ? 'eyeOff' : 'eye', 16)}
                </button>
              </div>
            </div>

            ${isRegister ? `
              <div class="field">
                <label for="auth-confirm">Confirm Password</label>
                <div class="input-wrap">
                  <span class="input-icon">${icon('lock', 16)}</span>
                  <input id="auth-confirm" name="confirmPassword" type="${showPass ? 'text' : 'password'}" class="input has-icon" placeholder="Repeat password" autocomplete="new-password" required />
                </div>
              </div>
            ` : ''}

            <button type="submit" class="btn btn-primary btn-lg btn-block" style="margin-top:4px;">
              ${isRegister ? 'Create SplitMate Account' : 'Sign In'}
              ${icon('arrowRight', 17)}
            </button>
          </form>

          <div class="demo-box">
            <div class="demo-box-title">
              <span>Quick Demo Accounts</span>
              <span style="font-weight:500;text-transform:none;letter-spacing:0;">pw: demo1234</span>
            </div>
            <div class="demo-grid">
              <button type="button" class="demo-pill" data-action="demo-login" data-user-id="u-nahum">
                <span class="avatar avatar-sm" style="background:#0f766e">N</span>
                <div><strong>Nahum</strong><span>Owed money</span></div>
              </button>
              <button type="button" class="demo-pill" data-action="demo-login" data-user-id="u-dawit">
                <span class="avatar avatar-sm" style="background:#2563eb">D</span>
                <div><strong>Dawit (Friend A)</strong><span>Group organizer</span></div>
              </button>
              <button type="button" class="demo-pill" data-action="demo-login" data-user-id="u-sara">
                <span class="avatar avatar-sm" style="background:#db2777">S</span>
                <div><strong>Sara (Friend B)</strong><span>Owes balance</span></div>
              </button>
              <button type="button" class="demo-pill" data-action="demo-login" data-user-id="u-admin">
                <span class="avatar avatar-sm" style="background:#0f172a">A</span>
                <div><strong>System Admin</strong><span>Account console</span></div>
              </button>
            </div>
          </div>

          <p class="auth-disclaimer">
            Data is stored locally in your browser. SplitMate tracks &amp; calculates shared expenses; it does not collect, hold, or transfer money.
          </p>
        </div>
      </main>
    </div>
  `;
}

// ============================================================================
// Dashboard View
// ============================================================================

export function renderDashboardView(user) {
  const state = getState();
  const overview = calculateUserOverview(user.id, state.groups, state.expenses, state.repayments);
  const recentHistory = getAllUserHistory(user.id).slice(0, 6);

  const netPositive = overview.netBalance > 0;
  const netNegative = overview.netBalance < 0;
  const netHeadline = Math.abs(overview.netBalance) < 0.005
    ? 'All Settled'
    : formatMoney(overview.netBalance, { showSign: true, unit: 'ETB' });

  const statusLine = netPositive
    ? `${icon('arrowDownLeft', 15)} Overall, friends owe you ${formatMoney(overview.netBalance, { unit: 'Birr' })}`
    : netNegative
      ? `${icon('arrowUpRight', 15)} Overall, you owe ${formatMoney(Math.abs(overview.netBalance), { unit: 'Birr' })}`
      : `${icon('checkCircle', 15)} You have no outstanding net balance across groups`;

  return `
    <div class="page-header">
      <div>
        <h1>${greetingText()}, ${esc(user.shortName)}</h1>
        <p>Here is your shared expense summary across ${overview.groupCount} ${overview.groupCount === 1 ? 'group' : 'groups'}.</p>
      </div>
      <div class="header-actions">
        <button type="button" class="btn btn-secondary" data-action="open-join-group">
          ${icon('key', 16)} Join with Code
        </button>
        <button type="button" class="btn btn-primary" data-action="open-add-expense">
          ${icon('plus', 17)} Add Expense
        </button>
      </div>
    </div>

    <section class="hero-card" aria-label="Overall balance summary">
      <div class="hero-top">
        <div>
          <div class="hero-label">Overall Net Balance</div>
          <div class="hero-amount tabular">${esc(netHeadline)}</div>
          <div class="hero-status">${statusLine}</div>
        </div>
        <div class="hero-actions">
          <button type="button" class="btn btn-hero" data-action="open-add-expense">
            ${icon('plus', 16)} Record Expense
          </button>
          <button type="button" class="btn btn-hero-glass" data-action="navigate" data-route="settle">
            ${icon('repeat', 16)} Settle Up
          </button>
        </div>
      </div>

      <div class="hero-metrics">
        <div class="hero-stat">
          <div class="hero-stat-label">${icon('arrowDownLeft', 14)} You are owed</div>
          <div class="hero-stat-value tabular pos">${esc(formatMoney(overview.owedToYou, { unit: 'ETB' }))}</div>
        </div>
        <div class="hero-stat">
          <div class="hero-stat-label">${icon('arrowUpRight', 14)} You owe</div>
          <div class="hero-stat-value tabular neg">${esc(formatMoney(overview.youOwe, { unit: 'ETB' }))}</div>
        </div>
        <div class="hero-stat">
          <div class="hero-stat-label">${icon('receipt', 14)} Total group spend</div>
          <div class="hero-stat-value tabular">${esc(formatMoney(overview.totalGroupSpending, { unit: 'ETB' }))}</div>
        </div>
      </div>
    </section>

    <div class="bento-grid">
      <section class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">My Groups</h2>
            <p class="card-subtitle">Click any group to view splits &amp; balances</p>
          </div>
          <div style="display:flex;gap:6px;">
            <button type="button" class="btn btn-ghost btn-sm" data-action="navigate" data-route="groups">View all</button>
            <button type="button" class="btn btn-soft btn-sm" data-action="open-create-group">${icon('plus', 14)} New</button>
          </div>
        </div>

        ${overview.groupSummaries.length === 0 ? `
          <div class="empty-state">
            <div class="empty-icon">${icon('users', 24)}</div>
            <h3>No groups yet</h3>
            <p>Create your first expense group or join an existing one with an invite code.</p>
            <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;">
              <button type="button" class="btn btn-primary btn-sm" data-action="open-create-group">Create Group</button>
              <button type="button" class="btn btn-secondary btn-sm" data-action="open-join-group">Join with Code</button>
            </div>
          </div>
        ` : `
          <div class="group-list">
            ${overview.groupSummaries.map((s) => {
              const cat = getGroupCategory(s.group.category);
              const balCls = s.userBalanceSantim > 0 ? 'amt-pos' : s.userBalanceSantim < 0 ? 'amt-neg' : 'amt-zero';
              return `
                <div class="group-row" role="button" tabindex="0" data-action="open-group" data-group-id="${esc(s.group.id)}">
                  <div class="group-icon" style="background:${cat.bg};color:${cat.color}">${icon(cat.icon, 20)}</div>
                  <div class="group-row-main">
                    <strong>${esc(s.group.name)}</strong>
                    <span>${s.group.memberIds.length} members · ${esc(formatMoney(s.totalExpenses, { unit: 'Birr', decimals: 0 }))} total · Code ${esc(s.group.inviteCode)}</span>
                  </div>
                  <div class="group-row-right">
                    <span class="amt tabular ${balCls}">
                      ${s.userBalanceSantim === 0 ? 'Settled' : esc(formatMoney(s.userBalance, { showSign: true, unit: 'ETB' }))}
                    </span>
                    <span style="font-size:0.72rem;color:var(--text-muted);">
                      ${s.userBalanceSantim > 0 ? 'owed to you' : s.userBalanceSantim < 0 ? 'you owe' : 'all clear'}
                    </span>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        `}
      </section>

      <section class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Spending by Category</h2>
            <p class="card-subtitle">Across all your active groups</p>
          </div>
          <span class="badge badge-brand">${icon('chart', 13)} Birr</span>
        </div>
        ${renderCategoryDonut(overview.categoryTotals)}
      </section>
    </div>

    <section class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Recent Activity</h2>
          <p class="card-subtitle">Latest shared expenses and recorded repayments</p>
        </div>
        <button type="button" class="btn btn-ghost btn-sm" data-action="navigate" data-route="activity">Full history ${icon('arrowRight', 14)}</button>
      </div>
      ${renderTransactionList(recentHistory, user, { showGroupName: true, compactActions: true })}
    </section>
  `;
}

// ============================================================================
// Groups Directory View
// ============================================================================

export function renderGroupsView(user, filters) {
  const state = getState();
  const overview = calculateUserOverview(user.id, state.groups, state.expenses, state.repayments);
  const query = (filters.groupSearch || '').trim().toLowerCase();
  const statusFilter = filters.groupFilter || 'all';

  const items = overview.groupSummaries.filter((s) => {
    if (query) {
      const hay = `${s.group.name} ${s.group.description} ${s.group.inviteCode}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    if (statusFilter === 'owed' && s.userBalanceSantim <= 0) return false;
    if (statusFilter === 'owe' && s.userBalanceSantim >= 0) return false;
    if (statusFilter === 'settled' && !s.isSettled) return false;
    return true;
  });

  return `
    <div class="page-header">
      <div>
        <h1>My Groups</h1>
        <p>Create groups, invite friends with a code, and track every shared bill.</p>
      </div>
      <div class="header-actions">
        <button type="button" class="btn btn-secondary" data-action="open-join-group">${icon('key', 16)} Join by Code</button>
        <button type="button" class="btn btn-primary" data-action="open-create-group">${icon('plus', 17)} New Group</button>
      </div>
    </div>

    <div class="filter-bar">
      <div class="search-box">
        <span class="input-icon">${icon('search', 16)}</span>
        <input type="search" class="input has-icon" placeholder="Search groups or invite code..." value="${esc(filters.groupSearch || '')}" data-filter="groupSearch" />
      </div>
      <div class="chip-row" role="group" aria-label="Filter groups">
        <button type="button" class="filter-chip ${statusFilter === 'all' ? 'active' : ''}" data-action="set-group-filter" data-value="all">All (${overview.groupSummaries.length})</button>
        <button type="button" class="filter-chip ${statusFilter === 'owed' ? 'active' : ''}" data-action="set-group-filter" data-value="owed">Owed to me</button>
        <button type="button" class="filter-chip ${statusFilter === 'owe' ? 'active' : ''}" data-action="set-group-filter" data-value="owe">I owe</button>
        <button type="button" class="filter-chip ${statusFilter === 'settled' ? 'active' : ''}" data-action="set-group-filter" data-value="settled">Settled</button>
      </div>
    </div>

    ${items.length === 0 ? `
      <div class="card">
        <div class="empty-state">
          <div class="empty-icon">${icon('users', 26)}</div>
          <h3>${overview.groupSummaries.length === 0 ? 'Create your first group' : 'No matching groups'}</h3>
          <p>${overview.groupSummaries.length === 0 ? 'Tip: try joining the sample trip group with invite code TRIP-881!' : 'Try clearing your search or switching filters.'}</p>
          <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;">
            <button type="button" class="btn btn-primary" data-action="open-create-group">Create Group</button>
            <button type="button" class="btn btn-secondary" data-action="open-join-group">Join with Code</button>
          </div>
        </div>
      </div>
    ` : `
      <div class="groups-grid">
        ${items.map((s) => {
          const cat = getGroupCategory(s.group.category);
          const isCreator = s.group.creatorId === user.id;
          return `
            <article class="group-card" role="button" tabindex="0" data-action="open-group" data-group-id="${esc(s.group.id)}">
              <div class="group-card-top">
                <div class="group-icon" style="background:${cat.bg};color:${cat.color}">${icon(cat.icon, 22)}</div>
                <div class="group-card-info">
                  <h3>${esc(s.group.name)}</h3>
                  <p>${esc(s.group.description || 'Shared expenses group')}</p>
                </div>
              </div>

              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                ${renderAvatarStack(s.group.memberIds, 4)}
                <button type="button" class="code-chip" data-action="copy-code" data-code="${esc(s.group.inviteCode)}" title="Copy invite code">
                  ${icon('copy', 12)} ${esc(s.group.inviteCode)}
                </button>
              </div>

              <div class="group-card-foot">
                <div class="group-spent">
                  <span>Total spent ${isCreator ? '· Organizer' : ''}</span>
                  <strong class="tabular">${esc(formatMoney(s.totalExpenses, { unit: 'ETB' }))}</strong>
                </div>
                ${renderBalanceBadge(s.userBalanceSantim, s.userBalance)}
              </div>
            </article>
          `;
        }).join('')}
      </div>
    `}
  `;
}

// ============================================================================
// Group Detail View
// ============================================================================

export function renderGroupDetailView(user, groupId, filters) {
  const group = getGroupById(groupId);
  if (!group || !group.memberIds.includes(user.id)) {
    return `
      <div class="card">
        <div class="empty-state">
          <div class="empty-icon">${icon('alertCircle', 24)}</div>
          <h3>Group not available</h3>
          <p>This group may not exist or you are not a member.</p>
          <button type="button" class="btn btn-primary" data-action="navigate" data-route="groups">Back to Groups</button>
        </div>
      </div>
    `;
  }

  const cat = getGroupCategory(group.category);
  const isCreator = group.creatorId === user.id;
  const expenses = getGroupExpenses(group.id);
  const repayments = getGroupRepayments(group.id);
  const history = getGroupHistory(group.id);
  const calc = calculateGroupBalances(group.memberIds, expenses, repayments);
  const myBal = calc.members[user.id] || { paid: 0, share: 0, balance: 0, balanceSantim: 0 };
  const activeTab = filters.groupTab || 'expenses';

  let tabContent = '';

  if (activeTab === 'expenses') {
    const expCatFilter = filters.expenseCat || 'all';
    const filteredExps = expenses.filter((e) => expCatFilter === 'all' || e.category === expCatFilter);

    tabContent = `
      <div class="filter-bar" style="margin-bottom:14px;">
        <div class="chip-row">
          <button type="button" class="filter-chip ${expCatFilter === 'all' ? 'active' : ''}" data-action="set-expense-cat" data-value="all">All (${expenses.length})</button>
          ${EXPENSE_CATEGORIES.map((c) => {
            const count = expenses.filter((e) => e.category === c.id).length;
            if (count === 0) return '';
            return `<button type="button" class="filter-chip ${expCatFilter === c.id ? 'active' : ''}" data-action="set-expense-cat" data-value="${c.id}">${esc(c.label)} (${count})</button>`;
          }).join('')}
        </div>
      </div>
      <div class="card">
        ${filteredExps.length === 0 ? `
          <div class="empty-state">
            <div class="empty-icon">${icon('receipt', 24)}</div>
            <h3>No expenses recorded yet</h3>
            <p>Add the first shared expense for ${esc(group.name)} to start calculating balances.</p>
            <button type="button" class="btn btn-primary btn-sm" data-action="open-add-expense" data-group-id="${esc(group.id)}">${icon('plus', 15)} Add Expense</button>
          </div>
        ` : renderTransactionList(filteredExps.map((e) => ({ kind: 'expense', ...e })), user, { showGroupName: false })}
      </div>
    `;
  } else if (activeTab === 'balances') {
    tabContent = `
      <div class="bento-grid" style="margin-bottom:18px;">
        <section class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Member Balances</h2>
              <p class="card-subtitle">Positive (+) should receive · Negative (−) owes</p>
            </div>
            <span class="badge ${calc.isSettled ? 'badge-positive' : 'badge-warning'}">
              ${calc.isSettled ? `${icon('check', 12)} All Settled` : 'Outstanding'}
            </span>
          </div>
          ${renderBalanceBars(group.memberIds, calc.members, getUserById)}
        </section>

        <section class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Who Owes Whom</h2>
              <p class="card-subtitle">Minimum transfers to settle this group</p>
            </div>
          </div>
          ${calc.settlements.length === 0 ? `
            <div class="empty-state" style="padding:20px 10px;">
              <div class="empty-icon" style="background:var(--positive-bg);color:var(--positive);border-color:var(--positive-border);">${icon('checkCircle', 24)}</div>
              <h3>All settled up!</h3>
              <p style="margin-bottom:0;">Every member's balance in this group is 0.00 ETB.</p>
            </div>
          ` : `
            <div class="settlement-list">
              ${calc.settlements.map((s) => {
                const fromUser = getUserById(s.fromUserId);
                const toUser = getUserById(s.toUserId);
                const hl = s.fromUserId === user.id ? 'highlight-owe' : s.toUserId === user.id ? 'highlight-owed' : '';
                return `
                  <div class="settlement-card ${hl}">
                    <div class="settlement-flow">
                      ${renderAvatar(fromUser, 'sm')}
                      <span class="settlement-arrow">${icon('arrowRight', 14)}</span>
                      ${renderAvatar(toUser, 'sm')}
                      <div class="settlement-text">
                        <strong>${esc(fromUser?.shortName)} pays ${esc(toUser?.shortName)}</strong>
                        <span>Suggested repayment</span>
                        ${renderPayoutChips(toUser)}
                      </div>
                    </div>
                    <div class="settlement-right">
                      <span class="settlement-amount tabular">${esc(formatMoney(s.amount, { unit: 'ETB' }))}</span>
                      <button type="button" class="btn btn-soft btn-sm"
                        data-action="open-repayment"
                        data-group-id="${esc(group.id)}"
                        data-from="${esc(s.fromUserId)}"
                        data-to="${esc(s.toUserId)}"
                        data-amount="${s.amount.toFixed(2)}">
                        Record
                      </button>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          `}
        </section>
      </div>

      <section class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Complete Balance Ledger</h2>
            <p class="card-subtitle">Paid − Share + Repaid Sent − Repaid Received = Net Balance</p>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" data-action="open-repayment" data-group-id="${esc(group.id)}">
            ${icon('repeat', 14)} Record Repayment
          </button>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Member</th>
                <th class="num">Paid</th>
                <th class="num">Share</th>
                <th class="num">Repaid (Net)</th>
                <th class="num">Balance</th>
              </tr>
            </thead>
            <tbody>
              ${group.memberIds.map((uid) => {
                const m = getUserById(uid);
                const info = calc.members[uid] || { paid: 0, share: 0, repaidSent: 0, repaidReceived: 0, balance: 0, balanceSantim: 0 };
                const repaidNet = Number((info.repaidSent - info.repaidReceived).toFixed(2));
                const balCls = info.balanceSantim > 0 ? 'amt-pos' : info.balanceSantim < 0 ? 'amt-neg' : 'amt-zero';
                return `
                  <tr>
                    <td>
                      <div class="member-cell">
                        ${renderAvatar(m, 'sm')}
                        <div>
                          <strong>${esc(m?.name || 'Member')}</strong>
                          ${uid === user.id ? '<span class="badge badge-brand" style="margin-left:6px;padding:1px 7px;font-size:0.68rem;">You</span>' : ''}
                        </div>
                      </div>
                    </td>
                    <td class="num">${esc(formatMoney(info.paid, { unit: 'ETB' }))}</td>
                    <td class="num">${esc(formatMoney(info.share, { unit: 'ETB' }))}</td>
                    <td class="num">${repaidNet === 0 ? '—' : esc(formatMoney(repaidNet, { showSign: true, unit: 'ETB' }))}</td>
                    <td class="num ${balCls}" style="font-weight:800;">
                      ${info.balanceSantim === 0 ? 'Settled (0.00)' : esc(formatMoney(info.balance, { showSign: true, unit: 'ETB' }))}
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      </section>
    `;
  } else if (activeTab === 'history') {
    const hFilter = filters.groupHistoryFilter || 'all';
    const items = history.filter((item) => hFilter === 'all' || item.kind === hFilter);
    tabContent = `
      <div class="filter-bar" style="margin-bottom:14px;">
        <div class="chip-row">
          <button type="button" class="filter-chip ${hFilter === 'all' ? 'active' : ''}" data-action="set-group-history-filter" data-value="all">All (${history.length})</button>
          <button type="button" class="filter-chip ${hFilter === 'expense' ? 'active' : ''}" data-action="set-group-history-filter" data-value="expense">Expenses (${expenses.length})</button>
          <button type="button" class="filter-chip ${hFilter === 'repayment' ? 'active' : ''}" data-action="set-group-history-filter" data-value="repayment">Repayments (${repayments.length})</button>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" data-action="open-repayment" data-group-id="${esc(group.id)}">${icon('repeat', 14)} Record Repayment</button>
      </div>
      <div class="card">
        ${renderTransactionList(items, user, { showGroupName: false })}
      </div>
    `;
  } else if (activeTab === 'members') {
    tabContent = `
      <section class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Group Members (${group.memberIds.length})</h2>
            <p class="card-subtitle">Share invite code <strong>${esc(group.inviteCode)}</strong> so friends can join directly.</p>
          </div>
          ${isCreator ? `<button type="button" class="btn btn-primary btn-sm" data-action="open-add-member" data-group-id="${esc(group.id)}">${icon('userPlus', 15)} Add Member</button>` : ''}
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Member</th>
                <th>Role</th>
                <th class="num">Total Paid</th>
                <th class="num">Balance</th>
                ${isCreator ? '<th class="num">Action</th>' : ''}
              </tr>
            </thead>
            <tbody>
              ${group.memberIds.map((uid) => {
                const m = getUserById(uid);
                const info = calc.members[uid] || { paid: 0, balance: 0, balanceSantim: 0 };
                const isGroupCreator = uid === group.creatorId;
                return `
                  <tr>
                    <td>
                      <div class="member-cell">
                        ${renderAvatar(m, 'sm')}
                        <div>
                          <strong>${esc(m?.name || 'Member')}</strong>
                          <div style="font-size:0.76rem;color:var(--text-muted);">${esc(m?.email || '')}</div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <span class="badge ${isGroupCreator ? 'badge-brand' : 'badge-neutral'}">
                        ${isGroupCreator ? 'Organizer' : 'Member'}
                      </span>
                    </td>
                    <td class="num">${esc(formatMoney(info.paid, { unit: 'ETB' }))}</td>
                    <td class="num">${renderBalanceBadge(info.balanceSantim, info.balance)}</td>
                    ${isCreator ? `
                      <td class="num">
                        ${isGroupCreator ? '<span style="font-size:0.76rem;color:var(--text-muted);">—</span>' : `
                          <button type="button" class="btn btn-danger-ghost btn-sm" data-action="remove-member" data-group-id="${esc(group.id)}" data-user-id="${esc(uid)}" ${info.balanceSantim !== 0 ? 'disabled title="Settle balance before removing"' : ''}>
                            Remove
                          </button>
                        `}
                      </td>
                    ` : ''}
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      </section>
    `;
  }

  return `
    <div style="margin-bottom:14px;">
      <button type="button" class="btn btn-ghost btn-sm" data-action="navigate" data-route="groups">
        ${icon('arrowLeft', 15)} Back to Groups
      </button>
    </div>

    <section class="group-hero">
      <div class="group-hero-top">
        <div class="group-hero-title">
          <div class="group-icon" style="background:${cat.bg};color:${cat.color};width:52px;height:52px;">${icon(cat.icon, 25)}</div>
          <div>
            <h1>${esc(group.name)}</h1>
            <p>${esc(group.description || 'Shared expense group')}</p>
            <div class="group-meta-pills">
              <button type="button" class="code-chip" data-action="copy-code" data-code="${esc(group.inviteCode)}" title="Click to copy invite code">
                ${icon('copy', 13)} Code: ${esc(group.inviteCode)}
              </button>
              <span class="badge badge-neutral">${icon('users', 12)} ${group.memberIds.length} members</span>
              <span class="badge ${calc.isSettled ? 'badge-positive' : 'badge-warning'}">${calc.isSettled ? 'Settled' : 'Active balances'}</span>
            </div>
          </div>
        </div>
        <div class="header-actions">
          ${isCreator ? `
            <button type="button" class="btn btn-secondary btn-sm" data-action="open-edit-group" data-group-id="${esc(group.id)}">${icon('edit', 14)} Edit</button>
            <button type="button" class="btn btn-secondary btn-sm" data-action="open-add-member" data-group-id="${esc(group.id)}">${icon('userPlus', 14)} Add Member</button>
          ` : ''}
          <button type="button" class="btn btn-soft btn-sm" data-action="open-repayment" data-group-id="${esc(group.id)}">${icon('repeat', 14)} Settle Up</button>
          <button type="button" class="btn btn-primary btn-sm" data-action="open-add-expense" data-group-id="${esc(group.id)}">${icon('plus', 15)} Add Expense</button>
        </div>
      </div>
    </section>

    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-label">Total Expenses ${icon('receipt', 14)}</div>
        <div class="kpi-value tabular">${esc(formatMoney(calc.totalExpenses, { unit: 'ETB' }))}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Your Balance ${icon('wallet', 14)}</div>
        <div class="kpi-value tabular ${myBal.balanceSantim > 0 ? 'amt-pos' : myBal.balanceSantim < 0 ? 'amt-neg' : 'amt-zero'}">
          ${myBal.balanceSantim === 0 ? 'Settled' : esc(formatMoney(myBal.balance, { showSign: true, unit: 'ETB' }))}
        </div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Your Share ${icon('chart', 14)}</div>
        <div class="kpi-value tabular">${esc(formatMoney(myBal.share, { unit: 'ETB' }))}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Repayments Tracked ${icon('repeat', 14)}</div>
        <div class="kpi-value tabular">${esc(formatMoney(calc.totalRepayments, { unit: 'ETB' }))}</div>
      </div>
    </div>

    <div class="tabs" role="tablist" aria-label="Group sections">
      <button type="button" role="tab" aria-selected="${activeTab === 'expenses'}" class="tab-btn ${activeTab === 'expenses' ? 'active' : ''}" data-action="set-group-tab" data-tab="expenses">
        ${icon('receipt', 16)} Expenses (${expenses.length})
      </button>
      <button type="button" role="tab" aria-selected="${activeTab === 'balances'}" class="tab-btn ${activeTab === 'balances' ? 'active' : ''}" data-action="set-group-tab" data-tab="balances">
        ${icon('repeat', 16)} Balances &amp; Settle Up
      </button>
      <button type="button" role="tab" aria-selected="${activeTab === 'history'}" class="tab-btn ${activeTab === 'history' ? 'active' : ''}" data-action="set-group-tab" data-tab="history">
        ${icon('activity', 16)} History (${history.length})
      </button>
      <button type="button" role="tab" aria-selected="${activeTab === 'members'}" class="tab-btn ${activeTab === 'members' ? 'active' : ''}" data-action="set-group-tab" data-tab="members">
        ${icon('users', 16)} Members (${group.memberIds.length})
      </button>
    </div>

    ${tabContent}
  `;
}

// ============================================================================
// Settle Up Center View
// ============================================================================

export function renderSettleUpView(user) {
  const state = getState();
  const overview = calculateUserOverview(user.id, state.groups, state.expenses, state.repayments);

  const youOweList = [];
  const owedToYouList = [];
  const othersList = [];

  for (const s of overview.groupSummaries) {
    for (const tr of s.settlements) {
      const entry = { group: s.group, ...tr };
      if (tr.fromUserId === user.id) youOweList.push(entry);
      else if (tr.toUserId === user.id) owedToYouList.push(entry);
      else othersList.push(entry);
    }
  }

  const renderSettlementCard = (tr, highlightCls = '') => {
    const fromUser = getUserById(tr.fromUserId);
    const toUser = getUserById(tr.toUserId);
    return `
      <div class="settlement-card ${highlightCls}">
        <div class="settlement-flow">
          ${renderAvatar(fromUser, 'md')}
          <span class="settlement-arrow">${icon('arrowRight', 15)}</span>
          ${renderAvatar(toUser, 'md')}
          <div class="settlement-text">
            <strong>${esc(fromUser?.id === user.id ? 'You' : fromUser?.shortName)} → ${esc(toUser?.id === user.id ? 'You' : toUser?.shortName)}</strong>
            <span>In ${esc(tr.group.name)}</span>
            ${renderPayoutChips(toUser)}
          </div>
        </div>
        <div class="settlement-right">
          <span class="settlement-amount tabular ${highlightCls === 'highlight-owe' ? 'amt-neg' : highlightCls === 'highlight-owed' ? 'amt-pos' : ''}">
            ${esc(formatMoney(tr.amount, { unit: 'ETB' }))}
          </span>
          <button type="button" class="btn btn-primary btn-sm"
            data-action="open-repayment"
            data-group-id="${esc(tr.group.id)}"
            data-from="${esc(tr.fromUserId)}"
            data-to="${esc(tr.toUserId)}"
            data-amount="${tr.amount.toFixed(2)}">
            Record Repayment
          </button>
        </div>
      </div>
    `;
  };

  return `
    <div class="page-header">
      <div>
        <h1>Settle Up</h1>
        <p>Track pending repayments and keep every group balanced.</p>
      </div>
      <div class="header-actions">
        <button type="button" class="btn btn-primary" data-action="open-repayment">
          ${icon('repeat', 16)} Record Custom Repayment
        </button>
      </div>
    </div>

    <div class="notice-banner">
      ${icon('info', 18)}
      <span><strong>Reminder:</strong> SplitMate records repayments you complete in person or outside the app. It does not collect, hold, or transfer money.</span>
    </div>

    <div class="kpi-grid" style="grid-template-columns:repeat(3,minmax(0,1fr));">
      <div class="kpi-card">
        <div class="kpi-label">Total You Owe ${icon('arrowUpRight', 14)}</div>
        <div class="kpi-value tabular ${overview.youOwe > 0 ? 'amt-neg' : 'amt-zero'}">${esc(formatMoney(overview.youOwe, { unit: 'ETB' }))}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Total Owed to You ${icon('arrowDownLeft', 14)}</div>
        <div class="kpi-value tabular ${overview.owedToYou > 0 ? 'amt-pos' : 'amt-zero'}">${esc(formatMoney(overview.owedToYou, { unit: 'ETB' }))}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Pending Transfers ${icon('repeat', 14)}</div>
        <div class="kpi-value tabular">${overview.pendingSettlementsCount}</div>
      </div>
    </div>

    ${(youOweList.length === 0 && owedToYouList.length === 0 && othersList.length === 0) ? `
      <div class="card">
        <div class="empty-state">
          <div class="empty-icon" style="background:var(--positive-bg);color:var(--positive);border-color:var(--positive-border);">${icon('checkCircle', 28)}</div>
          <h3>Everything is settled!</h3>
          <p>There are no outstanding balances across any of your groups right now.</p>
        </div>
      </div>
    ` : `
      <div class="form-stack" style="gap:20px;">
        ${youOweList.length > 0 ? `
          <section class="card">
            <div class="card-header">
              <div><h2 class="card-title">You Owe (${youOweList.length})</h2><p class="card-subtitle">Repayments you should pay to settle up</p></div>
            </div>
            <div class="settlement-list">${youOweList.map((tr) => renderSettlementCard(tr, 'highlight-owe')).join('')}</div>
          </section>
        ` : ''}

        ${owedToYouList.length > 0 ? `
          <section class="card">
            <div class="card-header">
              <div><h2 class="card-title">Owed to You (${owedToYouList.length})</h2><p class="card-subtitle">Record once a friend pays you back</p></div>
            </div>
            <div class="settlement-list">${owedToYouList.map((tr) => renderSettlementCard(tr, 'highlight-owed')).join('')}</div>
          </section>
        ` : ''}

        ${othersList.length > 0 ? `
          <section class="card">
            <div class="card-header">
              <div><h2 class="card-title">Other Group Settlements (${othersList.length})</h2><p class="card-subtitle">Suggested repayments between other members in your groups</p></div>
            </div>
            <div class="settlement-list">${othersList.map((tr) => renderSettlementCard(tr)).join('')}</div>
          </section>
        ` : ''}
      </div>
    `}
  `;
}

// ============================================================================
// Global Activity / Transaction History View
// ============================================================================

export function renderActivityView(user, filters) {
  const state = getState();
  const userGroups = state.groups.filter((g) => g.memberIds.includes(user.id));
  const allItems = getAllUserHistory(user.id);

  const query = (filters.activitySearch || '').trim().toLowerCase();
  const typeFilter = filters.activityType || 'all';
  const groupFilter = filters.activityGroup || 'all';

  const filtered = allItems.filter((item) => {
    if (typeFilter !== 'all' && item.kind !== typeFilter) return false;
    if (groupFilter !== 'all' && item.groupId !== groupFilter) return false;
    if (query) {
      const gName = getGroupById(item.groupId)?.name || '';
      const text = item.kind === 'expense'
        ? `${item.description} ${item.category} ${getUserDisplayName(item.payerId)} ${gName} ${item.notes || ''}`
        : `repayment ${getUserDisplayName(item.fromUserId)} ${getUserDisplayName(item.toUserId)} ${gName} ${item.note || ''}`;
      if (!text.toLowerCase().includes(query)) return false;
    }
    return true;
  });

  return `
    <div class="page-header">
      <div>
        <h1>Transaction History</h1>
        <p>Chronological record of all expenses and repayments across your groups.</p>
      </div>
      <div class="header-actions">
        <button type="button" class="btn btn-secondary" data-action="export-csv" ${allItems.length === 0 ? 'disabled' : ''}>
          ${icon('download', 16)} Export CSV
        </button>
        <button type="button" class="btn btn-primary" data-action="open-add-expense">
          ${icon('plus', 16)} Add Expense
        </button>
      </div>
    </div>

    <div class="filter-bar">
      <div class="search-box">
        <span class="input-icon">${icon('search', 16)}</span>
        <input type="search" class="input has-icon" placeholder="Search descriptions, people, notes..." value="${esc(filters.activitySearch || '')}" data-filter="activitySearch" />
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
        <select class="select" style="width:auto;min-width:160px;" data-filter="activityGroup" aria-label="Filter by group">
          <option value="all" ${groupFilter === 'all' ? 'selected' : ''}>All groups</option>
          ${userGroups.map((g) => `<option value="${esc(g.id)}" ${groupFilter === g.id ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}
        </select>
        <div class="chip-row">
          <button type="button" class="filter-chip ${typeFilter === 'all' ? 'active' : ''}" data-action="set-activity-type" data-value="all">All</button>
          <button type="button" class="filter-chip ${typeFilter === 'expense' ? 'active' : ''}" data-action="set-activity-type" data-value="expense">Expenses</button>
          <button type="button" class="filter-chip ${typeFilter === 'repayment' ? 'active' : ''}" data-action="set-activity-type" data-value="repayment">Repayments</button>
        </div>
      </div>
    </div>

    <div class="card">
      ${renderTransactionList(filtered, user, { showGroupName: true })}
    </div>
  `;
}

// ============================================================================
// Reusable Transaction List Renderer
// ============================================================================

export function renderTransactionList(items, user, opts = {}) {
  const { showGroupName = false, compactActions = false } = opts;
  if (!items || items.length === 0) {
    return `
      <div class="empty-state" style="padding:28px 16px;">
        <div class="empty-icon">${icon('activity', 22)}</div>
        <h3>No transactions found</h3>
        <p style="margin-bottom:0;">Expenses and repayments matching your filters will appear here.</p>
      </div>
    `;
  }

  return `
    <div class="tx-list">
      ${items.map((item) => {
        const groupName = getGroupById(item.groupId)?.name || 'Group';

        if (item.kind === 'expense') {
          const cat = getExpenseCategory(item.category);
          const impact = getUserExpenseImpact(item, user.id);
          const payerName = item.payerId === user.id ? 'You' : getUserDisplayName(item.payerId);
          const canEdit = item.createdBy === user.id;

          let impactHtml = '<span class="tx-impact amt-zero">Not involved</span>';
          if (impact.net > 0) impactHtml = `<span class="tx-impact amt-pos tabular">You lent ${esc(formatMoney(impact.net, { unit: 'ETB' }))}</span>`;
          else if (impact.net < 0) impactHtml = `<span class="tx-impact amt-neg tabular">You owe ${esc(formatMoney(Math.abs(impact.net), { unit: 'ETB' }))}</span>`;
          else if (impact.involved) impactHtml = `<span class="tx-impact amt-zero">Even</span>`;

          return `
            <div class="tx-item" role="button" tabindex="0" data-action="view-expense" data-expense-id="${esc(item.id)}">
              <div class="tx-icon" style="background:${cat.bg};color:${cat.color}">${icon(cat.icon, 19)}</div>
              <div class="tx-main">
                <div class="tx-title">
                  <span>${esc(item.description)}</span>
                  <span class="badge badge-neutral" style="padding:2px 7px;font-size:0.68rem;">${item.splitType === 'custom' ? 'Custom' : 'Equal'}</span>
                </div>
                <div class="tx-meta">
                  Paid by <strong>${esc(payerName)}</strong> · ${formatShortDate(item.date)}${showGroupName ? ` · ${esc(groupName)}` : ''}
                </div>
              </div>
              <div class="tx-right">
                <div class="tx-amount tabular">${esc(formatMoney(item.amount, { unit: 'ETB' }))}</div>
                ${impactHtml}
              </div>
              ${!compactActions && canEdit ? `
                <div class="tx-actions">
                  <button type="button" class="icon-btn" data-action="edit-expense" data-expense-id="${esc(item.id)}" title="Edit expense" aria-label="Edit ${esc(item.description)}">
                    ${icon('edit', 15)}
                  </button>
                  <button type="button" class="icon-btn" style="color:var(--negative);" data-action="delete-expense" data-expense-id="${esc(item.id)}" title="Delete expense" aria-label="Delete ${esc(item.description)}">
                    ${icon('trash', 15)}
                  </button>
                </div>
              ` : ''}
            </div>
          `;
        }

        // Repayment row
        const fromName = item.fromUserId === user.id ? 'You' : getUserDisplayName(item.fromUserId);
        const toName = item.toUserId === user.id ? 'You' : getUserDisplayName(item.toUserId);
        const group = getGroupById(item.groupId);
        const canDeleteRep = item.recordedBy === user.id || group?.creatorId === user.id;

        return `
          <div class="tx-item">
            <div class="tx-icon" style="background:var(--positive-bg);color:var(--positive)">${icon('repeat', 19)}</div>
            <div class="tx-main">
              <div class="tx-title">
                <span>${esc(fromName)} paid ${esc(toName)}</span>
                <span class="badge badge-positive" style="padding:2px 7px;font-size:0.68rem;">Repayment</span>
              </div>
              <div class="tx-meta">
                ${formatShortDate(item.date)}${showGroupName ? ` · ${esc(groupName)}` : ''}${item.note ? ` · ${esc(item.note)}` : ''}
              </div>
            </div>
            <div class="tx-right">
              <div class="tx-amount tabular amt-pos">${esc(formatMoney(item.amount, { unit: 'ETB' }))}</div>
              <span class="tx-impact amt-zero">Recorded</span>
            </div>
            ${!compactActions && canDeleteRep ? `
              <div class="tx-actions">
                <button type="button" class="icon-btn" style="color:var(--negative);" data-action="delete-repayment" data-repayment-id="${esc(item.id)}" title="Remove repayment record" aria-label="Delete repayment">
                  ${icon('trash', 15)}
                </button>
              </div>
            ` : ''}
          </div>
        `;
      }).join('')}
    </div>
  `;
}

// ============================================================================
// Profile & Settings View
// ============================================================================

export function renderProfileView(user) {
  const state = getState();
  const groupCount = state.groups.filter((g) => g.memberIds.includes(user.id)).length;
  const recordedExpenses = state.expenses.filter((e) => e.createdBy === user.id).length;
  const recordedRepayments = state.repayments.filter((r) => r.recordedBy === user.id).length;

  return `
    <div class="page-header">
      <div>
        <h1>Profile &amp; Settings</h1>
        <p>Manage your account details, avatar color, password, and demo data.</p>
      </div>
      <div class="header-actions">
        <button type="button" class="btn btn-danger-ghost" data-action="logout">${icon('logOut', 16)} Sign Out</button>
      </div>
    </div>

    <div class="profile-grid">
      <section class="card">
        <div class="card-header">
          <div style="display:flex;align-items:center;gap:14px;">
            ${renderAvatar(user, 'lg')}
            <div>
              <h2 class="card-title">${esc(user.name)}</h2>
              <p class="card-subtitle">${esc(user.email)} · ${user.role === 'admin' ? 'System Administrator' : 'Group Member'}</p>
            </div>
          </div>
        </div>

        <form id="profile-form" class="form-stack">
          <div class="field">
            <label for="prof-nickname">Nickname</label>
            <input id="prof-nickname" name="nickname" type="text" class="input" value="${esc(user.name)}" required />
          </div>
          <div class="field">
            <label for="prof-email">Email Address <span class="opt">Account identifier</span></label>
            <input id="prof-email" type="email" class="input" value="${esc(user.email)}" disabled />
          </div>
          <div class="field">
            <label for="prof-phone">Phone / Contact <span class="opt">Optional</span></label>
            <input id="prof-phone" name="phone" type="tel" class="input" value="${esc(user.phone || '')}" placeholder="+251 911 000 000" />
          </div>
          <div class="form-row">
            <div class="field">
              <label for="prof-cbe">CBE Account <span class="opt">For receiving</span></label>
              <input id="prof-cbe" name="cbeAccount" type="text" inputmode="numeric" class="input tabular" value="${esc(user.cbeAccount || '')}" placeholder="1000xxxxxxxxx" />
            </div>
            <div class="field">
              <label for="prof-telebirr">Telebirr Number <span class="opt">For receiving</span></label>
              <input id="prof-telebirr" name="telebirrAccount" type="tel" class="input tabular" value="${esc(user.telebirrAccount || '')}" placeholder="09xxxxxxxx" />
            </div>
          </div>
          <div class="field">
            <label>Avatar Color</label>
            <input type="hidden" id="prof-color" name="avatarColor" value="${esc(user.avatarColor)}" />
            <div class="color-swatches">
              ${AVATAR_PALETTE.map((c) => `
                <button type="button" class="swatch-btn ${user.avatarColor === c ? 'active' : ''}" style="background:${c}" data-action="pick-avatar-color" data-color="${c}" aria-label="Select color ${c}"></button>
              `).join('')}
            </div>
          </div>
          <button type="submit" class="btn btn-primary" style="align-self:flex-start;">Save Profile Changes</button>
        </form>
      </section>

      <div class="form-stack" style="gap:20px;">
        ${user.role !== 'admin' ? `
          <section class="card">
            <h2 class="card-title" style="margin-bottom:14px;">Your Activity</h2>
            <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px;text-align:center;">
              <div class="detail-box"><span>Groups</span><strong style="font-size:1.3rem;" class="tabular">${groupCount}</strong></div>
              <div class="detail-box"><span>Expenses</span><strong style="font-size:1.3rem;" class="tabular">${recordedExpenses}</strong></div>
              <div class="detail-box"><span>Repayments</span><strong style="font-size:1.3rem;" class="tabular">${recordedRepayments}</strong></div>
            </div>
          </section>
        ` : ''}

        <section class="card">
          <h2 class="card-title" style="margin-bottom:14px;">Change Password</h2>
          <form id="password-form" class="form-stack">
            <div class="field">
              <label for="pw-current">Current Password</label>
              <input id="pw-current" name="currentPassword" type="password" class="input" required />
            </div>
            <div class="field">
              <label for="pw-new">New Password</label>
              <input id="pw-new" name="newPassword" type="password" class="input" placeholder="At least 6 characters" required />
            </div>
            <button type="submit" class="btn btn-secondary" style="align-self:flex-start;">Update Password</button>
          </form>
        </section>

        <section class="card">
          <h2 class="card-title" style="margin-bottom:6px;">Sync &amp; Live Notifications</h2>
          <p class="card-subtitle" style="margin-bottom:14px;">Real-time multi-device status and alert preferences.</p>
          ${(() => {
            const sync = getSyncInfo();
            const desktopOn = isDesktopNotifsEnabled();
            const modeLabel = sync.mode === 'vercel-supabase'
              ? 'Vercel + Supabase Postgres'
              : sync.mode === 'firebase'
                ? `Firebase Cloud (${sync.firebaseProjectId || 'configured'})`
                : sync.mode === 'server-sse'
                  ? 'Live Sync Server (SSE)'
                  : 'Local Offline Storage';
            const statusClass = sync.status === 'live' ? 'badge-positive' : sync.status === 'reconnecting' ? 'badge-warning' : 'badge-neutral';
            return `
              <div class="detail-kv" style="margin-bottom:14px;">
                <div class="detail-box"><span>Backend Mode</span><strong style="font-size:0.84rem;">${esc(modeLabel)}</strong></div>
                <div class="detail-box"><span>Connected</span><strong><span class="badge ${statusClass}">${sync.status === 'live' ? `${sync.connectedDevices} ${sync.connectedDevices === 1 ? 'device' : 'devices'} live` : esc(sync.status)}</span></strong></div>
              </div>
              <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:11px 13px;border:1px solid var(--border);border-radius:12px;background:var(--surface-muted);margin-bottom:12px;">
                <div>
                  <strong style="font-size:0.86rem;display:block;">Browser Push Alerts</strong>
                  <span style="font-size:0.76rem;color:var(--text-muted);">Show OS popups when friends update shared groups</span>
                </div>
                <button type="button" class="btn ${desktopOn ? 'btn-soft' : 'btn-secondary'} btn-sm" data-action="toggle-desktop-notifs">
                  ${desktopOn ? `${icon('check', 14)} On` : 'Enable'}
                </button>
              </div>
              <p style="margin:0;font-size:0.76rem;color:var(--text-muted);line-height:1.45;">
                <strong>Same Wi-Fi phones:</strong> run <code>$env:HOST="0.0.0.0"; npm start</code>.<br />
                <strong>Internet cloud sync:</strong> copy <code>js/firebase-config.example.js</code> → <code>js/firebase-config.js</code> and deploy <code>firestore.rules</code>.
              </p>
            `;
          })()}
        </section>

        <section class="card">
          <h2 class="card-title" style="margin-bottom:6px;">Demo Data Controls</h2>
          <p class="card-subtitle" style="margin-bottom:14px;">Restore the original SplitMate proposal sample groups and balances.</p>
          <button type="button" class="btn btn-secondary" data-action="reset-demo">
            ${icon('refresh', 15)} Reset Demo Data
          </button>
        </section>
      </div>
    </div>
  `;
}

// ============================================================================
// System Administrator Console View (per Section 3 of proposal)
// ============================================================================

export function renderAdminView(user) {
  const state = getState();
  const activeUsers = state.users.filter((u) => u.status === 'active').length;

  return `
    <div class="page-header">
      <div>
        <h1>System Admin Console</h1>
        <p>Manage application-level accounts and monitor system health.</p>
      </div>
      <span class="badge badge-brand">${icon('shield', 13)} Administrator</span>
    </div>

    <div class="notice-banner warning">
      ${icon('shield', 18)}
      <span><strong>Access boundary:</strong> Per the SplitMate proposal, System Administrators manage user accounts and system operation. Administrators do <strong>not</strong> have authority to edit or delete a group's expense records.</span>
    </div>

    <div class="kpi-grid" style="grid-template-columns:repeat(4,minmax(0,1fr));">
      <div class="kpi-card">
        <div class="kpi-label">Total Accounts</div>
        <div class="kpi-value tabular">${state.users.length}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Active Accounts</div>
        <div class="kpi-value tabular amt-pos">${activeUsers}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Total Groups</div>
        <div class="kpi-value tabular">${state.groups.length}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Recorded Expenses</div>
        <div class="kpi-value tabular">${state.expenses.length}</div>
      </div>
    </div>

    <section class="card" style="margin-bottom:20px;">
      <div class="card-header">
        <div>
          <h2 class="card-title">User Accounts</h2>
          <p class="card-subtitle">Activate or suspend accounts if needed</p>
        </div>
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>User</th>
              <th>Email</th>
              <th>Role</th>
              <th>Status</th>
              <th class="num">Action</th>
            </tr>
          </thead>
          <tbody>
            ${state.users.map((u) => `
              <tr>
                <td><div class="member-cell">${renderAvatar(u, 'sm')}<strong>${esc(u.name)}</strong></div></td>
                <td>${esc(u.email)}</td>
                <td><span class="badge ${u.role === 'admin' ? 'badge-brand' : 'badge-neutral'}">${u.role === 'admin' ? 'Admin' : 'Member'}</span></td>
                <td><span class="badge ${u.status === 'active' ? 'badge-positive' : 'badge-negative'}">${esc(u.status)}</span></td>
                <td class="num">
                  ${u.id === user.id ? '<span style="font-size:0.78rem;color:var(--text-muted);">Current</span>' : `
                    <button type="button" class="btn ${u.status === 'active' ? 'btn-danger-ghost' : 'btn-soft'} btn-sm" data-action="toggle-user-status" data-user-id="${esc(u.id)}">
                      ${u.status === 'active' ? 'Suspend' : 'Activate'}
                    </button>
                  `}
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </section>

    <section class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Groups Overview (Read-Only)</h2>
          <p class="card-subtitle">System metadata only — expense records remain protected inside each group</p>
        </div>
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Group Name</th>
              <th>Invite Code</th>
              <th>Members</th>
              <th class="num">Expenses Count</th>
              <th class="num">Repayments Count</th>
            </tr>
          </thead>
          <tbody>
            ${state.groups.map((g) => {
              const eCount = state.expenses.filter((e) => e.groupId === g.id).length;
              const rCount = state.repayments.filter((r) => r.groupId === g.id).length;
              return `
                <tr>
                  <td><strong>${esc(g.name)}</strong></td>
                  <td><span class="badge badge-neutral">${esc(g.inviteCode)}</span></td>
                  <td>${g.memberIds.length}</td>
                  <td class="num">${eCount}</td>
                  <td class="num">${rCount}</td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    </section>
  `;
}
