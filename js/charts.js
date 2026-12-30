/**
 * SplitMate Lightweight SVG Charts
 * Crisp, zero-dependency, responsive charts rendered cleanly with semantic labels.
 */

import { esc, getExpenseCategory, getInitials } from './icons.js';
import { formatMoney } from './math.js';

/**
 * Render an interactive SVG donut chart of spending by category.
 * @param {Record<string, number>} categoryTotals
 */
export function renderCategoryDonut(categoryTotals = {}) {
  const entries = Object.entries(categoryTotals)
    .filter(([, amount]) => amount > 0)
    .sort((a, b) => b[1] - a[1]);

  if (entries.length === 0) {
    return `
      <div class="empty-state" style="padding:24px 12px;">
        <p style="margin:0;">Record an expense to see spending breakdown by category.</p>
      </div>
    `;
  }

  const total = entries.reduce((sum, [, val]) => sum + val, 0);
  const size = 168;
  const strokeWidth = 22;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;

  let offset = 0;
  const segments = entries.map(([catId, val]) => {
    const cat = getExpenseCategory(catId);
    const pct = val / total;
    const dash = Math.max(pct * circumference, 2);
    const seg = `
      <circle
        class="donut-seg"
        cx="${size / 2}"
        cy="${size / 2}"
        r="${radius}"
        fill="none"
        stroke="${cat.color}"
        stroke-width="${strokeWidth}"
        stroke-dasharray="${dash.toFixed(2)} ${circumference.toFixed(2)}"
        stroke-dashoffset="${(-offset).toFixed(2)}"
        transform="rotate(-90 ${size / 2} ${size / 2})"
      >
        <title>${esc(cat.label)}: ${esc(formatMoney(val, { unit: 'ETB' }))} (${Math.round(pct * 100)}%)</title>
      </circle>
    `;
    offset += dash;
    return seg;
  }).join('');

  const legend = entries.map(([catId, val]) => {
    const cat = getExpenseCategory(catId);
    const pct = Math.round((val / total) * 100);
    return `
      <div class="legend-item">
        <div class="legend-left">
          <span class="legend-dot" style="background:${cat.color}"></span>
          <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(cat.label)}</span>
          <span style="color:var(--text-muted);font-size:0.75rem;">${pct}%</span>
        </div>
        <span class="legend-val">${esc(formatMoney(val, { unit: 'none', decimals: 0 }))} <span style="font-size:0.72rem;color:var(--text-muted);font-weight:600;">ETB</span></span>
      </div>
    `;
  }).join('');

  return `
    <div class="chart-donut-wrap">
      <div class="donut-svg-box">
        <svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" role="img" aria-label="Spending breakdown by category">
          <circle cx="${size / 2}" cy="${size / 2}" r="${radius}" fill="none" stroke="var(--surface-muted)" stroke-width="${strokeWidth}" />
          ${segments}
        </svg>
        <div class="donut-center">
          <span>Total</span>
          <strong class="tabular">${esc(formatMoney(total, { unit: 'none', decimals: 0 }))}</strong>
          <span>Birr</span>
        </div>
      </div>
      <div class="chart-legend">${legend}</div>
    </div>
  `;
}

/**
 * Render diverging horizontal balance bars for group members.
 * Positive bars grow right (emerald); negative bars grow left (red).
 */
export function renderBalanceBars(memberIds, memberBalances, getUser) {
  const rows = memberIds.map((uid) => ({
    user: getUser(uid),
    uid,
    info: memberBalances[uid] || { balance: 0, balanceSantim: 0 },
  }));

  const maxAbs = Math.max(...rows.map((r) => Math.abs(r.info.balance)), 1);

  return `
    <div class="balance-bars" role="img" aria-label="Member net balance comparison">
      ${rows.map(({ user, info }) => {
        const name = user?.shortName || 'Member';
        const color = user?.avatarColor || '#0F766E';
        const widthPct = Math.min((Math.abs(info.balance) / maxAbs) * 50, 50);
        const cls = info.balanceSantim > 0 ? 'pos' : info.balanceSantim < 0 ? 'neg' : '';
        const textCls = info.balanceSantim > 0 ? 'amt-pos' : info.balanceSantim < 0 ? 'amt-neg' : 'amt-zero';
        return `
          <div class="bal-bar-row">
            <div class="bal-bar-name">
              <span class="avatar avatar-xs" style="background:${esc(color)}">${esc(getInitials(name))}</span>
              <span>${esc(name)}</span>
            </div>
            <div class="bal-bar-track">
              <div class="bal-bar-mid"></div>
              ${cls ? `<div class="bal-bar-fill ${cls}" style="width:${widthPct.toFixed(1)}%"></div>` : ''}
            </div>
            <div class="num tabular ${textCls}" style="text-align:right;font-weight:700;font-size:0.82rem;">
              ${info.balanceSantim === 0 ? 'Settled' : esc(formatMoney(info.balance, { showSign: true, unit: 'ETB' }))}
            </div>
          </div>
        `;
      }).join('')}
    </div>
  `;
}
