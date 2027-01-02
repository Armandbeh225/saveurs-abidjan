// PDF, recherche, reçus WhatsApp (gérant) et historique (client)
const receiptCode = r => r.receiptNo ? "R-" + String(num(r.receiptNo)).padStart(5, "0") : "R-" + r.id.slice(-6).toUpperCase();
const txt = v => String(v ?? "").replace(/[\u202f\u00a0]/g, " ");
const money = v => txt(formatFCFA(v));
const itemsText = o => o.items.map(i => `${i.qty}× ${i.name}`).join(", ");
const date = t => new Date(t).toLocaleDateString("fr-FR");

async function pdf(title, sections, file, big) {
  if (!window.jspdf) return showToast("Connexion requise pour créer le PDF.", "error");
  const img = LOGO_PDF; // logo intégré : fonctionne aussi hors ligne
  const doc = new jspdf.jsPDF();
  doc.addImage(img, "JPEG", 14, 8, 28, 28);
  doc.setTextColor("#174D3C").setFontSize(15).text("BIO-RESTAU de chez SHANA", 48, 18);
  doc.setFontSize(12).text(txt(title), 48, 26);
  doc.setFontSize(9).setTextColor("#777777").text("Édité le " + txt(new Date().toLocaleString("fr-FR")), 48, 33);
  let y = 44;
  if (big) { doc.setFontSize(24).setTextColor("#174D3C").text(txt(big), 105, 50, { align: "center", maxWidth: 180 }); y = 62; }
  sections.forEach(([name, head, body]) => {
    if (y > 260) { doc.addPage(); y = 20; }
    doc.setFontSize(11).setTextColor("#D97724").text(name, 14, y);
    doc.autoTable({ startY: y + 3, head: [head], body: (body.length ? body : [["Aucune donnée"]]).map(r => r.map(txt)), styles: { fontSize: 8 }, headStyles: { fillColor: [23, 77, 60] }, theme: "grid" });
    y = doc.lastAutoTable.finalY + 10;
  });
  for (let p = 1; p <= doc.getNumberOfPages(); p++) { // filigrane
    doc.setPage(p); doc.saveGraphicsState(); doc.setGState(new doc.GState({ opacity: 0.14 }));
    doc.addImage(img, "JPEG", 35, 80, 140, 140); doc.restoreGraphicsState();
  }
  doc.save(file + ".pdf");
}

const PARTS = ["Tableau de bord", "Suivi des commandes", "Recettes", "Dépenses", "Salaires", "Épargne", "Trésorerie et dettes", "Stock"];
function report(part) {
  const choice = document.getElementById("dlPeriod");
  const label = choice.selectedOptions[0].text, shown = period;
  period = choice.value; // période choisie pour le fichier seulement
  const inOps = (...types) => live().filter(o => types.includes(o.type) && inPeriod(o.date)).map(o => [o.date, TYPES[o.type], [o.category, o.product, o.supplier, o.note].filter(Boolean).join(" · "), o.method, money(o.amount)]);
  const opTable = (name, ...types) => [name, ["Date", "Type", "Détail", "Paiement", "Montant"], inOps(...types)];
  const t = totals(inPeriod);
  const sections = {
    "Tableau de bord": () => [["Résumé", ["Rubrique", "Montant"], [["Bénéfice", money(t["Résultat (recettes - dépenses)"])], ...Object.entries(t).slice(0, -1).map(([k, v]) => [k, money(v)]), ["Espèces en caisse", money(balance("Espèces"))], ["Mobile Money", money(balance("Mobile Money"))]]]],
    "Suivi des commandes": () => [["Commandes", ["Date", "Client", "Table", "Articles", "Total", "Payé"], orders.filter(o => inPeriod(dayOf(o.createdAt))).map(o => [date(o.createdAt), o.clientName, o.table, itemsText(o), money(o.total), o.paid ? "Oui" : "Non"])]],
    "Recettes": () => [["Ventes", ["Date", "Reçu", "Client", "Articles", "Montant"], orders.filter(o => o.paid && inPeriod(saleDay(o))).map(o => [date(o.paidAt || o.createdAt), receiptCode(o), o.clientName, itemsText(o), money(o.total)])], opTable("Autres entrées", "recette", "apport")],
    "Dépenses": () => [opTable("Dépenses et achats", "depense", "stock")],
    "Salaires": () => [opTable("Salaires", "salaire")],
    "Épargne": () => [opTable("Mouvements d'épargne", "epargne", "retrait")],
    "Trésorerie et dettes": () => [opTable("Clôtures et paiements fournisseurs", "cloture", "reglement"), ["Dettes actuelles", ["Fournisseur", "Montant"], debts().map(([k, v]) => [k, money(v)])]],
    "Stock": () => [["Stock", ["Produit", "Entrées", "Vendus", "Pertes", "Restant actuel"], stockRows().map(s => {
      const q = type => live().filter(o => o.type === type && o.product === s.p && inPeriod(o.date)).reduce((a, o) => a + o.qty, 0);
      return [s.p, q("stock"), s.soldPeriod, q("perte"), s.left ?? "non saisi"];
    })]]
  }[part]();
  period = shown;
  pdf(`${part} : ${label}`, sections, `${part.replace(/\s+/g, "-")}-${today()}`);
}

function buildDownloads(finance) {
  const nav = document.getElementById("kpiTotalRevenue").closest(".grid").nextElementSibling;
  const panel = document.createElement("div");
  panel.className = "hidden bg-white rounded-2xl border p-4 space-y-2";
  panel.innerHTML = `<h3 class="font-extrabold text-sm text-[#174D3C]">Télécharger des fichiers (PDF)</h3>
    <select id="dlPeriod" class="border rounded-xl p-2 w-full text-sm">${document.getElementById("fPeriod").innerHTML}</select>
    ${PARTS.map(p => `<button type="button" onclick="report('${p}')" class="w-full border-2 border-[#174D3C] rounded-xl p-3 text-sm font-bold text-[#174D3C] text-left">${p} (PDF)</button>`).join("")}`;
  finance.parentElement.append(panel);
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "TÉLÉCHARGER DES FICHIERS";
  button.className = "col-span-2 rounded-2xl p-3 text-xs font-extrabold bg-[#A85A12] text-white";
  button.onclick = () => {
    const open = panel.classList.contains("hidden");
    if (open) [...nav.children].find(b => b.classList.contains("!text-white"))?.click(); // ferme la partie ouverte
    panel.classList.toggle("hidden", !open);
  };
  nav.addEventListener("click", e => { if (e.target !== button) panel.classList.add("hidden"); });
  nav.append(button);
}

let extraBuilt = false, query = "";
function drawClients() {
  const match = s => s.toLowerCase().includes(query);
  const visits = [...new Map(orders.filter(o => match(`${o.clientName} ${o.phone}`)).map(o => [visitKey(o), o])).values()];
  document.getElementById("clientList").innerHTML = visits.slice(0, 40).map(o => {
    const all = visitOrders(o), paid = all.filter(x => x.paid), due = all.filter(x => !x.paid);
    return `<div class="border rounded-xl p-2 text-xs space-y-1"><p><b>${escapeHtml(o.clientName)}</b> · ${escapeHtml(o.phone)} · ${date(o.createdAt)} · ${formatFCFA(all.reduce((t, x) => t + x.total, 0))}</p>
    ${all.map(x => `<p>${orderCode(x)} : ${escapeHtml(itemsText(x))}</p>`).join("")}
    ${due.length ? `<p class="text-[#A85A12]">${due.length} commande(s) à encaisser</p>` : ""}
    ${paid.length ? `<div class="flex gap-2"><button onclick="whatsapp('${paid[0].id}')" class="flex-1 bg-emerald-700 text-white rounded-lg p-2 font-bold">Reçu PDF par WhatsApp</button><button onclick="receiptPdf('${paid[0].id}')" class="flex-1 border rounded-lg p-2 font-bold">Télécharger PDF</button></div>` : ""}</div>`;
  }).join("") || "<p class='text-xs'>Aucun client trouvé.</p>";
  document.querySelectorAll("#viewManager tbody tr").forEach(tr => tr.hidden = !match(tr.textContent));
}

function showHistory() {
  document.getElementById("history")?.remove();
  document.body.insertAdjacentHTML("beforeend", `<div id="history" class="fixed inset-0 z-40 bg-[#F8F3E9] overflow-y-auto p-4 space-y-2 text-xs">
    <button onclick="document.getElementById('history').remove()" class="w-full bg-[#174D3C] text-white rounded-xl p-3 font-bold">Fermer</button><h3 class="font-extrabold text-base">Mes commandes</h3>
    ${orders.map(o => `<div class="bg-white rounded-xl border p-3 space-y-1"><b>${date(o.createdAt)} · ${formatFCFA(o.total)}</b><p>${escapeHtml(itemsText(o))}</p>
      ${o.paid ? `<button onclick="document.getElementById('history').remove(); lastReceipt = orders.find(x => x.id === '${o.id}'); openLastReceipt()" class="border rounded-lg p-2 font-bold">Voir le reçu</button>` : "<p>Paiement en attente</p>"}</div>`).join("") || "<p>Aucune commande sur ce téléphone.</p>"}</div>`);
}

if (PAGE === "client") {
  document.getElementById("quitBtn").insertAdjacentHTML("beforebegin", '<button type="button" onclick="showHistory()" class="px-3 py-2 rounded-xl border border-[#174D3C] text-[#174D3C] text-xs font-bold">Historique</button>');
  const phone = document.getElementById("clientPhoneInput");
  phone.placeholder = "Numéro WhatsApp (pour le reçu)"; phone.type = "tel";
} else {
  const previous = renderAll;
  renderAll = function () {
    previous();
    const finance = document.getElementById("finance");
    if (!finance) return;
    if (!extraBuilt) {
      extraBuilt = true;
      document.getElementById("fPeriod").innerHTML = [["jour", "Journalier"], ["semaine", "Hebdomadaire"], ["mois", "Mensuel"], ["trimestre", "Trimestriel"], ["annee", "Annuel"], ["tout", "Depuis le début"]].map(([v, l]) => `<option value="${v}">${l}</option>`).join("");
      buildDownloads(finance);
      buildQrPanel();
      document.querySelector("#viewManager table").closest("#viewManager > *").insertAdjacentHTML("afterbegin", '<div class="p-3 space-y-2"><input id="clientSearch" type="search" placeholder="Rechercher un client (nom ou numéro)" class="border rounded-xl p-3 w-full text-sm"><div id="clientList" class="space-y-2 max-h-96 overflow-y-auto"></div></div>');
      document.getElementById("clientSearch").oninput = e => { query = e.target.value.trim().toLowerCase(); drawClients(); };
    }
    drawClients();
  };
}

// ---- Un seul reçu par visite ----
const orderCode = o => "C-" + o.id.slice(-6).toUpperCase();
const visitKey = o => `${o.clientUid || o.id}|${o.visit || dayOf(o.createdAt)}`;
const visitOrders = o => orders.filter(x => visitKey(x) === visitKey(o)).sort((a, b) => a.createdAt - b.createdAt);

async function receiptCanvas(first) {
  const list = visitOrders(first).filter(o => o.paid);
  if (!list.length) return null;
  const numbered = list.find(o => o.receiptNo) || list[0];
  const logo = new Image(); logo.src = LOGO_PDF; await logo.decode();
  const c = document.createElement("canvas"), x = c.getContext("2d");
  const rows = []; // [gauche, droite, type]
  list.forEach(o => {
    rows.push([`Commande ${orderCode(o)}`, new Date(o.createdAt).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }), "title"]);
    o.items.forEach(i => rows.push([`${i.qty}× ${i.name}`, money(i.price * i.qty)]));
    if (o.discount) rows.push(["Réduction", "- " + money(num(o.discount))]);
  });
  c.width = 720; c.height = 750 + rows.length * 40;
  x.fillStyle = "#fff"; x.fillRect(0, 0, 720, c.height);
  x.drawImage(logo, 240, 10, 240, 240);
  const put = (t, px, y, color = "#292524", size = 24, align = "left", bold = "", max) => { x.fillStyle = color; x.textAlign = align; x.font = `${bold} ${size}px sans-serif`; x.fillText(t, px, y, max); };
  put("REÇU DE PAIEMENT", 360, 290, "#174D3C", 30, "center", "bold");
  put(first.clientName, 360, 345, "#D97724", 44, "center", "bold", 640);
  let y = 400;
  [["Reçu N°", receiptCode(numbered)], ["Commande(s) N°", list.map(orderCode).join(", ")], ["Date", date(list[0].createdAt)], ["Paiement", [...new Set(list.map(o => o.paymentMethod))].join(", ")]].forEach(([a, b]) => { put(a, 50, y, "#78716c"); put(b, 670, y, "#292524", 24, "right", "", 420); y += 38; });
  x.fillStyle = "#C5A15A"; x.fillRect(50, y - 14, 620, 3); y += 30;
  rows.forEach(([a, b, type]) => { const bold = type ? "bold" : ""; put(a, 50, y, type ? "#174D3C" : "#292524", 24, "left", bold, 440); put(b, 670, y, "#292524", 24, "right", bold); y += 40; });
  x.fillStyle = "#174D3C"; x.fillRect(40, y, 640, 70);
  put("TOTAL", 60, y + 46, "#fff", 30, "left", "bold");
  put(money(list.reduce((t, o) => t + o.total, 0)), 660, y + 46, "#fff", 30, "right", "bold");
  put("Merci et à bientôt !", 360, y + 122, "#D97724", 28, "center", "bold");
  x.globalAlpha = 0.1; x.drawImage(logo, 60, (c.height - 600) / 2, 600, 600); x.globalAlpha = 1; // filigrane
  return { canvas: c, name: "recu-" + receiptCode(numbered) + ".pdf" };
}
async function receiptFile(order) {
  if (!window.jspdf) { showToast("Connexion requise pour créer le PDF.", "error"); return null; }
  const r = await receiptCanvas(order);
  if (!r) return null;
  const w = 120, h = w * r.canvas.height / r.canvas.width;
  const doc = new jspdf.jsPDF({ unit: "mm", format: [w, h], orientation: h > w ? "p" : "l" });
  doc.addImage(r.canvas.toDataURL("image/jpeg", 0.92), "JPEG", 0, 0, w, h);
  return { doc, name: r.name };
}
const receiptPdf = async id => { const f = await receiptFile(orders.find(o => o.id === id)); if (f) f.doc.save(f.name); };

async function whatsapp(id) {
  const order = orders.find(o => o.id === id), f = await receiptFile(order);
  if (!f) return;
  const file = new File([f.doc.output("blob")], f.name, { type: "application/pdf" });
  if (/android|iphone|ipad/i.test(navigator.userAgent) && navigator.canShare?.({ files: [file] })) {
    return navigator.share({ files: [file], text: `Votre reçu, ${order.clientName}. Merci !` }).catch(() => {});
  }
  f.doc.save(f.name); // sur ordinateur : le PDF est à joindre à la discussion
  let n = String(order.phone || "").replace(/\D/g, "").replace(/^00/, "");
  if (n.length === 10) n = "225" + n;
  if (n.length < 11) return showToast("PDF téléchargé. Numéro WhatsApp absent.", "error");
  window.open(`https://wa.me/${n}?text=${encodeURIComponent("Voici votre reçu en pièce jointe. Merci !")}`, "_blank", "noopener");
}

openLastReceipt = async function () {
  const order = lastReceipt || orders.find(o => o.paid);
  const r = order && await receiptCanvas(order);
  if (!r) return showToast("Reçu disponible après validation du paiement.");
  const box = document.getElementById("receiptContent");
  box.className = "overflow-y-auto max-h-[60vh]";
  box.innerHTML = "";
  r.canvas.style.width = "100%";
  box.append(r.canvas);
  document.getElementById("receiptModal").classList.remove("hidden");
};
downloadReceiptText = () => { const order = lastReceipt || orders.find(o => o.paid); if (order) receiptPdf(order.id); };

if (PAGE === "client") {
  const send = syncToRemote;
  syncToRemote = function () { // même visite tant que le client reste (5 h sans commande = nouvelle visite)
    orders.filter(o => !o.clientUid).forEach(o => {
      let v = loadJSON("shana_visit", null);
      if (!v || Date.now() - v.last > 5 * 3600000) v = { id: String(Date.now()) };
      v.last = Date.now(); saveJSON("shana_visit", v);
      o.visit = v.id;
    });
    send();
  };
  const bye = showBye;
  showBye = function () { bye(); localStorage.removeItem("shana_visit"); };
}

// ---- Visite terminée automatiquement 30 min après le paiement ----
const AUTO_END = 30 * 60000;
function autoEnd() {
  const since = loadJSON("shana_since", 0);
  const visit = orders.filter(o => o.createdAt > since);
  if (!visit.length || visit.some(o => !o.paid)) return; // jamais tant qu'il reste à payer
  if (Date.now() - Math.max(...visit.map(o => o.paidAt || o.createdAt)) < AUTO_END) return;
  saveJSON("shana_since", Date.now());
  ["shana_cart_v1", "shana_form_v1", "shana_visit"].forEach(k => localStorage.removeItem(k));
  location.reload();
}
if (PAGE === "client") {
  setInterval(autoEnd, 60000);
  const render = renderAll;
  renderAll = function () { render(); autoEnd(); };
  document.addEventListener("visibilitychange", () => { if (!document.hidden) autoEnd(); });
}

// Libellés pour les lecteurs d'écran
document.querySelectorAll("input, select, textarea").forEach(el => {
  if (!el.getAttribute("aria-label") && !el.labels?.length) el.setAttribute("aria-label", el.placeholder || (el.id === "tableSelect" ? "Numéro de table" : "Choix"));
});

// ---- QR codes des tables (gérant) ----
function tableQr(n) { // canvas avec titre, QR code et consigne
  const base = location.protocol === "https:" ? new URL("./", location.href).href : "https://armandbeh225.github.io/saveurs-abidjan/";
  const holder = document.createElement("div"), num2 = String(n).padStart(2, "0");
  new QRCode(holder, { text: `${base}?table=${num2}`, width: 440, height: 440, correctLevel: QRCode.CorrectLevel.M });
  const c = document.createElement("canvas"), x = c.getContext("2d");
  c.width = 560; c.height = 660;
  x.fillStyle = "#fff"; x.fillRect(0, 0, 560, 660);
  x.textAlign = "center"; x.fillStyle = "#174D3C"; x.font = "bold 56px sans-serif"; x.fillText(`TABLE ${num2}`, 280, 75);
  x.drawImage(holder.querySelector("canvas"), 60, 105);
  x.fillStyle = "#A85A12"; x.font = "bold 30px sans-serif"; x.fillText("Scannez, puis touchez le lien", 280, 605);
  return c;
}

function buildQrPanel() {
  const nav = document.getElementById("kpiTotalRevenue").closest(".grid").nextElementSibling;
  const panel = document.createElement("div");
  panel.id = "qrPanel";
  panel.className = "hidden bg-white rounded-2xl border p-4 space-y-2";
  panel.innerHTML = `<h3 class="font-extrabold text-sm text-[#174D3C]">QR codes des tables</h3>
    <select id="qrTable" class="border rounded-xl p-2 w-full text-sm">${Array.from({ length: 50 }, (_, i) => `<option value="${i + 1}">Table ${String(i + 1).padStart(2, "0")}</option>`).join("")}</select>
    <div id="qrView" class="max-w-xs mx-auto"></div>
    <button type="button" id="qrOne" class="w-full bg-[#174D3C] text-white rounded-xl p-3 text-sm font-bold">Télécharger ce QR code</button>
    <button type="button" id="qrAll" class="w-full bg-[#A85A12] text-white rounded-xl p-3 text-sm font-bold">Télécharger les 50 (PDF)</button>`;
  document.getElementById("viewManager").append(panel);
  const table = () => Number(document.getElementById("qrTable").value);
  const show = () => {
    if (typeof QRCode === "undefined") return showToast("Connexion requise pour les QR codes.", "error");
    const c = tableQr(table()); c.style.width = "100%";
    document.getElementById("qrView").replaceChildren(c);
  };
  document.getElementById("qrTable").onchange = show;
  document.getElementById("qrOne").onclick = () => {
    const a = document.createElement("a");
    a.href = tableQr(table()).toDataURL("image/png"); a.download = `QR-table-${table()}.png`; a.click();
  };
  document.getElementById("qrAll").onclick = () => {
    if (!window.jspdf || typeof QRCode === "undefined") return showToast("Connexion requise.", "error");
    const doc = new jspdf.jsPDF();
    for (let i = 0; i < 50; i++) {
      if (i && i % 4 === 0) doc.addPage();
      doc.addImage(tableQr(i + 1).toDataURL("image/jpeg", 0.95), "JPEG", 12 + (i % 2) * 98, 20 + Math.floor((i % 4) / 2) * 130, 88, 104);
    }
    doc.save("QR-tables-Shana.pdf");
  };
  const button = document.createElement("button");
  button.type = "button"; button.textContent = "QR CODES DES TABLES";
  button.className = "col-span-2 rounded-2xl border-2 border-[#174D3C] bg-white p-3 text-xs font-extrabold text-[#174D3C]";
  button.onclick = () => {
    const open = panel.classList.contains("hidden");
    if (open) { [...nav.children].find(b => b.classList.contains("!text-white"))?.click(); show(); }
    panel.classList.toggle("hidden", !open);
  };
  nav.addEventListener("click", e => { if (e.target !== button) panel.classList.add("hidden"); });
  nav.append(button);
}
