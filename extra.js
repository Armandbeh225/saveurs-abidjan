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

const receiptPdf = id => {
  const r = orders.find(o => o.id === id);
  pdf("REÇU DE PAIEMENT " + receiptCode(r), [["Détail", ["Article", "Montant"], [...r.items.map(i => [`${i.qty}× ${i.name}`, money(i.price * i.qty)]), ...(r.discount ? [["Réduction", "- " + money(num(r.discount))]] : []), ["TOTAL", money(r.total)]]],
    ["Paiement", ["Date", "Moyen"], [[date(r.paidAt || r.createdAt), r.paymentMethod]]]], "recu-" + receiptCode(r), r.clientName);
};

function whatsapp(id) {
  const r = orders.find(o => o.id === id);
  let n = String(r.phone || "").replace(/\D/g, "").replace(/^00/, "");
  if (n.length === 10) n = "225" + n;
  if (n.length < 11) return showToast("Numéro WhatsApp absent ou incomplet.", "error");
  const text = `*BIO-RESTAU de chez SHANA*\nReçu ${receiptCode(r)}\nClient : ${r.clientName}\nDate : ${date(r.paidAt || r.createdAt)}\n${r.items.map(i => `${i.qty}× ${i.name} : ${money(i.price * i.qty)}`).join("\n")}${r.discount ? `\nRéduction : - ${money(num(r.discount))}` : ""}\n*TOTAL : ${money(r.total)}*\nMerci et à bientôt !`;
  window.open(`https://wa.me/${n}?text=${encodeURIComponent(text)}`, "_blank", "noopener");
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
  button.className = "col-span-2 rounded-2xl p-3 text-xs font-extrabold bg-[#D97724] text-white";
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
  document.getElementById("clientList").innerHTML = orders.filter(o => match(`${o.clientName} ${o.phone}`)).slice(0, 40).map(o => `<div class="border rounded-xl p-2 text-xs space-y-1">
    <p><b>${escapeHtml(o.clientName)}</b> · ${escapeHtml(o.phone)} · ${date(o.createdAt)} · ${formatFCFA(o.total)}</p><p>${escapeHtml(itemsText(o))}</p>
    ${o.paid ? `<div class="flex gap-2"><button onclick="whatsapp('${o.id}')" class="flex-1 bg-emerald-700 text-white rounded-lg p-2 font-bold">Reçu par WhatsApp</button><button onclick="receiptPdf('${o.id}')" class="flex-1 border rounded-lg p-2 font-bold">Reçu PDF</button></div>` : "<p class='text-[#D97724]'>À encaisser</p>"}</div>`).join("") || "<p class='text-xs'>Aucun client trouvé.</p>";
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
      document.querySelector("#viewManager table").closest("#viewManager > *").insertAdjacentHTML("afterbegin", '<div class="p-3 space-y-2"><input id="clientSearch" type="search" placeholder="Rechercher un client (nom ou numéro)" class="border rounded-xl p-3 w-full text-sm"><div id="clientList" class="space-y-2 max-h-96 overflow-y-auto"></div></div>');
      document.getElementById("clientSearch").oninput = e => { query = e.target.value.trim().toLowerCase(); drawClients(); };
    }
    drawClients();
  };
}
