function computeNetworthData() {
    const accounts = data.accounts || [];
    const debts = data.debts || [];
    const otherAssets = data.otherAssets || [];

    let cash = 0, bank = 0, savings = 0, investments = 0, creditCards = 0;
    for (const acc of accounts) {
        const bal = calcAccountBalance(acc.id, "", "").currentBalance;
        if (acc.type === "cash") cash += bal;
        else if (acc.type === "bank") bank += bal;
        else if (acc.type === "savings") savings += bal;
        else if (acc.type === "investment") investments += bal;
        else if (acc.type === "credit" && bal < 0) creditCards += Math.abs(bal);
    }

    let otherDebts = 0;
    for (const debt of debts) {
        if (debt.type === "credit_card") continue;
        otherDebts += getDebtBalance(debt);
    }

    const otherAssetsTotal = otherAssets.reduce((s, a) => s + (parseFloat(a.value) || 0), 0);

    const totalAssets = cash + bank + savings + investments + otherAssetsTotal;
    const totalLiabilities = creditCards + otherDebts;
    const netWorth = totalAssets - totalLiabilities;

    return { cash, bank, savings, investments, creditCards, otherDebts, otherAssetsTotal, totalAssets, totalLiabilities, netWorth, otherAssets };
}

function renderNetworthSummaryCards() {
    const nw = computeNetworthData();
    const el = id => document.getElementById(id);
    if (el("nwSumAssets")) el("nwSumAssets").textContent = formatMoney(nw.totalAssets);
    if (el("nwSumLiabilities")) el("nwSumLiabilities").textContent = formatMoney(nw.totalLiabilities);
    if (el("nwSumNet")) el("nwSumNet").textContent = formatMoney(nw.netWorth);
}

function renderNetworthBreakdownCards(nw) {
    const R = 66, CX = 90, CY = 90, SW = 30, CIRC = 2 * Math.PI * R;
    const assetGroups = [
        { label: "Cash", value: nw.cash, color: "var(--yellow)", text: "var(--yellow-text)" },
        { label: "Bank", value: nw.bank, color: "var(--mint)", text: "var(--mint-text)" },
        { label: "Savings", value: nw.savings, color: "var(--purple)", text: "var(--purple-text)" },
        { label: "Investments", value: nw.investments, color: "var(--blue)", text: "var(--blue-text)" },
        { label: "Other Assets", value: nw.otherAssetsTotal, color: "var(--peach)", text: "var(--peach-text)" }
    ];
    const loansTotal = (data.debts || []).filter(d => d.type === "loan").reduce((s, d) => s + getDebtBalance(d), 0);
    const otherDebtsTotal = (data.debts || []).filter(d => d.type === "other").reduce((s, d) => s + getDebtBalance(d), 0);

    const liabGroups = [
        { label: "Credit Cards", value: nw.creditCards, text: "var(--pink-text)" },
        { label: "Loans", value: loansTotal, text: "var(--orange-text)" },
        { label: "Other Debts", value: otherDebtsTotal, text: "var(--yellow-text)" }
    ];

    const posGroups = assetGroups.filter(g => g.value > 0.005);
    const totalPos = posGroups.reduce((s, g) => s + g.value, 0);

    let donutSegments = "";
    if (totalPos <= 0.005) {
        donutSegments = `<circle cx="${CX}" cy="${CY}" r="${R}" fill="none" style="stroke:var(--line);" stroke-width="${SW}"/>`;
    } else {
        let offset = 0;
        posGroups.forEach(g => {
            const dash = (g.value / totalPos) * CIRC;
            donutSegments += `<circle cx="${CX}" cy="${CY}" r="${R}" fill="none" stroke="${g.color}" stroke-width="${SW}" stroke-dasharray="${dash.toFixed(1)} ${(CIRC - dash).toFixed(1)}" stroke-dashoffset="${(-offset).toFixed(1)}" transform="rotate(-90 ${CX} ${CY})" stroke-linecap="butt"/>`;
            offset += dash;
        });
        let gapOffset = 0;
        posGroups.forEach(g => {
            const dash = (g.value / totalPos) * CIRC;
            gapOffset += dash;
            const angle = (gapOffset / CIRC) * 2 * Math.PI - Math.PI / 2;
            const x1 = (CX + (R - SW / 2) * Math.cos(angle)).toFixed(1);
            const y1 = (CY + (R - SW / 2) * Math.sin(angle)).toFixed(1);
            const x2 = (CX + (R + SW / 2) * Math.cos(angle)).toFixed(1);
            const y2 = (CY + (R + SW / 2) * Math.sin(angle)).toFixed(1);
            donutSegments += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" style="stroke:var(--card);" stroke-width="3" stroke-linecap="round"/>`;
        });
        gapOffset = 0;
        posGroups.forEach(g => {
            const dash = (g.value / totalPos) * CIRC;
            const billPct = Math.round((g.value / totalPos) * 100);
            if (billPct >= 6) {
                const midAngle = ((gapOffset + dash / 2) / CIRC) * 2 * Math.PI - Math.PI / 2;
                const lx = (CX + R * Math.cos(midAngle)).toFixed(1);
                const ly = (CY + R * Math.sin(midAngle)).toFixed(1);
                donutSegments += `<text x="${lx}" y="${ly}" text-anchor="middle" dominant-baseline="middle" font-size="11" font-weight="600" style="fill:var(--donut-pct-label);">${billPct}%</text>`;
            }
            gapOffset += dash;
        });
    }

    const miniLegend = assetGroups.map(g => `
        <div class="nw-ml-item">
          <span class="nw-ml-dot" style="background:${g.color};"></span>
          <span class="nw-ml-name">${g.label}</span>
        </div>`).join("");

    const fmtSigned = v => v < -0.005 ? `<span class="nw-neg">−${formatMoney(Math.abs(v))}</span>` : formatMoney(v);

    const assetRows = assetGroups.map(g => {
        const amt = g.value < -0.005 ? fmtSigned(g.value) : `<span style="color:${g.text};">${formatMoney(g.value)}</span>`;
        return `<tr><td style="color:${g.text};">${g.label}</td><td>${amt}</td></tr>`;
    }).join("");
    const liabRows = liabGroups.map(g => `
        <div class="nw-liab-row">
          <span style="color:${g.text};">${escapeHtml(g.label)}</span>
          <span style="color:${g.text};">−${formatMoney(g.value)}</span>
        </div>`).join("");

    return `
    <div class="nw-cards-row">
      <div class="nw-card">
        <div class="nw-card-head" style="background:var(--peach);">NET WORTH BREAKDOWN</div>
        <div class="nw-donut-body">
          <svg viewBox="0 0 180 180" class="nw-donut-svg-sm" role="img" aria-label="Net worth asset breakdown">
            ${donutSegments}
            <text x="${CX}" y="${CY + 5}" text-anchor="middle" font-size="15" font-weight="700" fill="var(--peach-text)">ASSETS</text>
          </svg>
          <div class="nw-mini-legend">${miniLegend}</div>
        </div>
      </div>

      <div class="nw-card nw-assets-card">
        <div class="nw-card-head" style="background:var(--mint);">ASSETS</div>
        <table class="nw-table">
          <tbody>
            ${assetRows}
          </tbody>
        </table>
        <div class="nw-total-row"><span>Total</span><span>${fmtSigned(nw.totalAssets)}</span></div>
      </div>

      <div class="nw-card nw-liab-card">
        <div class="nw-card-head" style="background:var(--pink);">LIABILITIES</div>
        <div class="nw-liab-rows">
          ${liabRows}
          <div class="nw-liab-row nw-total-row"><span>Total</span><span>${fmtSigned(-nw.totalLiabilities)}</span></div>
        </div>
      </div>
    </div>`;
}

function renderOtherAssetsSection(nw) {
    const assets = nw.otherAssets;
    const rows = assets.length > 0
        ? assets.map(a => {
            const value = parseFloat(a.value) || 0;
            let gainLine = "";
            if (a.purchaseValue != null) {
                const delta = value - a.purchaseValue;
                const sinceYear = a.purchaseDate ? parseLocalDate(a.purchaseDate).getFullYear() : null;
                const cls = delta >= 0 ? "nw-asset-gain-pos" : "nw-asset-gain-neg";
                const sign = delta >= 0 ? "+" : "−";
                gainLine = `<div class="nw-asset-gain ${cls}">${sign}${formatMoney(Math.abs(delta))}${sinceYear ? ` since ${sinceYear}` : ""}</div>`;
            }
            return `
            <div class="nw-asset-row" onclick="openOtherAssetModal('${a.id}')">
              <div class="nw-asset-row-top">
                <div class="nw-asset-left">
                  <span class="nw-asset-tag">${escapeHtml(a.category || "Other")}</span>
                  <span>${escapeHtml(a.name)}</span>
                </div>
                <span class="nw-asset-val">${formatMoney(value)}</span>
              </div>
              ${gainLine}
            </div>`;
        }).join("")
        : `<div class="nw-asset-empty">No other assets yet — add a property, vehicle, or anything else you own.</div>`;

    return `
    <div class="nw-assets">
      <div class="nw-assets-top">
        <span class="nw-assets-title">Other Assets</span>
        <button class="acc-add-btn" onclick="openOtherAssetModal()">+ Add Asset</button>
      </div>
      ${rows}
    </div>`;
}

function renderNetworthPage() {
    const container = document.getElementById("networthPageContent");
    if (!container) return;
    const nw = computeNetworthData();

    container.innerHTML = `
        ${renderNetworthBreakdownCards(nw)}
        ${renderOtherAssetsSection(nw)}
    `;
    renderNetworthSummaryCards();
}

function openNetworthPageInfoModal() {
    if (localStorage.getItem("ultimatePaycheckNetworthPageSeen") === "true") return;
    setTimeout(() => {
        const el = document.getElementById("networthPageInfoModal");
        if (el) el.classList.add("active");
    }, 50);
}

function closeNetworthPageInfoModal(dontShow = false) {
    if (dontShow) localStorage.setItem("ultimatePaycheckNetworthPageSeen", "true");
    document.getElementById("networthPageInfoModal").classList.remove("active");
}

function openOtherAssetModal(id) {
    const modal = document.getElementById("otherAssetModal");
    document.getElementById("otherAssetModalTitle").textContent = "💎 Add Other Asset";
    document.getElementById("otherAssetName").value = "";
    document.getElementById("otherAssetCategory").value = "";
    document.getElementById("otherAssetPurchaseValue").value = "";
    document.getElementById("otherAssetPurchaseDate").value = "";
    document.getElementById("otherAssetValue").value = "";
    document.getElementById("otherAssetNotes").value = "";
    document.getElementById("otherAssetDeleteBtn").style.display = "none";
    modal._editingId = null;

    if (id) {
        const asset = (data.otherAssets || []).find(a => a.id === id);
        if (asset) {
            document.getElementById("otherAssetModalTitle").textContent = "✏️ Edit Other Asset";
            document.getElementById("otherAssetName").value = asset.name;
            document.getElementById("otherAssetCategory").value = asset.category || "";
            document.getElementById("otherAssetPurchaseValue").value = asset.purchaseValue != null ? Number(asset.purchaseValue).toFixed(2) : "";
            document.getElementById("otherAssetPurchaseDate").value = asset.purchaseDate || "";
            document.getElementById("otherAssetValue").value = Number(asset.value || 0).toFixed(2);
            document.getElementById("otherAssetNotes").value = asset.notes || "";
            document.getElementById("otherAssetDeleteBtn").style.display = "";
            modal._editingId = id;
        }
    }

    updateCurrencyInputDisplay();
    modal.classList.add("active");
}

function closeOtherAssetModal() {
    document.getElementById("otherAssetModal").classList.remove("active");
}

function saveOtherAsset() {
    const nameEl = document.getElementById("otherAssetName");
    const name = nameEl.value.trim();
    if (!name) { nameEl.focus(); return; }

    const categoryEl = document.getElementById("otherAssetCategory");
    if (!categoryEl.value) { categoryEl.focus(); return; }

    const valueEl = document.getElementById("otherAssetValue");
    if (valueEl.value === "") { valueEl.focus(); return; }

    const category = categoryEl.value;
    const value = parseFloat(valueEl.value) || 0;
    const purchaseValueEl = document.getElementById("otherAssetPurchaseValue");
    const purchaseValue = purchaseValueEl.value !== "" ? parseFloat(purchaseValueEl.value) || 0 : null;
    const purchaseDate = document.getElementById("otherAssetPurchaseDate").value || null;
    const notes = document.getElementById("otherAssetNotes").value.trim() || null;

    const modal = document.getElementById("otherAssetModal");
    const editingId = modal._editingId;

    if (editingId) {
        const idx = (data.otherAssets || []).findIndex(a => a.id === editingId);
        if (idx !== -1) data.otherAssets[idx] = { ...data.otherAssets[idx], name, category, value, purchaseValue, purchaseDate, notes };
    } else {
        data.otherAssets = data.otherAssets || [];
        data.otherAssets.push({ id: crypto.randomUUID(), name, category, value, purchaseValue, purchaseDate, notes });
    }

    saveData();
    renderNetworthPage();
    closeOtherAssetModal();
}

function deleteOtherAssetFromModal() {
    const id = document.getElementById("otherAssetModal")._editingId;
    if (!id) return;
    if (!confirm("Delete this asset?")) return;
    data.otherAssets = (data.otherAssets || []).filter(a => a.id !== id);
    saveData();
    renderNetworthPage();
    closeOtherAssetModal();
}

window.openOtherAssetModal = openOtherAssetModal;
window.closeOtherAssetModal = closeOtherAssetModal;
window.saveOtherAsset = saveOtherAsset;
window.deleteOtherAssetFromModal = deleteOtherAssetFromModal;
window.closeNetworthPageInfoModal = closeNetworthPageInfoModal;
