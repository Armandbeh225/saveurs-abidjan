// Gestion (gérant seulement) : argent, stock, réductions, export Excel
let ops = [], opsOn = false, period = "jour";
const TYPES = { recette: "Autre recette", depense: "Dépense", salaire: "Salaire", epargne: "Épargne : mettre de côté pour le restau", retrait: "Utiliser l'épargne", stock: "Achat pour le stock", perte: "Perte / offert / personnel", apport: "Fonds de caisse / apport", reglement: "Paiement d'un fournisseur", cloture: "Clôture de caisse (argent compté)" };
const CATS = ["Marché", "Boissons", "Gaz / charbon", "Matériel", "Loyer", "Eau / électricité", "Transport", "Impôts / taxes", "Autre"];
const live = () => ops.filter(o => !o.cancelled);
const saleDay = o => dayOf(o.paidAt || o.createdAt);
function balance(method) { // argent disponible par moyen de paiement
  const plus = ["recette", "retrait", "apport"], minus = ["depense", "stock", "salaire", "epargne", "reglement"];
  const sales = orders.filter(o => o.paid && (/esp/i.test(o.paymentMethod) ? "Espèces" : "Mobile Money") === method).reduce((s, o) => s + o.total, 0);
  return live().filter(o => (o.method || "Espèces") === method).reduce((s, o) => s + (plus.includes(o.type) ? o.amount : minus.includes(o.type) ? -o.amount : 0), sales);
}
function debts() {
  const d = {};
  live().forEach(o => {
    const k = o.supplier || "Sans nom";
    if (o.method === "À crédit") d[k] = (d[k] || 0) + o.amount;
    if (o.type === "reglement") d[k] = (d[k] || 0) - o.amount;
  });
  return Object.entries(d).filter(([, v]) => v);
}
const today = () => new Date().toLocaleDateString("fr-CA");
const dayOf = t => new Date(t).toLocaleDateString("fr-CA");
const inPeriod = d => {
  const now = today();
  if (period === "tout") return true;
  if (period === "jour") return d === now;
  if (period === "semaine") { const m = new Date(); m.setDate(m.getDate() - (m.getDay() + 6) % 7); return d >= m.toLocaleDateString("fr-CA") && d <= now; }
  if (period === "mois") return d.slice(0, 7) === now.slice(0, 7);
  if (d.slice(0, 4) !== now.slice(0, 4)) return false;
  return period === "annee" || Math.ceil(d.slice(5, 7) / 3) === Math.ceil(now.slice(5, 7) / 3);
};
const productOf = i => {
  if (i.category === "drink") return i.name;
  if (/^poulet/i.test(i.name)) return "Poulet";
  if (/^poisson/i.test(i.name)) return /4\s?500/.test(i.name) ? "Poisson 4 500 F" : "Poisson 3 500 F";
  return "";
};
const products = () => ["Poulet", "Poisson 3 500 F", "Poisson 4 500 F", ...menu.filter(m => m.category === "drink").map(m => m.name)];

function stockRows() {
  return products().map(p => {
    const moves = live().filter(o => o.product === p);
    const start = Math.min(...moves.filter(o => o.type === "stock").map(o => o.time));
    const sum = t => moves.filter(o => o.type === t).reduce((s, o) => s + o.qty, 0);
    let sold = 0, soldPeriod = 0;
    orders.forEach(o => o.items.forEach(i => {
      if (productOf(i) !== p) return;
      if (o.createdAt >= start) sold += i.qty;
      if (inPeriod(dayOf(o.createdAt))) soldPeriod += i.qty;
    }));
    return { p, soldPeriod, left: isFinite(start) ? sum("stock") - sum("perte") - sold : null };
  });
}

function totals(filter) {
  const sum = t => live().filter(o => o.type === t && filter(o.date)).reduce((s, o) => s + o.amount, 0);
  const sales = orders.filter(o => o.paid && filter(saleDay(o))).reduce((s, o) => s + o.total, 0);
  const t = { "Ventes payées": sales, "Autres recettes": sum("recette"), "Dépenses": sum("depense") + sum("stock"), "Salaires": sum("salaire"), "Épargne nette": sum("epargne") - sum("retrait") };
  t["Résultat (recettes - dépenses)"] = sales + t["Autres recettes"] - t["Dépenses"] - t["Salaires"];
  return t;
}

function buildPanel() {
  const field = "border rounded-xl p-2 w-full bg-white";
  const box = document.createElement("div");
  box.id = "finance";
  box.className = "bg-white rounded-2xl border p-4 space-y-3 text-xs col-span-full";
  box.innerHTML = `<h3 class="font-extrabold text-base text-[#174D3C]">Gestion</h3>
    <p class="font-bold text-sm">Nouvelle opération</p>
    <div class="grid grid-cols-2 gap-2"><button type="button" id="fMoney" class="rounded-xl border p-3 font-bold">Argent</button><button type="button" id="fGoods" class="rounded-xl border p-3 font-bold">Saisir le stock</button></div>
    <select id="fType" class="${field}">${Object.entries(TYPES).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select>
    <select id="fProduct" class="${field}"></select>
    <input id="fQty" type="number" min="1" placeholder="Quantité (pièces)" class="${field}">
    <input id="fAmount" type="number" min="0" placeholder="Montant total (FCFA)" class="${field}">
    <select id="fCat" class="${field}">${CATS.map(c => `<option>${c}</option>`).join("")}</select>
    <select id="fMethod" class="${field}"><option>Espèces</option><option>Mobile Money</option><option>À crédit</option></select>
    <input id="fSupplier" maxlength="60" placeholder="Fournisseur" class="${field}">
    <input id="fNote" maxlength="120" placeholder="Détail (matériel, nom de l'employé...)" class="${field}">
    <input id="fDate" type="date" value="${today()}" class="${field}">
    <button id="fSave" class="w-full bg-[#174D3C] text-white rounded-xl p-3 font-bold">Enregistrer</button>
    <button id="fExport" class="w-full bg-[#D97724] text-white rounded-xl p-3 font-bold">Télécharger le fichier Excel</button>
    <p class="font-bold text-sm border-t pt-3">Informations</p>
    <select id="fPeriod" class="${field}"><option value="jour">Aujourd'hui</option><option value="mois">Ce mois</option><option value="tout">Depuis le début</option></select>
    <div id="fOut" class="space-y-3"></div>`;
  document.getElementById("viewManager").prepend(box);
  const $ = id => document.getElementById(id);
  const adapt = () => {
    const goods = ["stock", "perte"].includes($("fType").value);
    $("fProduct").classList.toggle("hidden", !goods);
    $("fQty").classList.toggle("hidden", !goods);
    const type = $("fType").value, buy = ["depense", "stock"].includes(type);
    $("fAmount").classList.toggle("hidden", type === "perte");
    $("fCat").classList.toggle("hidden", type !== "depense");
    $("fMethod").classList.toggle("hidden", ["perte", "cloture"].includes(type));
    $("fSupplier").classList.toggle("hidden", !buy && type !== "reglement");
    $("fMethod").options[2].disabled = !buy;
    $("fMethod").value = "Espèces";
    $("fProduct").innerHTML = products().map(p => `<option>${escapeHtml(p)}</option>`).join("");
    $("fQty").placeholder = "Quantité en pièces (carton : 8 ou 10 poissons)";
  };
  const mode = goods => {
    [...$("fType").options].forEach(o => o.hidden = o.disabled = ["stock", "perte"].includes(o.value) !== goods);
    $("fType").value = goods ? "stock" : "depense";
    [["fGoods", goods], ["fMoney", !goods]].forEach(([id, on]) => ["bg-[#174D3C]", "text-white"].forEach(c => $(id).classList.toggle(c, on)));
    adapt();
  };
  $("fType").onchange = adapt; $("fMoney").onclick = () => mode(false); $("fGoods").onclick = () => mode(true); mode(false);
  buildTabs(box);
  $("fPeriod").onchange = e => { period = e.target.value; drawFinance(); };
  $("fSave").onclick = () => {
    const type = $("fType").value, goods = ["stock", "perte"].includes(type);
    const qty = goods ? Math.floor(num($("fQty").value)) : 0, amount = type === "perte" ? 0 : num($("fAmount").value);
    const date = $("fDate").value;
    const method = $("fMethod").value, supplier = $("fSupplier").value.trim();
    if ((method === "À crédit" || type === "reglement") && !supplier) return showToast("Indiquez le fournisseur.", "error");
    if (!date || (goods ? qty <= 0 : type === "cloture" ? $("fAmount").value === "" : amount <= 0)) return showToast("Complétez la quantité ou le montant.", "error");
    // un achat daté d'aujourd'hui compte à partir de maintenant
    const time = date === today() && type !== "stock" ? Date.now() : new Date(date + "T00:00").getTime();
    const extra = { method, supplier, category: type === "depense" ? $("fCat").value : "" };
    if (type === "cloture") {
      if (date !== today()) return showToast("La clôture se fait le jour même.", "error");
      extra.expected = balance("Espèces");
      extra.gap = amount - extra.expected;
    }
    col("finance").add({ ...extra, type, qty, amount, date, time, product: goods ? $("fProduct").value : "", note: $("fNote").value.trim() }).catch(fail);
    ["fQty", "fAmount", "fSupplier", "fNote"].forEach(id => $(id).value = "");
    showToast("Enregistré", "success");
  };
  $("fExport").onclick = exportExcel;
}

const discount = (id, value) => patch(id, { discount: value });
function cancelOp(id) { // rien n'est effacé : l'opération reste visible, annulée
  const reason = (prompt("Motif de l'annulation :") || "").trim();
  if (reason) col("finance").doc(id).update({ cancelled: true, reason, cancelledAt: Date.now() }).catch(fail);
}
const pay = (id, paymentMethod) => {
  const all = visitOrders(orders.find(o => o.id === id));
  const receiptNo = num(all.find(o => o.receiptNo)?.receiptNo) || Math.max(0, ...orders.map(o => num(o.receiptNo))) + 1;
  all.filter(o => !o.paid).forEach(o => patch(o.id, { paid: true, paymentMethod, paidAt: Date.now(), receiptNo }));
};
markOrderPaid = id => pay(id, orders.find(o => o.id === id).paymentMethod);

function cards(t, all) {
  const card = (label, value, color = "text-[#174D3C]") => `<div class="rounded-2xl border p-3"><p class="text-[10px] uppercase font-bold text-stone-500">${label}</p><p class="text-base font-extrabold ${color}">${formatFCFA(value)}</p></div>`;
  const profit = t["Résultat (recettes - dépenses)"];
  return `<div class="grid grid-cols-2 gap-2"><div class="col-span-2">${card("Bénéfice", profit, profit < 0 ? "text-red-600" : "text-emerald-700")}</div>
    ${card("Recettes", t["Ventes payées"] + t["Autres recettes"])}${card("Dépenses", t["Dépenses"])}${card("Salaires", t["Salaires"])}
    ${card("Épargne du restau (total)", all["Épargne nette"], "text-[#D97724]")}${card("Espèces en caisse", balance("Espèces"))}${card("Mobile Money", balance("Mobile Money"))}</div>`;
}

function buildTabs(finance) { // un bouton par partie du tableau de bord
  const view = document.getElementById("viewManager");
  const find = sel => [...view.children].find(c => c.querySelector(sel));
  const identity = [...view.children].find(c => c.querySelector("h3")?.textContent.includes("Identité"));
  const tabs = [["Gestion", [finance]], ["Identité de BIO-RESTAU de chez SHANA", [identity]], ["Avis des clients", [find("#reviewList")]],
    ["Gestion du menu et garnitures", [find("#managerMenuGrid"), find("#managerGarnishesList")]], ["Tableau de suivi des clients", [find("table")]]];
  const nav = document.createElement("div");
  nav.className = "grid grid-cols-2 gap-2";
  tabs.forEach(([label, parts]) => {
    parts.forEach(p => p?.classList.add("hidden"));
    const b = document.createElement("button");
    b.type = "button"; b.textContent = label;
    b.className = "rounded-2xl border-2 border-[#174D3C] p-3 text-xs font-extrabold bg-white text-[#174D3C]" + (label === "Gestion" ? " col-span-2" : "");
    b.onclick = () => {
      const open = parts[0]?.classList.contains("hidden");
      tabs.forEach(t => t[1].forEach(p => p?.classList.add("hidden")));
      [...nav.children].forEach(x => x.classList.remove("!bg-[#174D3C]", "!text-white"));
      if (open) { parts.forEach(p => p?.classList.remove("hidden")); b.classList.add("!bg-[#174D3C]", "!text-white"); }
    };
    nav.append(b);
  });
  const kpis = document.getElementById("kpiTotalRevenue").closest(".grid");
  kpis.after(nav);
  tabs.forEach(t => t[1].forEach(p => p && view.append(p)));
}

function drawFinance() {
  const row = (a, b) => `<div class="flex justify-between gap-2 border-b py-1"><span>${a}</span><b class="text-right">${b}</b></div>`;
  const all = totals(() => true);
  const open = orders.filter(o => !o.paid && o.items.length);
  document.getElementById("fOut").innerHTML =
    cards(totals(inPeriod), all) +
    debts().map(([k, v]) => row("Dette : " + escapeHtml(k), formatFCFA(v))).join("") +
    `<p class="font-bold pt-2">Stock : vendus / restants</p>` +
    stockRows().map(s => row(escapeHtml(s.p), `${s.soldPeriod} / <span class="${s.left !== null && s.left <= 3 ? "text-red-600" : ""}">${s.left ?? "à saisir"}</span>`)).join("") +
    `<p class="font-bold pt-2">À encaisser</p>` +
    (open.map(o => `<div class="border rounded-xl p-2 space-y-1">${row(`${escapeHtml(o.clientName)} (table ${escapeHtml(o.table)})`, formatFCFA(o.total))}<p>${orderCode(o)} · « Payé » règle toute la visite : ${formatFCFA(visitOrders(o).filter(x => !x.paid).reduce((t, x) => t + x.total, 0))}</p>
      <div class="flex gap-2">${o.items.some(i => productOf(i).startsWith("Poisson")) ? `<button onclick="discount('${o.id}', ${o.discount ? 0 : 500})" class="flex-1 border rounded-lg p-2">${o.discount ? "Annuler la réduction" : "Réduction 500 F"}</button>` : ""}
      <button onclick="pay('${o.id}', 'Espèces')" class="flex-1 bg-[#174D3C] text-white rounded-lg p-2 font-bold">Payé espèces</button>
      <button onclick="pay('${o.id}', 'Mobile Money')" class="flex-1 bg-[#D97724] text-white rounded-lg p-2 font-bold">Payé mobile</button></div></div>`).join("") || "<p>Rien à encaisser.</p>") +
    `<p class="font-bold pt-2">Opérations</p>` +
    ops.filter(o => inPeriod(o.date)).slice(0, 30).map(o => {
      const text = `${o.date} · ${TYPES[o.type]} ${escapeHtml([o.category, o.product, o.supplier, o.note].filter(Boolean).join(" · "))}`;
      const value = `${o.qty ? o.qty + " pc " : ""}${o.type !== "perte" ? formatFCFA(o.amount) : ""}${o.type === "cloture" ? ` (écart ${formatFCFA(num(o.gap))})` : ""}`;
      return o.cancelled ? row(`<s>${text}</s> <i>annulé : ${escapeHtml(o.reason)}</i>`, `<s>${value}</s>`)
        : row(text, `${value} <button onclick="cancelOp('${o.id}')" class="text-red-600 underline ml-1">Annuler</button>`);
    }).join("");
}

function exportExcel() {
  if (typeof XLSX === "undefined") return showToast("Connexion requise pour créer le fichier.", "error");
  const book = XLSX.utils.book_new();
  const sheet = (name, rows) => { const s = XLSX.utils.aoa_to_sheet(rows); s["!cols"] = rows[0].map(() => ({ wch: 24 })); XLSX.utils.book_append_sheet(book, s, name); };
  sheet("Résumé", [["Rubrique", "FCFA"], ...Object.entries(totals(inPeriod))]);
  sheet("Ventes", [["Date", "Client", "Articles", "Réduction", "Total payé", "Paiement"], ...orders.filter(o => o.paid && inPeriod(saleDay(o))).map(o => [saleDay(o), o.clientName, o.items.map(i => `${i.qty}× ${i.name}`).join(", "), num(o.discount), o.total, o.paymentMethod])]);
  sheet("Opérations", [["Date", "Type", "Catégorie", "Produit", "Quantité", "Montant", "Paiement", "Fournisseur", "Détail", "Attendu (clôture)", "Écart", "Annulé (motif)"], ...ops.filter(o => inPeriod(o.date)).map(o => [o.date, TYPES[o.type], o.category, o.product, o.qty, o.amount, o.method, o.supplier, o.note, o.expected ?? "", o.gap ?? "", o.cancelled ? o.reason : ""])]);
  sheet("Stock", [["Produit", "Vendus", "Restants"], ...stockRows().map(s => [s.p, s.soldPeriod, s.left ?? "non saisi"])]);
  sheet("Trésorerie et dettes", [["Rubrique", "FCFA"], ["Espèces attendues", balance("Espèces")], ["Mobile Money attendu", balance("Mobile Money")], ...debts().map(([k, v]) => ["Dette : " + k, v])]);
  XLSX.writeFile(book, `Gestion_Shana_${today()}.xlsx`);
}

const baseRender = renderAll;
renderAll = function () {
  baseRender();
  if (started !== 2) return;
  if (!opsOn) {
    opsOn = true;
    buildPanel();
    col("finance").onSnapshot(s => { ops = s.docs.map(d => ({ ...d.data(), id: d.id })).sort((a, b) => b.time - a.time); drawFinance(); }, fail);
  }
  drawFinance();
};
