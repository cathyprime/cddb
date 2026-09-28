"use strict";

// Wire format: see src/wire.rs. All integers big-endian.
const WIRE_VERSION = 1;
const MAX_STR_LEN = 255;
const OP_ADD = 1, OP_SET_LISTENED = 2, OP_DELETE = 3, OP_EDIT = 4;

const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder("utf-8", { fatal: true });

function uuidToBytes(uuid) {
    const hex = uuid.replaceAll("-", "");
    const bytes = new Uint8Array(16);
    for (let i = 0; i < 16; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    return bytes;
}

function bytesToUuid(bytes) {
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

class Writer {
    constructor() { this.parts = []; }
    u8(v) { this.parts.push(Uint8Array.of(v)); }
    u16(v) { const b = new Uint8Array(2); new DataView(b.buffer).setUint16(0, v); this.parts.push(b); }
    i16(v) { const b = new Uint8Array(2); new DataView(b.buffer).setInt16(0, v); this.parts.push(b); }
    u32(v) { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, v); this.parts.push(b); }
    uuid(v) { this.parts.push(uuidToBytes(v)); }
    str(v) {
        const b = utf8Encoder.encode(v.trim());
        if (b.length === 0 || b.length > MAX_STR_LEN) throw new Error(`text must be 1-${MAX_STR_LEN} bytes`);
        this.u16(b.length);
        this.parts.push(b);
    }
    record(r) {
        this.uuid(r.id);
        this.i16(r.year);
        this.u8(r.listened ? 1 : 0);
        this.str(r.band);
        this.str(r.title);
        this.str(r.media);
    }
    op(o) {
        switch (o.type) {
            case "add": this.u8(OP_ADD); this.record(o.record); break;
            case "edit": this.u8(OP_EDIT); this.record(o.record); break;
            case "delete": this.u8(OP_DELETE); this.uuid(o.id); break;
            case "listened": this.u8(OP_SET_LISTENED); this.uuid(o.id); this.u8(o.listened ? 1 : 0); break;
            default: throw new Error(`unknown op type ${o.type}`);
        }
    }
    finish() { return new Blob(this.parts); }
}

class Reader {
    constructor(buffer) { this.view = new DataView(buffer); this.pos = 0; }
    take(n) {
        if (this.pos + n > this.view.byteLength) throw new Error("truncated response");
        const b = new Uint8Array(this.view.buffer, this.pos, n);
        this.pos += n;
        return b;
    }
    u8() { const v = this.view.getUint8(this.pos); this.pos += 1; return v; }
    u16() { const v = this.view.getUint16(this.pos); this.pos += 2; return v; }
    i16() { const v = this.view.getInt16(this.pos); this.pos += 2; return v; }
    u32() { const v = this.view.getUint32(this.pos); this.pos += 4; return v; }
    str() { return utf8Decoder.decode(this.take(this.u16())); }
    record() {
        const id = bytesToUuid(this.take(16));
        const year = this.i16();
        const listened = this.u8() !== 0;
        return { id, year, listened, band: this.str(), title: this.str(), media: this.str() };
    }
}

// DataView getters throw RangeError past the end, so truncation surfaces either way.
function decodeList(buffer) {
    const r = new Reader(buffer);
    const version = r.u8();
    if (version !== WIRE_VERSION) throw new Error(`unsupported wire version ${version}`);
    const count = r.u32();
    const records = [];
    for (let i = 0; i < count; i++) records.push(r.record());
    if (r.pos !== buffer.byteLength) throw new Error("trailing bytes in response");
    return records;
}


// --- i18n ---

const STRINGS = {
    en: {
        search: "Search",
        switchLang: "Polski",
        empty: "Your collection is empty. Tap \u201cAdd\u201d to add your first CD.",
        add: "Add",
        band: "Band",
        title: "Title",
        media: "Media",
        year: "Year",
        listened: "Listened",
        listenedShort: "listened",
        save: "Save",
        cancel: "Cancel",
        edit: "Edit",
        delete: "Delete",
        offline: "offline",
        matches: { one: "{n} match", other: "{n} matches" },
        unsynced: { one: "{n} unsynced change", other: "{n} unsynced changes" },
        showingFirst: "showing first {max}",
        confirmDelete: "Delete \u201c{band} \u2013 {title}\u201d?",
        duplicate: "That album is already in the collection.",
        required: "{field} is required.",
        tooLong: "{field} is too long.",
        yearRange: "Year is out of range.",
        serverRejected: "Server rejected changes: {msg}",
    },
    pl: {
        search: "Szukaj",
        switchLang: "English",
        empty: "Kolekcja jest pusta. Naciśnij \u201eDodaj\u201d, aby dodać pierwszą płytę.",
        add: "Dodaj",
        band: "Zespół",
        title: "Tytuł",
        media: "Nośnik",
        year: "Rok",
        listened: "Przesłuchane",
        listenedShort: "przesłuchane",
        save: "Zapisz",
        cancel: "Anuluj",
        edit: "Edytuj",
        delete: "Usuń",
        offline: "brak połączenia",
        matches: { one: "{n} wynik", few: "{n} wyniki", many: "{n} wyników", other: "{n} wyniku" },
        unsynced: {
            one: "{n} niezsynchronizowana zmiana",
            few: "{n} niezsynchronizowane zmiany",
            many: "{n} niezsynchronizowanych zmian",
            other: "{n} niezsynchronizowanej zmiany",
        },
        showingFirst: "pokazano {max}",
        confirmDelete: "Usunąć \u201e{band} \u2013 {title}\u201d?",
        duplicate: "Ten album już jest w kolekcji.",
        required: "Pole \u201e{field}\u201d jest wymagane.",
        tooLong: "Pole \u201e{field}\u201d jest za długie.",
        yearRange: "Rok jest poza zakresem.",
        serverRejected: "Serwer odrzucił zmiany: {msg}",
    },
};

const LANG_KEY = "cddb-lang";
let LANG, pluralRules, collator;

// Saved choice from the flag button, otherwise Polish regardless of device language.
function detectLang() {
    try {
        const saved = localStorage.getItem(LANG_KEY);
        if (saved in STRINGS) return saved;
    } catch {
        // storage blocked
    }
    return "pl";
}

// Missing keys fall back to English, then to the key itself.
// Plural entries are keyed by CLDR category (Polish needs one/few/many), selected by params.n.
function t(key, params = {}) {
    let s = STRINGS[LANG][key] ?? STRINGS.en[key] ?? key;
    if (typeof s === "object") s = s[pluralRules.select(params.n)] ?? s.other;
    return s.replace(/\{(\w+)\}/g, (m, name) => (name in params ? String(params[name]) : m));
}

// Translates the static markup. Dynamic parts are re-rendered by the caller.
// <html lang> also drives which flag CSS shows on the switch button.
function setLang(lang) {
    LANG = lang;
    pluralRules = new Intl.PluralRules(lang);
    collator = new Intl.Collator(lang, { sensitivity: "base" });
    document.documentElement.lang = lang;
    for (const el of document.querySelectorAll("[data-i18n]")) el.textContent = t(el.dataset.i18n);
    for (const el of document.querySelectorAll("[data-i18n-placeholder]")) el.placeholder = t(el.dataset.i18nPlaceholder);
    for (const el of document.querySelectorAll("[data-i18n-label]")) {
        el.title = t(el.dataset.i18nLabel);
        el.setAttribute("aria-label", el.title);
    }
}

setLang(detectLang());

// --- Local model ---
//
// IndexedDB "records" holds the last server snapshot with pending ops applied on top;
// "outbox" holds ops not yet acknowledged by the server, in order. Ops are plain objects:
//   { type: "add" | "edit", record } | { type: "delete", id } | { type: "listened", id, listened }

let db;
let records = [];
let pendingCount = 0;
let offline = false;

// Mirrors the server's ORDER BY so the list doesn't reshuffle after a sync.
function sortRecords(list) {
    return list.sort((a, b) =>
        collator.compare(a.band, b.band)
        || a.year - b.year
        || collator.compare(a.title, b.title)
        || collator.compare(a.media, b.media));
}

// Mirrors the unique index on (lower(band), lower(title), lower(media)).
const sameAlbum = (a, b) =>
    a.band.toLowerCase() === b.band.toLowerCase()
    && a.title.toLowerCase() === b.title.toLowerCase()
    && a.media.toLowerCase() === b.media.toLowerCase();

// Applies op to list in place with the server's skip rules.
// Returns the IndexedDB change to persist, or null if the server would skip it too.
function applyLocal(list, op) {
    const id = op.record?.id ?? op.id;
    const i = list.findIndex((r) => r.id === id);
    switch (op.type) {
        case "add":
            if (i !== -1 || list.some((r) => sameAlbum(r, op.record))) return null;
            list.push({ ...op.record });
            sortRecords(list);
            return { put: op.record };
        case "edit":
            if (i === -1 || list.some((r) => r.id !== id && sameAlbum(r, op.record))) return null;
            list[i] = { ...op.record };
            sortRecords(list);
            return { put: op.record };
        case "listened":
            if (i === -1) return null;
            list[i] = { ...list[i], listened: op.listened };
            return { put: list[i] };
        case "delete":
            if (i === -1) return null;
            list.splice(i, 1);
            return { del: id };
    }
    return null;
}

function persist(store, change) {
    if (change?.put) store.put(change.put);
    if (change?.del) store.delete(change.del);
}

function openDb() {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open("cddb", 1);
        req.onupgradeneeded = () => {
            req.result.createObjectStore("records", { keyPath: "id" });
            req.result.createObjectStore("outbox", { autoIncrement: true });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

// Runs fn inside one transaction; resolves with fn's return value once it commits.
// Requests are chained with callbacks, not awaits: older Safari auto-commits across microtasks.
function transact(stores, mode, fn) {
    return new Promise((resolve, reject) => {
        const tx = db.transaction(stores, mode);
        const result = fn(tx);
        tx.oncomplete = () => resolve(result);
        tx.onerror = tx.onabort = () => reject(tx.error);
    });
}

async function loadLocal() {
    const out = {};
    await transact(["records", "outbox"], "readonly", (tx) => {
        const r = tx.objectStore("records").getAll();
        r.onsuccess = () => { out.records = r.result; };
        const c = tx.objectStore("outbox").count();
        c.onsuccess = () => { out.pending = c.result; };
    });
    records = sortRecords(out.records);
    pendingCount = out.pending;
}

async function enqueue(op) {
    const next = records.slice();
    const change = applyLocal(next, op);
    if (!change) {
        if (op.type === "add" || op.type === "edit") throw new Error(t("duplicate"));
        return;
    }
    await transact(["records", "outbox"], "readwrite", (tx) => {
        persist(tx.objectStore("records"), change);
        tx.objectStore("outbox").add(op);
    });
    records = next;
    pendingCount += 1;
    sync();
}

// --- Sync ---

const AUTH_RELOAD_KEY = "cddb-auth-reload";
const RETRY_MS = 30_000;
let syncing = false;
let syncAgain = false;

// Coalesces concurrent triggers: at most one request in flight, and one more round afterwards.
async function sync() {
    if (syncing) { syncAgain = true; return; }
    syncing = true;
    try {
        do {
            syncAgain = false;
            await syncOnce();
        } while (syncAgain);
    } catch (e) {
        console.error("sync failed", e);
    } finally {
        syncing = false;
        render();
    }
}

async function syncOnce() {
    const out = { ops: [], keys: [] };
    await transact(["outbox"], "readonly", (tx) => {
        const s = tx.objectStore("outbox");
        const v = s.getAll();
        v.onsuccess = () => { out.ops = v.result; };
        const k = s.getAllKeys();
        k.onsuccess = () => { out.keys = k.result; };
    });
    const maxKey = out.keys.length ? out.keys[out.keys.length - 1] : null;

    let response;
    try {
        // "manual" turns Authelia's 302 into an opaqueredirect instead of silently following it to the login page.
        const init = { redirect: "manual", cache: "no-store" };
        if (out.ops.length) {
            const w = new Writer();
            w.u8(WIRE_VERSION);
            w.u32(out.ops.length);
            for (const op of out.ops) w.op(op);
            response = await fetch("/api/sync", {
                ...init,
                method: "POST",
                headers: { "Content-Type": "application/octet-stream" },
                body: w.finish(),
            });
        } else {
            response = await fetch("/api/cds", init);
        }
    } catch {
        offline = true;
        return;
    }
    offline = false;

    if (response.type === "opaqueredirect" || response.status === 401 || response.status === 403) {
        // Online but logged out: reload so the navigation goes through the login page.
        // The guard stops a loop if the reload is served from cache (e.g. slow network).
        const last = Number(sessionStorage.getItem(AUTH_RELOAD_KEY) ?? 0);
        if (Date.now() - last > 60_000) {
            sessionStorage.setItem(AUTH_RELOAD_KEY, String(Date.now()));
            location.reload();
        }
        throw new Error("login required");
    }

    if (response.status === 400) {
        // The server rolled the whole batch back and will never accept it; drop it and refetch the truth.
        alert(t("serverRejected", { msg: await response.text() }));
        await transact(["outbox"], "readwrite", (tx) => {
            tx.objectStore("outbox").delete(IDBKeyRange.upperBound(maxKey));
        });
        pendingCount -= out.ops.length;
        syncAgain = true;
        return;
    }

    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const list = decodeList(await response.arrayBuffer());
    await commitServer(list, maxKey);
}

// Replaces the snapshot with the server's list, drops the acknowledged ops,
// and re-applies any ops queued while the request was in flight.
async function commitServer(list, maxKey) {
    const out = {};
    await transact(["records", "outbox"], "readwrite", (tx) => {
        const rs = tx.objectStore("records");
        const ob = tx.objectStore("outbox");
        rs.clear();
        for (const r of list) rs.put(r);
        if (maxKey !== null) ob.delete(IDBKeyRange.upperBound(maxKey));
        const rest = ob.getAll();
        rest.onsuccess = () => {
            for (const op of rest.result) persist(rs, applyLocal(list, op));
            out.pending = rest.result.length;
        };
    });
    records = sortRecords(list);
    pendingCount = out.pending;
    sessionStorage.removeItem(AUTH_RELOAD_KEY);
}

// --- UI ---

const $ = (id) => document.getElementById(id);
const browse = $("browse"), editView = $("edit");
const search = $("search"), results = $("results"), status = $("status");
const form = $("form");
const fields = form.elements;
let editing = null; // id of the record being edited, null when adding

async function run(action) {
    try {
        await action();
    } catch (e) {
        alert(e.message);
    }
    render();
}

// TODO: fuzzy search in WASM (own crate; nucleo has no typos and misses uppercase Polish, frizbee has no folding).
function matches(r, query) {
    return [r.band, r.title, r.media, String(r.year)].some((f) => f.toLowerCase().includes(query));
}

function render() {
    const query = search.value.trim().toLowerCase();
    const hits = query ? records.filter((r) => matches(r, query)) : records;
    $("empty").hidden = records.length > 0;
    if (query) {
        setStatus(hits.length, hits.length);
        results.replaceChildren(...hits.map(renderItem));
    } else {
        fitToScreen(hits);
    }
}

function setStatus(total, shown) {
    const parts = [t("matches", { n: total })];
    if (shown < total) parts.push(t("showingFirst", { max: shown }));
    if (pendingCount > 0) parts.push(t("unsynced", { n: pendingCount }));
    if (offline) parts.push(t("offline"));
    status.textContent = parts.join(" · ");
}

// Items vary in height (long titles wrap), so measure instead of computing a count.
function fitToScreen(hits) {
    results.replaceChildren();
    // Hidden while the form is open: nothing to measure. closeForm() re-renders.
    if (browse.hidden) return;
    const bottom = () => document.documentElement.clientHeight
        - parseFloat(getComputedStyle(document.querySelector("main")).paddingBottom);
    const overflows = () => results.lastElementChild.getBoundingClientRect().bottom > bottom();

    setStatus(hits.length, hits.length);
    for (const r of hits) {
        results.append(renderItem(r));
        if (results.children.length > 1 && overflows()) {
            results.lastElementChild.remove();
            break;
        }
    }
    // The status line sits above the list and may wrap once "showing first" is added.
    for (;;) {
        setStatus(hits.length, results.children.length);
        if (results.children.length <= 1 || !overflows()) break;
        results.lastElementChild.remove();
    }
}

function renderItem(r) {
    const li = document.createElement("li");

    const text = document.createElement("span");
    text.textContent = `${r.band} - ${r.title} (${r.year}, ${r.media})`;

    const toggle = document.createElement("label");
    const box = document.createElement("input");
    box.type = "checkbox";
    box.checked = r.listened;
    box.addEventListener("change", () => run(() => enqueue({ type: "listened", id: r.id, listened: box.checked })));
    toggle.append(box, " ", t("listenedShort"));

    const edit = document.createElement("button");
    edit.type = "button";
    edit.textContent = t("edit");
    edit.addEventListener("click", () => openForm(r));

    const del = document.createElement("button");
    del.type = "button";
    del.textContent = t("delete");
    del.addEventListener("click", () => {
        if (confirm(t("confirmDelete", { band: r.band, title: r.title }))) run(() => enqueue({ type: "delete", id: r.id }));
    });

    li.append(text, toggle, edit, del);
    return li;
}

function openForm(record) {
    editing = record?.id ?? null;
    form.reset();
    if (record) {
        fields.band.value = record.band;
        fields.title.value = record.title;
        fields.media.value = record.media;
        fields.year.value = record.year;
        fields.listened.checked = record.listened;
    }
    browse.hidden = true;
    editView.hidden = false;
    fields.band.focus();
}

function closeForm() {
    editView.hidden = true;
    browse.hidden = false;
    render();
    search.focus();
}

// Validated here, before queueing: an invalid op would 400 and take the whole batch down with it.
function textField(name) {
    const v = fields[name].value.trim();
    const len = utf8Encoder.encode(v).length;
    if (len === 0) throw new Error(t("required", { field: t(name) }));
    if (len > MAX_STR_LEN) throw new Error(t("tooLong", { field: t(name) }));
    return v;
}

form.addEventListener("submit", (e) => {
    e.preventDefault();
    run(async () => {
        const year = Number(fields.year.value);
        if (!Number.isInteger(year) || year < -32768 || year > 32767) throw new Error(t("yearRange"));
        const record = {
            id: editing ?? crypto.randomUUID(),
            band: textField("band"),
            title: textField("title"),
            media: textField("media"),
            year,
            listened: fields.listened.checked,
        };
        await enqueue({ type: editing ? "edit" : "add", record });
        closeForm();
    });
});

search.addEventListener("input", render);
window.addEventListener("resize", render);
$("add").addEventListener("click", () => openForm(null));
$("cancel").addEventListener("click", closeForm);
$("lang").addEventListener("click", () => {
    const next = LANG === "pl" ? "en" : "pl";
    setLang(next);
    try {
        localStorage.setItem(LANG_KEY, next);
    } catch {
        // storage blocked: the switch still applies for this session
    }
    sortRecords(records);
    render();
});

// iOS has no Background Sync, so sync whenever there is a chance the network is back.
window.addEventListener("online", sync);
document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") sync();
});
// `online` doesn't fire when the device had network but the server was unreachable.
setInterval(() => { if (pendingCount > 0 || offline) sync(); }, RETRY_MS);

run(async () => {
    db = await openDb();
    await loadLocal();
    render();
    navigator.storage?.persist?.();
    await sync();
});

if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js");
}
