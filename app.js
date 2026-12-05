/* Freezer & Dispensa Standalone - LocalStorage DB + Hybrid Scanner */
const STORAGE_KEY = 'freezer_standalone_db_v1';

const DEFAULT_DB = {
    locations: [
        { id: 1, nome: 'Freezer Cucina' },
        { id: 2, nome: 'Freezer Pozzetto' },
        { id: 3, nome: 'Dispensa' }
    ],
    categories: [
        { id: 1, nome: 'Carne e Pollame', giorni: 180 },
        { id: 2, nome: 'Pesce e Crostacei', giorni: 90 },
        { id: 3, nome: 'Primi e Sughi', giorni: 90 },
        { id: 4, nome: 'Verdure e Frutta', giorni: 240 },
        { id: 5, nome: 'Pane e Dolci', giorni: 90 },
        { id: 6, nome: 'Dispensa / Scatolame', giorni: 365 }
    ],
    items: []
};

let db = null;
db = loadDB();

let videoStream = null, scanInterval = null, currentCode = null, currentItemId = null;

function loadDB() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && Array.isArray(parsed.locations) && Array.isArray(parsed.categories) && Array.isArray(parsed.items)) {
                return parsed;
            }
        }
    } catch (e) { console.error(e); }
    const fresh = JSON.parse(JSON.stringify(DEFAULT_DB));
    saveDB(fresh);
    return fresh;
}

function saveDB(newDb = db) {
    db = newDb;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
}

function refreshSelectors() {
    const selCat = document.getElementById('inp-cat');
    const filterCat = document.getElementById('filter-cat');
    const curCat = filterCat.value;
    selCat.innerHTML = '';
    filterCat.innerHTML = '<option value="ALL">Tutte le categorie</option>';
    db.categories.forEach(c => {
        selCat.innerHTML += `<option value="${c.id}" data-days="${c.giorni}">${c.nome} (${c.giorni} gg)</option>`;
        filterCat.innerHTML += `<option value="${c.id}">${c.nome}</option>`;
    });
    filterCat.value = [...filterCat.options].some(o => o.value === curCat) ? curCat : 'ALL';

    const selLoc = document.getElementById('inp-loc');
    const filterLoc = document.getElementById('filter-loc');
    const curLoc = filterLoc.value;
    selLoc.innerHTML = '';
    filterLoc.innerHTML = '<option value="ALL">Tutte le posizioni</option>';
    db.locations.forEach(l => {
        selLoc.innerHTML += `<option value="${l.id}">${l.nome}</option>`;
        filterLoc.innerHTML += `<option value="${l.id}">${l.nome}</option>`;
    });
    filterLoc.value = [...filterLoc.options].some(o => o.value === curLoc) ? curLoc : 'ALL';

    const datalist = document.getElementById('suggerimenti-list');
    const uniqueNames = [...new Set(db.items.map(i => i.prodotto))].sort();
    datalist.innerHTML = uniqueNames.map(n => `<option value="${n}">`).join('');
}

function updateDefaultExpiry() {
    const sel = document.getElementById('inp-cat');
    if (!sel.options[sel.selectedIndex]) return;
    const days = parseInt(sel.options[sel.selectedIndex].getAttribute('data-days'), 10) || 90;
    const d = new Date();
    d.setDate(d.getDate() + days);
    document.getElementById('inp-exp').value = d.toISOString().split('T')[0];
}

function switchTab(tab) {
    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    document.querySelectorAll('nav button').forEach(b => b.classList.remove('active'));
    refreshSelectors();

    if (tab === 'scan') {
        document.getElementById('view-scan').classList.add('active');
        document.getElementById('tab-scan').classList.add('active');
        document.getElementById('page-title').textContent = "Scansiona Etichetta";
        startScanner();
    } else if (tab === 'list') {
        stopScanner();
        document.getElementById('view-list').classList.add('active');
        document.getElementById('tab-list').classList.add('active');
        renderList();
    } else if (tab === 'settings') {
        stopScanner();
        document.getElementById('view-settings').classList.add('active');
        document.getElementById('tab-settings').classList.add('active');
        document.getElementById('page-title').textContent = "Impostazioni & Stampa";
        renderSettings();
    } else if (tab === 'action') {
        stopScanner();
        document.getElementById('view-action').classList.add('active');
        document.getElementById('page-title').textContent = "Gestione Etichetta";
    }
}

function openManualCode() {
    const val = document.getElementById('manual-code').value.trim().toUpperCase();
    if (!val) return;
    document.getElementById('manual-code').value = '';
    currentCode = val;
    openActionView(val);
}

function openActionView(code) {
    refreshSelectors();
    document.getElementById('act-code').textContent = code;
    const item = db.items.find(i => i.qr_code === code);
    const noteBox = document.getElementById('act-note-box');
    noteBox.innerHTML = '';

    if (item) {
        currentItemId = item.id;
        const cat = db.categories.find(c => c.id == item.categoria_id);
        const loc = db.locations.find(l => l.id == item.location_id);
        document.getElementById('act-title').textContent = item.prodotto;
        document.getElementById('act-subtitle').textContent = `${cat ? cat.nome : '-'} • ${loc ? loc.nome : '-'} • Rimasti: ${item.quantita} • Scade: ${formatDate(item.data_scadenza)}`;
        if (item.note) noteBox.innerHTML = `<span class="note-tag">📝 ${item.note}</span>`;
        document.getElementById('form-load').style.display = 'none';
        document.getElementById('form-unload').style.display = 'block';
    } else {
        currentItemId = null;
        document.getElementById('act-title').textContent = "Etichetta Libera";
        document.getElementById('act-subtitle').textContent = "Associa un prodotto a questo QR";
        document.getElementById('inp-name').value = '';
        document.getElementById('inp-note').value = '';
        document.getElementById('inp-qty').value = 1;
        updateDefaultExpiry();
        document.getElementById('form-load').style.display = 'block';
        document.getElementById('form-unload').style.display = 'none';
    }
    switchTab('action');
}
function saveItem() {
    const name = document.getElementById('inp-name').value.trim();
    if (!name) return alert("Inserisci il nome del prodotto");

    // Se il QR era già occupato per errore, lo sovrascriviamo
    db.items = db.items.filter(i => i.qr_code !== currentCode);

    db.items.push({
        id: Date.now(),
        qr_code: currentCode,
        prodotto: name,
        categoria_id: parseInt(document.getElementById('inp-cat').value, 10),
        location_id: parseInt(document.getElementById('inp-loc').value, 10),
        quantita: Math.max(1, parseInt(document.getElementById('inp-qty').value, 10) || 1),
        data_scadenza: document.getElementById('inp-exp').value,
        note: document.getElementById('inp-note').value.trim()
    });

    saveDB();
    switchTab('list');
}

function consumeItem(opType) {
    const idx = db.items.findIndex(i => i.id === currentItemId);
    if (idx === -1) return switchTab('list');

    if (opType === 'consume_one' && db.items[idx].quantita > 1) {
        db.items[idx].quantita -= 1;
    } else {
        db.items.splice(idx, 1);
    }
    saveDB();
    switchTab('list');
}

function formatDate(iso) {
    if (!iso) return "";
    const p = iso.split('-');
    return `${p[2]}/${p[1]}/${p[0]}`;
}

function getDaysLeft(iso) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const [y, m, d] = iso.split('-').map(Number);
    const target = new Date(y, m - 1, d);
    return Math.round((target - today) / (1000 * 60 * 60 * 24));
}

function renderList() {
    const container = document.getElementById('inventory-container');
    const search = document.getElementById('filter-search').value.trim().toLowerCase();
    const filterCat = document.getElementById('filter-cat').value;
    const filterLoc = document.getElementById('filter-loc').value;
    container.innerHTML = '';

    let filtered = [...db.items].sort((a, b) => a.data_scadenza.localeCompare(b.data_scadenza));
    if (filterCat !== 'ALL') filtered = filtered.filter(i => String(i.categoria_id) === String(filterCat));
    if (filterLoc !== 'ALL') filtered = filtered.filter(i => String(i.location_id) === String(filterLoc));
    if (search) {
        filtered = filtered.filter(i =>
            i.prodotto.toLowerCase().includes(search) ||
            i.qr_code.toLowerCase().includes(search) ||
            (i.note && i.note.toLowerCase().includes(search))
        );
    }

    document.getElementById('page-title').textContent = `Inventario (${filtered.length})`;

    if (filtered.length === 0) {
        container.innerHTML = '<p style="text-align:center; color:#777; margin-top:30px;">Nessun prodotto trovato.</p>';
        return;
    }

    filtered.forEach(item => {
        const days = getDaysLeft(item.data_scadenza);
        const cat = db.categories.find(c => c.id == item.categoria_id);
        const loc = db.locations.find(l => l.id == item.location_id);

        let statusClass = '';
        let expText = `Scade il <b>${formatDate(item.data_scadenza)}</b> (${days} gg)`;
        if (days < 0) {
            statusClass = 'exp-over';
            expText = `<span style="color:#ff6b6b;">⚠️ Scaduto il <b>${formatDate(item.data_scadenza)}</b></span>`;
        } else if (days <= 15) {
            statusClass = 'exp-soon';
            expText = `<span style="color:#ffd43b;">⏳ Scade il <b>${formatDate(item.data_scadenza)}</b> (${days} gg)</span>`;
        }

        const div = document.createElement('div');
        div.className = `card ${statusClass}`;
        div.onclick = () => { currentCode = item.qr_code; openActionView(item.qr_code); };
        div.innerHTML = `
            <div class="card-header">
                <span>${item.prodotto}</span>
                <span class="badge">${item.qr_code}</span>
            </div>
            <div class="meta">${cat ? cat.nome : '-'} (${loc ? loc.nome : '-'}) • Quantità: <b>${item.quantita}</b><br>${expText}</div>
            ${item.note ? `<div class="note-tag">📝 ${item.note}</div>` : ''}
        `;
        container.appendChild(div);
    });
}

/* --- IMPOSTAZIONI & BACKUP --- */
function renderSettings() {
    const locBox = document.getElementById('settings-locs');
    locBox.innerHTML = db.locations.map(l => `
        <div class="list-row">
            <span>${l.nome}</span>
            <button class="btn btn-danger btn-sm" onclick="deleteLocation(${l.id})">Elimina</button>
        </div>
    `).join('');

    const catBox = document.getElementById('settings-cats');
    catBox.innerHTML = db.categories.map(c => `
        <div class="list-row">
            <span>${c.nome} <small style="color:#888;">(${c.giorni} gg)</small></span>
            <button class="btn btn-danger btn-sm" onclick="deleteCategory(${c.id})">Elimina</button>
        </div>
    `).join('');
}

function addLocation() {
    const inp = document.getElementById('new-loc-name');
    const nome = inp.value.trim();
    if (!nome) return;
    db.locations.push({ id: Date.now(), nome });
    inp.value = '';
    saveDB();
    renderSettings();
}

function deleteLocation(id) {
    if (db.locations.length <= 1) return alert("Deve rimanere almeno una posizione.");
    if (!confirm("Eliminare questa posizione?")) return;
    db.locations = db.locations.filter(l => l.id !== id);
    saveDB();
    renderSettings();
}

function addCategory() {
    const inpName = document.getElementById('new-cat-name');
    const inpDays = document.getElementById('new-cat-days');
    const nome = inpName.value.trim();
    const giorni = Math.max(1, parseInt(inpDays.value, 10) || 90);
    if (!nome) return;
    db.categories.push({ id: Date.now(), nome, giorni });
    inpName.value = '';
    saveDB();
    renderSettings();
}

function deleteCategory(id) {
    if (db.categories.length <= 1) return alert("Deve rimanere almeno una categoria.");
    if (!confirm("Eliminare questa categoria?")) return;
    db.categories = db.categories.filter(c => c.id !== id);
    saveDB();
    renderSettings();
}

function exportBackup() {
    const blob = new Blob([JSON.stringify(db, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `freezer_backup_${new Date().toISOString().split('T')[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
}

function importBackup(event) {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
        try {
            const parsed = JSON.parse(e.target.result);
            if (!parsed.locations || !parsed.categories || !parsed.items) throw new Error("Formato non valido");
            if (!confirm(`Importare ${parsed.items.length} prodotti? I dati attuali verranno sostituiti.`)) return;
            saveDB(parsed);
            alert("Backup importato con successo!");
            switchTab('list');
        } catch (err) {
            alert("Errore nel file di backup: " + err.message);
        }
    };
    reader.readAsText(file);
}

/* --- SCANNER IBRIDO ANDROID (BarcodeDetector) + IPHONE (jsQR) --- */
async function startScanner() {
    const msg = document.getElementById('scan-msg');
    const video = document.getElementById('qr-video');

    try {
        videoStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        video.srcObject = videoStream;
		await video.play();

        const tracks = videoStream.getVideoTracks();
        if (tracks.length > 0 && tracks[0].getCapabilities) {
            const caps = tracks[0].getCapabilities();
            if (caps.zoom) {
                const targetZoom = Math.min(2.0, caps.zoom.max);
                tracks[0].applyConstraints({ advanced: [{ zoom: targetZoom }] }).catch(() => {});
            }
        }

        if ('BarcodeDetector' in window) {
            const detector = new BarcodeDetector({ formats: ['qr_code'] });
            scanInterval = setInterval(async () => {
                if (video.readyState === video.HAVE_ENOUGH_DATA) {
                    const barcodes = await detector.detect(video);
                    if (barcodes.length > 0) {
                        const vw = video.videoWidth, vh = video.videoHeight;
                        const valid = barcodes.find(b => {
                            const cx = b.boundingBox.x + b.boundingBox.width / 2;
                            const cy = b.boundingBox.y + b.boundingBox.height / 2;
                            return cx > vw * 0.25 && cx < vw * 0.75 && cy > vh * 0.25 && cy < vh * 0.75;
                        });
                        if (valid) onQrDetected(valid.rawValue);
                    }
                }
            }, 250);
        } else if (typeof jsQR === 'function') {
            // Fallback universale per iPhone / Safari
            const canvas = document.createElement('canvas');
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            scanInterval = setInterval(() => {
                if (video.readyState === video.HAVE_ENOUGH_DATA) {
                    const vw = video.videoWidth, vh = video.videoHeight;
                    const size = Math.min(vw, vh) * 0.55;
                    const sx = (vw - size) / 2, sy = (vh - size) / 2;
                    canvas.width = size;
                    canvas.height = size;
                    ctx.drawImage(video, sx, sy, size, size, 0, 0, size, size);
                    const imgData = ctx.getImageData(0, 0, size, size);
                    const code = jsQR(imgData.data, size, size, { inversionAttempts: "dontInvert" });
                    if (code && code.data) onQrDetected(code.data);
                }
            }, 250);
        } else {
            msg.style.color = "#ffd43b";
            msg.textContent = "Scanner non supportato su questo browser: usa l'inserimento manuale qui sotto.";
        }
    } catch (err) {
        msg.style.color = "#ff6b6b";
        msg.textContent = "Fotocamera non disponibile: " + err.message;
    }
}

function onQrDetected(raw) {
    if (navigator.vibrate) navigator.vibrate(100);
    currentCode = raw.trim().toUpperCase();
    openActionView(currentCode);
}

function stopScanner() {
    if (scanInterval) { clearInterval(scanInterval); scanInterval = null; }
    if (videoStream) { videoStream.getTracks().forEach(t => t.stop()); videoStream = null; }
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
window.onload = () => {
    refreshSelectors();
    startScanner();
};
