let expandedInvId = null;

function renderInvFundTransactions(g) {
    const transactions = (data.bills || [])
        .filter(b => b.name === g.name && isInvestmentCategory(b.category))
        .sort((a, b) => parseLocalDate(getBillDisplayDate(a)) - parseLocalDate(getBillDisplayDate(b)));

    if (transactions.length === 0) {
        return `<div class="acc-tx-empty">No transactions for this investment yet.</div>`;
    }

    let runningBalance = parseFloat(g.startAmount) || 0;
    let projectedBalance = runningBalance;

    const rows = transactions.map(bill => {
        const amount = parseFloat(getBillDisplayAmount(bill)) || 0;
        const delta = (bill.type === "refund" || bill.type === "loss") ? -amount : amount;
        const isPassive = bill.type === "interest" || bill.type === "growth" || bill.type === "loss";

        let displayBalance;
        let isProjected = false;
        if (bill.paid) {
            runningBalance += delta;
            projectedBalance = runningBalance;
            displayBalance = formatMoney(runningBalance);
        } else {
            projectedBalance += delta;
            displayBalance = formatMoney(projectedBalance);
            isProjected = true;
        }

        const dateStr = bill.actualDate || bill.dueDate;
        const displayDate = dateStr ? formatDisplayDate(parseLocalDate(dateStr)) : "—";
        const isPaid = bill.paid;
        const statusLabel = !isPaid ? "Planned"
            : bill.type === "refund" ? "Withdrawn"
            : bill.type === "interest" ? "Dividends"
            : bill.type === "growth" ? "Growth"
            : bill.type === "loss" ? "Loss"
            : "Contributed";
        const catLabel = bill.type === "interest" ? "Dividends"
            : bill.type === "growth" ? "Growth"
            : bill.type === "loss" ? "Loss"
            : "Investments";

        const isWithdrawal = bill.fromAccount === g.accountId;
        const otherAccId = isWithdrawal ? bill.toAccount : bill.fromAccount;
        const otherAcc = otherAccId ? (data.accounts || []).find(a => a.id === otherAccId) : null;
        const otherLabel = otherAcc ? `${isWithdrawal ? "→ " : "← "}${escapeHtml(otherAcc.name)}` : (otherAccId === "external" ? `${isWithdrawal ? "→ " : "← "}🌐 External` : "");

        const amountCls = delta >= 0 ? "acc-tx-in" : "acc-tx-out";
        const balanceCls = isProjected ? "acc-tx-running--projected" : (runningBalance < 0 ? "acc-balance--negative" : "");

        return `
        <div class="acc-tx-row ${isPaid ? "acc-tx-paid" : "acc-tx-planned"} category-color-7${isPassive ? " acc-tx-interest" : ""}">
          <div class="acc-tx-date">${displayDate}</div>
          <div class="acc-tx-name">
            <span class="acc-tx-name-main">${isPassive ? "✦ " : ""}${escapeHtml(bill.name || "—")}</span>
            ${otherLabel ? `<span class="acc-tx-other">${otherLabel}</span>` : ""}
          </div>
          <div class="acc-tx-cat${isPassive ? " acc-tx-cat--interest" : ""}">${catLabel}</div>
          <div class="acc-tx-status ${isPaid ? "acc-status-done" : "acc-status-planned"}">${statusLabel}</div>
          <div class="acc-tx-amount ${amountCls}">${delta >= 0 ? "+" : ""}${formatMoney(delta)}</div>
          <div class="acc-tx-running ${balanceCls}">${displayBalance}</div>
        </div>`;
    }).reverse().join("");

    return `
    <div class="acc-tx-table">
      <div class="acc-tx-header">
        <div class="acc-tx-date">Date</div>
        <div class="acc-tx-name">Transaction</div>
        <div class="acc-tx-cat">Category</div>
        <div class="acc-tx-status">Status</div>
        <div class="acc-tx-amount">Amount</div>
        <div class="acc-tx-running">Balance</div>
      </div>
      ${rows}
    </div>`;
}
let ivFilter = localStorage.getItem('ivStatusFilter') || 'all';

function ivShowTip(el, lbl, type) {
    const chartEl = el.closest(".inv-chart");
    if (!chartEl) return;
    const tip = chartEl.querySelector(".inv-chart-tip");
    if (!tip) return;
    const r = el.getBoundingClientRect();
    const chartRect = chartEl.getBoundingClientRect();
    tip.textContent = lbl;
    tip.style.left = (r.left + r.width / 2 - chartRect.left) + "px";
    tip.style.top  = (r.top - chartRect.top) + "px";
    tip.className = type === "planned" ? "inv-chart-tip inv-chart-tip--planned" : "inv-chart-tip";
    tip.style.display = "";
}

function ivHideTip(el) {
    const chartEl = el ? el.closest(".inv-chart") : null;
    const tip = chartEl ? chartEl.querySelector(".inv-chart-tip") : document.getElementById("ivChartTip");
    if (tip) tip.style.display = "none";
}

function getInvValue(g) {
    const startAmt = parseFloat(g.startAmount) || 0;
    const txTotal = (data.bills || [])
        .filter(b => b.paid && b.name === g.name && isInvestmentCategory(b.category))
        .reduce((sum, b) => {
            const amt = parseFloat(getBillDisplayAmount(b)) || 0;
            return (b.type === "refund" || b.type === "loss") ? sum - amt : sum + amt;
        }, 0);
    return startAmt + txTotal;
}

function getInvStatus(g) {
    if (g.archived) return 'archived';
    const target = parseFloat(g.targetAmount) || 0;
    if (target <= 0) return 'ongoing';
    const value = getInvValue(g);
    if (value >= target) return 'reached';
    if (g.targetDate) {
        const end = parseLocalDate(g.targetDate);
        const today = new Date(); today.setHours(0, 0, 0, 0);
        if (today > end) return 'overdue';
    }
    return 'active';
}

function getInvMonthlyContribution(g) {
    // With a target date: fixed amount computed once from the original terms (start amount,
    // start date, target date) — stable, doesn't drift as "today" passes. Without a target
    // date: the user's own flat entry.
    if (g.targetDate) {
        const start = parseLocalDate(g.startDate);
        const due = parseLocalDate(g.targetDate);
        const months = (due.getFullYear() - start.getFullYear()) * 12 + (due.getMonth() - start.getMonth()) + 1;
        const remaining = Math.max((parseFloat(g.targetAmount) || 0) - (parseFloat(g.startAmount) || 0), 0);
        if (months <= 0) return remaining;
        return remaining / months;
    }
    return parseFloat(g.monthlyContribution) || 0;
}

function generateInvestmentSchedule(g) {
    // Mirrors generateSavingsSchedule, with one difference: when there's no target amount,
    // the fund is open-ended, so generation is capped at the end of next year (same cap
    // regular recurring bills use) instead of running until a target is reached.
    const rows = [];
    const targetAmount = parseFloat(g.targetAmount) || 0;
    const startAmount = parseFloat(g.startAmount) || 0;
    if (!g.startDate) return rows;
    if (targetAmount > 0 && startAmount >= targetAmount - 0.005) return rows;

    const contribution = getInvMonthlyContribution(g);
    if (!contribution || contribution <= 0.005) return rows;

    const paidByDate = {};
    const pendingByDate = {};
    (data.bills || []).forEach(b => {
        if (b.name !== g.name || !isInvestmentCategory(b.category)) return;
        if (b.paid) paidByDate[b.dueDate] = b;
        else pendingByDate[b.dueDate] = b;
    });

    const endOfNextYear = new Date(new Date().getFullYear() + 1, 11, 31);

    let currentDate = parseLocalDate(g.startDate);
    let value = startAmount;
    const MAX = 600;

    for (let i = 1; i <= MAX; i++) {
        if (targetAmount > 0 && value >= targetAmount - 0.005) break;
        if (targetAmount <= 0 && currentDate > endOfNextYear) break;

        const dateKey = toLocalDateInputValue(currentDate);
        const paidBill = paidByDate[dateKey];
        const pendingBill = pendingByDate[dateKey];

        let scheduledAmt = contribution;
        if (pendingBill) scheduledAmt = parseFloat(pendingBill.amount) || scheduledAmt;
        if (paidBill) scheduledAmt = parseFloat(paidBill.amount) || scheduledAmt;

        const realAmt = paidBill
            ? (paidBill.type === 'refund' ? -1 : 1) * (parseFloat(getBillDisplayAmount(paidBill)) || 0)
            : 0;
        const isPaidRow = !!paidBill;
        const totalAmt = isPaidRow ? realAmt : scheduledAmt;

        value = parseFloat((value + totalAmt).toFixed(2));
        rows.push({ nr: i, date: new Date(currentDate), amount: scheduledAmt, actualPaid: realAmt, value, paid: isPaidRow });

        const next = new Date(currentDate);
        next.setMonth(next.getMonth() + 1);
        currentDate = next;
    }

    return rows;
}

function generateInvestmentTransactions(g) {
    const fromAccount = g.txFromAccount || null;
    const toAccount = g.accountId || null;
    const priority = g.txPriority ?? 1;
    const seriesId = g.id;

    // Remove existing planned (not paid) generated transactions for this investment
    data.bills = data.bills.filter(b => !(b.investmentId === g.id && b.investmentGenerated && !b.paid));

    // Sync name on paid generated transactions
    data.bills = data.bills.map(b =>
        (b.investmentId === g.id && b.investmentGenerated && b.paid) ? { ...b, name: g.name } : b
    );

    const schedule = generateInvestmentSchedule(g);

    // Never duplicate over a paid transaction with the same due date
    const paidDueDates = new Set(
        data.bills.filter(b => b.investmentId === g.id && b.investmentGenerated && b.paid).map(b => b.dueDate)
    );

    const newBills = schedule
        .filter(row => !row.paid && !paidDueDates.has(toLocalDateInputValue(row.date)))
        .map(row => ({
            id: crypto.randomUUID(),
            seriesId,
            name: g.name,
            category: "Investments",
            type: "payment",
            amount: parseFloat(row.amount.toFixed(2)),
            actualAmount: null,
            dueDate: toLocalDateInputValue(row.date),
            actualDate: null,
            priority,
            frequency: "one-time",
            interval: 1,
            endDate: null,
            notes: "",
            paid: false,
            fromAccount,
            toAccount,
            investmentId: g.id,
            investmentGenerated: true
        }));

    data.bills.push(...newBills);
}

function renderInvestmentsSummaryCards() {
    const funds = (data.investments || []).filter(g => !g.archived);
    let totalTarget = 0, totalValue = 0, totalContributed = 0, totalGrowth = 0, reached = 0, withTarget = 0;
    for (const g of funds) {
        const targetAmt = parseFloat(g.targetAmount) || 0;
        const value = getInvValue(g);
        const growth = (data.bills || [])
            .filter(b => b.paid && ["interest", "growth", "loss"].includes(b.type) && b.name === g.name && isInvestmentCategory(b.category))
            .reduce((sum, b) => {
                const amt = parseFloat(getBillDisplayAmount(b)) || 0;
                return b.type === "loss" ? sum - amt : sum + amt;
            }, 0);
        totalValue += value;
        totalGrowth += growth;
        totalContributed += value - growth;
        if (targetAmt > 0) {
            withTarget++;
            totalTarget += targetAmt;
            if (value >= targetAmt) reached++;
        }
    }
    const el = id => document.getElementById(id);
    if (el("ivSumContributed")) el("ivSumContributed").textContent = formatMoney(totalContributed);
    if (el("ivSumValue"))       el("ivSumValue").textContent       = formatMoney(totalValue);
    if (el("ivSumGrowth"))      el("ivSumGrowth").textContent      = formatMoney(totalGrowth);
    if (el("ivSumReached"))     el("ivSumReached").textContent     = `${reached} / ${withTarget}`;

    const existingIpb = document.getElementById("insightsProgressBar");
    if (existingIpb) existingIpb.remove();
    document.querySelector(".summary-grid-top")?.classList.remove("has-progress-bar");

    if (withTarget > 0) {
        const pct = totalTarget > 0 ? Math.min((totalValue / totalTarget) * 100, 100).toFixed(1) : 0;
        const ipb = document.createElement("div");
        ipb.id = "insightsProgressBar";
        ipb.className = "insights-progress-bar visible";
        ipb.innerHTML = `
            <div class="ipb-track">
                <div class="ipb-segments">
                    <div class="ipb-segment iv-ipb-segment" style="width:${pct}%;"></div>
                </div>
            </div>
            <div class="ipb-labels-row">
                <span class="iv-ipb-label--value">Value <strong>${formatMoney(totalValue)}</strong></span>
                <span class="iv-ipb-label--target">Target <strong>${formatMoney(totalTarget)}</strong></span>
            </div>`;
        document.querySelector(".summary-grid-wrap")?.appendChild(ipb);
        document.querySelector(".summary-grid-top")?.classList.add("has-progress-bar");
    }
}

function toggleInvExpand(id) {
    expandedInvId = expandedInvId === id ? null : id;
    renderInvestmentsPage();

    if (expandedInvId) {
        requestAnimationFrame(() => requestAnimationFrame(() => {
            const table = document.querySelector(`#iv-card-${expandedInvId} .acc-tx-table`);
            if (!table) return;
            const firstPaid = table.querySelector(".acc-tx-paid");
            if (!firstPaid) {
                // Nothing paid yet — the earliest (first) transaction sits at the bottom
                // of the list (rows are rendered latest-first), so scroll there instead
                // of leaving the view on the furthest-out planned transaction.
                table.scrollTop = table.scrollHeight;
                return;
            }
            const rowH       = firstPaid.offsetHeight || 36;
            const tableTop   = table.getBoundingClientRect().top;
            const paidTop    = firstPaid.getBoundingClientRect().top;
            const contentPos = (paidTop - tableTop) + table.scrollTop;
            table.scrollTop  = Math.max(0, contentPos - rowH * 3);
        }));
    }
}

function openInvestmentValueModal(fundId) {
    const fund = (data.investments || []).find(g => g.id === fundId);
    if (!fund) return;
    const modal = document.getElementById("investmentValueModal");
    modal._fundId = fundId;
    document.getElementById("investmentValueFundName").textContent = fund.name;
    document.getElementById("investmentValueTracked").value = formatMoney(getInvValue(fund));
    document.getElementById("investmentValueCurrent").value = "";
    document.getElementById("investmentValueDate").value = toLocalDateInputValue(new Date());
    document.getElementById("investmentValuePreview").style.display = "none";
    document.getElementById("investmentValueOverride").checked = false;

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const pendingDue = (data.bills || []).filter(b =>
        b.name === fund.name &&
        isInvestmentCategory(b.category) &&
        !b.paid &&
        (b.type === "payment" || b.type === "refund") &&
        parseLocalDate(b.dueDate) <= today
    );

    const warningEl = document.getElementById("investmentValueWarning");
    const overrideWrap = document.getElementById("investmentValueOverrideWrap");
    const formWrap = document.getElementById("investmentValueFormWrap");
    if (pendingDue.length > 0) {
        const list = pendingDue.map(b =>
            `${b.type === "refund" ? "Withdrawal" : "Deposit"} of ${formatMoney(parseFloat(b.amount) || 0)} (due ${formatDisplayDate(parseLocalDate(b.dueDate))})`
        ).join(", ");
        warningEl.innerHTML = `⚠️ This fund has unpaid planned transactions already due: ${escapeHtml(list)}. Mark them as paid first — otherwise the Growth/Loss recorded now will mix in your own contributions.`;
        warningEl.style.display = "";
        overrideWrap.style.display = "";
        formWrap.style.display = "none";
    } else {
        warningEl.style.display = "none";
        overrideWrap.style.display = "none";
        formWrap.style.display = "";
    }

    updateCurrencyInputDisplay();
    modal.classList.add("active");
}

function toggleInvestmentValueForm() {
    const checked = document.getElementById("investmentValueOverride").checked;
    document.getElementById("investmentValueFormWrap").style.display = checked ? "" : "none";
}

function previewInvestmentValueUpdate() {
    const modal = document.getElementById("investmentValueModal");
    const fund = (data.investments || []).find(g => g.id === modal._fundId);
    const previewEl = document.getElementById("investmentValuePreview");
    if (!fund) { previewEl.style.display = "none"; return; }

    const enteredEl = document.getElementById("investmentValueCurrent");
    if (enteredEl.value === "") {
        previewEl.style.display = "none";
        return;
    }

    const tracked = getInvValue(fund);
    const entered = parseFloat(enteredEl.value) || 0;
    const delta = Math.round((entered - tracked) * 100) / 100;

    if (Math.abs(delta) < 0.005) {
        previewEl.innerHTML = "No change — this matches what's already tracked.";
    } else if (delta > 0) {
        previewEl.innerHTML = `This will record a <strong>Growth of ${formatMoney(delta)}</strong>.`;
    } else {
        previewEl.innerHTML = `This will record a <strong>Loss of ${formatMoney(Math.abs(delta))}</strong>.`;
    }
    previewEl.style.display = "";
}

function saveInvestmentValueUpdate() {
    const modal = document.getElementById("investmentValueModal");
    const fund = (data.investments || []).find(g => g.id === modal._fundId);
    if (!fund) return;

    const warningVisible = document.getElementById("investmentValueWarning").style.display !== "none";
    if (warningVisible && !document.getElementById("investmentValueOverride").checked) {
        document.getElementById("investmentValueOverride").focus();
        return;
    }

    const enteredEl = document.getElementById("investmentValueCurrent");
    if (enteredEl.value === "") { enteredEl.focus(); return; }
    const dateEl = document.getElementById("investmentValueDate");
    if (!dateEl.value) { dateEl.focus(); return; }

    const tracked = getInvValue(fund);
    const entered = parseFloat(enteredEl.value) || 0;
    const delta = Math.round((entered - tracked) * 100) / 100;

    if (Math.abs(delta) < 0.005) {
        closeInvestmentValueModal();
        return;
    }

    const entryDate = dateEl.value;
    const type = delta > 0 ? "growth" : "loss";
    const amount = Math.abs(delta);

    data.bills.push({
        id: crypto.randomUUID(),
        seriesId: crypto.randomUUID(),
        name: fund.name,
        category: "Investments",
        type,
        amount,
        actualAmount: amount,
        dueDate: entryDate,
        actualDate: entryDate,
        priority: 1,
        frequency: "one-time",
        interval: 1,
        endDate: null,
        notes: "",
        paid: true,
        fromAccount: type === "loss" ? (fund.accountId || null) : null,
        toAccount: type === "growth" ? (fund.accountId || null) : null,
        debtId: null,
        debtGenerated: false,
        debtPrincipal: null,
        debtInterest: null
    });

    saveData();
    renderInvestmentsPage();
    closeInvestmentValueModal();
}

function closeInvestmentValueModal() {
    document.getElementById("investmentValueModal").classList.remove("active");
}

function renderInvCard(g) {
    const targetAmt  = parseFloat(g.targetAmount) || 0;
    const hasTarget  = targetAmt > 0;
    const value      = getInvValue(g);
    const left       = Math.max(0, targetAmt - value);
    const pct        = hasTarget ? Math.min((value / targetAmt) * 100, 100) : 0;
    const isComplete = hasTarget && value >= targetAmt;
    const isExpanded = expandedInvId === g.id;
    const growthEarned = (data.bills || [])
        .filter(b => b.paid && ["interest", "growth", "loss"].includes(b.type) && b.name === g.name && isInvestmentCategory(b.category))
        .reduce((sum, b) => {
            const amt = parseFloat(getBillDisplayAmount(b)) || 0;
            return b.type === "loss" ? sum - amt : sum + amt;
        }, 0);

    const acc      = g.accountId ? (data.accounts || []).find(a => a.id === g.accountId) : null;
    const accLabel = acc ? escapeHtml(acc.name) : "No account linked";

    const cur = new Date().getFullYear();
    const startDate = g.startDate ? parseLocalDate(g.startDate) : null;
    const targetDate = g.targetDate ? parseLocalDate(g.targetDate) : null;
    const spansMultiYear = (startDate && startDate.getFullYear() !== cur) || (targetDate && targetDate.getFullYear() !== cur);
    const fmtDesktop = d => d.toLocaleDateString("en-US", { day: "numeric", month: "short", ...(d.getFullYear() !== cur && { year: "numeric" }) });
    const fmtMobile  = d => spansMultiYear
        ? d.toLocaleDateString("en-US", { month: "short" }) + " '" + String(d.getFullYear()).slice(-2)
        : d.toLocaleDateString("en-US", { day: "numeric", month: "short" });
    const startD = startDate ? fmtDesktop(startDate) : "—";
    const targetD = targetDate ? fmtDesktop(targetDate) : "ongoing";
    const startM = startDate ? fmtMobile(startDate)  : "—";
    const targetM = targetDate ? fmtMobile(targetDate) : "ongoing";

    // Days left badge
    let daysHtml = "";
    if (g.archived) {
        daysHtml = `<span class="inv-badge inv-badge--archived">Archived</span>`;
    } else if (!isComplete && g.targetDate) {
        const diff = daysBetweenUTC(new Date(), parseLocalDate(g.targetDate));
        if (diff > 0)  daysHtml = `<span class="inv-badge inv-badge--days">${diff} days left</span>`;
        else           daysHtml = `<span class="inv-badge inv-badge--overdue">${Math.abs(diff)} days overdue</span>`;
    }

    const txHtml = isExpanded ? renderInvFundTransactions(g) : "";

    const statsCells = hasTarget ? `
          <div class="inv-stat">
            <span class="inv-stat-label">Period</span>
            <span class="inv-stat-value inv-period-desktop">${startD} → ${targetD}</span>
            <span class="inv-stat-value inv-period-mobile">${startM} → ${targetM}</span>
          </div>
          <div class="inv-stat">
            <span class="inv-stat-label">Status</span>
            <span class="inv-stat-value">${daysHtml || (isComplete ? '<span class="inv-badge inv-badge--complete">✓ Reached</span>' : '—')}</span>
          </div>
          <div class="inv-stat">
            <span class="inv-stat-label">Left to Reach</span>
            <span class="inv-stat-value inv-stat-left">${isComplete ? '—' : formatMoney(left)}</span>
          </div>
          <div class="inv-stat">
            <span class="inv-stat-label">Monthly Target</span>
            <span class="inv-stat-value inv-stat-monthly">${(() => {
                if (isComplete || g.archived || left <= 0) return '—';
                const monthly = getInvMonthlyContribution(g);
                return monthly > 0.005 ? formatMoney(monthly) + '/mo' : '—';
            })()}</span>
          </div>
          ${growthEarned !== 0 ? `
          <div class="inv-stat inv-stat--growth-cell">
            <span class="inv-stat-label">Growth Earned</span>
            <span class="inv-stat-value inv-stat-growth"${growthEarned < 0 ? ' style="color:var(--pink-text);"' : ''}>${formatMoney(growthEarned)}</span>
          </div>` : ""}` : `
          <div class="inv-stat">
            <span class="inv-stat-label">Started</span>
            <span class="inv-stat-value inv-period-desktop">${startD}</span>
            <span class="inv-stat-value inv-period-mobile">${startM}</span>
          </div>
          <div class="inv-stat">
            <span class="inv-stat-label">Status</span>
            <span class="inv-stat-value">${g.archived ? daysHtml : '<span class="inv-badge inv-badge--days">Ongoing</span>'}</span>
          </div>
          ${growthEarned !== 0 ? `
          <div class="inv-stat inv-stat--growth-cell">
            <span class="inv-stat-label">Growth Earned</span>
            <span class="inv-stat-value inv-stat-growth"${growthEarned < 0 ? ' style="color:var(--pink-text);"' : ''}>${formatMoney(growthEarned)}</span>
          </div>` : ""}`;

    return `
    <div class="inv-fund-card${isComplete ? " inv-fund-card--complete" : ""}${g.archived ? " inv-fund-card--archived" : ""}" id="iv-card-${g.id}">
      <div class="inv-fund-header" onclick="toggleInvExpand('${g.id}')">
        <span class="inv-fund-name">${escapeHtml(g.name)}</span>
        <div class="inv-fund-value-wrap">
          <span class="inv-fund-value">${formatMoney(value)}</span>
          <span class="inv-fund-value-label">Value</span>
        </div>
        <span class="inv-fund-account">${accLabel}</span>
        <div class="inv-fund-ctrls">
          <button class="mini-btn edit-btn app-tooltip-trigger inv-fund-edit" onclick="event.stopPropagation();openInvestmentValueModal('${g.id}')"><svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 8 3 4 7 4"/><path d="M3 4 L7.5 8.5 A6 6 0 1 1 4 12"/></svg><span class="app-tooltip">Update Value</span></button>
          <button class="mini-btn edit-btn app-tooltip-trigger inv-fund-edit" onclick="event.stopPropagation();openInvestmentModal('${g.id}')"><svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M13.5 3.5 L16.5 6.5 L7 16 L3 17 L4 13 Z"/><line x1="11" y1="5.5" x2="14.5" y2="9"/></svg><span class="app-tooltip">Edit</span></button>
          <div class="acc-page-chevron${isExpanded ? " acc-page-chevron--open" : ""}">
            <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="5 8 10 13 15 8"/>
            </svg>
          </div>
        </div>
      </div>
      <div class="inv-fund-progress">
        ${hasTarget ? `
        <div class="ipb-track">
          <div class="ipb-segments">
            <div class="ipb-segment" style="width:${pct.toFixed(1)}%;background:${g.archived ? 'var(--muted)' : (isComplete ? 'var(--mint)' : 'var(--blue)')};"></div>
          </div>
        </div>
        <div class="inv-fund-bar-labels">
          <span class="inv-fund-pct">${pct.toFixed(0)}%</span>
          <span class="inv-fund-of">${formatMoney(value)} of ${formatMoney(targetAmt)}</span>
        </div>` : ""}
        ${isExpanded ? renderInvFundChart(g) : ""}
        <div class="inv-fund-stats${growthEarned !== 0 ? ' inv-fund-stats--with-growth' : ''}${!hasTarget ? ' inv-fund-stats--no-target' : ''}">
          ${statsCells}
        </div>
      </div>
      ${isExpanded ? `<div class="inv-fund-tx">${txHtml}</div>` : ""}
    </div>`;
}

let ivChartData = null;
let ivResizeTimer = null;
let ivResizeHandler = null;

function renderInvChart() {
    const funds = data.investments || [];
    if (funds.length === 0) return "";
    const fundNames = funds.map(g => g.name);

    const allBills = (data.bills || [])
        .filter(b => isInvestmentCategory(b.category) && fundNames.includes(b.name))
        .sort((a, b) => parseLocalDate(getBillDisplayDate(a)) - parseLocalDate(getBillDisplayDate(b)));
    const paidBills = allBills.filter(b => b.paid);
    if (allBills.length === 0) return "";

    const firstBill = parseLocalDate(getBillDisplayDate(allBills[0]));
    const chartStart = new Date(firstBill.getFullYear(), firstBill.getMonth(), 1);
    const targetDates = funds.filter(g => g.targetDate).map(g => parseLocalDate(g.targetDate));
    const latestTarget = targetDates.length > 0 ? new Date(Math.max(...targetDates)) : null;
    const lastBillDate = parseLocalDate(getBillDisplayDate(allBills[allBills.length - 1]));
    const endCandidate = latestTarget && latestTarget > lastBillDate ? latestTarget : lastBillDate;
    const chartEnd = new Date(endCandidate.getFullYear(), endCandidate.getMonth(), 1);

    const months = [];
    let cur = new Date(chartStart);
    while (cur <= chartEnd) { months.push(new Date(cur)); cur = new Date(cur.getFullYear(), cur.getMonth() + 1, 1); }
    if (months.length < 2) return "";

    const initBal = funds.reduce((s, g) => s + (parseFloat(g.startAmount) || 0), 0);
    const totalTarget = funds.reduce((s, g) => s + (parseFloat(g.targetAmount) || 0), 0);

    const lastPaidDate = paidBills.length > 0 ? parseLocalDate(getBillDisplayDate(paidBills[paidBills.length - 1])) : null;
    const lastPaidMonth = lastPaidDate ? new Date(lastPaidDate.getFullYear(), lastPaidDate.getMonth(), 1) : null;
    const actualPts = [];
    const contributedPts = [];
    if (lastPaidMonth) {
        for (const m of months) {
            if (m > lastPaidMonth) break;
            const endOfM = new Date(m.getFullYear(), m.getMonth() + 1, 0, 23, 59, 59);
            let bal = initBal;
            let contribBal = initBal;
            for (const b of paidBills) {
                const d = parseLocalDate(getBillDisplayDate(b));
                if (d > endOfM) continue;
                const amt = parseFloat(getBillDisplayAmount(b)) || 0;
                bal += (b.type === "refund" || b.type === "loss") ? -amt : amt;
                if (b.type === "payment" || b.type === "refund") {
                    contribBal += b.type === "refund" ? -amt : amt;
                }
            }
            actualPts.push({ m, v: bal });
            contributedPts.push({ m, v: contribBal });
        }
    }

    const plannedPts = [];
    for (const m of months) {
        const endOfM = new Date(m.getFullYear(), m.getMonth() + 1, 0, 23, 59, 59);
        let bal = initBal;
        for (const b of allBills) {
            const d = parseLocalDate(getBillDisplayDate(b));
            if (d > endOfM) continue;
            const amt = parseFloat(b.amount) || 0;
            bal += (b.type === "refund" || b.type === "loss") ? -amt : amt;
        }
        plannedPts.push({ m, v: bal });
    }

    if (actualPts.length === 0 && plannedPts.length < 2) return "";

    const hasPlan = plannedPts.length > 1;
    const hasGrowth = contributedPts.length > 1;
    const legend = `<div class="inv-chart-legend">
        <span class="inv-legend-item"><svg width="24" height="6"><line x1="0" y1="3" x2="24" y2="3" stroke="var(--blue)" stroke-width="2.5"/></svg>Actual</span>
        ${hasPlan ? `<span class="inv-legend-item"><svg width="24" height="6"><line x1="0" y1="3" x2="24" y2="3" stroke="var(--blue)" stroke-width="2" stroke-dasharray="6,4" opacity="0.6"/></svg>Planned</span>` : ""}
        ${hasGrowth ? `<span class="inv-legend-item"><span style="width:12px;height:12px;border-radius:2px;background:var(--mint-soft-2);display:inline-block;"></span>Growth</span>` : ""}
    </div>`;

    ivChartData = { months, actualPts, plannedPts, contributedPts, totalTarget, chartStart, chartEnd };

    return `<div class="inv-chart" id="ivChartContainer">
        <div class="inv-chart-tip" id="ivChartTip" style="display:none;"></div>
        <div class="inv-chart-header">
            <span class="inv-chart-title">INVESTMENT TREND</span>
            ${legend}
        </div>
        <svg id="ivChartSvg" style="display:block;width:100%;"></svg>
    </div>`;
}

function drawInvChartSvg() {
    if (!ivChartData) return;
    const svgEl = document.getElementById("ivChartSvg");
    if (!svgEl) return;

    const W = Math.floor(svgEl.getBoundingClientRect().width);
    if (W < 60) return;

    const { months: allMonths, actualPts: allActual, plannedPts: allPlanned, contributedPts: allContributed } = ivChartData;

    const isMobile = W < 550;
    const isTablet = W >= 550 && W < 800;
    const threshold   = isMobile ? 12 : isTablet ? 18 : 24;
    const futureExtra = isMobile ? 2  : isTablet ? 3  : 4;

    let months, actualPts, plannedPts, contributedPts;
    if (allMonths.length > threshold) {
        const now = new Date();
        const actualMonthCount = allActual.length;
        const futureCap = actualMonthCount >= threshold - futureExtra ? futureExtra : threshold - actualMonthCount;
        const capEnd   = new Date(now.getFullYear(), now.getMonth() + futureCap, 1);
        const capStart = new Date(capEnd.getFullYear(), capEnd.getMonth() - threshold + 1, 1);
        const startMonth = capStart > allMonths[0] ? capStart : allMonths[0];
        months     = allMonths.filter(m => m >= startMonth && m <= capEnd);
        actualPts  = allActual.filter(p => p.m >= startMonth && p.m <= capEnd);
        plannedPts = allPlanned.filter(p => p.m >= startMonth && p.m <= capEnd);
        contributedPts = allContributed.filter(p => p.m >= startMonth && p.m <= capEnd);
        if (months.length < 2) { months = allMonths; actualPts = allActual; plannedPts = allPlanned; contributedPts = allContributed; }
    } else {
        months = allMonths; actualPts = allActual; plannedPts = allPlanned; contributedPts = allContributed;
    }

    const chartStart = months[0];
    const chartEnd   = months[months.length - 1];

    const titleEl = document.querySelector("#ivChartContainer .inv-chart-title");
    if (titleEl) {
        const fmt = m => m.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
        titleEl.textContent = `INVESTMENT TREND  ·  ${fmt(chartStart)} – ${fmt(chartEnd)}`;
    }

    // Responsive layout — all values in real pixels
    const pL = Math.round(Math.max(42, Math.min(52, W * 0.09)));
    const pR = 10, pT = 12, pB = 24;
    const H = Math.round(Math.max(110, Math.min(170, W * 0.2)));
    const cW = W - pL - pR, cH = H - pT - pB;

    const allVals = [...actualPts.map(p => p.v), ...plannedPts.map(p => p.v), ...contributedPts.map(p => p.v), 0];
    const minV = Math.min(...allVals);
    const maxV = Math.max(...allVals) || 1;
    const vRange = maxV - minV || 1;

    const xOf = m => (pL + ((m - chartStart) / (chartEnd - chartStart || 1)) * cW).toFixed(1);
    const yOf = v => (pT + cH - ((v - minV) / vRange) * cH).toFixed(1);

    const labelStep = 1;
    const fontSize = W < 380 ? 9 : 10;

    let gridLines = "";
    for (let i = 0; i <= 4; i++) {
        const v = minV + (vRange * i / 4);
        const y = yOf(v);
        const lbl = v >= 1000 ? `$${(v/1000).toFixed(0)}k` : `$${Math.round(v)}`;
        gridLines += `<line x1="${pL}" y1="${y}" x2="${W - pR}" y2="${y}" stroke="var(--line)" stroke-width="0.5"/>
        <text x="${pL - 6}" y="${y}" text-anchor="end" dominant-baseline="middle" font-size="${fontSize}" fill="var(--muted)">${lbl}</text>`;
    }

    const spansYears = months[0].getFullYear() !== months[months.length - 1].getFullYear();
    let xLabels = "";
    months.filter((_, i) => i % labelStep === 0 || i === months.length - 1).forEach((m, i) => {
        const showYear = spansYears && (i === 0 || m.getMonth() === 0);
        const lbl = showYear
            ? m.toLocaleDateString('en-US', { month: 'short', year: '2-digit' })
            : m.toLocaleDateString('en-US', { month: 'short' });
        xLabels += `<text x="${xOf(m)}" y="${H - 6}" text-anchor="middle" font-size="${fontSize}" fill="var(--muted)">${lbl}</text>`;
    });

    const toPoints = pts => pts.map(p => `${xOf(p.m)},${yOf(p.v)}`).join(" ");
    const band = (actualPts.length > 1 && contributedPts.length === actualPts.length)
        ? `<polygon points="${toPoints(actualPts)} ${[...contributedPts].reverse().map(p => `${xOf(p.m)},${yOf(p.v)}`).join(" ")}" fill="var(--mint-soft-2)" opacity="0.6"/>`
        : "";
    const contributedLine = contributedPts.length > 1
        ? `<polyline points="${toPoints(contributedPts)}" fill="none" stroke="var(--muted)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" opacity="0.7"/>` : "";
    const actualLine = actualPts.length > 1
        ? `<polyline points="${toPoints(actualPts)}" fill="none" stroke="var(--blue)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>` : "";
    const plannedLine = plannedPts.length > 1
        ? `<polyline points="${toPoints(plannedPts)}" fill="none" stroke="var(--blue)" stroke-width="2" stroke-dasharray="6,4" stroke-linecap="round" opacity="0.6"/>` : "";

    let dots = "";
    plannedPts.forEach(p => {
        const x = xOf(p.m), y = yOf(p.v);
        const lbl = p.v >= 1000 ? `$${(p.v/1000).toFixed(1)}k` : `$${Math.round(p.v)}`;
        dots += `<circle cx="${x}" cy="${y}" r="4" stroke="var(--blue)" stroke-width="1.5" opacity="0.7" style="fill:var(--card);cursor:pointer;" onmouseenter="ivShowTip(this,'${lbl}','planned')" onmouseleave="ivHideTip(this)"/>`;
    });
    actualPts.forEach((p, i) => {
        const x = xOf(p.m), y = yOf(p.v);
        const lbl = p.v >= 1000 ? `$${(p.v/1000).toFixed(1)}k` : `$${Math.round(p.v)}`;
        const contrib = contributedPts[i];
        const growthLbl = contrib ? ` (${(p.v - contrib.v) >= 0 ? "+" : "−"}${formatMoney(Math.abs(p.v - contrib.v))} growth)` : "";
        dots += `<circle cx="${x}" cy="${y}" r="5" fill="var(--blue)" stroke-width="1.5" style="stroke:var(--card);cursor:pointer;" onmouseenter="ivShowTip(this,'${lbl}${growthLbl}')" onmouseleave="ivHideTip(this)"/>`;
    });

    svgEl.removeAttribute("width");
    svgEl.setAttribute("viewBox", `0 0 ${W} ${H}`);
    svgEl.setAttribute("height", H);
    svgEl.innerHTML = `${gridLines}${xLabels}${band}${contributedLine}${actualLine}${plannedLine}${dots}`;
}

function computeInvFundChartData(fund) {
    const bills = (data.bills || [])
        .filter(b => isInvestmentCategory(b.category) && b.name === fund.name)
        .sort((a, b) => parseLocalDate(getBillDisplayDate(a)) - parseLocalDate(getBillDisplayDate(b)));
    if (bills.length === 0) return null;
    const paidBills = bills.filter(b => b.paid);

    const firstBill = parseLocalDate(getBillDisplayDate(bills[0]));
    const chartStart = new Date(firstBill.getFullYear(), firstBill.getMonth(), 1);
    const targetDate = fund.targetDate ? parseLocalDate(fund.targetDate) : null;
    const lastBillDate = parseLocalDate(getBillDisplayDate(bills[bills.length - 1]));
    const endCandidate = targetDate && targetDate > lastBillDate ? targetDate : lastBillDate;
    const chartEnd = new Date(endCandidate.getFullYear(), endCandidate.getMonth(), 1);

    const months = [];
    let cur = new Date(chartStart);
    while (cur <= chartEnd) { months.push(new Date(cur)); cur = new Date(cur.getFullYear(), cur.getMonth() + 1, 1); }
    if (months.length < 2) return null;

    const initBal = parseFloat(fund.startAmount) || 0;

    const lastPaidDate = paidBills.length > 0 ? parseLocalDate(getBillDisplayDate(paidBills[paidBills.length - 1])) : null;
    const lastPaidMonth = lastPaidDate ? new Date(lastPaidDate.getFullYear(), lastPaidDate.getMonth(), 1) : null;
    const actualPts = [];
    const contributedPts = [];
    if (lastPaidMonth) {
        for (const m of months) {
            if (m > lastPaidMonth) break;
            const endOfM = new Date(m.getFullYear(), m.getMonth() + 1, 0, 23, 59, 59);
            let bal = initBal;
            let contribBal = initBal;
            for (const b of paidBills) {
                const d = parseLocalDate(getBillDisplayDate(b));
                if (d > endOfM) continue;
                const amt = parseFloat(getBillDisplayAmount(b)) || 0;
                bal += (b.type === "refund" || b.type === "loss") ? -amt : amt;
                if (b.type === "payment" || b.type === "refund") {
                    contribBal += b.type === "refund" ? -amt : amt;
                }
            }
            actualPts.push({ m, v: bal });
            contributedPts.push({ m, v: contribBal });
        }
    }

    const plannedPts = [];
    for (const m of months) {
        const endOfM = new Date(m.getFullYear(), m.getMonth() + 1, 0, 23, 59, 59);
        let bal = initBal;
        for (const b of bills) {
            const d = parseLocalDate(getBillDisplayDate(b));
            if (d > endOfM) continue;
            const amt = parseFloat(b.amount) || 0;
            bal += (b.type === "refund" || b.type === "loss") ? -amt : amt;
        }
        plannedPts.push({ m, v: bal });
    }

    if (actualPts.length === 0 && plannedPts.length < 2) return null;
    return { months, actualPts, plannedPts, contributedPts, chartStart, chartEnd };
}

let ivFundChartData = {};

function renderInvFundChart(fund) {
    const chartData = computeInvFundChartData(fund);
    if (!chartData) { delete ivFundChartData[fund.id]; return ""; }
    ivFundChartData[fund.id] = chartData;
    const hasPlan = chartData.plannedPts.length > 1;
    const hasGrowth = chartData.contributedPts.length > 1;
    const legend = `<div class="inv-chart-legend">
        <span class="inv-legend-item"><svg width="18" height="6"><line x1="0" y1="3" x2="18" y2="3" stroke="var(--blue)" stroke-width="2"/></svg>Actual</span>
        ${hasPlan ? `<span class="inv-legend-item"><svg width="18" height="6"><line x1="0" y1="3" x2="18" y2="3" stroke="var(--blue)" stroke-width="1.5" stroke-dasharray="5,3" opacity="0.6"/></svg>Planned</span>` : ""}
        ${hasGrowth ? `<span class="inv-legend-item"><span style="width:10px;height:10px;border-radius:2px;background:var(--mint-soft-2);display:inline-block;"></span>Growth</span>` : ""}
    </div>`;
    return `<div class="inv-chart inv-card-chart">
        <div class="inv-chart-tip" style="display:none;"></div>
        <div class="inv-chart-header inv-card-chart-header">${legend}</div>
        <svg id="ivCardChartSvg-${fund.id}" style="display:block;width:100%;"></svg>
    </div>`;
}

function drawInvFundChartSvg(fundId) {
    const chartData = ivFundChartData[fundId];
    if (!chartData) return;
    const svgEl = document.getElementById(`ivCardChartSvg-${fundId}`);
    if (!svgEl) return;

    const W = Math.floor(svgEl.getBoundingClientRect().width);
    if (W < 60) return;

    const { months: allMonths, actualPts: allActual, plannedPts: allPlanned, contributedPts: allContributed } = chartData;

    const isMobile = W < 550;
    const threshold   = isMobile ? 10 : 16;
    const futureExtra = isMobile ? 2  : 3;

    let months, actualPts, plannedPts, contributedPts;
    if (allMonths.length > threshold) {
        const now = new Date();
        const actualMonthCount = allActual.length;
        const futureCap = actualMonthCount >= threshold - futureExtra ? futureExtra : threshold - actualMonthCount;
        const capEnd   = new Date(now.getFullYear(), now.getMonth() + futureCap, 1);
        const capStart = new Date(capEnd.getFullYear(), capEnd.getMonth() - threshold + 1, 1);
        const startMonth = capStart > allMonths[0] ? capStart : allMonths[0];
        months     = allMonths.filter(m => m >= startMonth && m <= capEnd);
        actualPts  = allActual.filter(p => p.m >= startMonth && p.m <= capEnd);
        plannedPts = allPlanned.filter(p => p.m >= startMonth && p.m <= capEnd);
        contributedPts = allContributed.filter(p => p.m >= startMonth && p.m <= capEnd);
        if (months.length < 2) { months = allMonths; actualPts = allActual; plannedPts = allPlanned; contributedPts = allContributed; }
    } else {
        months = allMonths; actualPts = allActual; plannedPts = allPlanned; contributedPts = allContributed;
    }

    const chartStart = months[0];
    const chartEnd   = months[months.length - 1];

    const pL = Math.round(Math.max(32, Math.min(42, W * 0.09)));
    const pR = 8, pT = 8, pB = 16;
    const H = Math.round(Math.max(70, Math.min(100, W * 0.16)));
    const cW = W - pL - pR, cH = H - pT - pB;

    const allVals = [...actualPts.map(p => p.v), ...plannedPts.map(p => p.v), ...contributedPts.map(p => p.v), 0];
    const minV = Math.min(...allVals);
    const maxV = Math.max(...allVals) || 1;
    const vRange = maxV - minV || 1;

    const xOf = m => (pL + ((m - chartStart) / (chartEnd - chartStart || 1)) * cW).toFixed(1);
    const yOf = v => (pT + cH - ((v - minV) / vRange) * cH).toFixed(1);

    const fontSize = 9;

    let gridLines = "";
    for (let i = 0; i <= 2; i++) {
        const v = minV + (vRange * i / 2);
        const y = yOf(v);
        const lbl = v >= 1000 ? `$${(v/1000).toFixed(0)}k` : `$${Math.round(v)}`;
        gridLines += `<line x1="${pL}" y1="${y}" x2="${W - pR}" y2="${y}" stroke="var(--line)" stroke-width="0.5"/>
        <text x="${pL - 5}" y="${y}" text-anchor="end" dominant-baseline="middle" font-size="${fontSize}" fill="var(--muted)">${lbl}</text>`;
    }

    const spansYears = months[0].getFullYear() !== months[months.length - 1].getFullYear();
    const fmtLbl = m => spansYears
        ? m.toLocaleDateString('en-US', { month: 'short', year: '2-digit' })
        : m.toLocaleDateString('en-US', { month: 'short' });
    const xLabels = `<text x="${xOf(months[0])}" y="${H - 4}" text-anchor="start" font-size="${fontSize}" fill="var(--muted)">${fmtLbl(months[0])}</text>
        <text x="${xOf(months[months.length - 1])}" y="${H - 4}" text-anchor="end" font-size="${fontSize}" fill="var(--muted)">${fmtLbl(months[months.length - 1])}</text>`;

    const toPoints = pts => pts.map(p => `${xOf(p.m)},${yOf(p.v)}`).join(" ");
    const band = (actualPts.length > 1 && contributedPts.length === actualPts.length)
        ? `<polygon points="${toPoints(actualPts)} ${[...contributedPts].reverse().map(p => `${xOf(p.m)},${yOf(p.v)}`).join(" ")}" fill="var(--mint-soft-2)" opacity="0.6"/>`
        : "";
    const contributedLine = contributedPts.length > 1
        ? `<polyline points="${toPoints(contributedPts)}" fill="none" stroke="var(--muted)" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" opacity="0.7"/>` : "";
    const actualLine = actualPts.length > 1
        ? `<polyline points="${toPoints(actualPts)}" fill="none" stroke="var(--blue)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>` : "";
    const plannedLine = plannedPts.length > 1
        ? `<polyline points="${toPoints(plannedPts)}" fill="none" stroke="var(--blue)" stroke-width="1.5" stroke-dasharray="5,3" stroke-linecap="round" opacity="0.6"/>` : "";

    let dots = "";
    plannedPts.forEach(p => {
        const x = xOf(p.m), y = yOf(p.v);
        const lbl = p.v >= 1000 ? `$${(p.v/1000).toFixed(1)}k` : `$${Math.round(p.v)}`;
        dots += `<circle cx="${x}" cy="${y}" r="3" stroke="var(--blue)" stroke-width="1.3" opacity="0.7" style="fill:var(--card);cursor:pointer;" onmouseenter="ivShowTip(this,'${lbl}','planned')" onmouseleave="ivHideTip(this)"/>`;
    });
    actualPts.forEach((p, i) => {
        const x = xOf(p.m), y = yOf(p.v);
        const lbl = p.v >= 1000 ? `$${(p.v/1000).toFixed(1)}k` : `$${Math.round(p.v)}`;
        const contrib = contributedPts[i];
        const growthLbl = contrib ? ` (${(p.v - contrib.v) >= 0 ? "+" : "−"}${formatMoney(Math.abs(p.v - contrib.v))} growth)` : "";
        dots += `<circle cx="${x}" cy="${y}" r="3.5" fill="var(--blue)" stroke-width="1.3" style="stroke:var(--card);cursor:pointer;" onmouseenter="ivShowTip(this,'${lbl}${growthLbl}')" onmouseleave="ivHideTip(this)"/>`;
    });

    svgEl.removeAttribute("width");
    svgEl.setAttribute("viewBox", `0 0 ${W} ${H}`);
    svgEl.setAttribute("height", H);
    svgEl.innerHTML = `${gridLines}${xLabels}${band}${contributedLine}${actualLine}${plannedLine}${dots}`;
}

function renderInvestmentsPage() {
    const container = document.getElementById("investmentsPageContent");
    if (!container) return;

    const funds = data.investments || [];

    if (funds.length === 0) {
        container.innerHTML = `
            <div class="inv-empty">
                <div class="inv-empty-icon">📈</div>
                <p>No investments yet.</p>
                <button class="inv-add-btn" onclick="openInvestmentModal()">+ Add Investment</button>
            </div>`;
        renderInvestmentsSummaryCards();
        return;
    }

    const fundsWithStatus = funds.map(g => ({ fund: g, status: getInvStatus(g) }));

    let filtered;
    if (ivFilter === 'all') {
        filtered = fundsWithStatus;
    } else {
        filtered = fundsWithStatus.filter(({ status }) => status === ivFilter);
    }

    const sorted = [...filtered].sort((a, b) => {
        const rank = s => s === 'active' ? 0 : s === 'ongoing' ? 1 : s === 'overdue' ? 2 : s === 'reached' ? 3 : 4;
        return rank(a.status) - rank(b.status);
    });

    const filterDefs = [
        { key: 'all', label: 'All' },
        { key: 'active', label: 'Active' },
        { key: 'ongoing', label: 'Ongoing' },
        { key: 'reached', label: 'Reached' },
        { key: 'overdue', label: 'Overdue' },
        { key: 'archived', label: 'Archived' },
    ];

    const pillsHtml = filterDefs.map(f => {
        let cls = 'filter-pill';
        if (ivFilter === f.key) cls += f.key === 'all' ? ' active' : ' iv-pill-active';
        return `<button class="${cls}" onclick="setIvFilter('${f.key}')">${f.label}</button>`;
    }).join('');

    const closeSvg = `<svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="4" x2="16" y2="16"/><line x1="16" y1="4" x2="4" y2="16"/></svg>`;
    const chartHtml = renderInvChart();
    const cardsHtml = sorted.length > 0
        ? sorted.map(({ fund }) => renderInvCard(fund)).join('')
        : `<div class="inv-empty-filter"><p>No investments match this filter.</p></div>`;

    const ivPageHelp = `Track your investments — here's how to set it up.&lt;br&gt;&lt;br&gt;` +
        `&lt;strong&gt;Step 1 — Add your investments&lt;/strong&gt;&lt;br&gt;` +
        `Add each investment one by one: a name, a start amount (what's already invested), and a start date. Add a target amount and target date if you're investing toward a specific goal — leave them blank for an ongoing investment with no fixed target.&lt;br&gt;` +
        `If you turn on &quot;Generate contribution transactions,&quot; the app creates your future contributions for you automatically. 🗓️ With a target date, it calculates a fixed monthly amount to reach your target exactly on time. 🔁 Without one, you set your own fixed Monthly Contribution instead.&lt;br&gt;&lt;br&gt;` +
        `&lt;strong&gt;Step 2 — Track your progress&lt;/strong&gt;&lt;br&gt;` +
        `Each card shows the current value (what you've contributed, plus any growth or loss), and — if you set a target — a progress bar, period, status, and how much is left to reach it.&lt;br&gt;` +
        `📊 Expand a card to see its full transaction history, and — once it has activity across at least two months — a trend chart with hover details.&lt;br&gt;` +
        `🔄 To record real-world growth or loss, don't guess the amount — use the &quot;Update Value&quot; button on the card, type in the current total value your platform shows, and the app works out the difference for you automatically.&lt;br&gt;&lt;br&gt;` +
        `&lt;strong&gt;Step 3 — Keep it up to date&lt;/strong&gt;&lt;br&gt;` +
        `As you make a contribution, mark its transaction complete from the Transaction List — the button reads Invested, Withdrawn, or Earned depending on the type — everything updates automatically.&lt;br&gt;` +
        `➕ You can add manual Deposit, Withdrawal, or Dividend transactions any time, for any investment, whether or not automatic generation is on.&lt;br&gt;` +
        `⚠️ If you use Update Value while a Deposit or Withdrawal is still unpaid and already due, the app warns you first — mark it Invested or Withdrawn (whichever applies) before updating the value, so your own contributions don't get mixed up with market growth.&lt;br&gt;` +
        `🗑️ Changed your mind about the plan? Use &quot;Delete all planned contributions&quot; in the edit screen to clear future ones and start fresh.&lt;br&gt;` +
        `📦 Done tracking an investment but want to keep its history? Archive it — it's hidden from the active list but never deleted.`;

    container.innerHTML = `
        <div class="inv-toolbar">
            <div class="filters-bar" id="ivFiltersBar">
                <span class="row-label">
                    <span class="help-icon" data-help-title="Filters" data-help="Filter investments by status.">🎛️</span>
                    Filters:
                </span>
                <div class="filters-all-row" id="ivFiltersRow">${pillsHtml}</div>
            </div>
            <span class="help-icon" data-help-title="Investments" data-help="${ivPageHelp}">ℹ️</span>
            <button class="inv-add-btn" onclick="openInvestmentModal()">+ Add Investment</button>
        </div>
        <div class="filters-mobile-bar" id="ivFiltersMobileBar">
            <button class="filters-mobile-toggle${ivFilter !== 'all' ? ' active' : ''}" id="ivFiltersToggleBtn">
                <span class="help-icon" data-help-title="Filters" data-help="Filter investments by status.">🎛️</span>
                Filters
            </button>
            <span class="help-icon" data-help-title="Investments" data-help="${ivPageHelp}">ℹ️</span>
            <button class="inv-add-btn" onclick="openInvestmentModal()">+ Add Investment</button>
        </div>
        <div id="ivFiltersModal" class="filters-modal-overlay" style="display:none;">
            <div class="filters-modal-box">
                <div class="filters-modal-header">
                    <span class="row-label">Filters:</span>
                    <button class="modal-close-btn" id="ivFiltersModalClose">${closeSvg}</button>
                </div>
                <div class="filters-modal-body" id="ivFiltersModalBody"></div>
            </div>
        </div>
        ${chartHtml}
        <div class="inv-cards-list">${cardsHtml}</div>`;

    renderInvestmentsSummaryCards();

    document.getElementById("ivFiltersToggleBtn")?.addEventListener("click", (e) => {
        if (e.target.classList.contains("help-icon")) return;
        const modal = document.getElementById("ivFiltersModal");
        const body  = document.getElementById("ivFiltersModalBody");
        const row   = document.getElementById("ivFiltersRow");
        if (modal && body && row) {
            body.appendChild(row);
            row.classList.add("in-modal");
            modal.style.display = "flex";
        }
    });

    document.getElementById("ivFiltersModalClose")?.addEventListener("click", () => closeIvFiltersModal());
    document.getElementById("ivFiltersModal")?.addEventListener("click", (e) => {
        if (e.target === e.currentTarget) closeIvFiltersModal();
    });

    if (ivResizeHandler) {
        window.removeEventListener("resize", ivResizeHandler);
        ivResizeHandler = null;
    }

    const redrawAllInvCharts = () => {
        if (chartHtml) drawInvChartSvg();
        sorted.forEach(({ fund }) => drawInvFundChartSvg(fund.id));
    };

    if (chartHtml || sorted.length > 0) {
        requestAnimationFrame(redrawAllInvCharts);
        ivResizeHandler = function() {
            clearTimeout(ivResizeTimer);
            ivResizeTimer = setTimeout(redrawAllInvCharts, 80);
        };
        window.addEventListener("resize", ivResizeHandler);
    }
}

function setIvFilter(status) {
    ivFilter = status;
    localStorage.setItem('ivStatusFilter', status);
    renderInvestmentsPage();
}

function closeIvFiltersModal() {
    const modal = document.getElementById("ivFiltersModal");
    const bar   = document.getElementById("ivFiltersBar");
    const row   = document.getElementById("ivFiltersRow");
    if (row && bar) { row.classList.remove("in-modal"); bar.appendChild(row); }
    if (modal) modal.style.display = "none";
}

function openInvestmentsPageInfoModal() {
    if (localStorage.getItem("ultimatePaycheckInvestmentsPageSeen") === "true") return;
    setTimeout(() => {
        const el = document.getElementById("investmentsPageInfoModal");
        if (el) el.classList.add("active");
    }, 50);
}

function closeInvestmentsPageInfoModal(dontShow = false) {
    if (dontShow) localStorage.setItem("ultimatePaycheckInvestmentsPageSeen", "true");
    document.getElementById("investmentsPageInfoModal").classList.remove("active");
}

window.setIvFilter = setIvFilter;
window.closeIvFiltersModal = closeIvFiltersModal;
window.toggleInvExpand = toggleInvExpand;
window.closeInvestmentsPageInfoModal = closeInvestmentsPageInfoModal;
window.openInvestmentValueModal = openInvestmentValueModal;
window.previewInvestmentValueUpdate = previewInvestmentValueUpdate;
window.saveInvestmentValueUpdate = saveInvestmentValueUpdate;
window.closeInvestmentValueModal = closeInvestmentValueModal;
window.toggleInvestmentValueForm = toggleInvestmentValueForm;
