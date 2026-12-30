/**
 * SplitMate Interactive Modals
 * Accessible dialogs for Expense Add/Edit (with live split calculator),
 * Repayments, Create/Edit Group, Join by Code, Add Member, Expense Detail & Confirm.
 */

import {
  EXPENSE_CATEGORIES,
  GROUP_CATEGORIES,
  esc,
  formatShortDate,
  getExpenseCategory,
  getInitials,
  icon,
  todayISO,
} from './icons.js';
import {
  calculateEqualShares,
  formatMoney,
  fromSantim,
  resolveExpenseShares,
  toSantim,
  validateCustomShares,
} from './math.js';
import {
  addExpense,
  addMemberToGroup,
  addRepayment,
  getCurrentUser,
  getGroupById,
  getState,
  getUserById,
  getUserGroups,
  joinGroupByCode,
  createGroup,
  updateExpense,
  updateGroup,
} from './store.js';

const modalRoot = () => document.getElementById('modal-root');

let activeEscapeHandler = null;

export function closeModal() {
  const root = modalRoot();
  if (!root) return;
  root.hidden = true;
  root.innerHTML = '';
  if (activeEscapeHandler) {
    document.removeEventListener('keydown', activeEscapeHandler);
    activeEscapeHandler = null;
  }
}

function mountModal({ title, body, footer = '', size = 'md', onMount }) {
  const root = modalRoot();
  if (!root) return;

  root.innerHTML = `
    <div class="modal-dialog ${size === 'sm' ? 'modal-sm' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="modal-header">
        <h2>${esc(title)}</h2>
        <button type="button" class="icon-btn" data-modal-close aria-label="Close modal">${icon('x', 18)}</button>
      </div>
      <div class="modal-body">${body}</div>
      ${footer ? `<div class="modal-footer">${footer}</div>` : ''}
    </div>
  `;
  root.hidden = false;

  root.querySelectorAll('[data-modal-close]').forEach((btn) => {
    btn.addEventListener('click', closeModal);
  });

  root.onclick = (e) => {
    if (e.target === root) closeModal();
  };

  if (activeEscapeHandler) document.removeEventListener('keydown', activeEscapeHandler);
  activeEscapeHandler = (e) => {
    if (e.key === 'Escape') closeModal();
  };
  document.addEventListener('keydown', activeEscapeHandler);

  if (typeof onMount === 'function') onMount(root);

  // Focus first editable field
  const firstInput = root.querySelector('input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea');
  if (firstInput) setTimeout(() => firstInput.focus(), 40);
}

// ============================================================================
// Add / Edit Expense Modal (Live Equal & Custom Split Calculator)
// ============================================================================

export function openExpenseModal({ groupId = null, expense = null, onSuccess, toast }) {
  const user = getCurrentUser();
  const userGroups = getUserGroups(user.id);
  if (userGroups.length === 0) {
    toast('Create or join a group before adding an expense.', 'error');
    openCreateGroupModal({ onSuccess, toast });
    return;
  }

  const isEdit = Boolean(expense);
  const initialGroupId = isEdit
    ? expense.groupId
    : (groupId && userGroups.some((g) => g.id === groupId) ? groupId : userGroups[0].id);

  let selectedGroupId = initialGroupId;
  let splitType = isEdit ? (expense.splitType || 'equal') : 'equal';
  let selectedParticipants = new Set(
    isEdit
      ? Object.keys(resolveExpenseShares(expense))
      : getGroupById(initialGroupId).memberIds,
  );
  /** @type {Record<string, string>} */
  const customValues = {};
  if (isEdit && expense.splitType === 'custom') {
    for (const [uid, val] of Object.entries(expense.shares || {})) {
      customValues[uid] = String(val);
    }
  }

  const body = `
    <div id="exp-error" class="form-error" hidden style="margin-bottom:14px;"></div>
    <form id="expense-form" class="form-stack" novalidate>
      <div class="field">
        <label for="exp-group">Group</label>
        <select id="exp-group" class="select" ${isEdit ? 'disabled' : ''}>
          ${userGroups.map((g) => `<option value="${esc(g.id)}" ${g.id === selectedGroupId ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}
        </select>
      </div>

      <div class="field">
        <label for="exp-desc">Description</label>
        <input id="exp-desc" type="text" class="input" placeholder="e.g. Weekly groceries, Taxi ride, Rent" value="${esc(isEdit ? expense.description : '')}" required />
      </div>

      <div class="form-row">
        <div class="field">
          <label for="exp-amount">Amount (Birr)</label>
          <div class="input-wrap">
            <span class="input-prefix">ETB</span>
            <input id="exp-amount" type="number" step="0.01" min="0.01" class="input has-prefix tabular" placeholder="0.00" value="${isEdit ? expense.amount.toFixed(2) : ''}" required />
          </div>
        </div>
        <div class="field">
          <label for="exp-date">Date</label>
          <input id="exp-date" type="date" class="input" value="${esc(isEdit ? expense.date : todayISO())}" required />
        </div>
      </div>

      <div class="form-row">
        <div class="field">
          <label for="exp-category">Category</label>
          <select id="exp-category" class="select">
            ${EXPENSE_CATEGORIES.map((c) => `<option value="${c.id}" ${(isEdit ? expense.category : 'food') === c.id ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="exp-payer">Paid By</label>
          <select id="exp-payer" class="select"></select>
        </div>
      </div>

      <div class="field">
        <label>How should this be split?</label>
        <div class="segmented" style="margin-bottom:10px;">
          <button type="button" id="split-btn-equal" class="${splitType === 'equal' ? 'active' : ''}">Equal Split</button>
          <button type="button" id="split-btn-custom" class="${splitType === 'custom' ? 'active' : ''}">Custom Amounts</button>
        </div>
        <div id="split-container" class="split-list"></div>
      </div>

      <div class="field">
        <label for="exp-notes">Notes <span class="opt">Optional</span></label>
        <textarea id="exp-notes" class="textarea" placeholder="Add receipt details or context...">${esc(isEdit ? (expense.notes || '') : '')}</textarea>
      </div>
    </form>
  `;

  const footer = `
    <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
    <button type="submit" form="expense-form" class="btn btn-primary">${isEdit ? 'Save Changes' : 'Save Expense'}</button>
  `;

  mountModal({
    title: isEdit ? 'Edit Expense' : 'Add Shared Expense',
    body,
    footer,
    onMount(root) {
      const errEl = root.querySelector('#exp-error');
      const groupEl = root.querySelector('#exp-group');
      const amountEl = root.querySelector('#exp-amount');
      const payerEl = root.querySelector('#exp-payer');
      const eqBtn = root.querySelector('#split-btn-equal');
      const cuBtn = root.querySelector('#split-btn-custom');
      const splitBox = root.querySelector('#split-container');
      const form = root.querySelector('#expense-form');

      const showError = (msg) => {
        errEl.hidden = !msg;
        errEl.innerHTML = msg ? `${icon('alertCircle', 15)}<span>${esc(msg)}</span>` : '';
      };

      const renderPayerOptions = (keepPayerId) => {
        const g = getGroupById(selectedGroupId);
        const preferred = keepPayerId && g.memberIds.includes(keepPayerId)
          ? keepPayerId
          : (g.memberIds.includes(user.id) ? user.id : g.memberIds[0]);
        payerEl.innerHTML = g.memberIds.map((uid) => {
          const m = getUserById(uid);
          const label = uid === user.id ? `${m?.shortName || 'You'} (You)` : (m?.name || 'Member');
          return `<option value="${esc(uid)}" ${uid === preferred ? 'selected' : ''}>${esc(label)}</option>`;
        }).join('');
      };

      const updateSummaryOnly = () => {
        const g = getGroupById(selectedGroupId);
        const amountSantim = toSantim(amountEl.value) ?? 0;
        const bar = splitBox.querySelector('#split-summary-bar');
        if (!bar) return;

        if (splitType === 'equal') {
          const ids = g.memberIds.filter((id) => selectedParticipants.has(id));
          if (ids.length === 0) {
            bar.className = 'split-summary-bar bad';
            bar.innerHTML = '<span>Select at least 1 member</span><span>—</span>';
          } else if (amountSantim <= 0) {
            bar.className = 'split-summary-bar ok';
            bar.innerHTML = `<span>Splitting equally among ${ids.length}</span><span>Enter amount</span>`;
          } else {
            const shares = calculateEqualShares(fromSantim(amountSantim), ids);
            g.memberIds.forEach((uid) => {
              const span = splitBox.querySelector(`[data-eq-share="${uid}"]`);
              if (span) span.textContent = shares[uid] ? formatMoney(shares[uid], { unit: 'ETB' }) : '0.00 ETB';
            });
            bar.className = 'split-summary-bar ok';
            bar.innerHTML = `<span>${icon('check', 13)} Equal across ${ids.length} ${ids.length === 1 ? 'member' : 'members'}</span><span class="tabular">${esc(formatMoney(fromSantim(amountSantim), { unit: 'ETB' }))} total</span>`;
          }
        } else {
          const check = validateCustomShares(fromSantim(amountSantim), customValues);
          if (amountSantim <= 0) {
            bar.className = 'split-summary-bar bad';
            bar.innerHTML = '<span>Enter an expense amount first</span><span>—</span>';
          } else if (check.valid) {
            bar.className = 'split-summary-bar ok';
            bar.innerHTML = `<span>${icon('check', 13)} Shares match exactly</span><span class="tabular">${esc(formatMoney(check.allocated, { unit: 'ETB' }))} / ${esc(formatMoney(fromSantim(amountSantim), { unit: 'ETB' }))}</span>`;
          } else {
            bar.className = 'split-summary-bar bad';
            const rem = check.difference > 0
              ? `${formatMoney(check.difference, { unit: 'ETB' })} left`
              : `${formatMoney(Math.abs(check.difference), { unit: 'ETB' })} over`;
            bar.innerHTML = `<span>Allocated: ${esc(formatMoney(check.allocated, { unit: 'ETB' }))}</span><span class="tabular">${esc(rem)}</span>`;
          }
        }
      };

      const renderSplitControls = () => {
        const g = getGroupById(selectedGroupId);
        eqBtn.classList.toggle('active', splitType === 'equal');
        cuBtn.classList.toggle('active', splitType === 'custom');

        if (splitType === 'equal') {
          splitBox.innerHTML = `
            ${g.memberIds.map((uid) => {
              const m = getUserById(uid);
              const checked = selectedParticipants.has(uid);
              return `
                <div class="split-member-row">
                  <label class="split-member-left">
                    <input type="checkbox" data-eq-check="${esc(uid)}" ${checked ? 'checked' : ''} />
                    <span class="avatar avatar-xs" style="background:${esc(m?.avatarColor || '#0f766e')}">${esc(getInitials(m?.shortName))}</span>
                    <span style="font-weight:600;font-size:0.86rem;">${esc(m?.shortName || 'Member')}${uid === user.id ? ' (You)' : ''}</span>
                  </label>
                  <strong class="tabular" style="font-size:0.85rem;color:var(--text-secondary);" data-eq-share="${esc(uid)}">0.00 ETB</strong>
                </div>
              `;
            }).join('')}
            <div id="split-summary-bar" class="split-summary-bar ok"></div>
          `;

          splitBox.querySelectorAll('[data-eq-check]').forEach((cb) => {
            cb.addEventListener('change', () => {
              const id = cb.getAttribute('data-eq-check');
              if (cb.checked) selectedParticipants.add(id);
              else selectedParticipants.delete(id);
              updateSummaryOnly();
            });
          });
        } else {
          splitBox.innerHTML = `
            <div style="display:flex;justify-content:flex-end;margin-bottom:2px;">
              <button type="button" class="btn btn-ghost btn-sm" id="auto-fill-equal" style="padding:3px 8px;font-size:0.74rem;">Auto-split equally</button>
            </div>
            ${g.memberIds.map((uid) => {
              const m = getUserById(uid);
              return `
                <div class="split-member-row">
                  <div class="split-member-left" style="cursor:default;">
                    <span class="avatar avatar-xs" style="background:${esc(m?.avatarColor || '#0f766e')}">${esc(getInitials(m?.shortName))}</span>
                    <span style="font-weight:600;font-size:0.86rem;">${esc(m?.shortName || 'Member')}${uid === user.id ? ' (You)' : ''}</span>
                  </div>
                  <div style="display:flex;align-items:center;gap:6px;">
                    <input type="number" step="0.01" min="0" class="input split-share-input" data-custom-input="${esc(uid)}" value="${esc(customValues[uid] ?? '')}" placeholder="0.00" />
                    <span style="font-size:0.74rem;color:var(--text-muted);font-weight:600;">ETB</span>
                  </div>
                </div>
              `;
            }).join('')}
            <div id="split-summary-bar" class="split-summary-bar bad"></div>
          `;

          splitBox.querySelectorAll('[data-custom-input]').forEach((inp) => {
            inp.addEventListener('input', () => {
              customValues[inp.getAttribute('data-custom-input')] = inp.value;
              updateSummaryOnly();
            });
          });

          splitBox.querySelector('#auto-fill-equal')?.addEventListener('click', () => {
            const amountSantim = toSantim(amountEl.value) ?? 0;
            if (amountSantim <= 0) return;
            const eq = calculateEqualShares(fromSantim(amountSantim), g.memberIds);
            g.memberIds.forEach((uid) => {
              customValues[uid] = eq[uid].toFixed(2);
              const input = splitBox.querySelector(`[data-custom-input="${uid}"]`);
              if (input) input.value = customValues[uid];
            });
            updateSummaryOnly();
          });
        }

        updateSummaryOnly();
      };

      renderPayerOptions(isEdit ? expense.payerId : user.id);
      renderSplitControls();

      groupEl.addEventListener('change', () => {
        selectedGroupId = groupEl.value;
        const g = getGroupById(selectedGroupId);
        selectedParticipants = new Set(g.memberIds);
        Object.keys(customValues).forEach((k) => delete customValues[k]);
        renderPayerOptions(user.id);
        renderSplitControls();
      });

      amountEl.addEventListener('input', updateSummaryOnly);
      eqBtn.addEventListener('click', () => { splitType = 'equal'; renderSplitControls(); });
      cuBtn.addEventListener('click', () => { splitType = 'custom'; renderSplitControls(); });

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        showError('');
        const submitBtn = root.querySelector('button[form="expense-form"]');
        if (submitBtn) submitBtn.disabled = true;
        try {
          const payload = {
            groupId: selectedGroupId,
            description: root.querySelector('#exp-desc').value,
            amount: root.querySelector('#exp-amount').value,
            date: root.querySelector('#exp-date').value,
            category: root.querySelector('#exp-category').value,
            payerId: payerEl.value,
            splitType,
            participants: [...selectedParticipants],
            customShares: customValues,
            notes: root.querySelector('#exp-notes').value,
          };

          if (isEdit) {
            await updateExpense(expense.id, payload);
            toast('Expense updated and balances synced.', 'success');
          } else {
            await addExpense(payload);
            toast('Expense added and synced live!', 'success');
          }
          closeModal();
          onSuccess?.(selectedGroupId);
        } catch (err) {
          showError(err.message);
          if (submitBtn) submitBtn.disabled = false;
        }
      });
    },
  });
}

// ============================================================================
// Expense Detail Modal
// ============================================================================

export function openExpenseDetailModal({ expenseId, onEdit, onDelete }) {
  const user = getCurrentUser();
  const state = getState();
  const expense = state.expenses.find((e) => e.id === expenseId);
  if (!expense) return;

  const group = getGroupById(expense.groupId);
  const cat = getExpenseCategory(expense.category);
  const payer = getUserById(expense.payerId);
  const creator = getUserById(expense.createdBy);
  const shares = resolveExpenseShares(expense);
  const canEdit = expense.createdBy === user.id;

  const body = `
    <div style="display:flex;align-items:center;gap:14px;margin-bottom:18px;">
      <div class="group-icon" style="background:${cat.bg};color:${cat.color};width:48px;height:48px;">${icon(cat.icon, 22)}</div>
      <div>
        <div style="font-size:1.45rem;font-weight:800;" class="tabular">${esc(formatMoney(expense.amount, { unit: 'ETB' }))}</div>
        <div style="color:var(--text-secondary);font-size:0.86rem;">${esc(cat.label)} · ${esc(group?.name || 'Group')}</div>
      </div>
    </div>

    <div class="detail-kv">
      <div class="detail-box"><span>Paid By</span><strong>${esc(payer?.name || 'Member')}</strong></div>
      <div class="detail-box"><span>Date</span><strong>${formatShortDate(expense.date)}</strong></div>
      <div class="detail-box"><span>Split Method</span><strong>${expense.splitType === 'custom' ? 'Custom Amounts' : 'Equal Split'}</strong></div>
      <div class="detail-box"><span>Recorded By</span><strong>${esc(creator?.shortName || 'Member')}</strong></div>
    </div>

    ${expense.notes ? `
      <div class="detail-box" style="margin-bottom:16px;">
        <span>Notes</span>
        <strong style="font-weight:500;">${esc(expense.notes)}</strong>
      </div>
    ` : ''}

    <h3 style="margin:0 0 10px;font-size:0.88rem;color:var(--text-secondary);text-transform:uppercase;letter-spacing:0.05em;">Share Breakdown</h3>
    <div class="split-list">
      ${Object.entries(shares).map(([uid, val]) => {
        const m = getUserById(uid);
        const isPayer = uid === expense.payerId;
        return `
          <div class="split-member-row">
            <div class="split-member-left" style="cursor:default;">
              <span class="avatar avatar-xs" style="background:${esc(m?.avatarColor || '#0f766e')}">${esc(getInitials(m?.shortName))}</span>
              <span style="font-weight:600;font-size:0.87rem;">${esc(m?.name || 'Member')}</span>
              ${isPayer ? '<span class="badge badge-brand" style="padding:1px 6px;font-size:0.66rem;">Paid bill</span>' : ''}
            </div>
            <strong class="tabular" style="font-size:0.88rem;">${esc(formatMoney(val, { unit: 'ETB' }))}</strong>
          </div>
        `;
      }).join('')}
    </div>
  `;

  const footer = `
    ${canEdit ? `
      <button type="button" class="btn btn-danger-ghost" id="det-delete" style="margin-right:auto;">${icon('trash', 15)} Delete</button>
      <button type="button" class="btn btn-secondary" id="det-edit">${icon('edit', 15)} Edit</button>
    ` : ''}
    <button type="button" class="btn btn-primary" data-modal-close>Done</button>
  `;

  mountModal({
    title: expense.description,
    body,
    footer,
    onMount(root) {
      root.querySelector('#det-edit')?.addEventListener('click', () => {
        closeModal();
        onEdit?.(expense);
      });
      root.querySelector('#det-delete')?.addEventListener('click', () => {
        closeModal();
        onDelete?.(expense);
      });
    },
  });
}

// ============================================================================
// Record Repayment Modal
// ============================================================================

export function openRepaymentModal({ groupId = null, fromUserId = null, toUserId = null, amount = '', onSuccess, toast }) {
  const user = getCurrentUser();
  const userGroups = getUserGroups(user.id);
  if (userGroups.length === 0) {
    toast('Join or create a group first to record a repayment.', 'error');
    return;
  }

  let selectedGroupId = groupId && userGroups.some((g) => g.id === groupId) ? groupId : userGroups[0].id;

  const body = `
    <div id="rep-error" class="form-error" hidden style="margin-bottom:14px;"></div>
    <div class="notice-banner" style="margin-bottom:14px;padding:10px 12px;font-size:0.8rem;">
      ${icon('info', 15)}
      <span>Records a repayment completed outside SplitMate (cash, bank, or mobile transfer).</span>
    </div>
    <form id="repayment-form" class="form-stack" novalidate>
      <div class="field">
        <label for="rep-group">Group</label>
        <select id="rep-group" class="select">
          ${userGroups.map((g) => `<option value="${esc(g.id)}" ${g.id === selectedGroupId ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}
        </select>
      </div>
      <div class="form-row">
        <div class="field">
          <label for="rep-from">Who Paid (Payer)</label>
          <select id="rep-from" class="select"></select>
        </div>
        <div class="field">
          <label for="rep-to">Who Received</label>
          <select id="rep-to" class="select"></select>
        </div>
      </div>
      <div id="rep-payout-box" class="payout-box"></div>
      <div class="form-row">
        <div class="field">
          <label for="rep-amount">Amount (Birr)</label>
          <div class="input-wrap">
            <span class="input-prefix">ETB</span>
            <input id="rep-amount" type="number" step="0.01" min="0.01" class="input has-prefix tabular" placeholder="0.00" value="${esc(amount)}" required />
          </div>
        </div>
        <div class="field">
          <label for="rep-date">Date</label>
          <input id="rep-date" type="date" class="input" value="${todayISO()}" required />
        </div>
      </div>
      <div class="field">
        <label for="rep-note">Note <span class="opt">Optional</span></label>
        <input id="rep-note" type="text" class="input" placeholder="e.g. Settled in cash after class" />
      </div>
    </form>
  `;

  const footer = `
    <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
    <button type="submit" form="repayment-form" class="btn btn-primary">${icon('check', 16)} Record Repayment</button>
  `;

  mountModal({
    title: 'Record Repayment',
    body,
    footer,
    size: 'sm',
    onMount(root) {
      const errEl = root.querySelector('#rep-error');
      const groupEl = root.querySelector('#rep-group');
      const fromEl = root.querySelector('#rep-from');
      const toEl = root.querySelector('#rep-to');
      const form = root.querySelector('#repayment-form');

      const fillMembers = (prefFrom, prefTo) => {
        const g = getGroupById(selectedGroupId);
        const options = (selectedId) => g.memberIds.map((uid) => {
          const m = getUserById(uid);
          const lbl = uid === user.id ? `${m?.shortName || 'You'} (You)` : (m?.name || 'Member');
          return `<option value="${esc(uid)}" ${uid === selectedId ? 'selected' : ''}>${esc(lbl)}</option>`;
        }).join('');

        const f = prefFrom && g.memberIds.includes(prefFrom) ? prefFrom : g.memberIds[0];
        const t = prefTo && g.memberIds.includes(prefTo) && prefTo !== f
          ? prefTo
          : (g.memberIds.find((id) => id !== f) || g.memberIds[0]);
        fromEl.innerHTML = options(f);
        toEl.innerHTML = options(t);
      };

      const renderReceiverPayout = () => {
        const box = root.querySelector('#rep-payout-box');
        if (!box) return;
        const receiver = getUserById(toEl.value);
        if (!receiver) { box.hidden = true; return; }
        box.hidden = false;
        const cbe = receiver.cbeAccount?.trim();
        const telebirr = receiver.telebirrAccount?.trim();
        box.innerHTML = `
          <div class="payout-box-title">Send to <strong>${esc(receiver.shortName)}</strong> via:</div>
          ${(!cbe && !telebirr) ? `
            <span class="payout-empty">${esc(receiver.shortName)} hasn't added a CBE or Telebirr account yet.</span>
          ` : `
            <div class="payout-row">
              ${cbe ? `
                <button type="button" class="payout-chip cbe" data-modal-copy="${esc(cbe)}" data-modal-copy-label="${esc(`${receiver.shortName}'s CBE`)}">
                  <span>CBE: <strong>${esc(cbe)}</strong></span>
                  ${icon('copy', 12)}
                </button>
              ` : ''}
              ${telebirr ? `
                <button type="button" class="payout-chip telebirr" data-modal-copy="${esc(telebirr)}" data-modal-copy-label="${esc(`${receiver.shortName}'s Telebirr`)}">
                  <span>Telebirr: <strong>${esc(telebirr)}</strong></span>
                  ${icon('copy', 12)}
                </button>
              ` : ''}
            </div>
          `}
        `;
        box.querySelectorAll('[data-modal-copy]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const val = btn.getAttribute('data-modal-copy');
            const lbl = btn.getAttribute('data-modal-copy-label');
            try { await navigator.clipboard.writeText(val); } catch {}
            toast(`Copied ${lbl}: ${val}`, 'success');
          });
        });
      };

      fillMembers(fromUserId || user.id, toUserId);
      renderReceiverPayout();

      toEl.addEventListener('change', renderReceiverPayout);

      groupEl.addEventListener('change', () => {
        selectedGroupId = groupEl.value;
        fillMembers(user.id, null);
        renderReceiverPayout();
      });

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        errEl.hidden = true;
        const submitBtn = root.querySelector('button[form="repayment-form"]');
        if (submitBtn) submitBtn.disabled = true;
        try {
          await addRepayment({
            groupId: selectedGroupId,
            fromUserId: fromEl.value,
            toUserId: toEl.value,
            amount: root.querySelector('#rep-amount').value,
            date: root.querySelector('#rep-date').value,
            note: root.querySelector('#rep-note').value,
          });
          toast('Repayment recorded and synced live!', 'success');
          closeModal();
          onSuccess?.(selectedGroupId);
        } catch (err) {
          errEl.hidden = false;
          errEl.innerHTML = `${icon('alertCircle', 15)}<span>${esc(err.message)}</span>`;
          if (submitBtn) submitBtn.disabled = false;
        }
      });
    },
  });
}

// ============================================================================
// Create / Edit Group Modal (with Visual Category Tiles)
// ============================================================================

export function openCreateGroupModal({ group = null, onSuccess, toast }) {
  const user = getCurrentUser();
  const state = getState();
  const isEdit = Boolean(group);
  let selectedCat = isEdit ? (group.category || 'general') : 'university';

  const eligibleUsers = state.users.filter((u) => u.id !== user.id && u.role !== 'admin');

  const body = `
    <div id="grp-error" class="form-error" hidden style="margin-bottom:14px;"></div>
    <form id="group-form" class="form-stack" novalidate>
      <div class="field">
        <label>Category</label>
        <div class="tile-grid" id="grp-cat-tiles">
          ${GROUP_CATEGORIES.map((c) => `
            <button type="button" class="cat-tile ${selectedCat === c.id ? 'selected' : ''}" data-cat="${c.id}">
              <span class="cat-tile-icon" style="background:${c.bg};color:${c.color}">${icon(c.icon, 17)}</span>
              <span>${esc(c.label)}</span>
            </button>
          `).join('')}
        </div>
      </div>

      <div class="field">
        <label for="grp-name">Group Name</label>
        <input id="grp-name" type="text" class="input" placeholder="e.g. Campus Study Crew, Addis Roommates" value="${esc(isEdit ? group.name : '')}" required />
      </div>

      <div class="field">
        <label for="grp-desc">Description <span class="opt">Optional</span></label>
        <textarea id="grp-desc" class="textarea" placeholder="What expenses will this group track?">${esc(isEdit ? (group.description || '') : '')}</textarea>
      </div>

      ${!isEdit && eligibleUsers.length > 0 ? `
        <div class="field">
          <label>Add Existing Members <span class="opt">Optional</span></label>
          <div class="member-checkbox-grid">
            ${eligibleUsers.map((u) => `
              <label class="member-check-pill">
                <input type="checkbox" name="memberIds" value="${esc(u.id)}" />
                <span class="avatar avatar-xs" style="background:${esc(u.avatarColor)}">${esc(getInitials(u.shortName))}</span>
                <span>${esc(u.shortName)}</span>
              </label>
            `).join('')}
          </div>
        </div>
      ` : ''}
    </form>
  `;

  const footer = `
    <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
    <button type="submit" form="group-form" class="btn btn-primary">${isEdit ? 'Save Group' : 'Create Group'}</button>
  `;

  mountModal({
    title: isEdit ? 'Edit Group' : 'Add New Group',
    body,
    footer,
    onMount(root) {
      const errEl = root.querySelector('#grp-error');
      const form = root.querySelector('#group-form');

      root.querySelectorAll('#grp-cat-tiles .cat-tile').forEach((tile) => {
        tile.addEventListener('click', () => {
          selectedCat = tile.getAttribute('data-cat');
          root.querySelectorAll('#grp-cat-tiles .cat-tile').forEach((t) => t.classList.toggle('selected', t === tile));
        });
      });

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        errEl.hidden = true;
        const submitBtn = root.querySelector('button[form="group-form"]');
        if (submitBtn) submitBtn.disabled = true;
        try {
          const name = root.querySelector('#grp-name').value;
          const description = root.querySelector('#grp-desc').value;

          if (isEdit) {
            await updateGroup(group.id, { name, description, category: selectedCat });
            toast('Group updated.', 'success');
            closeModal();
            onSuccess?.(group.id);
          } else {
            const memberIds = Array.from(root.querySelectorAll('input[name="memberIds"]:checked')).map((el) => el.value);
            const created = await createGroup({ name, description, category: selectedCat, memberIds });
            toast(`Group "${created.name}" created! Invite code: ${created.inviteCode}`, 'success');
            closeModal();
            onSuccess?.(created.id);
          }
        } catch (err) {
          errEl.hidden = false;
          errEl.innerHTML = `${icon('alertCircle', 15)}<span>${esc(err.message)}</span>`;
          if (submitBtn) submitBtn.disabled = false;
        }
      });
    },
  });
}

// ============================================================================
// Join Group by Invite Code Modal
// ============================================================================

export function openJoinGroupModal({ onSuccess, toast }) {
  const user = getCurrentUser();
  const state = getState();
  const sampleUnjoined = state.groups.find((g) => !g.memberIds.includes(user.id));

  const body = `
    <div id="join-error" class="form-error" hidden style="margin-bottom:14px;"></div>
    <form id="join-form" class="form-stack" novalidate>
      <div class="field">
        <label for="join-code">Group Invite Code</label>
        <input id="join-code" type="text" class="input" style="text-transform:uppercase;letter-spacing:0.08em;font-weight:700;" placeholder="e.g. TRIP-881" required />
      </div>
      ${sampleUnjoined ? `
        <p style="margin:0;font-size:0.82rem;color:var(--text-secondary);">
          Available sample group: <button type="button" class="code-chip" id="fill-sample-code">${esc(sampleUnjoined.inviteCode)}</button> (${esc(sampleUnjoined.name)})
        </p>
      ` : ''}
    </form>
  `;

  const footer = `
    <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
    <button type="submit" form="join-form" class="btn btn-primary">Join Group</button>
  `;

  mountModal({
    title: 'Join Group with Code',
    body,
    footer,
    size: 'sm',
    onMount(root) {
      const errEl = root.querySelector('#join-error');
      const input = root.querySelector('#join-code');
      root.querySelector('#fill-sample-code')?.addEventListener('click', () => {
        input.value = sampleUnjoined.inviteCode;
        input.focus();
      });

      root.querySelector('#join-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        errEl.hidden = true;
        const submitBtn = root.querySelector('button[form="join-form"]');
        if (submitBtn) submitBtn.disabled = true;
        try {
          const joined = await joinGroupByCode(input.value);
          toast(`Joined "${joined.name}"!`, 'success');
          closeModal();
          onSuccess?.(joined.id);
        } catch (err) {
          errEl.hidden = false;
          errEl.innerHTML = `${icon('alertCircle', 15)}<span>${esc(err.message)}</span>`;
          if (submitBtn) submitBtn.disabled = false;
        }
      });
    },
  });
}

// ============================================================================
// Add Member Modal (Group Creator)
// ============================================================================

export function openAddMemberModal({ groupId, onSuccess, toast }) {
  const group = getGroupById(groupId);
  if (!group) return;
  const state = getState();
  const candidates = state.users.filter((u) => u.role !== 'admin' && !group.memberIds.includes(u.id));
  let mode = candidates.length > 0 ? 'existing' : 'new';

  const body = `
    <div id="mem-error" class="form-error" hidden style="margin-bottom:14px;"></div>
    ${candidates.length > 0 ? `
      <div class="segmented" style="margin-bottom:14px;">
        <button type="button" id="mem-tab-existing" class="${mode === 'existing' ? 'active' : ''}">Existing User</button>
        <button type="button" id="mem-tab-new" class="${mode === 'new' ? 'active' : ''}">Invite New Friend</button>
      </div>
    ` : ''}
    <form id="member-form" class="form-stack" novalidate>
      <div id="mem-existing-fields" ${mode === 'existing' ? '' : 'hidden'}>
        <div class="field">
          <label for="mem-select">Select Registered User</label>
          <select id="mem-select" class="select">
            ${candidates.map((u) => `<option value="${esc(u.id)}">${esc(u.name)} (${esc(u.email)})</option>`).join('')}
          </select>
        </div>
      </div>

      <div id="mem-new-fields" ${mode === 'new' ? '' : 'hidden'} class="form-stack">
        <div class="field">
          <label for="mem-name">Friend's Nickname</label>
          <input id="mem-name" type="text" class="input" placeholder="e.g. Hanna, Bini, Kalkidan" />
        </div>
        <div class="field">
          <label for="mem-email">Email <span class="opt">Optional</span></label>
          <input id="mem-email" type="email" class="input" placeholder="hanna@example.com" />
        </div>
      </div>

      <p style="margin:0;font-size:0.79rem;color:var(--text-muted);">
        Or share invite code <strong>${esc(group.inviteCode)}</strong> so they can join directly from their own account.
      </p>
    </form>
  `;

  const footer = `
    <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
    <button type="submit" form="member-form" class="btn btn-primary">${icon('userPlus', 15)} Add Member</button>
  `;

  mountModal({
    title: `Add Member to ${group.name}`,
    body,
    footer,
    size: 'sm',
    onMount(root) {
      const errEl = root.querySelector('#mem-error');
      const existingBox = root.querySelector('#mem-existing-fields');
      const newBox = root.querySelector('#mem-new-fields');
      const tEx = root.querySelector('#mem-tab-existing');
      const tNew = root.querySelector('#mem-tab-new');

      const syncTabs = () => {
        existingBox.hidden = mode !== 'existing';
        newBox.hidden = mode !== 'new';
        tEx?.classList.toggle('active', mode === 'existing');
        tNew?.classList.toggle('active', mode === 'new');
      };

      tEx?.addEventListener('click', () => { mode = 'existing'; syncTabs(); });
      tNew?.addEventListener('click', () => { mode = 'new'; syncTabs(); });

      root.querySelector('#member-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        errEl.hidden = true;
        try {
          const added = await addMemberToGroup(groupId, mode === 'existing'
            ? { existingUserId: root.querySelector('#mem-select').value }
            : { name: root.querySelector('#mem-name').value, email: root.querySelector('#mem-email').value });
          toast(`${added.shortName} added to ${group.name}.`, 'success');
          closeModal();
          onSuccess?.(groupId);
        } catch (err) {
          errEl.hidden = false;
          errEl.innerHTML = `${icon('alertCircle', 15)}<span>${esc(err.message)}</span>`;
        }
      });
    },
  });
}

// ============================================================================
// Confirm Dialog Modal
// ============================================================================

export function openConfirmModal({ title, message, confirmLabel = 'Confirm', danger = false, onConfirm }) {
  mountModal({
    title,
    size: 'sm',
    body: `<p style="margin:0;color:var(--text-secondary);font-size:0.93rem;">${esc(message)}</p>`,
    footer: `
      <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
      <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" id="confirm-ok">${esc(confirmLabel)}</button>
    `,
    onMount(root) {
      root.querySelector('#confirm-ok').addEventListener('click', async () => {
        closeModal();
        await onConfirm?.();
      });
    },
  });
}
