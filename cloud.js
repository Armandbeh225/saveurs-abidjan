// Données Firebase : connexion, commandes, suivi, avis
const auth = typeof firebase !== "undefined" ? firebase.auth() : null;
const STEPS = { pending: "Reçu", preparing: "En préparation", done: "Prêt" };
const STATUS = ["pending", "preparing", "done"];
let watchId = null, lastPoint = 0, seen = {}, maps = {}, started = false;
const col = n => db.collection(n);
const fail = e => { console.warn(e); showToast("Échec : vérifiez la connexion ou vos droits.", "error"); };
const num = v => Number(v) || 0;

function clean(d) { // neutralise toute donnée saisie par un client
  const o = d.data();
  return { ...o, id: d.id, total: num(o.total) - num(o.discount),
    items: (o.items || []).map(i => ({ name: String(i.name), qty: num(i.qty), price: num(i.price), category: ["drink", "garnish"].includes(i.category) ? i.category : "food" })),
    kitchenStatus: STATUS.includes(o.kitchenStatus) ? o.kitchenStatus : "pending" };
}

initFirebaseListener = function () {
  if (!auth || !db) return showToast("Connexion Internet requise.", "error");
  orders = [];
  auth.onAuthStateChanged(async user => {
    if (PAGE === "client") {
      if (!user) return auth.signInAnonymously().catch(fail);
      return start(user);
    }
    if (!user || user.isAnonymous) return showLogin();
    let snap;
    try { snap = await col("staff").doc(user.uid).get(); }
    catch (e) { showLogin(); return say(`Lecture du rôle refusée (${e.code}). Vérifiez que les règles Firestore sont publiées.`); }
    const role = snap && snap.exists && snap.data().role;
    if (role !== PAGE && role !== "gerant") {
      showLogin();
      return say(role ? `Ce compte a le rôle « ${role} », pas « ${PAGE} ».` : `Mot de passe correct, mais il manque le document staff/${user.uid} avec le champ role = ${PAGE}.`);
    }
    document.getElementById("login")?.remove();
    start(user);
  });
};

function say(text) {
  const el = document.getElementById("loginError");
  if (el) { el.textContent = text; el.style.userSelect = "all"; el.style.wordBreak = "break-all"; }
}

function showLogin() {
  if (document.getElementById("login")) return;
  document.body.insertAdjacentHTML("beforeend", `<div id="login" class="fixed inset-0 z-50 bg-[#174D3C] flex items-center justify-center p-6">
    <form class="bg-white rounded-3xl p-5 w-full max-w-xs space-y-3 text-center"><img src="logo.jpg" alt="Chez Shana" class="w-32 mx-auto">
    ${PAGE === "gerant" ? '<input id="email" type="email" required placeholder="Votre e-mail" class="w-full border rounded-xl p-3"><button type="button" id="forgot" class="text-xs underline">Mot de passe oublié ?</button>' : ""}
    <input id="password" type="password" required placeholder="Mot de passe" class="w-full border rounded-xl p-3">
    <p id="loginError" class="text-red-600 text-xs font-bold"></p>
    <button class="w-full bg-[#A85A12] text-white font-bold rounded-xl p-3">Se connecter</button></form></div>`);
  const mail = () => (document.getElementById("email")?.value || `${PAGE}@shana.app`).trim();
  document.getElementById("forgot")?.addEventListener("click", () => {
    if (!document.getElementById("email").value) return say("Saisissez d'abord votre e-mail.");
    auth.sendPasswordResetEmail(mail())
      .then(() => say("Si ce compte existe, un lien a été envoyé. Regardez aussi dans les spams."))
      .catch(e => say(`Envoi impossible (${e.code}).`));
  });
  document.querySelector("#login form").onsubmit = async e => {
    e.preventDefault();
    say("Connexion en cours…");
    if (auth.currentUser && !auth.currentUser.isAnonymous) await auth.signOut();
    auth.signInWithEmailAndPassword(mail(), password.value)
      .catch(e => say(`Connexion refusée pour ${mail()} (${e.code}).`));
  };
}

function start(user) {
  if (started) return;
  started = true;
  if (PAGE !== "client") {
    document.querySelector("header").insertAdjacentHTML("beforeend", '<button id="logout" class="block ml-auto text-xs underline">Se déconnecter</button>');
    document.getElementById("logout").onclick = () => auth.signOut().then(() => { localStorage.clear(); location.reload(); });
  }
  col("shana").doc("public").onSnapshot(s => {
    if (!s.exists) { if (PAGE === "gerant" && !s.metadata.fromCache) syncToRemote(); return; }
    ({ menu = menu, garnishes = garnishes, brand = brand } = s.data());
    applyBrandUI(); renderAll();
  }, fail);
  let q = col("orders");
  if (PAGE === "client") q = q.where("clientUid", "==", user.uid);
  if (PAGE === "livreur") q = q.where("mode", "==", "delivery");
  q.onSnapshot(s => {
    const list = s.docs.map(clean).sort((a, b) => b.createdAt - a.createdAt);
    list.forEach(o => {
      const state = [o.kitchenStatus, o.barStatus, o.deliveryStatus].join();
      if (seen[o.id] ? seen[o.id] !== state : PAGE !== "client" && started === 2) playNotificationBeep();
      seen[o.id] = state;
    });
    started = 2;
    orders = list; lastReceipt = list.find(o => o.paid && (PAGE !== "client" || o.createdAt > loadJSON("shana_since", 0))) || null;
    renderAll();
    if (PAGE === "livreur" || PAGE === "gerant") track();
  }, fail);
  if (PAGE === "gerant") col("reviews").orderBy("date", "desc").limit(50).onSnapshot(s => {
    document.getElementById("reviewList").innerHTML = s.docs.map(d => { const r = d.data(); return `<p class="text-xs border-b py-2"><b>${"★".repeat(Math.min(5, Math.max(0, num(r.rating))))}</b> <b>${escapeHtml(r.name || "Anonyme")}</b> : ${escapeHtml(r.comment)}</p>`; }).join("") || "Aucun avis.";
  }, fail);
}

syncToRemote = function () {
  if (!auth?.currentUser) return showToast("Pas encore connecté, réessayez.", "error");
  if (PAGE === "gerant") col("shana").doc("public").set({ menu, garnishes, brand }).catch(fail);
  if (PAGE !== "client") return;
  orders.filter(o => !o.clientUid).forEach(o => {
    o.clientUid = auth.currentUser.uid;
    o.paid = false; // seul le gérant valide un paiement
    o.id = `CMD-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    col("orders").doc(o.id).set(o).catch(fail);
  });
};

const patch = (id, data) => col("orders").doc(id).update(data).catch(fail);
updateTicketStatus = (id, field, status) => patch(id, { [field]: status });
markOrderPaid = id => patch(id, { paid: true });

function track() { // position du livreur tant qu'une course est en route
  const active = () => orders.filter(o => o.deliveryStatus === "enroute" && o.courierUid === auth.currentUser.uid);
  if (!active().length) { if (watchId !== null) navigator.geolocation.clearWatch(watchId); watchId = null; return; }
  if (watchId !== null) return;
  watchId = navigator.geolocation.watchPosition(p => {
    if (Date.now() - lastPoint < 10000) return;
    lastPoint = Date.now();
    const point = { lat: p.coords.latitude, lng: p.coords.longitude, at: Date.now() };
    active().forEach(o => patch(o.id, { path: firebase.firestore.FieldValue.arrayUnion(point) }));
  }, () => showToast("Activez la localisation.", "error"), { enableHighAccuracy: true });
}
const depart = id => patch(id, { deliveryStatus: "enroute", courierUid: auth.currentUser.uid });
markDelivered = id => patch(id, { deliveryStatus: "delivered" });

renderCourier = function () {
  const list = document.getElementById("courierOrdersList");
  if (!list) return;
  const todo = orders.filter(o => o.mode === "delivery" && o.deliveryStatus !== "delivered");
  list.innerHTML = todo.map(o => {
    const ready = o.kitchenStatus === "done" || o.items.every(i => i.category === "drink");
    const go = o.deliveryStatus === "enroute";
    return `<div class="bg-white rounded-2xl border p-4 space-y-2 text-sm"><b>${escapeHtml(o.clientName)} — ${formatFCFA(o.total)}</b>
      <p>${escapeHtml(o.address)} ${escapeHtml(o.phone)}</p>
      <button ${ready ? "" : "disabled"} onclick="${go ? "markDelivered" : "depart"}('${o.id}')" class="w-full py-3 rounded-xl text-white font-bold ${ready ? "bg-[#174D3C]" : "bg-stone-300"}">${go ? "Je suis arrivé" : ready ? "Je pars" : "En préparation à la cuisine"}</button></div>`;
  }).join("") || "Aucune livraison en cours.";
};

function steps(labels, at) {
  return `<div class="flex gap-1">${labels.map((l, i) => `<span class="flex-1 text-center rounded-lg py-1 text-[10px] font-bold ${i <= at ? "bg-[#174D3C] text-white" : "bg-stone-200 text-stone-500"}">${l}</span>`).join("")}</div>`;
}

if (PAGE === "client") {
  renderTableSummary = function () {
    const since = loadJSON("shana_since", 0);
    const list = orders.filter(o => o.createdAt > since);
    document.getElementById("summaryTableLabel").textContent = "";
    document.getElementById("tableOrdersCount").textContent = `${list.length} cmd`;
    document.getElementById("tableGlobalTotal").textContent = formatFCFA(list.reduce((s, o) => s + o.total, 0));
    Object.values(maps).forEach(m => m.remove()); maps = {};
    document.getElementById("tableOrdersList").innerHTML = list.map(o => {
      const food = o.items.some(i => i.category !== "drink"), drink = o.items.some(i => i.category === "drink");
      const k = STATUS.indexOf(o.kitchenStatus);
      let html = `<div class="bg-[#F8F3E9] rounded-xl p-3 space-y-2 text-xs"><b>${o.items.map(i => `${i.qty}× ${escapeHtml(i.name)}`).join(", ")}</b>`;
      if (food) html += "<p>Cuisine</p>" + steps(Object.values(STEPS), k);
      if (drink) html += "<p>Boissons</p>" + steps(["Reçu", "Servi"], o.barStatus === "done" ? 1 : 0);
      if (o.mode === "delivery") {
        const at = { enroute: 1, delivered: 2 }[o.deliveryStatus] || 0;
        html += "<p>Livraison</p>" + steps([!food || k === 2 ? "Prêt à livrer" : "En attente", "En route", "Arrivé"], at);
        if (o.path?.length) html += `<div id="map-${o.id}" class="h-48 rounded-xl z-0"></div>`;
      }
      return html + "</div>";
    }).join("");
    list.forEach(o => {
      const el = document.getElementById("map-" + o.id);
      if (!el || typeof L === "undefined") return;
      const pts = o.path.map(p => [num(p.lat), num(p.lng)]);
      const m = maps[o.id] = L.map(el).setView(pts[pts.length - 1], 15);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { attribution: "© OpenStreetMap" }).addTo(m);
      L.polyline(pts, { color: "#D97724", weight: 4 }).addTo(m);
      L.circleMarker(pts[pts.length - 1], { radius: 8, color: "#174D3C", fillOpacity: 1 }).addTo(m);
    });
  };
  submitReviewAndClose = async function () {
    const comment = document.getElementById("reviewCommentInput").value.trim().slice(0, 500);
    try { await col("reviews").add({ uid: auth.currentUser.uid, rating: selectedRating, comment, name: String(orders[0]?.clientName || document.getElementById("clientNameInput")?.value || "").slice(0, 60), date: Date.now() }); }
    catch (e) { return fail(e); }
    showBye();
  };
}

// Reçu avec logo en tête et en filigrane
openLastReceipt = function () {
  const r = lastReceipt || orders.find(o => o.paid);
  if (!r) return showToast("Reçu disponible après validation du paiement.");
  const row = (a, b) => `<div class="flex justify-between gap-3"><span class="text-stone-500">${a}</span><b class="text-right">${escapeHtml(b)}</b></div>`;
  const box = document.getElementById("receiptContent");
  box.className = "relative p-5 text-xs text-stone-800 overflow-y-auto max-h-[60vh]";
  box.innerHTML = `<img src="logo.jpg" alt="" class="absolute inset-0 m-auto w-4/5 pointer-events-none" style="opacity:.08">
    <div class="relative space-y-3" style="mix-blend-mode:multiply">
      <img src="logo.jpg" alt="Chez Shana" class="w-32 mx-auto">
      <p class="text-center font-extrabold text-[#174D3C] tracking-widest">REÇU DE PAIEMENT</p>
      <p class="text-center text-2xl font-extrabold text-[#A85A12] break-words">${escapeHtml(r.clientName)}</p>
      <div class="border-y border-dashed border-[#C5A15A] py-2 space-y-1">
        ${row("Reçu N°", receiptCode(r))}${row("Date", new Date(r.createdAt).toLocaleString("fr-FR"))}${row("Client", r.clientName)}${row("Paiement", r.paymentMethod)}
      </div>
      ${r.items.map(i => `<div class="flex justify-between gap-3"><span>${i.qty}× ${escapeHtml(i.name)}</span><b class="whitespace-nowrap">${formatFCFA(i.price * i.qty)}</b></div>`).join("")}
      ${r.discount ? row("Réduction", "- " + formatFCFA(num(r.discount))) : ""}
      <div class="flex justify-between items-center bg-[#174D3C] text-white rounded-xl px-3 py-2 text-sm font-extrabold"><span>TOTAL</span><span>${formatFCFA(r.total)}</span></div>
      <p class="text-center text-[#A85A12] font-bold">Merci et à bientôt !</p>
    </div>`;
  document.getElementById("receiptModal").classList.remove("hidden");
};

downloadReceiptText = async function () { // enregistre le reçu en image
  const r = lastReceipt || orders.find(o => o.paid);
  if (!r) return;
  const logo = new Image(); logo.src = "logo.jpg";
  try { await logo.decode(); } catch (e) { return showToast("Logo introuvable.", "error"); }
  const c = document.createElement("canvas"), x = c.getContext("2d"), W = 720;
  x.font = "26px sans-serif";
  const wrap = (text, max) => text.split(" ").reduce((l, w) => {
    const t = `${l[l.length - 1]} ${w}`.trim();
    if (x.measureText(t).width > max && l[l.length - 1]) l.push(w); else l[l.length - 1] = t;
    return l;
  }, [""]);
  const lines = r.items.map(i => ({ text: wrap(`${i.qty}× ${i.name}`, 440), price: formatFCFA(i.price * i.qty) }));
  c.width = W;
  c.height = 760 + lines.reduce((s, l) => s + l.text.length * 34 + 12, 0);
  x.fillStyle = "#fff"; x.fillRect(0, 0, W, c.height);
  x.globalAlpha = 0.08; x.drawImage(logo, 60, (c.height - 600) / 2, 600, 600); x.globalAlpha = 1;
  x.globalCompositeOperation = "multiply"; x.drawImage(logo, 240, 10, 240, 240); x.globalCompositeOperation = "source-over";
  const put = (t, px, y, align = "left", color = "#292524", font = "26px sans-serif") => { x.textAlign = align; x.fillStyle = color; x.font = font; x.fillText(t, px, y); };
  put("REÇU DE PAIEMENT", 360, 290, "center", "#174D3C", "bold 32px sans-serif");
  put(String(r.clientName).slice(0, 24), 360, 345, "center", "#D97724", "bold 44px sans-serif");
  let y = 400;
  [["Reçu N°", receiptCode(r)], ["Date", new Date(r.createdAt).toLocaleString("fr-FR")], ["Client", r.clientName], ["Paiement", r.paymentMethod]].forEach(([a, b]) => {
    put(a, 50, y, "left", "#78716c"); put(String(b).slice(0, 34), 670, y, "right"); y += 38;
  });
  x.fillStyle = "#C5A15A"; x.fillRect(50, y - 10, 620, 3); y += 40;
  lines.forEach(l => { put(l.price, 670, y, "right"); l.text.forEach(t => { put(t, 50, y); y += 34; }); y += 12; });
  x.fillStyle = "#174D3C"; x.fillRect(40, y, 640, 70);
  put("TOTAL", 60, y + 46, "left", "#fff", "bold 30px sans-serif");
  put(formatFCFA(r.total), 660, y + 46, "right", "#fff", "bold 30px sans-serif");
  put("Merci et à bientôt !", 360, y + 120, "center", "#D97724", "bold 28px sans-serif");
  const a = document.createElement("a");
  a.href = c.toDataURL("image/png"); a.download = `recu-${r.id}.png`; a.click();
};

function showBye() { // remet l'appli à zéro puis affiche la vidéo
  saveJSON("shana_since", Date.now());
  ["shana_cart_v1", "shana_form_v1"].forEach(k => localStorage.removeItem(k));
  cart = [];
  document.getElementById("byeScreen").classList.remove("hidden");
  const video = document.getElementById("byeVideo");
  video.onended = () => window.close();
  video.play().catch(() => {});
}
function quitApp() {
  const since = loadJSON("shana_since", 0);
  const busy = orders.some(o => o.createdAt > since && !o.paid);
  if (busy && !confirm("Une commande n'est pas encore réglée. Quitter quand même ? Son suivi disparaîtra de ce téléphone.")) return;
  showBye();
}
// QR code de table : numéro fixé, service sur place
if (PAGE === "client") document.addEventListener("DOMContentLoaded", () => {
  const n = Number(new URLSearchParams(location.search).get("table"));
  if (!Number.isInteger(n) || n < 1 || n > 50) return;
  const select = document.getElementById("tableSelect");
  select.value = String(n).padStart(2, "0");
  select.disabled = true;
  setOrderMode("dinein");
  document.getElementById("appSubtitle").textContent = `Vous êtes à la table ${select.value}`;
});
