"use strict";

// Wire format: see src/wire.rs. All integers big-endian.
const WIRE_VERSION = 1;
const MAX_STR_LEN = 255;
const MAX_RESULTS = 20;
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

// --- API ---

let records = [];

async function readList(response) {
    if (!response.ok) {
        const text = await response.text();
        throw new Error(`${response.status} ${text}`.trim());
    }
    return decodeList(await response.arrayBuffer());
}

async function fetchAll() {
    records = await readList(await fetch("/api/cds"));
}

// ops: array of (writer) => void, each writing one tagged op.
async function sync(ops) {
    const w = new Writer();
    w.u8(WIRE_VERSION);
    w.u32(ops.length);
    for (const op of ops) op(w);
    const response = await fetch("/api/sync", {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream" },
        body: w.finish(),
    });
    records = await readList(response);
}

const addOp = (r) => (w) => { w.u8(OP_ADD); w.record(r); };
const editOp = (r) => (w) => { w.u8(OP_EDIT); w.record(r); };
const deleteOp = (id) => (w) => { w.u8(OP_DELETE); w.uuid(id); };
const setListenedOp = (id, listened) => (w) => { w.u8(OP_SET_LISTENED); w.uuid(id); w.u8(listened ? 1 : 0); };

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

function matches(r, query) {
    return [r.band, r.title, r.media, String(r.year)].some((f) => f.toLowerCase().includes(query));
}

function render() {
    const query = search.value.trim().toLowerCase();
    const hits = query ? records.filter((r) => matches(r, query)) : records;
    status.textContent = hits.length > MAX_RESULTS
        ? `${hits.length} matches, showing first ${MAX_RESULTS}`
        : `${hits.length} matches`;
    results.replaceChildren(...hits.slice(0, MAX_RESULTS).map(renderItem));
}

function renderItem(r) {
    const li = document.createElement("li");

    const text = document.createElement("span");
    text.textContent = `${r.band} - ${r.title} (${r.year}, ${r.media})`;

    const toggle = document.createElement("label");
    const box = document.createElement("input");
    box.type = "checkbox";
    box.checked = r.listened;
    box.addEventListener("change", () => run(() => sync([setListenedOp(r.id, box.checked)])));
    toggle.append(box, " listened");

    const edit = document.createElement("button");
    edit.type = "button";
    edit.textContent = "Edit";
    edit.addEventListener("click", () => openForm(r));

    const del = document.createElement("button");
    del.type = "button";
    del.textContent = "Delete";
    del.addEventListener("click", () => {
        if (confirm(`Delete "${r.band} - ${r.title}"?`)) run(() => sync([deleteOp(r.id)]));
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
    search.focus();
}

form.addEventListener("submit", (e) => {
    e.preventDefault();
    const r = {
        id: editing ?? crypto.randomUUID(),
        band: fields.band.value,
        title: fields.title.value,
        media: fields.media.value,
        year: Number(fields.year.value),
        listened: fields.listened.checked,
    };
    const op = editing ? editOp(r) : addOp(r);
    run(async () => {
        await sync([op]);
        closeForm();
    });
});

search.addEventListener("input", render);
$("add").addEventListener("click", () => openForm(null));
$("cancel").addEventListener("click", closeForm);

run(fetchAll);

if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js");
}
