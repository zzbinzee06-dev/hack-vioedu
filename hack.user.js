// ==UserScript==
// @name        toolkit cheat engine
// @namespace   local.gemini.vio.redesigned.ultra
// @version     2.0
// @description big update
// @match       https://vio.edu.vn/*
// @match       https://www.vio.edu.vn/*
// @match       https://violympic.vn/*
// @match       https://www.violympic.vn/*
// @match       https://ioe.vn/*
// @require     https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js
// @grant       GM_xmlhttpRequest
// @grant       GM_getValue
// @grant       GM_setValue
// @grant       GM_deleteValue
// @grant       GM_info
// @grant       GM_openInTab
// @updateURL   https://github.com/zzbinzee06-dev/hack-vioedu/raw/refs/heads/main/hack.user.js
// @downloadURL https://github.com/zzbinzee06-dev/hack-vioedu/raw/refs/heads/main/hack.user.js
// @connect     generativelanguage.googleapis.com
// @connect     api.deepseek.com
// @connect     api.xkiro.com
// @connect     firebasedatabase.app
// @connect     *
// @run-at      document-idle
// ==/UserScript==

// ===== GVH ENGINE v13.7: chụp bài + lấy ảnh đề siêu bền =====
// Chạy ở MỌI khung (frame). Khung con chỉ trả lời yêu cầu của trang cha (đúng tên miền Vio/OLM) rồi thôi.
const GVH_ENGINE = (function () {
    "use strict";
    const UI_SEL = "#gvh-panel, #gvh-button, #gvh-lock-screen";
    const SKIP_BOUNDS = "nav, header, footer, aside, .menu, .sidebar, [class*='footer' i], [id*='footer' i], [class*='navbar' i]";
    const ALLOWED_PARENT = /(^|\.)(vio\.edu\.vn|violympic\.vn|ioe\.vn)$/i;
    const BAD_XML = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const withTimeout = (p, ms, label) => new Promise((res, rej) => {
        const t = setTimeout(() => rej(new Error((label || "tác vụ") + " quá thời gian")), ms);
        Promise.resolve(p).then(v => { clearTimeout(t); res(v); }, e => { clearTimeout(t); rej(e); });
    });

    // ---------- Tải file qua GM_xmlhttpRequest (vượt CORS) ----------
    const blobCache = new Map();
    function blobToDataUrl(blob) {
        return new Promise((res, rej) => {
            const fr = new FileReader();
            fr.onload = () => res(fr.result);
            fr.onerror = () => rej(fr.error || new Error("đọc file lỗi"));
            fr.readAsDataURL(blob);
        });
    }
    function gmBlob(url, timeout = 12000) {
        if (blobCache.has(url)) return blobCache.get(url);
        const p = new Promise((resolve, reject) => {
            const done = b => (b && b.size) ? resolve(b) : reject(new Error("file rỗng"));
            const viaFetch = () => fetch(url, { credentials: "include" })
                .then(r => { if (!r.ok) throw new Error("HTTP " + r.status); return r.blob(); }).then(done, reject);
            if (/^(data|blob):/i.test(url) || typeof GM_xmlhttpRequest !== "function") { viaFetch(); return; }
            try {
                GM_xmlhttpRequest({
                    method: "GET", url, responseType: "blob", timeout,
                    onload: r => { if (r.status >= 200 && r.status < 300 && r.response) done(r.response); else viaFetch(); },
                    onerror: () => viaFetch(), ontimeout: () => viaFetch(), onabort: () => viaFetch()
                });
            } catch (e) { viaFetch(); }
        });
        blobCache.set(url, p);
        p.catch(() => blobCache.delete(url));
        return p;
    }
    function gmText(url, timeout = 10000) {
        return new Promise((resolve, reject) => {
            const viaFetch = () => fetch(url).then(r => { if (!r.ok) throw new Error("HTTP " + r.status); return r.text(); }).then(resolve, reject);
            if (typeof GM_xmlhttpRequest !== "function") { viaFetch(); return; }
            try {
                GM_xmlhttpRequest({
                    method: "GET", url, timeout,
                    onload: r => (r.status >= 200 && r.status < 300) ? resolve(r.responseText || "") : viaFetch(),
                    onerror: () => viaFetch(), ontimeout: () => viaFetch(), onabort: () => viaFetch()
                });
            } catch (e) { viaFetch(); }
        });
    }
    const EXT_MIME = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml", avif: "image/avif", bmp: "image/bmp" };
    async function fixMime(blob, url) {
        if (/^image\//i.test(blob.type)) return blob;
        let type = "";
        try {
            const b = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
            const s = String.fromCharCode.apply(null, b);
            if (b[0] === 0x89 && s.slice(1, 4) === "PNG") type = "image/png";
            else if (b[0] === 0xFF && b[1] === 0xD8) type = "image/jpeg";
            else if (s.slice(0, 3) === "GIF") type = "image/gif";
            else if (s.slice(0, 4) === "RIFF" && s.slice(8, 12) === "WEBP") type = "image/webp";
            else if (/^\s*<(\?xml|svg)/i.test(s)) type = "image/svg+xml";
        } catch (e) {}
        if (!type) { const m = /\.(png|jpe?g|gif|webp|svg|avif|bmp)(?:[?#]|$)/i.exec(url || ""); if (m) type = EXT_MIME[m[1].toLowerCase()] || ""; }
        return type ? new Blob([blob], { type }) : blob;
    }
    async function urlToImageDataUrl(url) {
        const blob = await fixMime(await gmBlob(url), url);
        return blobToDataUrl(blob);
    }

    // ---------- Ảnh (img / canvas / video) -> data URL ----------
    function drawToDataUrl(src, w, h) {
        const m = Math.max(w, h), k = m > 2400 ? 2400 / m : 1;
        const c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
        c.getContext("2d").drawImage(src, 0, 0, c.width, c.height);
        return c.toDataURL("image/png");       // ném lỗi nếu canvas bị "tainted"
    }
    async function imgToDataUrl(img) {
        const src = img.currentSrc || img.src || img.getAttribute("data-src") || img.getAttribute("data-original") || img.getAttribute("data-lazy-src") || "";
        if (/^data:/i.test(src)) return src;
        try { if (img.complete && img.naturalWidth) return drawToDataUrl(img, img.naturalWidth, img.naturalHeight); } catch (e) {}
        if (!src) return null;
        try { return await urlToImageDataUrl(new URL(src, img.ownerDocument.baseURI).href); } catch (e) { return null; }
    }

    // ---------- Màu: đổi oklch/lab/color-mix... về rgb (html2canvas không hiểu) ----------
    const cvs1 = document.createElement("canvas"); cvs1.width = cvs1.height = 1;
    const g1 = cvs1.getContext("2d", { willReadFrequently: true });
    const colorCache = new Map();
    function toRgb(str) {
        if (!str || /^rgba?\(/i.test(str) || str === "transparent") return str;
        if (colorCache.has(str)) return colorCache.get(str);
        let out = str;
        try {
            g1.clearRect(0, 0, 1, 1);
            g1.fillStyle = "#010203"; g1.fillStyle = str;
            if (g1.fillStyle !== "#010203" || /^#010203$/i.test(str)) {
                g1.fillRect(0, 0, 1, 1);
                const d = g1.getImageData(0, 0, 1, 1).data;
                out = d[3] === 255 ? `rgb(${d[0]}, ${d[1]}, ${d[2]})` : `rgba(${d[0]}, ${d[1]}, ${d[2]}, ${(d[3] / 255).toFixed(3)})`;
            }
        } catch (e) {}
        colorCache.set(str, out);
        return out;
    }
    const COLOR_FN_TEST = /(?<![\w-])(?:oklch|oklab|lab|lch|hwb|color-mix|color|light-dark)\(/i;
    const COLOR_FN = /(?<![\w-])(?:oklch|oklab|lab|lch|hwb|color-mix|color|light-dark)\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)/gi;
    const fixColors = v => (v && COLOR_FN_TEST.test(v)) ? v.replace(COLOR_FN, m => toRgb(m)) : v;
    function parseRgb(s) {
        const m = /rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)/.exec(String(s || ""));
        if (!m) return null;
        const a = m[4] === undefined ? 1 : (String(m[4]).endsWith("%") ? parseFloat(m[4]) / 100 : parseFloat(m[4]));
        return [+m[1], +m[2], +m[3], a];
    }
    const lum = c => (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255;

    // Màu nền hợp lý cho ảnh chụp (nền thật của trang, hoặc đoán theo màu chữ)
    function pageBg(node) {
        let found = null;
        for (let el = node; el && el.nodeType === 1; el = el.parentElement) {
            const c = parseRgb(toRgb(getComputedStyle(el).backgroundColor));
            if (c && c[3] >= 0.9) { found = c; break; }
        }
        if (!found) {
            let sum = 0, n = 0;
            const w = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
            let t;
            while ((t = w.nextNode()) && n < 60) {
                if (!(t.nodeValue || "").trim() || !t.parentElement || t.parentElement.closest(UI_SEL)) continue;
                const c = parseRgb(toRgb(getComputedStyle(t.parentElement).color));
                if (c && c[3] > 0.1) { sum += lum(c); n++; }
            }
            found = (n && sum / n > 0.6) ? [15, 23, 42, 1] : [255, 255, 255, 1];
        }
        return found;
    }
    const cssRgb = c => `rgb(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])})`;
    const invertBg = c => lum(c) > 0.5 ? [15, 23, 42, 1] : [255, 255, 255, 1];

    // ---------- Chất lượng ảnh ----------
    function inkRatio(cv) {
        try {
            const k = Math.min(1, 400 / Math.max(cv.width, cv.height, 1));
            const w = Math.max(8, Math.round(cv.width * k)), h = Math.max(8, Math.round(cv.height * k));
            const s = document.createElement("canvas"); s.width = w; s.height = h;
            const g = s.getContext("2d", { willReadFrequently: true });
            g.imageSmoothingEnabled = false;
            g.drawImage(cv, 0, 0, w, h);
            const d = g.getImageData(0, 0, w, h).data;
            const freq = new Map();
            for (let i = 0; i < d.length; i += 28) {
                const key = (d[i] >> 4) * 256 + (d[i + 1] >> 4) * 16 + (d[i + 2] >> 4);
                freq.set(key, (freq.get(key) || 0) + 1);
            }
            let best = 0, bestKey = 0;
            freq.forEach((v, key) => { if (v > best) { best = v; bestKey = key; } });
            const br = (bestKey >> 8) << 4, bg = ((bestKey >> 4) & 15) << 4, bb = (bestKey & 15) << 4;
            let diff = 0;
            for (let i = 0; i < d.length; i += 4) {
                if (Math.abs(d[i] - br) + Math.abs(d[i + 1] - bg) + Math.abs(d[i + 2] - bb) > 70) diff++;
            }
            return diff / (w * h);
        } catch (e) { return -1; }
    }
    function quality(cv) {
        if (!cv || !cv.width || !cv.height) return { ok: false, reason: "khung hình rỗng" };
        const r = inkRatio(cv);
        if (r < 0) return { ok: false, reason: "canvas bị chặn (tainted)" };
        if (r < 0.0015) return { ok: false, reason: "ảnh trắng / đơn sắc" };
        return { ok: true, ratio: r };
    }

    // ---------- Dựng BẢN SAO trang: nhúng sẵn style, ảnh, font -> không phụ thuộc CORS/CSS ngoài ----------
    const INH = ["color", "font-family", "font-size", "font-style", "font-weight", "font-variant-caps", "font-variant-ligatures", "font-variant-numeric",
        "font-stretch", "font-kerning", "font-feature-settings", "font-variation-settings", "line-height", "letter-spacing", "word-spacing", "text-align",
        "text-indent", "text-transform", "text-shadow", "white-space", "word-break", "overflow-wrap", "tab-size", "direction", "writing-mode", "text-orientation",
        "visibility", "list-style-type", "list-style-position", "-webkit-text-fill-color", "-webkit-text-stroke-width", "-webkit-text-stroke-color",
        "border-collapse", "border-spacing", "quotes", "text-rendering", "fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin",
        "stroke-dasharray", "stroke-dashoffset", "stroke-opacity", "fill-opacity", "fill-rule", "clip-rule"];
    const SIDES = ["top", "right", "bottom", "left"];
    const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "LINK", "META", "TEMPLATE", "HEAD", "TITLE", "BASE", "AUDIO", "SOURCE", "TRACK", "PARAM", "MAP", "AREA", "OBJECT", "EMBED"]);
    const INLINE_DISPLAY = /^(inline|contents|none)$/;
    const TABLE_INNER = /^table-(row|cell|row-group|header-group|footer-group|column|column-group|caption)$/;
    const BLOCK_TAG_FALLBACK = "div";

    function safeTag(el) {
        const t = el.localName;
        if (t.indexOf("-") >= 0 || !/^[a-z][a-z0-9]*$/i.test(t)) return null;      // thẻ tuỳ biến -> thẻ chung
        return t;
    }

    function urlList(bgImage) {
        const out = [], re = /url\(\s*(['"]?)(.*?)\1\s*\)/g;
        let m;
        while ((m = re.exec(bgImage))) out.push({ full: m[0], url: m[2] });
        return out;
    }

    function pseudoText(content) {
        if (!content || content === "none" || content === "normal") return null;
        const m = /^(["'])([\s\S]*)\1$/.exec(content.trim());
        if (m) return m[2].replace(/\\([0-9a-fA-F]{1,6})\s?/g, (_, h) => String.fromCodePoint(parseInt(h, 16) || 32)).replace(/\\(.)/g, "$1");
        return "";   // counter()/attr()/url(): giữ khung, bỏ chữ
    }

    // Tạo chuỗi style inline đầy đủ cho 1 phần tử/ pseudo
    function buildSvgStyle(cs, par, o) {
        const g = p => cs.getPropertyValue(p);
        const out = [];
        const add = (p, v) => { if (v !== undefined && v !== null && v !== "") out.push(p + ":" + v); };
        for (const p of INH) {
            const v = g(p);
            if (!v) continue;
            if (!par || v !== par.cs.getPropertyValue(p)) add(p, fixColors(v));
        }
        const op = g("opacity"); if (op && op !== "1") add("opacity", op);
        const fl = g("filter"); if (fl && fl !== "none") add("filter", fixColors(fl));
        const cp = g("clip-path"); if (cp && cp !== "none") add("clip-path", cp);
        const mk = g("mask-image"); if (mk && mk !== "none") add("mask-image", mk);
        const ov = g("overflow"); if (ov && ov !== "visible") add("overflow", ov);
        return out.join(";");
    }
    function buildStyle(cs, par, o) {
        if (o.svgChild) return buildSvgStyle(cs, par, o);
        const g = p => cs.getPropertyValue(p);
        const out = ["all:unset"];
        const add = (p, v) => { if (v !== undefined && v !== null && v !== "") out.push(p + ":" + v); };
        const disp = g("display");
        add("display", disp);
        for (const p of INH) {
            const v = g(p);
            if (!v) continue;
            if (o.isRoot || !par || v !== par.cs.getPropertyValue(p)) add(p, fixColors(v));
        }
        // Chữ gradient (background-clip:text) hoặc chữ trong suốt -> đổi sang màu đọc được
        const clip = g("-webkit-background-clip") || g("background-clip");
        const fill = parseRgb(g("-webkit-text-fill-color"));
        let textFix = false;
        if (o.hasText && (clip === "text" || (fill && fill[3] === 0))) {
            textFix = true;
            const fb = lum(o.bgUnder || [255, 255, 255, 1]) > 0.5 ? "#111827" : "#f8fafc";
            add("color", fb); add("-webkit-text-fill-color", fb);
        }
        // Hộp
        const pos = g("position");
        if (o.rootBox) {
            add("position", "relative"); add("left", "0px"); add("top", "0px"); add("margin", "0px");
        } else if (pos === "fixed" || pos === "sticky" || pos === "absolute" || pos === "relative") {
            if (pos === "fixed" && o.fixedAbs) {
                add("position", "absolute");
                add("left", o.fixedAbs.left + "px"); add("top", o.fixedAbs.top + "px");
                add("right", "auto"); add("bottom", "auto");
            } else if (pos === "sticky") {
                add("position", "relative");
            } else {
                add("position", pos);
                for (const s of SIDES) { const v = g(s); if (v && v !== "auto") add(s, v); }
            }
        }
        if (!o.rootBox) {
            for (const s of SIDES) { const v = g("margin-" + s); if (v && v !== "0px") add("margin-" + s, v); }
        }
        for (const s of SIDES) { const v = g("padding-" + s); if (v && v !== "0px") add("padding-" + s, v); }
        for (const s of SIDES) {
            const st = g("border-" + s + "-style");
            if (st && st !== "none" && st !== "hidden") {
                add("border-" + s + "-style", st);
                add("border-" + s + "-width", g("border-" + s + "-width"));
                add("border-" + s + "-color", fixColors(g("border-" + s + "-color")));
            }
        }
        for (const c of ["top-left", "top-right", "bottom-right", "bottom-left"]) {
            const v = g("border-" + c + "-radius"); if (v && v !== "0px") add("border-" + c + "-radius", v);
        }
        const ox = g("overflow-x"), oy = g("overflow-y");
        if (o.expandOverflow) { add("overflow", "visible"); }
        else { if (ox && ox !== "visible") add("overflow-x", ox); if (oy && oy !== "visible") add("overflow-y", oy); }
        const op = g("opacity"); if (op && op !== "1") add("opacity", op);
        const tf = g("transform");
        if (tf && tf !== "none" && !o.rootBox) { add("transform", tf); add("transform-origin", g("transform-origin")); }
        const fl = g("filter"); if (fl && fl !== "none") add("filter", fixColors(fl));
        const bs = g("box-shadow"); if (bs && bs !== "none") add("box-shadow", fixColors(bs));
        const bgc = g("background-color");
        if (bgc && bgc !== "rgba(0, 0, 0, 0)" && bgc !== "transparent") add("background-color", fixColors(bgc));
        const bgi = o.bgImage !== undefined ? o.bgImage : g("background-image");
        if (!textFix && bgi && bgi !== "none") {
            add("background-image", fixColors(bgi));
            add("background-size", g("background-size")); add("background-position", g("background-position"));
            add("background-repeat", g("background-repeat")); add("background-origin", g("background-origin"));
            add("background-clip", g("background-clip"));
        }
        if (/flex/.test(disp)) {
            add("flex-direction", g("flex-direction")); add("flex-wrap", g("flex-wrap"));
            add("justify-content", g("justify-content")); add("align-items", g("align-items")); add("align-content", g("align-content"));
            add("row-gap", g("row-gap")); add("column-gap", g("column-gap"));
        }
        if (/grid/.test(disp)) {
            add("grid-template-columns", g("grid-template-columns")); add("grid-template-rows", g("grid-template-rows"));
            add("grid-auto-flow", g("grid-auto-flow")); add("row-gap", g("row-gap")); add("column-gap", g("column-gap"));
            add("justify-items", g("justify-items")); add("align-items", g("align-items"));
        }
        if (par && /flex/.test(par.disp)) {
            add("flex-grow", g("flex-grow")); add("flex-shrink", g("flex-shrink")); add("flex-basis", g("flex-basis"));
            const as = g("align-self"); if (as && as !== "auto") add("align-self", as);
            const od = g("order"); if (od && od !== "0") add("order", od);
        }
        if (par && /grid/.test(par.disp)) {
            for (const p of ["grid-column-start", "grid-column-end", "grid-row-start", "grid-row-end", "justify-self", "align-self"]) {
                const v = g(p); if (v && v !== "auto") add(p, v);
            }
        }
        const fl2 = g("float"); if (fl2 && fl2 !== "none") add("float", fl2);
        const zi = g("z-index"); if (zi && zi !== "auto") add("z-index", zi);
        const va = g("vertical-align"); if (va && va !== "baseline") add("vertical-align", va);
        const tdl = g("text-decoration-line");
        if (tdl && tdl !== "none") {
            add("text-decoration-line", tdl); add("text-decoration-style", g("text-decoration-style"));
            add("text-decoration-color", fixColors(g("text-decoration-color"))); add("text-decoration-thickness", g("text-decoration-thickness"));
        }
        const to = g("text-overflow"); if (to && to !== "clip") add("text-overflow", to);
        const cp = g("clip-path"); if (cp && cp !== "none") add("clip-path", cp);
        const lc = g("-webkit-line-clamp"); if (lc && lc !== "none") { add("-webkit-line-clamp", lc); add("-webkit-box-orient", g("-webkit-box-orient")); }
        const of = g("object-fit"); if (of && of !== "fill") add("object-fit", of);
        const opn = g("object-position"); if (opn && opn !== "50% 50%") add("object-position", opn);
        if (disp === "table" || disp === "inline-table") add("table-layout", g("table-layout"));
        const cs2 = g("clip"); if (cs2 && cs2 !== "auto") add("clip", cs2);
        if (o.size) { add("box-sizing", "border-box"); add("width", o.size.w + "px"); if (o.size.h) add("height", o.size.h + "px"); }
        else if (o.pseudoSize) {
            add("box-sizing", g("box-sizing"));
            if (/px$/.test(g("width"))) add("width", g("width"));
            if (/px$/.test(g("height"))) add("height", g("height"));
        }
        return out.join(";");
    }

    // ---------- Cầu nối khung khác nguồn (iframe) ----------
    function crossFrames(root) {
        const list = [];
        (root && root.querySelectorAll ? root.querySelectorAll("iframe") : []).forEach(f => {
            let ok = true;
            try { ok = !!(f.contentDocument && f.contentDocument.body); } catch (e) { ok = false; }
            if (!ok) list.push(f);
        });
        return list;
    }
    function askFrames(frames, want = "both", ms = 6000) {
        const result = new Map();
        if (!frames.length) return Promise.resolve(result);
        return new Promise(resolve => {
            const id = "gvh" + Math.random().toString(36).slice(2);
            const left = new Set(frames);
            const fin = () => { window.removeEventListener("message", onMsg); clearTimeout(tm); resolve(result); };
            const onMsg = ev => {
                const d = ev.data;
                if (!d || d.gvhRes !== id) return;
                const fr = [...left].find(f => { try { return f.contentWindow === ev.source; } catch (e) { return false; } });
                if (!fr) return;
                result.set(fr, d); left.delete(fr);
                if (!left.size) fin();
            };
            const tm = setTimeout(fin, ms);
            window.addEventListener("message", onMsg);
            frames.slice(0, 8).forEach(f => { try { f.contentWindow.postMessage({ gvhReq: id, want }, "*"); } catch (e) { left.delete(f); } });
            if (!left.size) fin();
        });
    }

    function markBox(clone, cs) {
        try {
            let box = false;
            for (const sd of SIDES) { const st = cs.getPropertyValue("border-" + sd + "-style"); if (st && st !== "none" && st !== "hidden" && parseFloat(cs.getPropertyValue("border-" + sd + "-width")) > 0) box = true; }
            const bgc = parseRgb(toRgb(cs.getPropertyValue("background-color")));
            if ((bgc && bgc[3] > 0.05) || (cs.getPropertyValue("background-image") || "none") !== "none") box = true;
            if (box) clone.setAttribute("data-gvh-box", "1");
        } catch (e) {}
    }

    async function buildSnapshot(root, o = {}) {
        const t0 = Date.now();
        const isBodyRoot = root === document.body || root === document.documentElement;
        const rootEl = root === document.documentElement ? document.body : root;
        const view = rootEl.ownerDocument.defaultView || window;
        const st = { tasks: [], grew: [], count: 0, truncated: false, families: new Set(), frames: [], expand: !!o.expand, mainEl: o.mainEl || null };

        // Cuộn qua trang để ảnh lazy-load kịp nạp
        if (isBodyRoot && o.lazy !== false) {
            const y0 = window.scrollY, x0 = window.scrollX;
            const maxY = Math.min(document.body.scrollHeight, 30000);
            for (let y = 0; y < maxY; y += Math.max(300, window.innerHeight * 0.9)) { window.scrollTo(0, y); await sleep(60); }
            window.scrollTo(x0, y0);
            await sleep(150);
        }
        if (document.fonts && document.fonts.ready) { try { await Promise.race([document.fonts.ready, sleep(1500)]); } catch (e) {} }

        // Hỏi các khung khác nguồn (nếu script chạy được trong khung đó)
        const cf = crossFrames(rootEl);
        const frameAns = cf.length && o.bridge !== false ? await askFrames(cf, "snap", 6000) : new Map();

        const rootRect = rootEl.getBoundingClientRect();
        let W, H;
        if (isBodyRoot) {
            W = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth, window.innerWidth);
            H = Math.max(document.documentElement.scrollHeight, document.body.scrollHeight, window.innerHeight);
        } else {
            W = Math.max(1, Math.ceil(rootEl.offsetWidth || rootRect.width)); H = Math.max(1, Math.ceil(Math.max(rootEl.scrollHeight, rootEl.offsetHeight, rootRect.height)));
        }

        function bgUnder(el) {
            for (let a = el; a && a.nodeType === 1; a = a.parentElement) {
                const c = parseRgb(toRgb(a.ownerDocument.defaultView.getComputedStyle(a).backgroundColor));
                if (c && c[3] >= 0.9) return c;
            }
            return null;
        }

        function pseudoNode(el, which, cs, par, v) {
            let pcs; try { pcs = v.getComputedStyle(el, which); } catch (e) { return null; }
            if (!pcs) return null;
            const text = pseudoText(pcs.getPropertyValue("content"));
            if (text === null) return null;
            const pd = pcs.getPropertyValue("display");
            if (pd === "none") return null;
            const w = parseFloat(pcs.getPropertyValue("width")) || 0, h = parseFloat(pcs.getPropertyValue("height")) || 0;
            let deco = false;
            const bgc = parseRgb(toRgb(pcs.getPropertyValue("background-color")));
            if ((bgc && bgc[3] > 0) || pcs.getPropertyValue("background-image") !== "none") deco = true;
            for (const s of SIDES) { const bs = pcs.getPropertyValue("border-" + s + "-style"); if (bs !== "none" && parseFloat(pcs.getPropertyValue("border-" + s + "-width")) > 0) deco = true; }
            if (!text && !(w > 0 && h > 0 && deco)) return null;
            const sp = el.ownerDocument.createElement("span");
            sp.setAttribute("data-gvh-pseudo", which);
            sp.setAttribute("style", buildStyle(pcs, { cs, disp: cs.getPropertyValue("display") }, { pseudoSize: true, hasText: !!text, bgUnder: bgUnder(el) }));
            if (text) sp.appendChild(document.createTextNode(text.replace(BAD_XML, "")));
            return sp;
        }

        function cloneChildren(src, dst, par, ctx, v) {
            let kids;
            if (src.shadowRoot) kids = src.shadowRoot.childNodes; else kids = src.childNodes;
            for (const k of kids) {
                const c = cloneNode(k, par, ctx, v);
                if (c) dst.appendChild(c);
            }
        }

        function cloneNode(n, par, ctx, v) {
            if (n.nodeType === 3) {
                const t = n.nodeValue;
                if (!t) return null;
                return document.createTextNode(t.replace(BAD_XML, ""));
            }
            if (n.nodeType !== 1) return null;
            return cloneElement(n, par, ctx, v);
        }

        function cloneElement(el, par, ctx, v0) {
            if (st.count > 12000 || Date.now() - t0 > 9000) { st.truncated = true; return null; }
            const tag = el.tagName;
            if (SKIP_TAGS.has(tag)) return null;
            if (el.matches && el.matches(UI_SEL)) return null;
            const v = el.ownerDocument.defaultView || v0;
            let cs;
            try { cs = v.getComputedStyle(el); } catch (e) { return null; }
            const disp = cs.getPropertyValue("display");
            if (disp === "none") return null;
            st.count++;

            const isHTML = el.namespaceURI === "http://www.w3.org/1999/xhtml";
            const isSVG = el.namespaceURI === "http://www.w3.org/2000/svg";
            const lname = el.localName;
            const isRoot = el === rootEl;
            const doc = document;
            const fam = cs.getPropertyValue("font-family");
            if (fam) fam.split(",").forEach(f => st.families.add(f.trim().replace(/^["']|["']$/g, "").toLowerCase()));

            // slot: dùng nội dung được gán
            if (lname === "slot" && isHTML) {
                const wrap = doc.createElement("span");
                wrap.setAttribute("style", "display:contents");
                let assigned = [];
                try { assigned = el.assignedNodes({ flatten: true }); } catch (e) {}
                const list = assigned.length ? assigned : el.childNodes;
                for (const k of list) { const c = cloneNode(k, par, ctx, v); if (c) wrap.appendChild(c); }
                return wrap;
            }

            const rect = el.getBoundingClientRect();
            const hasText = [...el.childNodes].some(c => c.nodeType === 3 && (c.nodeValue || "").trim());
            const under = hasText ? bgUnder(el) : null;
            const o = { isRoot, hasText, bgUnder: under };
            if (isRoot) o.rootBox = true;
            const isPositionedCtx = cs.getPropertyValue("position") !== "static";

            // fixed -> absolute (tính toạ độ theo khối chứa gần nhất trong bản sao)
            if (!isRoot && cs.getPropertyValue("position") === "fixed") {
                o.fixedAbs = { left: Math.round(rect.left - ctx.rect.left), top: Math.round(rect.top - ctx.rect.top) };
            }

            // Khoá kích thước (border-box) cho phần tử khối để bố cục không lệch
            const canSize = isHTML && !INLINE_DISPLAY.test(disp) && !TABLE_INNER.test(disp) && el instanceof (v.HTMLElement || HTMLElement);
            if (canSize && !isRoot) {
                let w = el.offsetWidth, h = el.offsetHeight;
                const oy = cs.getPropertyValue("overflow-y"), ox = cs.getPropertyValue("overflow-x");
                if (st.expand && (/(auto|scroll|hidden)/.test(oy) || /(auto|scroll|hidden)/.test(ox))) {
                    if (el.scrollHeight > el.clientHeight + 2) { h = el.scrollHeight + (el.offsetHeight - el.clientHeight); o.expandOverflow = true; }
                    if (el.scrollWidth > el.clientWidth + 2) { w = el.scrollWidth + (el.offsetWidth - el.clientWidth); o.expandOverflow = true; }
                }
                if (w > 0 || h > 0) o.size = { w, h };
            }
            if (isRoot) {
                const w = isBodyRoot ? W : Math.max(rootEl.offsetWidth, 1);
                o.size = { w, h: isBodyRoot ? 0 : H };
                o.expandOverflow = true;
            }
            if (isSVG) { if (lname === "svg" && !ctx.inSvg) o.size = { w: Math.max(1, Math.round(rect.width)), h: Math.max(1, Math.round(rect.height)) }; else o.svgChild = true; }

            // Ảnh nền (url) -> data URL (làm sau)
            const bgi = cs.getPropertyValue("background-image");
            const bgUrls = bgi && bgi !== "none" ? urlList(bgi) : [];

            let clone;
            // ---- phần tử thay thế ----
            if (isHTML && lname === "img") {
                clone = doc.createElement("img");
                clone.setAttribute("alt", "");
                const base = buildStyle(cs, par, o);
                clone.setAttribute("style", base + (rect.width ? `;width:${Math.round(rect.width)}px;height:${Math.round(rect.height)}px` : ""));
                st.tasks.push(imgToDataUrl(el).then(d => { if (d) clone.setAttribute("src", d); else { const s = el.currentSrc || el.src; if (s) clone.setAttribute("src", s); } }).catch(() => {}));
                clone.setAttribute("data-gvh-img", "1");
                return clone;
            }
            if (isHTML && (lname === "canvas" || lname === "video")) {
                clone = doc.createElement("img");
                clone.setAttribute("alt", "");
                clone.setAttribute("style", buildStyle(cs, par, o) + `;width:${Math.max(1, Math.round(rect.width))}px;height:${Math.max(1, Math.round(rect.height))}px`);
                clone.setAttribute("data-gvh-img", "1");
                try {
                    if (lname === "canvas") clone.setAttribute("src", el.toDataURL("image/png"));
                    else if (el.videoWidth) clone.setAttribute("src", drawToDataUrl(el, el.videoWidth, el.videoHeight));
                } catch (e) {}
                return clone;
            }
            if (isHTML && lname === "iframe") {
                const wrap = doc.createElement("div");
                let fh = Math.max(1, Math.round(rect.height));
                try { if (st.expand && el.contentDocument && el.contentDocument.documentElement) fh = Math.max(fh, el.contentDocument.documentElement.scrollHeight + 4); } catch (e) {}
                wrap.setAttribute("style", buildStyle(cs, par, Object.assign({}, o, { size: { w: Math.max(1, Math.round(rect.width)), h: fh } })) + ";overflow:hidden" + (disp === "inline" ? ";display:inline-block" : ""));
                wrap.setAttribute("data-gvh-h", String(fh));
                if (fh > Math.round(rect.height)) st.grew.push(wrap);
                markBox(wrap, cs);
                let inner = null;
                try { inner = el.contentDocument && el.contentDocument.body ? el.contentDocument : null; } catch (e) { inner = null; }
                if (inner) {
                    const b = inner.body, iv = inner.defaultView;
                    const holder = doc.createElement("div");
                    holder.setAttribute("style", "all:unset;display:block;position:relative");
                    const ictx = { rect: b.getBoundingClientRect() };
                    const bc = cloneElement(b, { cs, disp }, ictx, iv);
                    if (bc) { holder.appendChild(bc); wrap.appendChild(holder); }
                } else {
                    const ans = frameAns.get(el);
                    if (ans && ans.dataUrl) {
                        const im = doc.createElement("img");
                        im.setAttribute("src", ans.dataUrl);
                        im.setAttribute("style", `all:unset;display:block;width:${Math.round(rect.width)}px;height:auto`);
                        im.setAttribute("alt", "");
                        wrap.appendChild(im);
                    }
                    st.frames.push({ el, answered: !!(ans && ans.dataUrl), text: ans && ans.text || "" });
                }
                return wrap;
            }
            if (isHTML && (lname === "input" || lname === "textarea" || lname === "select" || lname === "button")) {
                clone = doc.createElement("div");
                let label = "";
                const type = (el.type || "").toLowerCase();
                if (lname === "input" && (type === "checkbox" || type === "radio")) {
                    label = type === "checkbox" ? (el.checked ? "☑" : "☐") : (el.checked ? "◉" : "○");
                } else if (lname === "select") {
                    label = el.selectedOptions && el.selectedOptions[0] ? el.selectedOptions[0].text : "";
                } else if (lname === "button") {
                    label = null;
                } else if (!/^(hidden|submit|reset|image|file)$/.test(type)) {
                    label = el.value || el.placeholder || "";
                }
                if (/^hidden$/.test(type)) return null;
                clone.setAttribute("style", buildStyle(cs, par, o));
                clone.setAttribute("data-gvh-input", "1");
                markBox(clone, cs);
                if (label === null) cloneChildren(el, clone, { cs, disp }, { rect: isPositionedCtx ? rect : ctx.rect }, v);
                else clone.appendChild(doc.createTextNode(String(label).replace(BAD_XML, "")));
                return clone;
            }

            // ---- phần tử thường ----
            if (isHTML) {
                const t = safeTag(el);
                clone = doc.createElement(t || BLOCK_TAG_FALLBACK);
                if (lname === "td" || lname === "th") {
                    if (el.colSpan > 1) clone.setAttribute("colspan", el.colSpan);
                    if (el.rowSpan > 1) clone.setAttribute("rowspan", el.rowSpan);
                }
                if (lname === "ol" && el.start && el.start !== 1) clone.setAttribute("start", el.start);
                if (lname === "li" && cs.getPropertyValue("display") === "list-item") clone.setAttribute("value", String(el.value));
            } else {
                clone = doc.createElementNS(el.namespaceURI, el.localName);
                for (const a of el.attributes) {
                    if (/^on/i.test(a.name) || a.name === "style" || a.name === "class" || a.name === "id") continue;
                    try { clone.setAttributeNS(a.namespaceURI, a.name, a.value); } catch (e) {}
                }
                if (isSVG && lname === "svg") {
                    if (!clone.getAttribute("width")) clone.setAttribute("width", Math.max(1, Math.round(rect.width)));
                    if (!clone.getAttribute("height")) clone.setAttribute("height", Math.max(1, Math.round(rect.height)));
                }
                if (isSVG && lname === "use") {
                    const href = el.getAttribute("href") || el.getAttribute("xlink:href") || "";
                    if (href.charAt(0) === "#") {
                        const ref = el.ownerDocument.getElementById(href.slice(1));
                        if (ref) {
                            const g = el.ownerDocument.createElementNS("http://www.w3.org/2000/svg", "g");
                            for (const k of ref.childNodes) { const c = cloneNode(k, { cs, disp }, ctx, v); if (c) g.appendChild(c); }
                            clone.appendChild(g);
                            clone.removeAttribute("href"); clone.removeAttribute("xlink:href");
                        }
                    }
                }
            }
            if (st.mainEl && el === st.mainEl) clone.setAttribute("data-gvh-main", "1");
            try { if (el.matches(SKIP_BOUNDS)) clone.setAttribute("data-gvh-skip", "1"); } catch (e) {}
            if (isRoot) clone.setAttribute("data-gvh-root", "1");
            else if (!o.svgChild) markBox(clone, cs);

            if (bgUrls.length) {
                st.tasks.push((async () => {
                    let val = bgi;
                    for (const u of bgUrls) {
                        let d = null;
                        try { d = await urlToImageDataUrl(new URL(u.url, el.ownerDocument.baseURI).href); } catch (e) {}
                        val = val.replace(u.full, d ? `url("${d}")` : "none");
                    }
                    clone.setAttribute("style", buildStyle(cs, par, Object.assign({}, o, { bgImage: val })));
                })().catch(() => {}));
            }
            clone.setAttribute("style", buildStyle(cs, par, o));
            if (o.size && o.size.h) clone.setAttribute("data-gvh-h", String(o.size.h));
            if (o.expandOverflow && !isRoot) st.grew.push(clone);

            const selfPar = { cs, disp };
            const selfCtx = { rect: (isPositionedCtx || isRoot) ? rect : ctx.rect, inSvg: ctx.inSvg || isSVG };
            const b = pseudoNode(el, "::before", cs, selfPar, v);
            if (b) clone.appendChild(b);
            cloneChildren(el, clone, selfPar, selfCtx, v);
            const a = pseudoNode(el, "::after", cs, selfPar, v);
            if (a) clone.appendChild(a);
            return clone;
        }

        const rootClone = cloneElement(rootEl, null, { rect: rootRect }, view);
        if (!rootClone) throw new Error("không dựng được bản sao");
        // Khung cha của phần tử đã nới rộng phải được phép giãn theo (min-height thay vì height cố định)
        st.grew.forEach(c => {
            for (let a = c.parentElement; a; a = a.parentElement) {
                const h = a.getAttribute && a.getAttribute("data-gvh-h");
                if (!h || a.getAttribute("data-gvh-grow")) continue;
                const css = a.getAttribute("style") || "";
                a.setAttribute("style", css.replace(/(^|;)height:[\d.]+px/, `$1min-height:${h}px;height:auto`));
                a.setAttribute("data-gvh-grow", "1");
            }
        });
        // Ảnh / nền / khung chờ nạp xong (tối đa 10 giây)
        await Promise.race([Promise.all(st.tasks), sleep(10000)]);

        const wrap = document.createElement("div");
        wrap.setAttribute("data-gvh-snap", "1");
        wrap.setAttribute("style", `position:fixed;left:-100000px;top:0;width:${W}px;overflow:visible;pointer-events:none;z-index:-1;`);
        const styleEl = document.createElement("style");
        styleEl.textContent = "[data-gvh-snap] *::before,[data-gvh-snap] *::after{content:none!important}[data-gvh-snap] *{animation:none!important;transition:none!important}";
        wrap.appendChild(styleEl);
        wrap.appendChild(rootClone);
        document.body.appendChild(wrap);
        await sleep(50);
        const rr = rootClone.getBoundingClientRect();
        const snap = {
            wrap, root: rootClone, st,
            W: Math.max(1, Math.ceil(Math.max(rr.width, W))), H: Math.max(1, Math.ceil(rr.height)),
            families: st.families, truncated: st.truncated, frames: st.frames, isBodyRoot,
            cleanup() { try { wrap.remove(); } catch (e) {} }
        };
        wrap.style.height = snap.H + "px";
        return snap;
    }

    // Vùng chứa nội dung THẬT trong bản sao (toạ độ so với bản sao)
    function contentBoundsIn(snap) {
        const base = snap.wrap.querySelector("[data-gvh-main]") || snap.root;
        const wr = snap.wrap.getBoundingClientRect();
        let L = Infinity, T = Infinity, R = -Infinity, B = -Infinity, n = 0;
        const add = r => {
            if (!r || r.width < 1 || r.height < 1) return;
            L = Math.min(L, r.left - wr.left); T = Math.min(T, r.top - wr.top);
            R = Math.max(R, r.right - wr.left); B = Math.max(B, r.bottom - wr.top); n++;
        };
        const skip = el => el && el.closest && el.closest("[data-gvh-skip]");
        const w = document.createTreeWalker(base, NodeFilter.SHOW_TEXT, {
            acceptNode: x => ((x.nodeValue || "").trim() && x.parentElement && !skip(x.parentElement)) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT
        });
        const rg = document.createRange();
        let t, guard = 0;
        while ((t = w.nextNode()) && guard++ < 6000) { try { rg.selectNodeContents(t); add(rg.getBoundingClientRect()); } catch (e) {} }
        base.querySelectorAll("img[data-gvh-img], svg, [data-gvh-input]").forEach(el => {
            if (skip(el)) return;
            const r = el.getBoundingClientRect();
            if (r.width < 16 || r.height < 12) return;
            add(r);
        });
        // Các khung có viền/nền (ô đáp án, thẻ...) cũng thuộc nội dung -> không bị cắt mất viền
        const br = base.getBoundingClientRect(), baseArea = Math.max(1, br.width * br.height);
        base.querySelectorAll("[data-gvh-box]").forEach(el => {
            if (el === base || skip(el)) return;
            const r = el.getBoundingClientRect();
            if (r.width < 20 || r.height < 14 || r.width * r.height > baseArea * 0.9) return;
            if (!(el.textContent || "").trim() && !el.querySelector("img,svg")) return;
            add(r);
        });
        return n ? { L, T, R, B } : null;
    }

    function cropCanvas(cv, b, scale, pad = 18) {
        try {
            const x = Math.max(0, Math.floor((b.L - pad) * scale)), y = Math.max(0, Math.floor((b.T - pad) * scale));
            const w = Math.min(cv.width - x, Math.ceil((b.R - b.L + pad * 2) * scale));
            const h = Math.min(cv.height - y, Math.ceil((b.B - b.T + pad * 2) * scale));
            if (w < 80 * scale || h < 60 * scale) return cv;
            if (w * h > cv.width * cv.height * 0.94) return cv;
            const c = document.createElement("canvas"); c.width = w; c.height = h;
            c.getContext("2d").drawImage(cv, x, y, w, h, 0, 0, w, h);
            if (quality(c).ok === false && quality(cv).ok) return cv;
            return c;
        } catch (e) { return cv; }
    }

    // ---------- Nhúng font (@font-face) để chữ/công thức không bị đổi font khi vẽ SVG ----------
    const fontDataCache = new Map();
    function walkRules(list, base, out, depth = 0) {
        if (depth > 4) return;
        for (const r of list) {
            try {
                if (r.type === 5) out.push({ css: r.cssText, base });
                else if (r.type === 3 && r.styleSheet) { let l = null; try { l = r.styleSheet.cssRules; } catch (e) {} if (l) walkRules(l, r.styleSheet.href || base, out, depth + 1); }
                else if (r.cssRules) walkRules(r.cssRules, base, out, depth + 1);
            } catch (e) {}
        }
    }
    async function collectFontCss(families) {
        const rules = [], pending = [];
        for (const sh of document.styleSheets) {
            let list = null;
            try { list = sh.cssRules; } catch (e) { list = null; }
            if (list) walkRules(list, sh.href || location.href, rules);
            else if (sh.href) pending.push(gmText(sh.href).then(t => {
                (t.match(/@font-face\s*\{[^}]*\}/g) || []).forEach(css => rules.push({ css, base: sh.href }));
            }).catch(() => {}));
        }
        await Promise.all(pending);
        let budget = 9 * 1024 * 1024, files = 0;
        const parts = [];
        await Promise.all(rules.map(async r => {
            const fm = /font-family\s*:\s*([^;}]+)/i.exec(r.css);
            if (!fm) return;
            const fam = fm[1].trim().replace(/^["']|["']$/g, "").toLowerCase();
            if (!families.has(fam)) return;
            const sm = /src\s*:\s*([^;}]+(?:\([^)]*\)[^;}]*)*)/i.exec(r.css);
            if (!sm) return;
            const entries = sm[1].split(/,(?![^(]*\))/).map(s => s.trim());
            const pick = entries.find(e => /woff2/i.test(e)) || entries.find(e => /woff/i.test(e)) || entries.find(e => /truetype|opentype|ttf|otf/i.test(e)) || entries[0];
            const um = /url\(\s*(['"]?)(.*?)\1\s*\)/.exec(pick || "");
            if (!um) return;
            let abs;
            try { abs = new URL(um[2], r.base).href; } catch (e) { return; }
            if (files >= 40) return;
            files++;
            let data = fontDataCache.get(abs);
            if (!data) {
                try { data = await blobToDataUrl(await gmBlob(abs, 15000)); fontDataCache.set(abs, data); } catch (e) { return; }
            }
            if (data.length > budget) return;
            budget -= data.length;
            const desc = ["font-weight", "font-style", "font-stretch", "unicode-range"].map(k => {
                const m = new RegExp(k + "\\s*:\\s*([^;}]+)", "i").exec(r.css); return m ? `${k}:${m[1].trim()};` : "";
            }).join("");
            const fmt = /format\(\s*(['"]?)(.*?)\1\s*\)/i.exec(pick);
            parts.push(`@font-face{font-family:"${fam.replace(/"/g, "")}";${desc}src:url("${data}")${fmt ? ` format("${fmt[2]}")` : ""};}`);
        }));
        return parts.join("\n");
    }

    // ---------- Trình vẽ: SVG foreignObject (dùng chính trình duyệt, không cần html2canvas) ----------
    function pickScale(W, H, max = 2) {
        let s = max;
        s = Math.min(s, 9000 / W, 12000 / H, Math.sqrt(26e6 / (W * H)));
        return Math.max(0.25, s);
    }
    async function renderSvg(snap, scale, bgCss) {
        const xml = new XMLSerializer().serializeToString(snap.root).replace(BAD_XML, "");
        let fontCss = "";
        try { fontCss = await withTimeout(collectFontCss(snap.families), 12000, "tải font"); } catch (e) {}
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${snap.W}" height="${snap.H}" viewBox="0 0 ${snap.W} ${snap.H}"><style><![CDATA[${fontCss}\n*::before,*::after{content:none!important}]]></style><foreignObject x="0" y="0" width="${snap.W}" height="${snap.H}">${xml}</foreignObject></svg>`;
        const url = await blobToDataUrl(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
        const img = new Image();
        img.decoding = "sync";
        await withTimeout(new Promise((res, rej) => { img.onload = () => res(); img.onerror = () => rej(new Error("SVG không nạp được")); img.src = url; }), 20000, "nạp SVG");
        try { if (img.decode) await img.decode(); } catch (e) {}
        const c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(snap.W * scale)); c.height = Math.max(1, Math.round(snap.H * scale));
        const g = c.getContext("2d");
        g.fillStyle = bgCss; g.fillRect(0, 0, c.width, c.height);
        g.drawImage(img, 0, 0, c.width, c.height);
        return c;
    }
    async function renderH2C(snap, scale, bgCss) {
        if (typeof html2canvas === "undefined") throw new Error("html2canvas chưa tải");
        return html2canvas(snap.wrap, {
            useCORS: true, allowTaint: false, logging: false, backgroundColor: bgCss, scale,
            width: snap.W, height: snap.H, windowWidth: Math.max(snap.W, window.innerWidth), windowHeight: Math.max(snap.H, window.innerHeight),
            scrollX: 0, scrollY: 0,
            onclone: d => {
                const w = d.querySelector("[data-gvh-snap]");
                if (w) { w.style.setProperty("position", "absolute"); w.style.setProperty("left", "0px"); w.style.setProperty("top", "0px"); }
            }
        });
    }
    // Cách cũ (chụp thẳng trang thật) — dùng khi bản sao thất bại
    async function renderLive(node, fo, bgCss, full) {
        if (typeof html2canvas === "undefined") throw new Error("html2canvas chưa tải");
        const isRoot = node === document.body || node === document.documentElement;
        const W = isRoot ? Math.max(document.documentElement.scrollWidth, document.body.scrollWidth, window.innerWidth) : Math.ceil(node.getBoundingClientRect().width);
        const H = isRoot ? Math.max(document.documentElement.scrollHeight, document.body.scrollHeight, window.innerHeight) : Math.ceil(node.getBoundingClientRect().height);
        const scale = pickScale(W, H, 1.6);
        const opts = {
            useCORS: true, allowTaint: false, logging: false, backgroundColor: bgCss, foreignObjectRendering: fo, scale,
            ignoreElements: el => el.id === "gvh-panel" || el.id === "gvh-button" || el.id === "gvh-lock-screen",
            onclone: d => {
                try {
                    const s = d.createElement("style");
                    s.textContent = "*,*::before,*::after{animation:none!important;transition:none!important;backdrop-filter:none!important;mix-blend-mode:normal!important}";
                    d.head.appendChild(s);
                    const win = d.defaultView;
                    if (!win) return;
                    const els = d.querySelectorAll("body *");
                    for (let i = 0; i < els.length && i < 3000; i++) {
                        const e = els[i], cs = win.getComputedStyle(e);
                        for (const p of ["color", "background-color", "border-top-color", "border-right-color", "border-bottom-color", "border-left-color", "outline-color", "text-decoration-color", "fill", "stroke"]) {
                            const val = cs.getPropertyValue(p);
                            if (val && COLOR_FN_TEST.test(val)) e.style.setProperty(p, toRgb(val), "important");
                        }
                        const bi = cs.getPropertyValue("background-image");
                        if (bi && COLOR_FN_TEST.test(bi)) e.style.setProperty("background-image", fixColors(bi), "important");
                        const bsh = cs.getPropertyValue("box-shadow");
                        if (bsh && COLOR_FN_TEST.test(bsh)) e.style.setProperty("box-shadow", fixColors(bsh), "important");
                        const clip = cs.webkitBackgroundClip || cs.backgroundClip;
                        const fill = parseRgb(cs.webkitTextFillColor);
                        if (clip === "text" || (fill && fill[3] === 0 && (e.textContent || "").trim())) {
                            e.style.setProperty("background", "none", "important");
                            e.style.setProperty("-webkit-text-fill-color", "#111827", "important");
                            e.style.setProperty("color", "#111827", "important");
                        }
                    }
                } catch (e) {}
            }
        };
        if (isRoot && full) Object.assign(opts, { scrollX: 0, scrollY: 0, windowWidth: W, windowHeight: H, width: W, height: H, x: 0, y: 0 });
        return html2canvas(isRoot ? document.documentElement : node, opts);
    }

    // ---------- Bộ điều phối: thử lần lượt nhiều cách, ảnh nào đạt thì dùng ----------
    async function capture(target, o = {}) {
        const onStatus = o.onStatus || (() => {});
        const diag = [];
        const root = target || document.body;
        const full = !!o.full;
        const bgC = pageBg(root === document.documentElement ? document.body : root);
        const bgCss = cssRgb(bgC);
        let snap = null;
        try {
            onStatus("🧩 Đang dựng bản sao nội dung (nhúng ảnh, font, màu)...");
            snap = await withTimeout(buildSnapshot(root, { expand: full || !!o.expand, mainEl: o.mainEl, bridge: o.bridge }), 22000, "dựng bản sao");
        } catch (e) { diag.push("bản sao: " + (e && e.message || e)); }

        const tries = [];
        if (snap) {
            const scale = pickScale(snap.W, snap.H, o.maxScale || 2);
            tries.push(["SVG trình duyệt", () => renderSvg(snap, scale, bgCss), true, scale]);
            tries.push(["html2canvas + bản sao", () => renderH2C(snap, scale, bgCss), true, scale]);
            tries.push(["SVG nền đảo màu", () => renderSvg(snap, scale, cssRgb(invertBg(bgC))), true, scale]);
        }
        tries.push(["html2canvas trực tiếp", () => renderLive(root, false, bgCss, full), false]);
        tries.push(["foreignObject trực tiếp", () => renderLive(root, true, bgCss, full), false]);
        tries.push(["trực tiếp nền đảo màu", () => renderLive(root, false, cssRgb(invertBg(bgC)), full), false]);

        try {
            for (let i = 0; i < tries.length; i++) {
                const [label, fn, fromSnap, scale] = tries[i];
                try {
                    if (i > 0) onStatus(`🔁 Cách ${i} chưa đạt, thử: ${label}...`);
                    let cv = await withTimeout(fn(), 45000, label);
                    const q = quality(cv);
                    if (!q.ok) { diag.push(label + ": " + q.reason); continue; }
                    if (fromSnap && full && o.crop !== false) {
                        const b = contentBoundsIn(snap);
                        if (b) cv = cropCanvas(cv, b, scale);
                    }
                    return { canvas: cv, method: label, diag, frames: snap ? snap.frames : [], truncated: snap ? snap.truncated : false };
                } catch (e) {
                    diag.push(label + ": " + (e && e.message || e));
                }
            }
        } finally { if (snap) snap.cleanup(); }
        const err = new Error("Mọi cách chụp đều thất bại — " + diag.join(" | "));
        err.diag = diag;
        throw err;
    }

    // ---------- Lấy ảnh TRỰC TIẾP trong đề (không cần chụp màn hình) ----------
    function flattenOnBg(canvas) {
        const c = document.createElement("canvas"); c.width = canvas.width; c.height = canvas.height;
        const g = c.getContext("2d");
        let bright = 0, n = 0;
        try {
            const s = document.createElement("canvas"); s.width = Math.min(64, c.width); s.height = Math.min(64, c.height);
            const sg = s.getContext("2d", { willReadFrequently: true }); sg.drawImage(canvas, 0, 0, s.width, s.height);
            const d = sg.getImageData(0, 0, s.width, s.height).data;
            for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 40) { bright += (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255; n++; }
        } catch (e) {}
        const dark = n > 20 && bright / n > 0.75;
        g.fillStyle = dark ? "#0f172a" : "#ffffff"; g.fillRect(0, 0, c.width, c.height);
        g.drawImage(canvas, 0, 0);
        return c;
    }
    function dataUrlToImage(url) {
        return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error("giải mã ảnh lỗi")); im.src = url; });
    }
    async function toGeminiImage(dataUrl, maxSide = 1800) {
        const im = await dataUrlToImage(dataUrl);
        const w0 = im.naturalWidth || im.width || 300, h0 = im.naturalHeight || im.height || 150;
        // ảnh quá nhỏ (công thức bé): phóng lên cho dễ đọc
        const up = Math.max(w0, h0) < 500 ? Math.min(3, 700 / Math.max(w0, h0)) : 1;
        const k = Math.max(w0, h0) > maxSide ? maxSide / Math.max(w0, h0) : up;
        const c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(w0 * k)); c.height = Math.max(1, Math.round(h0 * k));
        c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
        const f = flattenOnBg(c);
        return { data: f.toDataURL("image/png").split(",")[1], mime_type: "image/png", w: f.width, h: f.height };
    }
    // Danh sách ảnh nội dung trong vùng đề -> [{label, data, mime_type}]
    async function collectImages(root, o = {}) {
        const max = o.max || 8, skipRe = o.skip || /icon|logo|avatar|sprite|emoji|button|loading|spinner|badge|banner|star|medal|coin|crown/i;
        const base = root || document.body;
        const list = [];
        const vis = el => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width >= 24 && r.height >= 16 && cs.display !== "none" && cs.visibility !== "hidden" && parseFloat(cs.opacity) > 0.05; };
        base.querySelectorAll("img, canvas, svg").forEach(el => {
            if (el.closest(UI_SEL)) return;
            if (el.tagName === "svg" || el.tagName === "SVG") { if (el.closest("svg") !== el) return; const r = el.getBoundingClientRect(); if (r.width < 80 || r.height < 50) return; }
            if (el.tagName === "IMG" && skipRe.test(el.currentSrc || el.src || "")) return;
            if (el.tagName === "CANVAS") { const r = el.getBoundingClientRect(); if (r.width < 60 || r.height < 40) return; }
            if (!vis(el)) return;
            list.push(el);
        });
        const out = [];
        for (const el of list.slice(0, max * 2)) {
            if (out.length >= max) break;
            try {
                let url = null;
                const t = el.tagName.toLowerCase();
                if (t === "img") url = await imgToDataUrl(el);
                else if (t === "canvas") { try { url = el.toDataURL("image/png"); } catch (e) { url = null; } }
                if (!url && (t === "svg" || t === "canvas" || t === "img")) {
                    // dựng lại phần tử bằng bản sao + SVG
                    const sn = await buildSnapshot(el, { lazy: false, bridge: false, expand: false });
                    try { const cv = await renderSvg(sn, 2, cssRgb(pageBg(el))); url = cv.toDataURL("image/png"); } finally { sn.cleanup(); }
                }
                if (!url) continue;
                const gi = await toGeminiImage(url, o.maxSide || 1600);
                out.push({ label: `Ảnh ${out.length + 1} (${t})`, data: gi.data, mime_type: gi.mime_type, w: gi.w, h: gi.h });
            } catch (e) { console.warn("[gvh] bỏ qua ảnh:", e); }
        }
        return out;
    }

    // Ảnh dựng lại từ chữ + hình (luôn có nội dung, dùng khi mọi cách chụp đều thất bại)
    async function composeFallback(text, images, width = 1400) {
        const pad = 32, fs = 28, lh = 40;
        const meas = document.createElement("canvas").getContext("2d");
        meas.font = `${fs}px sans-serif`;
        const lines = [];
        String(text || "").split(/\n/).forEach(par => {
            let cur = "";
            par.split(/(\s+)/).forEach(w => {
                if (meas.measureText(cur + w).width > width - pad * 2 && cur.trim()) { lines.push(cur.trim()); cur = w.trimStart(); } else cur += w;
            });
            lines.push(cur.trim());
        });
        const loaded = [];
        for (const im of images || []) { try { loaded.push(await dataUrlToImage(`data:${im.mime_type};base64,${im.data}`)); } catch (e) {} }
        let h = pad * 2 + lines.length * lh;
        const sized = loaded.map(im => { const k = Math.min(1, (width - pad * 2) / (im.naturalWidth || 1)); return { im, w: Math.round(im.naturalWidth * k), h: Math.round(im.naturalHeight * k) }; });
        sized.forEach(s => { h += s.h + 20; });
        const c = document.createElement("canvas"); c.width = width; c.height = Math.min(16000, Math.max(120, h));
        const g = c.getContext("2d");
        g.fillStyle = "#ffffff"; g.fillRect(0, 0, c.width, c.height);
        g.fillStyle = "#111827"; g.font = `${fs}px sans-serif`; g.textBaseline = "top";
        let y = pad;
        lines.forEach(l => { g.fillText(l, pad, y); y += lh; });
        sized.forEach(s => { g.drawImage(s.im, pad, y, s.w, s.h); y += s.h + 20; });
        return c;
    }

    // Cắt ảnh dài thành các lát (có chồng lấn) để chữ vẫn nét khi OCR
    function tileCanvas(cv, o = {}) {
        const maxRatio = o.maxRatio || 2.4;
        if (!(cv.height > cv.width * maxRatio && cv.height > 2200)) return [cv];
        const sliceH = Math.max(1400, Math.round(cv.width * 1.6)), overlap = 120;
        const out = [];
        for (let y = 0; y < cv.height && out.length < 8; y += sliceH - overlap) {
            const h = Math.min(sliceH, cv.height - y);
            const c = document.createElement("canvas"); c.width = cv.width; c.height = h;
            c.getContext("2d").drawImage(cv, 0, y, cv.width, h, 0, 0, cv.width, h);
            out.push(c);
            if (y + h >= cv.height) break;
        }
        return out;
    }
    function mergeTiles(parts) {
        const norm = s => s.replace(/\s+/g, " ").trim().toLowerCase();
        let acc = [];
        parts.forEach((p, i) => {
            let lines = String(p || "").split("\n");
            if (i > 0 && acc.length) {
                const tail = acc.slice(-8).map(norm);
                let cut = 0;
                for (let k = 0; k < Math.min(8, lines.length); k++) {
                    const ln = norm(lines[k]);
                    if (ln && tail.includes(ln)) cut = k + 1;
                }
                lines = lines.slice(cut);
            }
            acc = acc.concat(lines);
        });
        return acc.join("\n").replace(/\n{3,}/g, "\n\n").trim();
    }

    // ---------- Khung con: trả lời yêu cầu từ trang cha (chỉ đúng tên miền Vio/OLM) ----------
    if (window.top !== window.self) {
        window.addEventListener("message", async ev => {
            const d = ev.data;
            if (!d || !d.gvhReq || ev.source !== window.parent) return;
            let host = "";
            try { host = new URL(ev.origin).hostname; } catch (e) { return; }
            if (!ALLOWED_PARENT.test(host)) return;
            const res = { gvhRes: d.gvhReq, ok: false, text: "", dataUrl: "", w: 0, h: 0 };
            try {
                res.text = (document.body.innerText || "").slice(0, 8000);
                if (d.want === "snap" || d.want === "both") {
                    const r = await capture(document.body, { full: true, bridge: false, maxScale: 1.5, crop: false });
                    res.dataUrl = r.canvas.toDataURL("image/png"); res.w = r.canvas.width; res.h = r.canvas.height; res.ok = true;
                }
            } catch (e) { res.err = String(e && e.message || e); }
            try { ev.source.postMessage(res, ev.origin); } catch (e) {}
        });
    }

    return { capture, collectImages, composeFallback, tileCanvas, mergeTiles, quality, inkRatio, crossFrames, askFrames, toGeminiImage, buildSnapshot, renderSvg, pageBg, cssRgb };
})();

(function () {
    "use strict";

    if (window.top !== window.self) return;
    if (document.getElementById("gvh-button")) return;

    const FIREBASE_URL = "https://cheat-enginer-default-rtdb.asia-southeast1.firebasedatabase.app";
    // Master key admin: chỉ lưu mã băm SHA-256, không để mật khẩu dạng chữ trong script
    const MASTER_HASH = "112da6872bacd59423b535f3a1e55c7530330cfdcdb16745ed6a7a5b12c95cf4";

    // ===== PHIÊN BẢN & CẬP NHẬT TỪ XA =====
    const FALLBACK_VERSION = "2.0";
    const CURRENT_VERSION = (typeof GM_info !== "undefined" && GM_info.script && GM_info.script.version) || FALLBACK_VERSION;
    // Link tải bản mới (đặt cố định trong script, KHÔNG lấy từ Firebase để tránh bị kẻ xấu đổi link).
    const UPDATE_URL = "https://github.com/zzbinzee06-dev/hack-vioedu/raw/refs/heads/main/hack.user.js";
    const VER_RE = /^\d+(\.\d+){0,3}$/;
    function parseVer(v) { return String(v || "0").replace(/^v/i, "").split(".").map(n => parseInt(n, 10) || 0); }
    function cmpVer(a, b) {
        const x = parseVer(a), y = parseVer(b);
        for (let i = 0; i < Math.max(x.length, y.length); i++) {
            const d = (x[i] || 0) - (y[i] || 0);
            if (d) return d < 0 ? -1 : 1;
        }
        return 0;
    }

    // Lưu trữ bền vững: GM_* dùng chung cho cả 4 tên miền (vio.edu.vn, violympic.vn...), dự phòng localStorage
    const store = {
        get(k, d) {
            try {
                if (typeof GM_getValue === "function") { const v = GM_getValue(k); return v === undefined ? d : v; }
                const v = localStorage.getItem(k); return v === null ? d : v;
            } catch (e) { return d; }
        },
        set(k, v) {
            try { if (typeof GM_setValue === "function") GM_setValue(k, v); else localStorage.setItem(k, v); } catch (e) {}
        },
        del(k) {
            try { if (typeof GM_deleteValue === "function") GM_deleteValue(k); else localStorage.removeItem(k); } catch (e) {}
        }
    };

    function safeJSON(key) {
        try {
            const raw = store.get(key, null);
            if (raw !== null && raw !== undefined) {
                return typeof raw === "string" ? JSON.parse(raw) : raw;
            }
            return JSON.parse(localStorage.getItem(key));
        } catch (e) { return null; }
    }

    function saveJSON(key, obj) {
        const str = JSON.stringify(obj);
        store.set(key, str);
        try { localStorage.setItem(key, str); } catch (e) {}
    }

    function readSession() {
        try {
            const raw = store.get("gvh_session", "null");
            const x = typeof raw === "string" ? JSON.parse(raw) : raw;
            if (x && (x.type === "admin" || (x.type === "key" && x.key))) return x;
        } catch (e) {}
        return null;
    }
    const SESSION = readSession();
    let UNLOCKED = !!SESSION;

    // ===== CẤP VIP: chỉ Key VIP và Admin mới có nút 🎯 Tự chọn =====
    const FORCED_VIP_KEYS = ["thung8a2"];
    function isVipData(keyName, data) {
        if (FORCED_VIP_KEYS.includes(String(keyName || "").toLowerCase())) return true;
        return !!data && data.vip === true;
    }
    function sessionIsVip(s) {
        if (!s) return false;
        if (s.type === "admin") return true;
        return FORCED_VIP_KEYS.includes(String(s.key || "").toLowerCase()) || s.vip === true;
    }
    let IS_VIP = sessionIsVip(SESSION);
    function applyVipUI() {
        const show = (id, on) => { const el = document.getElementById(id); if (el) el.style.display = on ? "" : "none"; };
        show("gvh-auto", IS_VIP);
        show("gvh-auto-all", IS_VIP);
        show("gvh-auto-group", IS_VIP);
        const who = document.getElementById("gvh-who");
        const s = readSession();
        if (who && s) who.textContent = s.type === "admin" ? "👑 Admin" : "🔑 " + String(s.key || "") + (IS_VIP ? " • ⭐ VIP" : "");
    }
    function setVip(on) {
        IS_VIP = !!on;
        const s = readSession();
        if (s && s.type !== "admin" && !!s.vip !== IS_VIP) { s.vip = IS_VIP; store.set("gvh_session", JSON.stringify(s)); }
        applyVipUI();
    }

    let API_KEY = store.get("gvh_api_key", "");
    let MODEL = store.get("gvh_model", "gemini-3.5-flash-lite");
    // ===== v13.9: xKiro (cổng AI chuẩn OpenAI) — CHỈ dùng model MIỄN PHÍ =====
    const XKIRO_BASE = "https://api.xkiro.com/v1";
    const XK_DEFAULT_MODELS = ["qwen/qwen3.7-flash:free"];
    const isXk = m => typeof m === "string" && m.indexOf("xkiro:") === 0;
    const xkId = m => String(m).slice(6);
    const isFreeXk = id => /free/i.test(String(id || ""));                                   // chỉ model có chữ "free"
    const isOkXk = id => isFreeXk(id) && /flash|lite|fast|mini|turbo|instant/i.test(String(id));   // free + loại NHANH (flash/lite/mini...)
    const xkShort = id => String(id).split("/").pop().replace(/[:\-]free$/i, "");
    const xkKey = () => String(store.get("gvh_xk_key", "") || "").trim();           // key do từng người tự nhập (script KHÔNG chứa sẵn key nào)
    const xkReady = () => !!xkKey();
    const xkFallbackOn = () => store.get("gvh_xk_fallback", "1") !== "0";
    const xkPrefModel = () => { const m = store.get("gvh_xk_pref", XK_DEFAULT_MODELS[0]); return isOkXk(m) ? m : XK_DEFAULT_MODELS[0]; };
    function xkStoredModels() { try { const l = JSON.parse(store.get("gvh_xk_models", "[]")); return Array.isArray(l) ? l : []; } catch (e) { return []; } }

    function requestXkiroOne(prompt, image, id, onRetry, opts = {}) {
        return new Promise((resolve, reject) => {
            if (!isFreeXk(id)) { reject(new Error("Chỉ cho phép model MIỄN PHÍ của xKiro (tên model có chữ 'free').")); return; }
            const key = xkKey();
            if (!key) { reject(new Error("Chưa có xKiro API Key — nhập ở tab 🔑 API Key.")); return; }
            const parts = opts.parts ? opts.parts.slice() : [{ text: prompt }];
            const imgList = opts.parts ? [] : (opts.images || (image ? [image] : []));
            imgList.forEach(im => { if (im && im.data && im.mime_type) parts.push({ inline_data: { mime_type: im.mime_type, data: im.data } }); });
            const content = []; let hasImg = false;
            parts.forEach(p => {
                if (p.text) content.push({ type: "text", text: p.text });
                else if (p.inline_data && p.inline_data.data) { hasImg = true; content.push({ type: "image_url", image_url: { url: `data:${p.inline_data.mime_type};base64,${p.inline_data.data}` } }); }
            });
            const sys = opts.system || SOLVER_SYSTEM;
            const send = (withImages) => new Promise((res, rej) => {
                const c = withImages ? content : content.filter(x => x.type === "text");
                const body = { model: id, max_tokens: 4096, messages: [{ role: "system", content: sys }, { role: "user", content: (c.length === 1 && c[0].type === "text") ? c[0].text : c }] };
                if (opts.temperature !== undefined) body.temperature = opts.temperature;
                gmx({
                    method: "POST", url: XKIRO_BASE + "/chat/completions",
                    headers: { "Content-Type": "application/json", "Authorization": "Bearer " + key },
                    data: JSON.stringify(body), timeout: 90000,
                    onload(r) {
                        let data;
                        try { data = JSON.parse(r.responseText); } catch (e) { const er = new Error("Phản hồi xKiro không đọc được (HTTP " + r.status + ")."); er.status = r.status; if (r.status >= 500) er.overloaded = true; rej(er); return; }
                        if (r.status < 200 || r.status >= 300) {
                            const msg = (data && data.error && (data.error.message || data.error)) || (data && data.message) || ("Lỗi HTTP " + r.status);
                            let er;
                            if (r.status === 401 || r.status === 403) er = new Error("xKiro API Key sai hoặc hết hạn.");
                            else if (r.status === 429) er = new Error("xKiro đã hết lượt / bị giới hạn tốc độ (" + String(msg).slice(0, 120) + ").");
                            else er = new Error("xKiro: " + String(msg).slice(0, 200));
                            er.status = r.status;
                            if (r.status >= 500) er.overloaded = true;
                            rej(er); return;
                        }
                        let text = data && data.choices && data.choices[0] && data.choices[0].message ? data.choices[0].message.content : "";
                        if (Array.isArray(text)) text = text.map(x => (x && x.text) || "").join("");
                        text = String(text || "").replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
                        if (!text) { const er = new Error("xKiro trả về nội dung trống."); er.overloaded = true; rej(er); return; }
                        res({ candidates: [{ content: { parts: [{ text }] } }], _provider: "xkiro", _model: id });
                    },
                    onerror() { const e = new Error("Lỗi mạng kết nối xKiro."); e.overloaded = true; rej(e); },
                    ontimeout() { const e = new Error("xKiro phản hồi quá lâu."); e.overloaded = true; rej(e); }
                }, { retries: 2, baseDelay: 1500, timeout: 90000, onRetry });
            });
            (async () => {
                try { return await send(true); }
                catch (e) {
                    // model free thường không đọc được ảnh: bỏ ảnh, giữ chữ (trừ khi đang OCR vì khi đó ảnh là tất cả)
                    if (hasImg && (e.status === 400 || e.status === 415 || e.status === 422) && opts.system !== OCR_SYSTEM) return await send(false);
                    throw e;
                }
            })().then(resolve, reject);
        });
    }

    // Một model free bị chặn (429/quá tải) thì thử lần lượt các model free khác; key sai (401/403) thì dừng ngay
    async function requestXkiro(prompt, image, id, onRetry, opts = {}) {
        const ids = [id].concat(XK_DEFAULT_MODELS.concat(xkStoredModels()).filter(m => isOkXk(m) && m !== id)).slice(0, 4);
        let firstErr = null;
        for (let i = 0; i < ids.length; i++) {
            try { return await requestXkiroOne(prompt, image, ids[i], i ? null : onRetry, opts); }
            catch (e) {
                if (!firstErr) firstErr = e;
                const retryable = e && (e.status === 429 || e.overloaded);
                if (!retryable || i === ids.length - 1) { if (firstErr !== e && retryable) firstErr.message += ` (đã thử ${ids.length} model free, đều bị chặn)`; throw (retryable ? firstErr : e); }
                console.info("[gvh] xKiro " + ids[i] + " lỗi (" + e.message + ") -> thử " + ids[i + 1]);
            }
        }
        throw firstErr;
    }

    function xkRebuildOptions() {
        const g = document.getElementById("gvh-xk-group"), sel = document.getElementById("gvh-model");
        if (!g || !sel) return;
        const cur = sel.value;
        const ids = [...new Set(XK_DEFAULT_MODELS.concat(xkStoredModels()))].filter(isOkXk);
        while (g.firstChild) g.removeChild(g.firstChild);
        ids.forEach(id => { const o = document.createElement("option"); o.value = "xkiro:" + id; o.textContent = "⚡ xKiro · " + xkShort(id); g.appendChild(o); });
        if (cur) sel.value = cur;
    }

    // ===== DeepSeek API (chuẩn OpenAI) =====
    const DEEPSEEK_BASE = "https://api.deepseek.com";
    const DS_DEFAULT_MODELS = ["deepseek-flash", "deepseek-v4-pro"];
    const isDs = m => typeof m === "string" && m.indexOf("deepseek:") === 0;
    const dsId = m => String(m).slice(9);
    const dsKey = () => String(store.get("gvh_ds_key", "") || "").trim();
    const dsReady = () => !!dsKey();
    const dsFallbackOn = () => store.get("gvh_ds_fallback", "1") !== "0";
    const dsPrefModel = () => { const m = store.get("gvh_ds_pref", DS_DEFAULT_MODELS[0]); return m || DS_DEFAULT_MODELS[0]; };
    function dsStoredModels() { try { const l = JSON.parse(store.get("gvh_ds_models", "[]")); return Array.isArray(l) ? l : []; } catch (e) { return []; } }

    const hasAIKey = () => !!API_KEY || dsReady() || xkReady();

    function requestDeepseek(prompt, image, id, onRetry, opts = {}) {
        return new Promise((resolve, reject) => {
            const key = dsKey();
            if (!key) { reject(new Error("Chưa có DeepSeek API Key — nhập ở tab 🔑 API Key.")); return; }
            const parts = opts.parts ? opts.parts.slice() : [{ text: prompt }];
            const imgList = opts.parts ? [] : (opts.images || (image ? [image] : []));
            imgList.forEach(im => { if (im && im.data && im.mime_type) parts.push({ inline_data: { mime_type: im.mime_type, data: im.data } }); });
            const content = []; let hasImg = false;
            parts.forEach(p => {
                if (p.text) content.push({ type: "text", text: p.text });
                else if (p.inline_data && p.inline_data.data) { hasImg = true; content.push({ type: "image_url", image_url: { url: `data:${p.inline_data.mime_type};base64,${p.inline_data.data}` } }); }
            });
            const sys = opts.system || SOLVER_SYSTEM;
            const wantThink = THINK_MODE && opts.think !== false;

            const send = (withImages, withThinkCfg) => new Promise((res, rej) => {
                const c = withImages ? content : content.filter(x => x.type === "text");
                const body = {
                    model: id,
                    max_tokens: 4096,
                    messages: [
                        { role: "system", content: sys },
                        { role: "user", content: (c.length === 1 && c[0].type === "text") ? c[0].text : c }
                    ]
                };
                if (withThinkCfg && id === "deepseek-flash") body.thinking = { type: wantThink ? "enabled" : "disabled" };
                if (opts.json) body.response_format = { type: "json_object" };
                if (!wantThink && opts.temperature !== undefined) body.temperature = opts.temperature;

                gmx({
                    method: "POST",
                    url: DEEPSEEK_BASE + "/chat/completions",
                    headers: { "Content-Type": "application/json", "Authorization": "Bearer " + key },
                    data: JSON.stringify(body),
                    timeout: wantThink ? 120000 : 60000,
                    onload(r) {
                        let data;
                        try { data = JSON.parse(r.responseText); } catch (e) { const er = new Error("Phản hồi DeepSeek không đọc được (HTTP " + r.status + ")."); er.status = r.status; if (r.status >= 500) er.overloaded = true; rej(er); return; }
                        if (r.status < 200 || r.status >= 300) {
                            const msg = (data && data.error && (data.error.message || data.error)) || (data && data.message) || ("Lỗi HTTP " + r.status);
                            let er;
                            if (r.status === 401 || r.status === 403) er = new Error("DeepSeek API Key sai hoặc không hợp lệ.");
                            else if (r.status === 402) er = new Error("Tài khoản DeepSeek hết số dư (Insufficient Balance).");
                            else if (r.status === 429) er = new Error("DeepSeek đã hết lượt / bị giới hạn tốc độ.");
                            else er = new Error("DeepSeek: " + String(msg).slice(0, 200));
                            er.status = r.status;
                            if (r.status >= 500) er.overloaded = true;
                            rej(er); return;
                        }
                        let text = data && data.choices && data.choices[0] && data.choices[0].message ? data.choices[0].message.content : "";
                        if (Array.isArray(text)) text = text.map(x => (x && x.text) || "").join("");
                        text = String(text || "").replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
                        if (!text) { const er = new Error("DeepSeek trả về nội dung trống."); er.overloaded = true; rej(er); return; }
                        res({ candidates: [{ content: { parts: [{ text }] } }], _provider: "deepseek", _model: id });
                    },
                    onerror() { const e = new Error("Lỗi mạng kết nối DeepSeek API."); e.overloaded = true; rej(e); },
                    ontimeout() { const e = new Error("DeepSeek phản hồi quá lâu."); e.overloaded = true; rej(e); }
                }, { retries: wantThink ? 1 : 2, baseDelay: 1500, timeout: wantThink ? 120000 : 60000, onRetry });
            });

            (async () => {
                try { return await send(true, true); }
                catch (e) {
                    if (e.status === 400 && /thinking/i.test(String(e.message))) {
                        try { return await send(true, false); }
                        catch (e2) {
                            if (hasImg && (e2.status === 400 || e2.status === 415 || e2.status === 422) && opts.system !== OCR_SYSTEM) return await send(false, false);
                            throw e2;
                        }
                    }
                    if (hasImg && (e.status === 400 || e.status === 415 || e.status === 422) && opts.system !== OCR_SYSTEM) return await send(false, true);
                    throw e;
                }
            })().then(resolve, reject);
        });
    }

    function dsRebuildOptions() {
        const g = document.getElementById("gvh-ds-group"), sel = document.getElementById("gvh-model");
        if (!g || !sel) return;
        const cur = sel.value;
        const ids = [...new Set(DS_DEFAULT_MODELS.concat(dsStoredModels()))];
        while (g.firstChild) g.removeChild(g.firstChild);
        ids.forEach(id => {
            const o = document.createElement("option");
            o.value = "deepseek:" + id;
            o.textContent = id === "deepseek-flash" ? "🐋 DeepSeek Flash (nhanh · đọc ảnh)"
                : id === "deepseek-v4-pro" ? "🐋 DeepSeek V4 Pro (suy luận sâu · chỉ chữ)"
                : "🐋 DeepSeek · " + id;
            g.appendChild(o);
        });
        if (cur) sel.value = cur;
    }


    // Cấu hình giao diện
    let savedAppearance = safeJSON("gvh_appearance_settings") || {
        theme: "blue",
        customColor: "#2563eb",
        effect: "none",
        fontSize: "13.5",
        opacity: "0.85",
        radius: "28",
        scale: "1"
    };

    let CURRENT_THEME = savedAppearance.theme;
    let CUSTOM_COLOR = savedAppearance.customColor;
    let CURRENT_EFFECT = savedAppearance.effect;
    let FONT_SIZE = savedAppearance.fontSize;
    let BG_OPACITY = savedAppearance.opacity;
    let BORDER_RADIUS = savedAppearance.radius;
    let PANEL_SCALE = savedAppearance.scale || "1";
    let ANIM = savedAppearance.anim || "full";

    let savedShortcut = safeJSON("gvh_shortcut_obj") || { code: "Space", display: "Ctrl + Space", ctrl: true, alt: false, shift: false };
    let TOGGLE_SHORTCUT = savedShortcut;

    const PINNED_LINK = UPDATE_URL;
    const GEMINI_GUIDE_LINK = "https://www.youtube.com/watch?v=ag0bHshpQ4U";
    const PINNED_NOTES = [
        { text: "📌 Link cập nhật script:\n" + PINNED_LINK, time: "Đã ghim", pinned: true },
        { text: "🔑 Cách lấy API key Gemini miễn phí (xem video hướng dẫn):\n" + GEMINI_GUIDE_LINK, time: "Đã ghim", pinned: true }
    ];
    let savedNotes = safeJSON("gvh_notes");
    let NOTES = (Array.isArray(savedNotes) && savedNotes.length > 0) ? savedNotes : PINNED_NOTES.slice();
    NOTES = NOTES.filter(n => !(n && n.time === "Hệ thống" && String(n.text).startsWith("⚡ CÁCH LẤY GEMINI API RIÊNG")));
    NOTES = [...PINNED_NOTES, ...NOTES.filter(n => n && !n.pinned)];
    saveJSON("gvh_notes", NOTES);

    const THEMES = {
        blue: { primary: "#2563eb", light: "#60a5fa", grad1: "#3b82f6", grad2: "#1d4ed8", glow: "rgba(59, 130, 246, 0.35)", bgCard: "rgba(30, 41, 59, 0.6)" },
        red: { primary: "#dc2626", light: "#f87171", grad1: "#ef4444", grad2: "#b91c1c", glow: "rgba(239, 68, 68, 0.35)", bgCard: "rgba(45, 30, 30, 0.6)" },
        green: { primary: "#059669", light: "#34d399", grad1: "#10b981", grad2: "#047857", glow: "rgba(16, 185, 129, 0.35)", bgCard: "rgba(30, 45, 35, 0.6)" },
        purple: { primary: "#7c3aed", light: "#a78bfa", grad1: "#8b5cf6", grad2: "#5b21b6", glow: "rgba(139, 92, 246, 0.35)", bgCard: "rgba(38, 30, 48, 0.6)" }
    };

    function getThemeColors() {
        if (CURRENT_THEME === "custom" && CUSTOM_COLOR) {
            return {
                primary: CUSTOM_COLOR,
                light: CUSTOM_COLOR,
                grad1: CUSTOM_COLOR,
                grad2: CUSTOM_COLOR,
                glow: CUSTOM_COLOR + "66",
                bgCard: "rgba(30, 41, 59, 0.6)"
            };
        }
        return THEMES[CURRENT_THEME] || THEMES.blue;
    }

    const gvhStyleEl = document.createElement("style");
    gvhStyleEl.id = "gvh-dynamic-style";

    function updateThemeStyles() {
        const t = getThemeColors();
        const REDUCED = "#gvh-panel,#gvh-panel *,#gvh-panel *::before,#gvh-panel *::after,#gvh-button,#gvh-button *,#gvh-lock-screen,#gvh-lock-screen *{animation-duration:.01ms!important;animation-delay:0s!important;animation-iteration-count:1!important;transition-duration:.01ms!important;}";
        gvhStyleEl.textContent = `
            @keyframes gvhPulse {
                0% { box-shadow: 0 0 0 0 ${t.glow}; }
                70% { box-shadow: 0 0 0 14px rgba(0, 0, 0, 0); }
                100% { box-shadow: 0 0 0 0 rgba(0, 0, 0, 0); }
            }
            @keyframes gvhFadeInUp {
                0% { opacity: 0; transform: translateY(20px) scale(${PANEL_SCALE * 0.94}); }
                60% { opacity: 1; transform: translateY(-4px) scale(${PANEL_SCALE * 1.012}); }
                100% { opacity: 1; transform: translateY(0) scale(${PANEL_SCALE}); }
            }
            @keyframes gvhFadeOutDown {
                from { opacity: 1; transform: translateY(0) scale(${PANEL_SCALE}); }
                to { opacity: 0; transform: translateY(12px) scale(${PANEL_SCALE * 0.98}); }
            }
            @keyframes gvhMsgAppear {
                from { opacity: 0; transform: translateY(6px); }
                to { opacity: 1; transform: translateY(0); }
            }
            @keyframes rgbRainbow {
                0% { border-color: #ff0000; box-shadow: 0 0 25px rgba(255,0,0,0.5); }
                33% { border-color: #00ff00; box-shadow: 0 0 25px rgba(0,255,0,0.5); }
                66% { border-color: #0000ff; box-shadow: 0 0 25px rgba(0,0,255,0.5); }
                100% { border-color: #ff0000; box-shadow: 0 0 25px rgba(255,0,0,0.5); }
            }
            @keyframes neonPulse {
                0%, 100% { border-color: ${t.light}; box-shadow: 0 0 20px ${t.primary}, inset 0 0 10px ${t.primary}; }
                50% { border-color: #ffffff; box-shadow: 0 0 35px ${t.light}, inset 0 0 20px ${t.light}; }
            }

            .effect-fire.gvh-show { animation: gvhFadeInUp 0.3s ease forwards, rgbRainbow 4s infinite linear !important; }
            .effect-fire.gvh-hide { animation: gvhFadeOutDown 0.25s ease forwards, rgbRainbow 4s infinite linear !important; }
            .effect-neon.gvh-show { animation: gvhFadeInUp 0.3s ease forwards, neonPulse 2s infinite ease-in-out !important; }
            .effect-neon.gvh-hide { animation: gvhFadeOutDown 0.25s ease forwards, neonPulse 2s infinite ease-in-out !important; }

            #gvh-button {
                position: fixed; right: 24px; bottom: 24px; width: 58px; height: 58px; z-index: 2147483647;
                font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
                border: 1px solid rgba(255, 255, 255, 0.2); border-radius: 22px;
                background: linear-gradient(135deg, rgba(30, 41, 59, 0.9), rgba(15, 23, 42, 0.95)); color: ${t.light};
                font-size: 26px; cursor: grab; animation: gvhPulse 2.5s infinite;
                display: flex; align-items: center; justify-content: center; user-select: none;
                backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
                box-shadow: 0 12px 30px -5px rgba(0, 0, 0, 0.6);
                transition: transform 0.2s cubic-bezier(0.34, 1.56, 0.64, 1), background 0.3s, border-color 0.3s;
            }
            #gvh-button:active { cursor: grabbing; transform: scale(0.9); }
            #gvh-button svg { pointer-events: none; filter: drop-shadow(0 0 6px ${t.glow}); transition: transform 0.5s cubic-bezier(0.34, 1.56, 0.64, 1); }
            #gvh-button:hover svg { transform: rotate(90deg) scale(1.08); }
            #gvh-button:hover {
                background: linear-gradient(135deg, ${t.grad1}, ${t.grad2});
                color: #ffffff; border-color: rgba(255, 255, 255, 0.5); transform: scale(1.1);
                box-shadow: 0 18px 35px -5px ${t.glow};
            }

            #gvh-lock-screen {
                display: none; position: fixed; inset: 0; background: rgba(11, 17, 32, 0.75);
                backdrop-filter: blur(16px); -webkit-backdrop-filter: blur(16px);
                z-index: 2147483647; justify-content: center; align-items: center;
                font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            }
            #gvh-lock-box {
                background: rgba(30, 41, 59, 0.75); border: 1px solid rgba(255, 255, 255, 0.15); border-radius: ${BORDER_RADIUS}px;
                padding: 40px 32px; width: 380px; text-align: center; box-shadow: 0 30px 60px -15px rgba(0, 0, 0, 0.8);
                backdrop-filter: blur(24px); -webkit-backdrop-filter: blur(24px);
                animation: gvhFadeInUp 0.35s cubic-bezier(0.16, 1, 0.3, 1) forwards;
            }
            #gvh-lock-title { font-size: 20px; font-weight: 800; color: #f8fafc; letter-spacing: 0.5px; margin-bottom: 8px; }
            #gvh-lock-sub { font-size: 13px; color: #94a3b8; margin-bottom: 26px; }
            #gvh-lock-input {
                width: 100%; box-sizing: border-box; padding: 14px 45px 14px 18px; border-radius: 16px;
                border: 1px solid rgba(255, 255, 255, 0.12); background: rgba(15, 23, 42, 0.5); color: #f8fafc; outline: none;
                font-size: 14px; text-align: center; transition: all 0.25s;
            }
            #gvh-lock-input:focus { border-color: ${t.light}; box-shadow: 0 0 0 4px ${t.glow}; background: rgba(15, 23, 42, 0.8); }
            #gvh-lock-btn {
                width: 100%; padding: 13px; border: none; border-radius: 16px;
                background: linear-gradient(135deg, ${t.grad1}, ${t.grad2}); color: white; cursor: pointer;
                font-weight: 700; font-size: 14px; letter-spacing: 0.5px; box-shadow: 0 6px 20px ${t.glow}; transition: 0.25s;
            }
            #gvh-lock-btn:hover { opacity: 0.95; transform: translateY(-2px); box-shadow: 0 8px 25px ${t.glow}; }
            #gvh-lock-error { color: #f87171; font-size: 12px; margin-top: 14px; min-height: 18px; font-weight: 600; }

            #gvh-panel {
                display: none; position: fixed; right: 24px; bottom: 98px; width: 470px; height: 720px;
                max-width: calc(100vw - 32px); max-height: calc(100vh - 120px);
                background: rgba(13, 20, 36, ${BG_OPACITY}); backdrop-filter: blur(28px); -webkit-backdrop-filter: blur(28px);
                color: #f1f5f9; border: 1px solid rgba(255, 255, 255, 0.15); border-radius: ${BORDER_RADIUS}px; overflow: hidden;
                box-shadow: 0 30px 70px -15px rgba(0, 0, 0, 0.8), 0 0 40px ${t.glow};
                flex-direction: column; z-index: 2147483647; font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
                opacity: 0; pointer-events: none; transition: box-shadow 0.3s ease, border-radius 0.3s ease;
                transform: scale(${PANEL_SCALE});
            }
            #gvh-panel.gvh-show { display: flex; animation: gvhFadeInUp 0.35s cubic-bezier(0.16, 1, 0.3, 1) forwards; pointer-events: auto; }
            #gvh-panel.gvh-hide { animation: gvhFadeOutDown 0.25s cubic-bezier(0.4, 0, 1, 1) forwards; pointer-events: none; }

            #gvh-header {
                display: flex; align-items: center; padding: 18px 22px;
                background: rgba(30, 41, 59, 0.4); border-bottom: 1px solid rgba(255, 255, 255, 0.08);
                cursor: move; user-select: none;
            }
            #gvh-title { font-size: 16px; font-weight: 800; color: #f8fafc; letter-spacing: 0.4px; }
            #gvh-sub { color: ${t.light}; font-size: 11px; margin-top: 3px; font-weight: 600; opacity: 0.95; }
            .gvh-space { flex: 1; }
            .gvh-icon {
                background: rgba(255, 255, 255, 0.06); border: 1px solid rgba(255, 255, 255, 0.1); color: #cbd5e1;
                width: 34px; height: 34px; border-radius: 12px; font-size: 14px; cursor: pointer; margin-left: 6px;
                display: flex; align-items: center; justify-content: center;
                transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
            }
            .gvh-icon:hover { background: rgba(255, 255, 255, 0.18); color: #fff; border-color: rgba(255, 255, 255, 0.3); transform: scale(1.08); }
            .gvh-icon:active { transform: scale(0.92); }

            #gvh-nav-tabs {
                display: flex; background: rgba(15, 23, 42, 0.3); border-bottom: 1px solid rgba(255, 255, 255, 0.08);
                padding: 10px 14px; gap: 6px; flex-wrap: wrap; overflow-x: auto;
            }
            .gvh-tab-btn {
                flex: 1 1 auto; background: transparent; border: 1px solid transparent;
                color: #94a3b8; padding: 8px 6px; border-radius: 14px; font-size: 11.5px; font-weight: 600;
                cursor: pointer; text-align: center; white-space: nowrap; transition: all 0.25s ease;
            }
            .gvh-tab-btn:hover { background: rgba(255, 255, 255, 0.06); color: #e2e8f0; }
            .gvh-tab-btn.active {
                background: linear-gradient(135deg, ${t.grad1}, ${t.grad2}); color: #fff;
                font-weight: 700; box-shadow: 0 4px 15px ${t.glow}; border-color: rgba(255, 255, 255, 0.2);
            }

            .gvh-tab-content { display: none; flex: 1; flex-direction: column; overflow: hidden; }
            .gvh-tab-content.active { display: flex; }

            #gvh-messages { flex: 1; overflow-y: auto; padding: 18px; scroll-behavior: smooth; }
            #gvh-messages::-webkit-scrollbar { width: 5px; }
            #gvh-messages::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, 0.2); border-radius: 6px; }

            .gvh-msg {
                padding: 14px 18px; margin-bottom: 14px; border-radius: 18px;
                line-height: 1.6; white-space: pre-wrap; overflow-wrap: anywhere; font-size: ${FONT_SIZE}px;
                animation: gvhMsgAppear 0.25s cubic-bezier(0.16, 1, 0.3, 1) forwards;
            }
            .gvh-user { background: linear-gradient(135deg, ${t.grad1}, ${t.grad2}); color: white; margin-left: 32px; border-bottom-right-radius: 6px; box-shadow: 0 4px 18px ${t.glow}; }
            .gvh-ai { background: ${t.bgCard}; margin-right: 32px; border-left: 3.5px solid ${t.light}; border-bottom-left-radius: 6px; border: 1px solid rgba(255, 255, 255, 0.08); backdrop-filter: blur(10px); }
            .gvh-error { background: rgba(239, 68, 68, 0.15); border: 1px solid rgba(239, 68, 68, 0.35); color: #fca5a5; margin-right: 32px; }

            #gvh-input-area { padding: 16px; background: rgba(30, 41, 59, 0.4); border-top: 1px solid rgba(255, 255, 255, 0.08); }
            #gvh-question {
                width: 100%; height: 68px; box-sizing: border-box; resize: none;
                background: rgba(15, 23, 42, 0.6); color: #f1f5f9; border: 1px solid rgba(255, 255, 255, 0.12); border-radius: 16px; padding: 12px 14px; outline: none;
                font-size: ${FONT_SIZE}px; transition: all 0.25s;
            }
            #gvh-question:focus { border-color: ${t.light}; box-shadow: 0 0 0 3px ${t.glow}; background: rgba(15, 23, 42, 0.85); }

            #gvh-image-preview {
                display: none; position: relative; margin-bottom: 10px; padding: 10px;
                background: rgba(15, 23, 42, 0.7); border: 1px solid rgba(255, 255, 255, 0.12); border-radius: 14px;
            }
            #gvh-image-preview img { display: block; max-width: 100%; max-height: 170px; border-radius: 10px; margin: 0 auto; object-fit: contain; cursor: zoom-in; }
            #gvh-image-name { color: #94a3b8; font-size: 11.5px; margin-top: 6px; text-align: center; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
            #gvh-remove-image {
                position: absolute; right: 10px; top: 10px; width: 24px; height: 24px;
                border: none; border-radius: 50%; background: rgba(0, 0, 0, 0.7); color: white; cursor: pointer;
                display: flex; align-items: center; justify-content: center; font-size: 11px; transition: 0.2s;
            }
            #gvh-remove-image:hover { background: #ef4444; transform: scale(1.15); }

            #gvh-actions { display: flex; flex-wrap: wrap; align-items: stretch; gap: 6px; margin-top: 10px; }
            #gvh-actions button { flex: 1 1 auto; min-width: max-content; border: 1px solid rgba(255, 255, 255, 0.1); border-radius: 14px; padding: 10px 12px; cursor: pointer; font-weight: 600; font-size: 12px; line-height: 1.25; white-space: nowrap; overflow: visible; text-overflow: clip; transition: all 0.2s; }
            #gvh-actions #gvh-clear { flex: 0 0 auto; min-width: 42px; padding-left: 10px; padding-right: 10px; }
            #gvh-ask { flex: 1.15 1 auto; background: linear-gradient(135deg, ${t.grad1}, ${t.grad2}); color: white; border: none !important; box-shadow: 0 4px 15px ${t.glow}; font-weight: 700; }
            #gvh-ask:hover { opacity: 0.94; transform: translateY(-1px); box-shadow: 0 6px 20px ${t.glow}; }
            #gvh-ask:active { transform: translateY(1px); }

            .gvh-secondary { background: rgba(255, 255, 255, 0.06); color: #cbd5e1; }
            .gvh-secondary:hover { background: rgba(255, 255, 255, 0.12); color: #fff; border-color: rgba(255, 255, 255, 0.2); transform: translateY(-1px); }
            .gvh-secondary:active { transform: translateY(1px); }

            #gvh-status { color: ${t.light}; font-size: 11.5px; margin-top: 8px; min-height: 16px; font-weight: 500; text-align: center; }

            #gvh-notes-container { flex: 1; overflow-y: auto; padding: 18px; display: flex; flex-direction: column; gap: 12px; }
            #gvh-notes-container::-webkit-scrollbar { width: 5px; }
            #gvh-notes-container::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, 0.2); border-radius: 6px; }

            .gvh-note-card {
                background: ${t.bgCard}; border: 1px solid rgba(255, 255, 255, 0.08);
                border-radius: 16px; padding: 14px 16px; transition: 0.25s; position: relative; backdrop-filter: blur(10px);
            }
            .gvh-note-card:hover { border-color: rgba(255, 255, 255, 0.2); box-shadow: 0 6px 20px rgba(0,0,0,0.3); }
            .gvh-note-text { font-size: ${FONT_SIZE}px; color: #f1f5f9; white-space: pre-wrap; word-break: break-word; line-height: 1.5; margin-bottom: 10px; }
            .gvh-note-footer { display: flex; justify-content: space-between; align-items: center; border-top: 1px solid rgba(255,255,255,0.06); padding-top: 10px; }
            .gvh-note-time { font-size: 11px; color: #94a3b8; }
            .gvh-note-actions button {
                background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.1); color: #cbd5e1;
                padding: 5px 10px; border-radius: 10px; font-size: 11.5px; cursor: pointer; margin-left: 6px; transition: 0.2s;
            }
            .gvh-note-actions button:hover { background: rgba(255,255,255,0.18); color: #fff; border-color: rgba(255,255,255,0.25); }

            #gvh-note-input-box { padding: 16px; background: rgba(30, 41, 59, 0.4); border-top: 1px solid rgba(255, 255, 255, 0.08); }
            #gvh-new-note {
                width: 100%; height: 75px; box-sizing: border-box; resize: none;
                background: rgba(15, 23, 42, 0.6); color: #f1f5f9; border: 1px solid rgba(255, 255, 255, 0.12); border-radius: 16px; padding: 12px; outline: none;
                font-size: ${FONT_SIZE}px; margin-bottom: 10px; transition: 0.25s;
            }
            #gvh-new-note:focus { border-color: ${t.light}; box-shadow: 0 0 0 3px ${t.glow}; background: rgba(15, 23, 42, 0.85); }
            #gvh-add-note-btn {
                width: 100%; padding: 12px; border: none; border-radius: 14px;
                background: linear-gradient(135deg, ${t.grad1}, ${t.grad2}); color: white; cursor: pointer; font-weight: 700; font-size: 13px;
                letter-spacing: 0.5px; box-shadow: 0 4px 15px ${t.glow}; transition: 0.25s;
            }
            #gvh-add-note-btn:hover { opacity: 0.95; transform: translateY(-1px); box-shadow: 0 6px 20px ${t.glow}; }

            .gvh-tab-pane { flex: 1; overflow-y: auto; padding: 18px; display: flex; flex-direction: column; gap: 14px; }
            .gvh-setting-group { background: ${t.bgCard}; border: 1px solid rgba(255, 255, 255, 0.08); border-radius: 16px; padding: 16px; backdrop-filter: blur(10px); }
            .gvh-label { font-size: 11.5px; font-weight: 700; color: ${t.light}; margin-bottom: 10px; text-transform: uppercase; display: block; letter-spacing: 0.5px; }
            #gvh-key, #gvh-model, #gvh-theme-select, #gvh-effect-select, #gvh-fontsize-select, #gvh-radius-select, .gvh-input-field {
                width: 100%; box-sizing: border-box; padding: 12px 14px; border-radius: 14px;
                border: 1px solid rgba(255, 255, 255, 0.12); background: rgba(15, 23, 42, 0.6); color: #f1f5f9; outline: none;
                font-size: 13px; transition: all 0.25s; cursor: pointer;
            }
            #gvh-key:focus, #gvh-model:focus, #gvh-theme-select:focus, #gvh-effect-select:focus, #gvh-fontsize-select:focus, #gvh-radius-select:focus, .gvh-input-field:focus { border-color: ${t.light}; box-shadow: 0 0 0 3px ${t.glow}; background: rgba(15, 23, 42, 0.85); }

            .gvh-color-picker-container { display: flex; align-items: center; gap: 10px; margin-top: 10px; }
            #gvh-custom-color { width: 42px; height: 38px; border: none; border-radius: 8px; cursor: pointer; background: transparent; }

            .gvh-slider-container { display: flex; align-items: center; gap: 12px; }
            #gvh-opacity-range, #gvh-scale-range { flex: 1; accent-color: ${t.light}; cursor: pointer; }
            #gvh-opacity-val, #gvh-scale-val { font-size: 12px; font-weight: 700; color: #cbd5e1; width: 40px; text-align: right; }

            #gvh-shortcut-recorder {
                width: 100%; box-sizing: border-box; padding: 12px 14px; border-radius: 14px;
                border: 1px solid rgba(255, 255, 255, 0.12); background: rgba(15, 23, 42, 0.6); color: #38bdf8; outline: none;
                font-size: 13.5px; font-weight: 700; text-align: center; cursor: pointer; transition: all 0.25s;
            }
            #gvh-shortcut-recorder:hover { border-color: ${t.light}; background: rgba(15, 23, 42, 0.8); }
            #gvh-shortcut-recorder.recording { border-color: #f87171 !important; color: #fca5a5; background: rgba(239, 68, 68, 0.15); box-shadow: 0 0 0 3px rgba(239, 68, 68, 0.25); animation: gvhPulse 1.5s infinite; }

            .gvh-action-btn {
                width: 100%; padding: 13px; border: none; border-radius: 14px;
                background: linear-gradient(135deg, ${t.grad1}, ${t.grad2}); color: white; cursor: pointer; font-weight: 700; font-size: 13px;
                letter-spacing: 0.5px; transition: all 0.25s; box-shadow: 0 4px 15px ${t.glow}; margin-top: 4px;
            }
            .gvh-action-btn:hover { opacity: 0.95; transform: translateY(-1px); box-shadow: 0 6px 20px ${t.glow}; }
            .gvh-settings-status { font-size: 12.5px; font-weight: 600; text-align: center; margin-top: 10px; min-height: 20px; }

            /* ================= ANIMATION NÂNG CẤP ================= */
            @keyframes gvhRise { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: none; } }
            @keyframes gvhMsgLeft { from { opacity: 0; transform: translateX(-16px) scale(0.97); } to { opacity: 1; transform: none; } }
            @keyframes gvhMsgRight { from { opacity: 0; transform: translateX(16px) scale(0.97); } to { opacity: 1; transform: none; } }
            @keyframes gvhTabIn { from { opacity: 0; transform: translateX(14px); } to { opacity: 1; transform: none; } }
            @keyframes gvhPop { 0% { transform: scale(0.9); } 55% { transform: scale(1.07); } 100% { transform: scale(1); } }
            @keyframes gvhSweep { from { background-position: 200% 0; } to { background-position: -200% 0; } }
            @keyframes gvhRipple { from { transform: scale(0); opacity: 0.7; } to { transform: scale(1); opacity: 0; } }
            @keyframes gvhSpin { to { transform: rotate(360deg); } }
            @keyframes gvhShimmer { from { background-position: 200% 0; } to { background-position: -200% 0; } }
            @keyframes gvhFloat { 0%, 100% { translate: 0 0; } 50% { translate: 0 -5px; } }
            @keyframes gvhBtnIn { from { scale: 0; opacity: 0; rotate: -90deg; } to { scale: 1; opacity: 1; rotate: 0deg; } }
            @keyframes gvhShake { 0%, 100% { translate: 0 0; } 18% { translate: -9px 0; } 36% { translate: 8px 0; } 54% { translate: -6px 0; } 72% { translate: 4px 0; } 90% { translate: -2px 0; } }
            @keyframes gvhSlideDown { from { opacity: 0; transform: translateY(-10px); } to { opacity: 1; transform: none; } }
            @keyframes gvhNoteOut { to { opacity: 0; transform: translateX(34px) scale(0.95); } }
            @keyframes gvhErrPop { from { opacity: 0; transform: translateY(-4px); } to { opacity: 1; transform: none; } }

            /* Nút nổi: xuất hiện nảy + lơ lửng nhẹ (dùng thuộc tính translate/scale riêng nên không đụng hover) */
            #gvh-button { animation: gvhBtnIn 0.6s cubic-bezier(0.34, 1.56, 0.64, 1) both, gvhPulse 2.5s infinite 0.6s, gvhFloat 4.5s ease-in-out infinite 0.6s; }
            #gvh-button:hover, #gvh-button:active { animation: gvhPulse 2.5s infinite; }
            #gvh-button.gvh-open svg { transform: rotate(180deg) scale(0.92); }

            /* Thanh sáng chạy dưới header */
            #gvh-header { position: relative; }
            #gvh-header::after {
                content: ""; position: absolute; left: 0; right: 0; bottom: -1px; height: 2px; pointer-events: none; opacity: 0.85;
                background: linear-gradient(90deg, transparent 0%, ${t.light} 50%, transparent 100%); background-size: 200% 100%;
                animation: gvhSweep 3.6s linear infinite;
            }
            #gvh-update-banner { animation: gvhSlideDown 0.4s cubic-bezier(0.16, 1, 0.3, 1); }

            /* Chuyển tab: nội dung trượt vào, các khối xuất hiện lần lượt */
            .gvh-tab-content.active { animation: gvhTabIn 0.32s cubic-bezier(0.16, 1, 0.3, 1); }
            .gvh-tab-btn.active { animation: gvhPop 0.38s cubic-bezier(0.34, 1.56, 0.64, 1); }
            .gvh-tab-content.active .gvh-tab-pane > * { animation: gvhRise 0.45s cubic-bezier(0.16, 1, 0.3, 1) backwards; }
            .gvh-tab-content.active .gvh-tab-pane > *:nth-child(2) { animation-delay: 0.05s; }
            .gvh-tab-content.active .gvh-tab-pane > *:nth-child(3) { animation-delay: 0.1s; }
            .gvh-tab-content.active .gvh-tab-pane > *:nth-child(4) { animation-delay: 0.15s; }
            .gvh-tab-content.active .gvh-tab-pane > *:nth-child(5) { animation-delay: 0.2s; }
            .gvh-tab-content.active .gvh-tab-pane > *:nth-child(6) { animation-delay: 0.25s; }
            .gvh-tab-content.active .gvh-tab-pane > *:nth-child(7) { animation-delay: 0.3s; }
            .gvh-tab-content.active .gvh-tab-pane > *:nth-child(n+8) { animation-delay: 0.35s; }

            /* Tin nhắn: người dùng trượt từ phải, AI trượt từ trái */
            .gvh-user { animation-name: gvhMsgRight; }
            .gvh-ai, .gvh-error { animation-name: gvhMsgLeft; }
            .gvh-msg.gvh-loading {
                background-image: linear-gradient(100deg, transparent 30%, rgba(255, 255, 255, 0.09) 50%, transparent 70%); background-size: 200% 100%;
                animation: gvhMsgLeft 0.3s cubic-bezier(0.16, 1, 0.3, 1) both, gvhShimmer 1.6s linear infinite;
            }
            .gvh-msg.gvh-loading::before {
                content: ""; display: inline-block; width: 11px; height: 11px; margin-right: 8px; vertical-align: -1px; border-radius: 50%;
                border: 2px solid ${t.light}; border-right-color: transparent; animation: gvhSpin 0.7s linear infinite;
            }

            /* Ghi chú: xuất hiện lần lượt, xóa thì trượt đi */
            .gvh-note-card { animation: gvhRise 0.4s cubic-bezier(0.16, 1, 0.3, 1) backwards; }
            .gvh-note-card:hover { transform: translateY(-2px); }
            .gvh-note-card.gvh-note-out { animation: gvhNoteOut 0.22s ease forwards; }

            /* Nút: vệt sáng quét khi hover + gợn sóng khi bấm */
            .gvh-action-btn, #gvh-lock-btn, #gvh-add-note-btn, #gvh-actions button, .gvh-tab-btn, .gvh-icon, .gvh-note-actions button { position: relative; overflow: hidden; }
            .gvh-action-btn::before, #gvh-lock-btn::before, #gvh-add-note-btn::before, #gvh-ask::before {
                content: ""; position: absolute; top: 0; left: -75%; width: 50%; height: 100%; pointer-events: none;
                background: linear-gradient(100deg, transparent, rgba(255, 255, 255, 0.35), transparent);
                transform: skewX(-20deg); transition: left 0.65s ease;
            }
            .gvh-action-btn:hover::before, #gvh-lock-btn:hover::before, #gvh-add-note-btn:hover::before, #gvh-ask:hover::before { left: 135%; }
            .gvh-ripple { position: absolute; border-radius: 50%; background: rgba(255, 255, 255, 0.4); pointer-events: none; animation: gvhRipple 0.6s ease-out forwards; }
            .gvh-icon:hover { transform: scale(1.1) rotate(6deg); }

            /* Màn hình khóa */
            #gvh-lock-box.gvh-shake { animation: gvhShake 0.45s ease both; }
            #gvh-lock-error:not(:empty) { animation: gvhErrPop 0.25s ease; }

            /* ================= v2.0: MƯỢT & ĐẸP HƠN ================= */
            #gvh-panel, #gvh-button, #gvh-lock-screen { -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale; text-rendering: optimizeLegibility; }
            #gvh-panel.gvh-show, #gvh-panel.gvh-hide { will-change: transform, opacity; }
            #gvh-panel.gvh-dragging { transition: none !important; cursor: grabbing; }

            /* Bỏ lớp làm mờ lồng nhau (đã có nền mờ của khung chính) -> kéo / cuộn / mở khung nhẹ hơn rõ rệt */
            .gvh-ai, .gvh-note-card, .gvh-setting-group, #gvh-image-preview { backdrop-filter: none !important; -webkit-backdrop-filter: none !important; }

            /* Chuyển động chỉ trên thuộc tính cần thiết (thay cho transition: all) */
            .gvh-tab-btn, .gvh-icon, .gvh-action-btn, #gvh-actions button, .gvh-note-actions button, #gvh-lock-btn, #gvh-add-note-btn, #gvh-remove-image {
                transition: background-color .22s ease, color .22s ease, border-color .22s ease, box-shadow .25s ease, transform .22s cubic-bezier(.2, .8, .2, 1), opacity .2s ease;
            }
            #gvh-key, #gvh-model, #gvh-theme-select, #gvh-effect-select, #gvh-fontsize-select, #gvh-radius-select, #gvh-anim-select, .gvh-input-field, #gvh-question, #gvh-new-note, #gvh-lock-input, #gvh-shortcut-recorder {
                transition: border-color .2s ease, box-shadow .2s ease, background-color .2s ease;
            }
            .gvh-note-card { transition: border-color .25s ease, box-shadow .25s ease, transform .25s cubic-bezier(.2, .8, .2, 1); }

            /* Nút nổi: vòng sáng lan bằng transform/opacity (chạy trên GPU) thay cho box-shadow động */
            #gvh-button { animation: gvhBtnIn 0.6s cubic-bezier(0.34, 1.56, 0.64, 1) both, gvhFloat 4.5s ease-in-out infinite 0.6s; }
            #gvh-button:hover, #gvh-button:active { animation: none; }
            @keyframes gvhRing { 0% { transform: scale(1); opacity: .55; } 70%, 100% { transform: scale(1.6); opacity: 0; } }
            #gvh-button::after { content: ""; position: absolute; inset: 0; border-radius: inherit; border: 2px solid ${t.light}; opacity: 0; pointer-events: none; animation: gvhRing 2.6s ease-out infinite .6s; }
            #gvh-button:hover::after, #gvh-button.gvh-open::after { animation: none; opacity: 0; }

            /* Vệt sáng dưới header chạy bằng transform (không vẽ lại mỗi khung hình) */
            @keyframes gvhSweepX { from { transform: translateX(-100%); } to { transform: translateX(350%); } }
            #gvh-header::after { right: auto; width: 30%; background: linear-gradient(90deg, transparent, ${t.light}, transparent); background-size: 100% 100%; animation: gvhSweepX 3.4s linear infinite; }
            #gvh-header { overflow: hidden; }

            /* Ánh sáng nền tinh tế cho khung chính */
            #gvh-panel::before { content: ""; position: absolute; inset: 0; pointer-events: none; z-index: 0; opacity: .5;
                background: radial-gradient(120% 55% at 100% 0%, ${t.glow}, transparent 62%), radial-gradient(90% 45% at 0% 100%, rgba(255, 255, 255, 0.045), transparent 65%); }
            #gvh-panel > *:not(.gvh-rz) { position: relative; z-index: 1; }

            /* Cuộn mượt, không kéo lan ra trang web phía sau; thanh cuộn mảnh */
            #gvh-messages, #gvh-notes-container, .gvh-tab-pane { overscroll-behavior: contain; }
            #gvh-panel * { scrollbar-width: thin; scrollbar-color: rgba(255, 255, 255, .22) transparent; }
            .gvh-tab-pane::-webkit-scrollbar, #gvh-nav-tabs::-webkit-scrollbar { width: 5px; height: 4px; }
            .gvh-tab-pane::-webkit-scrollbar-thumb, #gvh-nav-tabs::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, .2); border-radius: 6px; }

            /* Chi tiết nhỏ */
            #gvh-panel input[type="checkbox"], #gvh-panel input[type="range"] { accent-color: ${t.light}; }
            #gvh-panel select option { background: #0f172a; color: #f1f5f9; }
            #gvh-panel ::selection { background: ${t.primary}; color: #fff; }
            #gvh-panel button:focus-visible, #gvh-panel [role="button"]:focus-visible { outline: 2px solid ${t.light}; outline-offset: 2px; }
            #gvh-panel button:active:not(:disabled) { transform: scale(.97); }
            #gvh-panel button:disabled { opacity: .55; cursor: not-allowed; transform: none !important; box-shadow: none; }
            #gvh-status { transition: opacity .2s ease; }

            /* Màn hình nhỏ: khung tự co vừa chiều rộng */
            @media (max-width: 540px) { #gvh-panel { width: calc(100vw - 16px) !important; } #gvh-lock-box { width: calc(100vw - 40px); padding: 32px 22px; } }

            /* ================= v2.1: CHỮ NÉT HƠN + ĐẸP HƠN ================= */
            /* Bỏ will-change cố định (làm chữ bị lớp GPU làm mờ); chỉ dùng khi đang chạy hiệu ứng / kéo */
            #gvh-panel.gvh-show, #gvh-panel.gvh-hide { will-change: auto; }
            #gvh-panel.gvh-dragging { will-change: transform; }
            /* Mở xong thì bỏ animation giữ lại transform -> chữ được vẽ lại sắc nét */
            #gvh-panel.gvh-show.gvh-settled { animation: none; opacity: 1; transform: ${parseFloat(PANEL_SCALE) === 1 ? "none" : "scale(" + PANEL_SCALE + ")"}; }

            /* Menu (thanh tab): chữ rõ, tương phản cao */
            #gvh-nav-tabs { background: rgba(10, 16, 30, 0.62); padding: 10px 12px; gap: 6px; display: grid; grid-template-columns: repeat(3, 1fr); overflow: visible; }
            .gvh-tab-btn { color: #dbe4f0; font-size: 12.5px; font-weight: 600; letter-spacing: .15px; padding: 9px 8px; opacity: 1; }
            .gvh-tab-btn:hover { background: rgba(255, 255, 255, 0.10); color: #ffffff; }
            .gvh-tab-btn.active { color: #ffffff; font-weight: 700; text-shadow: 0 1px 2px rgba(0, 0, 0, 0.35); box-shadow: 0 4px 16px ${t.glow}, inset 0 1px 0 rgba(255, 255, 255, 0.22); }
            #gvh-title { font-size: 16.5px; text-shadow: 0 1px 8px ${t.glow}; }
            #gvh-sub { color: ${t.light}; font-size: 11.5px; opacity: 1; }
            .gvh-label { color: #e2e8f0; font-size: 12px; }
            .gvh-note-time, #gvh-image-name { color: #b6c2d4; }
            #gvh-status { color: #cfe3ff; font-weight: 600; }
            #gvh-question::placeholder, #gvh-new-note::placeholder, #gvh-key::placeholder, .gvh-input-field::placeholder { color: #9aa8bd; opacity: 1; }

            /* Khung & thẻ: viền sáng nhẹ phía trên, bóng mềm hơn */
            #gvh-panel { border-color: rgba(255, 255, 255, 0.16); box-shadow: 0 32px 80px -18px rgba(0, 0, 0, 0.85), 0 0 0 1px rgba(0, 0, 0, 0.35), 0 0 44px ${t.glow}, inset 0 1px 0 rgba(255, 255, 255, 0.12); }
            #gvh-header { background: linear-gradient(180deg, rgba(255, 255, 255, 0.07), rgba(255, 255, 255, 0.015)); }
            .gvh-setting-group, .gvh-note-card { border-color: rgba(255, 255, 255, 0.10); box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.06); }
            .gvh-setting-group { padding: 16px 16px 18px; }

            /* Tin nhắn: dễ đọc hơn, bong bóng có điểm nhấn */
            .gvh-msg { line-height: 1.65; letter-spacing: .1px; box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.05); }
            .gvh-ai { border: 1px solid rgba(255, 255, 255, 0.10); border-left: 3.5px solid ${t.light}; color: #f1f5f9; }
            .gvh-error { color: #fecaca; }

            /* Nút: ánh sáng trong viền, rõ trạng thái */
            .gvh-action-btn, #gvh-ask, #gvh-lock-btn, #gvh-add-note-btn { box-shadow: 0 6px 18px ${t.glow}, inset 0 1px 0 rgba(255, 255, 255, 0.22); }
            #gvh-actions button { color: #e5ecf6; font-weight: 650; }
            #gvh-actions button:hover { color: #ffffff; }
            .gvh-secondary { color: #dbe4f0; }

            /* Dòng trạng thái dạng viên thuốc */
            #gvh-status:not(:empty) { display: block; width: fit-content; max-width: 100%; margin: 8px auto 0; padding: 5px 14px; border-radius: 999px; background: rgba(255, 255, 255, 0.06); border: 1px solid rgba(255, 255, 255, 0.08); }

            /* Nút nổi: viền gradient tinh tế */
            #gvh-button { border-color: rgba(255, 255, 255, 0.28); box-shadow: 0 14px 30px -6px rgba(0, 0, 0, 0.65), 0 0 0 1px rgba(0, 0, 0, 0.25), inset 0 1px 0 rgba(255, 255, 255, 0.18); }

            /* ================= v2.2: KÉO 4 CẠNH / 4 GÓC ĐỂ ĐỔI KÍCH CỠ ================= */
            #gvh-panel { box-sizing: border-box; }
            #gvh-panel.gvh-custom-size { max-width: none; max-height: none; }
            #gvh-panel.gvh-resizing { transition: none !important; user-select: none; -webkit-user-select: none; }
            .gvh-rz { position: absolute !important; z-index: 8 !important; touch-action: none; background: transparent; transition: background-color .15s ease; }
            .gvh-rz:hover, #gvh-panel.gvh-resizing .gvh-rz-active { background: ${t.glow}; }
            .gvh-rz-n { top: 0; left: 16px; right: 16px; height: 7px; cursor: ns-resize; }
            .gvh-rz-s { bottom: 0; left: 16px; right: 16px; height: 7px; cursor: ns-resize; }
            .gvh-rz-e { right: 0; top: 16px; bottom: 16px; width: 7px; cursor: ew-resize; }
            .gvh-rz-w { left: 0; top: 16px; bottom: 16px; width: 7px; cursor: ew-resize; }
            .gvh-rz-ne { top: 0; right: 0; width: 18px; height: 18px; cursor: nesw-resize; }
            .gvh-rz-sw { bottom: 0; left: 0; width: 18px; height: 18px; cursor: nesw-resize; }
            .gvh-rz-nw { top: 0; left: 0; width: 18px; height: 18px; cursor: nwse-resize; }
            .gvh-rz-se { bottom: 0; right: 0; width: 22px; height: 22px; cursor: nwse-resize; }
            .gvh-rz-se::after { content: ""; position: absolute; right: 5px; bottom: 5px; width: 11px; height: 11px; opacity: .55; pointer-events: none;
                background: repeating-linear-gradient(135deg, transparent 0 3px, rgba(255, 255, 255, .75) 3px 4.5px); clip-path: polygon(100% 0, 100% 100%, 0 100%); }
            .gvh-rz-se:hover::after { opacity: .95; }

            @media (prefers-reduced-motion: reduce) { ${REDUCED} }
            ${ANIM === "off" ? REDUCED : ""}
        `;
    }

    updateThemeStyles();
    document.head.appendChild(gvhStyleEl);

    const lockScreen = document.createElement("div");
    lockScreen.id = "gvh-lock-screen";
    lockScreen.innerHTML = `
        <div id="gvh-lock-box">
            <div id="gvh-lock-title">⚡ cheat engine ⚡</div>
            <div id="gvh-lock-sub">Nhập mã kích hoạt để sử dụng</div>
            <div style="position: relative; margin-bottom: 16px;">
                <input id="gvh-lock-input" type="password" placeholder="Mật khẩu hoặc Key VIP...">
                <button id="gvh-toggle-pass" type="button" title="Hiện/Ẩn mật khẩu" style="position: absolute; right: 12px; top: 50%; transform: translateY(-50%); background: transparent; border: none; color: #94a3b8; cursor: pointer; font-size: 18px; padding: 0; display: flex; align-items: center; justify-content: center; outline: none;">👁️</button>
            </div>
            <button id="gvh-lock-btn">🔓 Mở Khóa</button>
            <div id="gvh-lock-error"></div>
        </div>
    `;
    document.body.appendChild(lockScreen);

    const btn = document.createElement("button");
    btn.id = "gvh-button";
    btn.title = "Kéo để di chuyển hoặc bấm mở";
    btn.innerHTML = `
        <svg id="gvh-btn-icon" viewBox="0 0 32 32" width="32" height="32" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
            <defs>
                <linearGradient id="gvhIconGrad" x1="4" y1="4" x2="28" y2="28" gradientUnits="userSpaceOnUse">
                    <stop offset="0" stop-color="#ffffff"/>
                    <stop offset="1" stop-color="currentColor"/>
                </linearGradient>
            </defs>
            <path d="M14 3.5c.5-1.1 2-1.1 2.5 0l2.2 4.9a4 4 0 0 0 2 2l4.9 2.2c1.1.5 1.1 2 0 2.5l-4.9 2.2a4 4 0 0 0-2 2L16.5 23c-.5 1.1-2 1.1-2.5 0l-2.2-4.7a4 4 0 0 0-2-2l-4.9-2.2c-1.1-.5-1.1-2 0-2.5l4.9-2.2a4 4 0 0 0 2-2L14 3.5Z" fill="url(#gvhIconGrad)" opacity=".95"/>
            <path d="M25 3v5M22.5 5.5h5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
            <circle cx="24.5" cy="25" r="2" fill="currentColor"/>
            <circle cx="7" cy="26" r="1.2" fill="currentColor" opacity=".7"/>
        </svg>`;
    document.body.appendChild(btn);

    const isAdmin = !!SESSION && SESSION.type === "admin";

    const panel = document.createElement("div");
    panel.id = "gvh-panel";
    if (CURRENT_EFFECT !== "none") panel.classList.add(CURRENT_EFFECT);

    panel.innerHTML = `
        <div id="gvh-header">
            <div>
                <div id="gvh-title">⚡ cheat engine </div>
                <div id="gvh-sub">by Từ Hưng 8A2 • Pro VIP v${CURRENT_VERSION} • <span id="gvh-who">${SESSION && SESSION.type === "admin" ? "👑 Admin" : "🔑 " + String(SESSION && SESSION.key || "").replace(/[&<>\"']/g, "") + (IS_VIP ? " • ⭐ VIP" : "")}</span></div>
            </div>
            <div class="gvh-space"></div>
            <button class="gvh-icon" id="gvh-logout-head" title="Đăng xuất">🚪</button>
            <button class="gvh-icon" id="gvh-minimize-btn" title="Thu gọn">🗕</button>
            <button class="gvh-icon" id="gvh-close" title="Đóng">✕</button>
        </div>

        <div id="gvh-update-banner" style="display:none; margin:8px 14px 0; padding:8px 10px; border-radius:10px; background:rgba(245,158,11,0.15); border:1px solid rgba(245,158,11,0.5); color:#fbbf24; font-size:12px; align-items:center; gap:8px;">
            <span id="gvh-update-banner-text" style="flex:1;"></span>
            <button id="gvh-update-banner-btn" style="background:#f59e0b; border:none; color:#fff; padding:4px 10px; border-radius:8px; cursor:pointer; font-weight:700; font-size:11px;">Cập nhật</button>
        </div>

        <div id="gvh-nav-tabs">
            <button class="gvh-tab-btn active" data-tab="tab-chat">🤖 Hack</button>
            ${isAdmin ? `<button class="gvh-tab-btn" data-tab="tab-admin" style="color:#f59e0b; font-weight:800;">👑 Admin</button>` : ''}
            <button class="gvh-tab-btn" data-tab="tab-notes">📝 Ghi Chú</button>
            <button class="gvh-tab-btn" data-tab="tab-apikey">🔑 API Key</button>
            <button class="gvh-tab-btn" data-tab="tab-appearance">🎨 Giao Diện</button>
            <button class="gvh-tab-btn" data-tab="tab-settings">⚙ Setting</button>
        </div>

        <div id="tab-chat" class="gvh-tab-content active">
            <div id="gvh-messages">
                <div class="gvh-msg gvh-ai">
<div style="text-align:center; padding:8px 0 6px;"><div style="font-size:30px; letter-spacing:8px; line-height:1.3;">🚀✨🔥✨🚀</div><div style="font-size:23px; font-weight:800; letter-spacing:2.5px; margin:4px 0 6px; color:#fff; text-shadow:0 0 16px rgba(56,189,248,.75);">⚡ BIG UPDATE ⚡</div><div style="font-size:24px; letter-spacing:9px; line-height:1.4;">🎯📸🔍🧠🆓🎨💎</div></div></div>
            </div>
            <div id="gvh-input-area">
                <div id="gvh-image-preview">
                    <button id="gvh-remove-image" title="Xóa ảnh">✕</button>
                    <img id="gvh-image" alt="Ảnh tải lên">
                    <div id="gvh-image-name"></div>
                </div>
                <textarea id="gvh-question" placeholder="Nhập câu hỏi, bấm Quét đề hoặc Ctrl+V dán ảnh..."></textarea>
                <div id="gvh-actions">
                    <button id="gvh-ask">🤖 Giải bài</button>
                    <button id="gvh-ocr" class="gvh-secondary" style="background: rgba(56, 189, 248, 0.2); color: #38bdf8; font-weight:700;" title="Quét chữ + OCR ảnh trong đề (Shift+bấm: ép OCR, Alt+bấm: chỉ quét chữ)">🔍 Quét đề</button>
                    <button id="gvh-capture" class="gvh-secondary" style="background: rgba(16, 185, 129, 0.2); color: #34d399; font-weight:700;" title="Chụp TOÀN TRANG (cả phần phải cuộn mới thấy), tự sửa ảnh trắng / chữ trắng (Alt+bấm: chỉ chụp vùng đề, Shift+bấm: chụp thẳng tab — chỉ lấy phần đang hiển thị)">📸 Chụp bài</button>
                    <button id="gvh-auto" class="gvh-secondary" style="display:none; background: rgba(245, 158, 11, 0.2); color: #fbbf24; font-weight:700;" title="⭐ Chỉ Key VIP / Admin — Giải rồi tự chọn đáp án trên trang (Alt+bấm: chỉ đánh dấu, Shift+bấm: kèm ảnh chụp đề)">🎯 Tự chọn</button>
                    <button id="gvh-auto-all" class="gvh-secondary" style="display:none; background: rgba(168, 85, 247, 0.2); color: #c084fc; font-weight:700;" title="⭐ Chỉ Key VIP / Admin — Tự giải, xác nhận và chuyển câu liên tục (bấm lần nữa để dừng). Không tự bấm Nộp bài / Kết thúc.">🚀 Tự làm tất cả</button>
                    <button id="gvh-search" class="gvh-secondary">🔎 Web</button>
                    <button id="gvh-clear" class="gvh-secondary" title="Xóa lịch sử">🗑</button>
                </div>
                <div id="gvh-status"></div>
            </div>
        </div>

        ${isAdmin ? `
        <div id="tab-admin" class="gvh-tab-content">
            <div class="gvh-tab-pane">
                <div class="gvh-setting-group">
                    <span class="gvh-label">🔑 QUẢN LÝ & TẠO KEY MỚI</span>
                    <input id="gvh-admin-keyname" class="gvh-input-field" type="text" placeholder="Tên Key (VD: HS_HOANG_30N)...">
                    <input id="gvh-admin-days" class="gvh-input-field" type="number" placeholder="Số ngày sử dụng (VD: 30)..." value="30">
                    <input id="gvh-admin-maxdev" class="gvh-input-field" type="number" min="1" placeholder="Số thiết bị tối đa (VD: 1)..." value="1">
                    <select id="gvh-admin-tier" class="gvh-input-field">
                        <option value="normal">Key thường (không có nút 🎯 Tự chọn)</option>
                        <option value="vip">⭐ Key VIP (có nút 🎯 Tự chọn)</option>
                    </select>
                    <button id="gvh-admin-create-btn" class="gvh-action-btn">➕ Tạo Key Mới Vào Firebase</button>
                </div>
                <div class="gvh-setting-group">
                    <span class="gvh-label">🚀 PHÁT HÀNH BẢN CẬP NHẬT</span>
                    <input id="gvh-admin-latest" class="gvh-input-field" type="text" placeholder="Phiên bản mới nhất (VD: 13.1)...">
                    <input id="gvh-admin-minver" class="gvh-input-field" type="text" placeholder="Phiên bản tối thiểu bắt buộc (bỏ trống = không ép)...">
                    <input id="gvh-admin-notes" class="gvh-input-field" type="text" placeholder="Nội dung cập nhật (ngắn gọn)...">
                    <button id="gvh-admin-pub-btn" class="gvh-action-btn">📢 Đăng thông báo cập nhật</button>
                    <div style="margin-top:8px; font-size:11px; color:#94a3b8;">📊 Phiên bản đang được dùng:</div>
                    <div id="gvh-admin-version-stats" style="font-size:11.5px; color:#cbd5e1;">Bấm "Tải lại danh sách Key" để thống kê.</div>
                </div>
                <div class="gvh-setting-group">
                    <span class="gvh-label">📋 DANH SÁCH KEY ĐÃ TẠO</span>
                    <button id="gvh-admin-refresh-btn" class="gvh-secondary" style="width:100%; padding:8px; border-radius:10px; cursor:pointer;">🔄 Tải lại danh sách Key</button>
                    <div id="gvh-admin-key-list" style="margin-top:10px; max-height:220px; overflow-y:auto; font-size:12px;"></div>
                </div>
                <div id="gvh-admin-status" class="gvh-settings-status"></div>
            </div>
        </div>
        ` : ''}

        <div id="tab-notes" class="gvh-tab-content">
            <div id="gvh-notes-container"></div>
            <div id="gvh-note-input-box">
                <textarea id="gvh-new-note" placeholder="Nhập ghi chú, công thức toán, đáp án cần nhớ nhanh..."></textarea>
                <button id="gvh-add-note-btn">💾 Thêm Ghi Chú</button>
            </div>
        </div>

        <div id="tab-apikey" class="gvh-tab-content">
            <div class="gvh-tab-pane">
                <div class="gvh-setting-group">
                    <span class="gvh-label">🔑 Nhập Gemini API Key</span>
                    <input id="gvh-key" type="password" placeholder="Dán API key của bạn vào đây...">
                </div>
                <div class="gvh-setting-group">
                    <span class="gvh-label">🧠 Model / Giới hạn số lần dùng mỗi ngày</span>
                    <select id="gvh-model">
                        <option value="gemini-4-hydrogen">Gemini 4 Hydrogen</option>
                        <option value="gemini-3.8-flash">Gemini 3.8 Flash (20 lần/ngày)</option>
                        <option value="gemini-3.7-flash">Gemini 3.7 Flash (20 lần/ngày)</option>
                        <option value="gemini-3.6-flash">Gemini 3.6 Flash (20 lần/ngày)</option>
                        <option value="gemini-3.5-flash">Gemini 3.5 Flash (5 lần/ngày)</option>
                        <option value="gemini-3.5-flash-lite">Gemini 3.5 Flash Lite (500 lần/ngày - Khuyên dùng)</option>
                        <option value="gemini-3.1-flash-lite">Gemini 3.1 Flash Lite (500 lần/ngày)</option>
                        <optgroup label="🐋 DeepSeek" id="gvh-ds-group">
                            <option value="deepseek:deepseek-flash">🐋 DeepSeek Flash (nhanh · đọc ảnh)</option>
                            <option value="deepseek:deepseek-v4-pro">🐋 DeepSeek V4 Pro (suy luận sâu · chỉ chữ)</option>
                        </optgroup>
                        <optgroup label="🆓 xKiro (free · nhanh)" id="gvh-xk-group">
                            <option value="xkiro:qwen/qwen3.7-flash:free">⚡ xKiro · qwen3.7-flash</option>
                        </optgroup>
                    </select>
                </div>
                <div class="gvh-setting-group">
                    <span class="gvh-label">🐋 DeepSeek API Key</span>
                    <input id="gvh-ds-key" class="gvh-input-field" type="password" placeholder="Dán DeepSeek API Key (sk-...) vào đây...">
                    <label style="display:flex; gap:8px; align-items:center; font-size:12.5px; color:#cbd5e1; cursor:pointer; margin-top:8px;">
                        <input type="checkbox" id="gvh-ds-fallback"> Tự chuyển sang DeepSeek khi Gemini hết lượt / quá tải
                    </label>
                    <button id="gvh-ds-refresh" class="gvh-secondary" style="width:100%; margin-top:8px; padding:9px 12px; border-radius:12px; border:1px solid rgba(255,255,255,0.1); cursor:pointer; font-size:12px; font-weight:600;">🔄 Lấy danh sách model từ DeepSeek</button>
                    <div id="gvh-ds-status" style="font-size:11px; color:#94a3b8; margin-top:6px; line-height:1.5;">DeepSeek Flash hỗ trợ đọc ảnh & suy nghĩ kỹ; V4 Pro chỉ đọc chữ.</div>
                </div>
                <div class="gvh-setting-group">
                    <span class="gvh-label">🆓 xKiro — model MIỄN PHÍ (dự phòng khi Gemini hết lượt)</span>
                    <input id="gvh-xk-key" class="gvh-input-field" type="password" placeholder="Dán key xKiro của bạn vào đây">
                    <label style="display:flex; gap:8px; align-items:center; font-size:12.5px; color:#cbd5e1; cursor:pointer; margin-top:8px;">
                        <input type="checkbox" id="gvh-xk-fallback"> Tự chuyển sang xKiro khi Gemini hết lượt / quá tải
                    </label>
                    <button id="gvh-xk-refresh" class="gvh-secondary" style="width:100%; margin-top:8px; padding:9px 12px; border-radius:12px; border:1px solid rgba(255,255,255,0.1); cursor:pointer; font-size:12px; font-weight:600;">🔄 Lấy danh sách model free từ xKiro</button>
                    <div id="gvh-xk-status" style="font-size:11px; color:#94a3b8; margin-top:6px; line-height:1.5;">Chỉ giữ model FREE và loại NHANH (flash / lite / mini...). Model free thường không đọc được ảnh nên OCR ảnh vẫn ưu tiên Gemini.</div>
                </div>
                <div class="gvh-setting-group">
                    <span class="gvh-label">🧠 Chế độ suy nghĩ kỹ</span>
                    <label style="display:flex; gap:8px; align-items:center; font-size:12.5px; color:#cbd5e1; cursor:pointer;">
                        <input type="checkbox" id="gvh-think-toggle"> Suy luận sâu + tự kiểm tra lại đáp án
                    </label>
                    <div style="font-size:11px; color:#94a3b8; margin-top:6px; line-height:1.5;">Chính xác hơn nhưng chậm hơn (có thể mất thêm 10–40 giây mỗi câu). Model không hỗ trợ thì script tự chạy chế độ thường.</div>
                </div>
                <button id="gvh-save-api" class="gvh-action-btn">💾 Lưu & Kiểm Tra Kết Nối API</button>
                <div id="gvh-api-status" class="gvh-settings-status"></div>
            </div>
        </div>

        <div id="tab-appearance" class="gvh-tab-content">
            <div class="gvh-tab-pane">
                <div class="gvh-setting-group">
                    <span class="gvh-label">🎨 Chọn màu chủ đạo</span>
                    <select id="gvh-theme-select">
                        <option value="blue">Xanh Dương Huyền Bí (Mặc định)</option>
                        <option value="red">Đỏ Rực Rỡ Chiến Thắng</option>
                        <option value="green">Xanh Lá Cây Tươi Mát</option>
                        <option value="purple">Tím Mộng Mơ VIP</option>
                        <option value="custom">🌈 Màu Tùy Chỉnh (Custom Color)</option>
                    </select>
                    <div class="gvh-color-picker-container" id="gvh-custom-color-box" style="display: none;">
                        <span style="font-size: 12px; color: #cbd5e1;">Bảng chọn màu:</span>
                        <input type="color" id="gvh-custom-color" value="${CUSTOM_COLOR}">
                    </div>
                </div>

                <div class="gvh-setting-group">
                    <span class="gvh-label">✨ Hiệu ứng viền Panel</span>
                    <select id="gvh-effect-select">
                        <option value="none">Mặc định (Không hiệu ứng)</option>
                        <option value="effect-fire">🔥 Viền Lửa RGB Bùng Cháy</option>
                        <option value="effect-neon">⚡ Viền Lập Lòe Neon VIP</option>
                    </select>
                </div>

                <div class="gvh-setting-group">
                    <span class="gvh-label">🔤 Kích thước phông chữ</span>
                    <select id="gvh-fontsize-select">
                        <option value="12">Nhỏ (12px)</option>
                        <option value="13.5">Vừa (13.5px - Mặc định)</option>
                        <option value="15">Lớn (15px)</option>
                    </select>
                </div>

                <div class="gvh-setting-group">
                    <span class="gvh-label">👁️ Độ trong suốt (Opacity)</span>
                    <div class="gvh-slider-container">
                        <input type="range" id="gvh-opacity-range" min="0.5" max="1" step="0.05" value="${BG_OPACITY}">
                        <span id="gvh-opacity-val">${Math.round(BG_OPACITY * 100)}%</span>
                    </div>
                </div>

                <div class="gvh-setting-group">
                    <span class="gvh-label">🔍 Tỉ lệ độ to Panel (Scale GUI)</span>
                    <div class="gvh-slider-container">
                        <input type="range" id="gvh-scale-range" min="0.7" max="1.5" step="0.05" value="${PANEL_SCALE}">
                        <span id="gvh-scale-val">${Math.round(PANEL_SCALE * 100)}%</span>
                    </div>
                </div>

                <div class="gvh-setting-group">
                    <span class="gvh-label">📐 Độ bo tròn góc (Border Radius)</span>
                    <select id="gvh-radius-select">
                        <option value="12">Vuông Hiện Đại (12px)</option>
                        <option value="20">Bo Vừa (20px)</option>
                        <option value="28">Bo Tròn VIP (28px - Mặc định)</option>
                    </select>
                </div>

                <div class="gvh-setting-group">
                    <span class="gvh-label">🎬 Hiệu ứng chuyển động</span>
                    <select id="gvh-anim-select" class="gvh-input-field">
                        <option value="full">Đầy đủ (mượt, nhiều hiệu ứng)</option>
                        <option value="off">Tắt bớt (nhẹ máy)</option>
                    </select>
                </div>

                <button id="gvh-save-appearance" class="gvh-action-btn">💾 Lưu Giao Diện</button>
            </div>
        </div>

        <div id="tab-settings" class="gvh-tab-content">
            <div class="gvh-tab-pane">
                <div class="gvh-setting-group" id="gvh-auto-group" style="display:none;">
                    <span class="gvh-label">🎯 Tự chọn đáp án <span style="color:#fbbf24;">⭐ VIP</span></span>
                    <label style="display:flex; gap:8px; align-items:center; font-size:12.5px; color:#cbd5e1; cursor:pointer;">
                        <input type="checkbox" id="gvh-auto-click-toggle"> Tự bấm chọn đáp án (tắt = chỉ đánh dấu khung xanh, bạn tự bấm)
                    </label>
                    <label style="display:flex; gap:8px; align-items:center; font-size:12.5px; color:#cbd5e1; cursor:pointer; margin-top:8px;">
                        <input type="checkbox" id="gvh-auto-confirm-toggle"> Sau khi chọn: tự bấm nút <b>Xác nhận</b> (gửi đáp án)
                    </label>
                    <label style="display:flex; gap:8px; align-items:center; font-size:12.5px; color:#cbd5e1; cursor:pointer; margin-top:6px;">
                        <input type="checkbox" id="gvh-auto-next-toggle"> Nếu trang không tự chuyển câu: bấm <b>Câu tiếp theo</b> (dự phòng, Violympic thường không cần)
                    </label>
                    <input id="gvh-kw-confirm" class="gvh-input-field" type="text" style="margin-top:8px;" placeholder="Chữ trên nút xác nhận, cách nhau dấu phẩy (bỏ trống = mặc định: xác nhận, kiểm tra, confirm, check...)">
                    <input id="gvh-kw-next" class="gvh-input-field" type="text" placeholder="Chữ trên nút câu tiếp, cách nhau dấu phẩy (bỏ trống = mặc định: tiếp theo, next, continue...)">
                    <input id="gvh-auto-max" class="gvh-input-field" type="number" min="1" max="200" placeholder="Số câu tối đa mỗi lần chạy 🚀 (mặc định 30)">
                    <div style="font-size:11px; color:#94a3b8; margin-top:6px; line-height:1.5;">Nút 🎯 Tự chọn: <b>Alt + bấm</b> = chỉ đánh dấu (không bấm gì), <b>Shift + bấm</b> = gửi kèm ảnh chụp đề. Nút 🚀 Tự làm tất cả: giải → xác nhận → câu tiếp, lặp lại; tự dừng khi AI không chắc, không thấy nút, hoặc tới bước Nộp bài. Script <b>không bao giờ tự bấm Nộp bài / Kết thúc</b>.</div>
                </div>

                <div class="gvh-setting-group" id="gvh-version-box">
                    <span class="gvh-label">🔄 Phiên bản & Cập nhật</span>
                    <div style="font-size:12.5px; line-height:1.7; color:#cbd5e1;">
                        Đang dùng: <b id="gvh-ver-current" style="color:#38bdf8;"></b><br>
                        Mới nhất: <b id="gvh-ver-latest" style="color:#34d399;">chưa kiểm tra</b>
                    </div>
                    <div id="gvh-ver-notes" style="font-size:11px; color:#94a3b8; margin-top:4px; white-space:pre-wrap;"></div>
                    <button id="gvh-ver-check-btn" class="gvh-action-btn">🔍 Kiểm tra cập nhật</button>
                    <button id="gvh-ver-update-btn" class="gvh-action-btn" style="display:none; background:linear-gradient(135deg,#10b981,#047857);">⬇ Cập nhật ngay</button>
                    <div id="gvh-update-status" class="gvh-settings-status"></div>
                </div>
                <div class="gvh-setting-group">
                    <span class="gvh-label">⌨️ Phím tắt ẩn/hiện Panel</span>
                    <div id="gvh-shortcut-recorder" title="Bấm vào đây rồi nhấn phím bất kỳ trên bàn phím để đổi">${TOGGLE_SHORTCUT.display}</div>
                    <div style="font-size: 11px; color: #94a3b8; margin-top: 6px; text-align: center;">Bấm vào ô trên, sau đó nhấn phím tùy ý để đặt làm phím tắt.</div>
                </div>
                <button id="gvh-save-system" class="gvh-action-btn">💾 Lưu Cài Đặt Hệ Thống</button>
                <div id="gvh-system-status" class="gvh-settings-status"></div>
                <div id="gvh-devices-info" style="font-size:12px; color:#cbd5e1; margin-top:10px;"></div>
                <button id="gvh-logout-others" class="gvh-action-btn" style="background:linear-gradient(135deg,#f59e0b,#b45309); box-shadow:0 4px 15px rgba(245,158,11,0.35);">📵 Đăng xuất tất cả thiết bị khác</button>
                <button id="gvh-logout" class="gvh-action-btn" style="background:linear-gradient(135deg,#ef4444,#b91c1c); box-shadow:0 4px 15px rgba(239,68,68,0.35);">🚪 Đăng xuất khỏi thiết bị này</button>
            </div>
        </div>
    `;
    document.body.appendChild(panel);

    const $ = id => document.getElementById(id);

    $("gvh-theme-select").value = CURRENT_THEME;
    xkRebuildOptions();
    dsRebuildOptions();
    $("gvh-model").value = MODEL;
    $("gvh-ds-key").value = store.get("gvh_ds_key", "");
    $("gvh-ds-fallback").checked = dsFallbackOn();
    $("gvh-xk-key").value = store.get("gvh_xk_key", "");
    $("gvh-xk-fallback").checked = xkFallbackOn();
    if (!$("gvh-model").value) { MODEL = "gemini-3.5-flash-lite"; $("gvh-model").value = MODEL; }
    if (API_KEY) $("gvh-key").value = API_KEY;
    $("gvh-effect-select").value = CURRENT_EFFECT;
    $("gvh-fontsize-select").value = FONT_SIZE;
    $("gvh-radius-select").value = BORDER_RADIUS;
    $("gvh-anim-select").value = ANIM;

    if (CURRENT_THEME === "custom") {
        $("gvh-custom-color-box").style.display = "flex";
    }

    $("gvh-theme-select").onchange = (e) => {
        $("gvh-custom-color-box").style.display = e.target.value === "custom" ? "flex" : "none";
    };

    $("gvh-opacity-range").oninput = (e) => {
        $("gvh-opacity-val").textContent = `${Math.round(e.target.value * 100)}%`;
    };

    $("gvh-scale-range").oninput = (e) => {
        $("gvh-scale-val").textContent = `${Math.round(e.target.value * 100)}%`;
    };

    let tempShortcut = TOGGLE_SHORTCUT;
    const recorder = $("gvh-shortcut-recorder");

    recorder.onclick = () => {
        recorder.classList.add("recording");
        recorder.textContent = "⌨️ Đang chờ nhấn phím mới...";

        const captureKey = (e) => {
            e.preventDefault();
            e.stopPropagation();

            if (["Control", "Shift", "Alt", "Meta"].includes(e.key)) return;

            let code = e.code;
            let keyLabel = e.key.toUpperCase();
            if (code.startsWith("Key")) keyLabel = code.replace("Key", "");
            else if (code.startsWith("Digit")) keyLabel = code.replace("Digit", "");
            else if (code === "Space") keyLabel = "Space";

            const displayStr = (e.ctrlKey ? "Ctrl + " : "") + (e.altKey ? "Alt + " : "") + (e.shiftKey ? "Shift + " : "") + keyLabel;

            tempShortcut = { code: code, display: displayStr, ctrl: e.ctrlKey, alt: e.altKey, shift: e.shiftKey };
            recorder.textContent = displayStr;
            recorder.classList.remove("recording");
            window.removeEventListener("keydown", captureKey, true);
        };

        window.addEventListener("keydown", captureKey, true);
    };

    $("gvh-toggle-pass").onclick = () => {
        const passInput = $("gvh-lock-input");
        const toggleBtn = $("gvh-toggle-pass");
        if (passInput.type === "password") {
            passInput.type = "text";
            toggleBtn.textContent = "🙈";
        } else {
            passInput.type = "password";
            toggleBtn.textContent = "👁️";
        }
    };

    // ===== XÁC THỰC KEY =====
    async function sha256(text) {
        const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
        return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, "0")).join("");
    }

    function sanitizeKeyName(str) {
        return String(str).trim().replace(/[.#$\[\]\/]/g, "_");
    }

    // ===== LỚP KẾT NỐI ỔN ĐỊNH =====
    const RETRY_STATUS = [0, 408, 500, 502, 503, 504];
    function gmx(details, opt = {}) {
        const retries = opt.retries === undefined ? 2 : opt.retries;
        const base = opt.baseDelay || 700;
        let attempt = 0;
        const run = () => {
            attempt++;
            let settled = false;
            const settle = (kind, res) => {
                if (settled) return;
                settled = true;
                const offline = typeof navigator !== "undefined" && navigator.onLine === false;
                const retriable = kind !== "load" || RETRY_STATUS.includes(res && res.status);
                if (retriable && !offline && attempt <= retries) {
                    const delay = base * Math.pow(2, attempt - 1) + Math.random() * 400;
                    if (opt.onRetry) { try { opt.onRetry(attempt, retries, kind, res); } catch (e) {} }
                    setTimeout(run, delay);
                    return;
                }
                const cb = kind === "load" ? details.onload : kind === "timeout" ? details.ontimeout : details.onerror;
                if (cb) cb(res);
            };
            try {
                GM_xmlhttpRequest(Object.assign({}, details, {
                    timeout: details.timeout || opt.timeout || 10000,
                    onload: (res) => settle("load", res),
                    onerror: (res) => settle("error", res),
                    ontimeout: (res) => settle("timeout", res),
                    onabort: (res) => settle("error", res)
                }));
            } catch (e) { settle("error", {}); }
        };
        run();
    }

    function fetchKeyData(keyName) {
        return new Promise((resolve, reject) => {
            gmx({
                method: "GET",
                url: `${FIREBASE_URL}/keys/${encodeURIComponent(keyName)}.json`,
                timeout: 8000,
                onload: (res) => {
                    if (res.status < 200 || res.status >= 300) { reject(new Error("HTTP " + res.status)); return; }
                    try { resolve(JSON.parse(res.responseText)); } catch (e) { reject(e); }
                },
                onerror: () => reject(new Error("network")),
                ontimeout: () => reject(new Error("timeout"))
            }, { retries: 2, baseDelay: 600 });
        });
    }

    // ===== GIỚI HẠN THIẾT BỊ CHO TỪNG KEY =====
    const DEFAULT_MAX_DEVICES = 1;
    const FORCED_DEVICE_LIMITS = { "thung8a2": 20 };

    function getDeviceLimit(keyName, data) {
        const forced = FORCED_DEVICE_LIMITS[String(keyName).toLowerCase()];
        if (forced) return forced;
        const n = parseInt(data && data.max_devices, 10);
        return n > 0 ? n : DEFAULT_MAX_DEVICES;
    }

    function getDeviceId() {
        let id = store.get("gvh_device_id", "");
        if (!id) {
            id = (window.crypto && crypto.randomUUID) ? crypto.randomUUID()
                : Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
            store.set("gvh_device_id", id);
        }
        return id;
    }
    const DEVICE_ID = getDeviceId();

    function deviceLabel() {
        const ua = navigator.userAgent;
        let os = "Thiết bị";
        if (/Windows/i.test(ua)) os = "Windows";
        else if (/Android/i.test(ua)) os = "Android";
        else if (/iPhone|iPad|iPod/i.test(ua)) os = "iOS";
        else if (/Mac OS X|Macintosh/i.test(ua)) os = "macOS";
        else if (/CrOS/i.test(ua)) os = "ChromeOS";
        else if (/Linux/i.test(ua)) os = "Linux";
        let br = "Trình duyệt";
        if (/Edg\//.test(ua)) br = "Edge";
        else if (/OPR\//.test(ua)) br = "Opera";
        else if (/Firefox\//.test(ua)) br = "Firefox";
        else if (/Chrome\//.test(ua)) br = "Chrome";
        else if (/Safari\//.test(ua)) br = "Safari";
        return os + " • " + br;
    }

    function fbRequest(method, path, body) {
        return new Promise((resolve, reject) => {
            const q = (method === "PATCH" || method === "PUT" || method === "DELETE") ? "?print=silent" : "";
            gmx({
                method,
                url: `${FIREBASE_URL}/${path}.json${q}`,
                headers: { "Content-Type": "application/json" },
                data: body === undefined ? undefined : JSON.stringify(body),
                timeout: 8000,
                onload: (res) => {
                    if (res.status < 200 || res.status >= 300) { reject(new Error("HTTP " + res.status)); return; }
                    try { resolve(JSON.parse(res.responseText)); } catch (e) { resolve(null); }
                },
                onerror: () => reject(new Error("network")),
                ontimeout: () => reject(new Error("timeout"))
            }, { retries: 2, baseDelay: 600 });
        });
    }

    const ADMIN_MAX_DEVICES = 10;

    function sessionDevicesPath(s) {
        return s.type === "admin" ? "admin_devices" : `keys/${encodeURIComponent(s.key)}/devices`;
    }

    async function claimDeviceAt(path, limit, devices) {
        const now = new Date().toISOString();
        if (devices[DEVICE_ID]) {
            fbRequest("PATCH", `${path}/${DEVICE_ID}`, { last_seen: now, version: CURRENT_VERSION }).catch(() => {});
            return { ok: true, limit };
        }
        if (Object.keys(devices).length >= limit) return { ok: false, limit };

        await fbRequest("PUT", `${path}/${DEVICE_ID}`, { name: deviceLabel(), login_at: now, last_seen: now, version: CURRENT_VERSION });

        const after = (await fbRequest("GET", path)) || {};
        if (Object.keys(after).length > limit) {
            await fbRequest("DELETE", `${path}/${DEVICE_ID}`).catch(() => {});
            return { ok: false, limit };
        }
        return { ok: true, limit };
    }

    function claimDevice(keyName, data) {
        return claimDeviceAt(`keys/${encodeURIComponent(keyName)}/devices`, getDeviceLimit(keyName, data), (data && data.devices) || {});
    }

    async function claimAdminDevice() {
        const devs = (await fbRequest("GET", "admin_devices")) || {};
        return claimDeviceAt("admin_devices", ADMIN_MAX_DEVICES, devs);
    }

    async function logout(removeRemote = true) {
        const s = readSession();
        if (removeRemote && s) {
            try { await fbRequest("DELETE", `${sessionDevicesPath(s)}/${DEVICE_ID}`); } catch (e) {}
        }
        store.del("gvh_session");
        location.reload();
    }

    let sessionWatchTimer = null, sessionChecking = false;
    async function checkKeySession() {
        const s = readSession();
        if (sessionChecking || !s) return;
        if (document.hidden || navigator.onLine === false) return;
        sessionChecking = true;
        try {
            const path = sessionDevicesPath(s);
            let d = null, devs;
            try {
                if (s.type === "admin") {
                    devs = (await fbRequest("GET", "admin_devices")) || {};
                } else {
                    d = await fetchKeyData(s.key);
                    const exp = d && d.expire_date ? new Date(d.expire_date) : null;
                    if (!exp || isNaN(exp.getTime()) || new Date() >= exp) { logout(false); return; }
                    devs = d.devices || {};
                    const vipNow = isVipData(s.key, d);
                    if (vipNow !== IS_VIP) setVip(vipNow);
                }
            } catch (e) { return; }

            if (devs[DEVICE_ID]) {
                const last = devs[DEVICE_ID].last_seen ? new Date(devs[DEVICE_ID].last_seen).getTime() : 0;
                if (Date.now() - last > 5 * 60 * 1000 || devs[DEVICE_ID].version !== CURRENT_VERSION) {
                    fbRequest("PATCH", `${path}/${DEVICE_ID}`, { last_seen: new Date().toISOString(), version: CURRENT_VERSION }).catch(() => {});
                }
                return;
            }

            if (s.dev) {
                alert("⚠️ Thiết bị này đã bị đăng xuất (từ thiết bị khác hoặc do admin). Vui lòng đăng nhập lại.");
                logout(false);
                return;
            }

            try {
                const r = s.type === "admin" ? await claimDeviceAt(path, ADMIN_MAX_DEVICES, devs) : await claimDevice(s.key, d);
                if (r.ok) {
                    s.dev = true;
                    store.set("gvh_session", JSON.stringify(s));
                } else {
                    alert(`⚠️ Đã đủ ${r.limit} thiết bị nên thiết bị này bị đăng xuất. Hãy dùng nút "Đăng xuất tất cả thiết bị khác" ở máy đang dùng, hoặc liên hệ admin.`);
                    logout(false);
                }
            } catch (e) {}
        } finally {
            sessionChecking = false;
        }
    }

    function startSessionWatch() {
        const s = readSession();
        if (!s || sessionWatchTimer) return;
        checkKeySession();
        sessionWatchTimer = setInterval(checkKeySession, 60000);
        document.addEventListener("visibilitychange", () => { if (!document.hidden) checkKeySession(); });
        window.addEventListener("online", () => checkKeySession());
    }

    async function loadDevicesInfo() {
        const el = $("gvh-devices-info");
        if (!el) return;
        const s = readSession();
        if (!s) { el.innerHTML = ""; return; }
        el.textContent = "Đang tải danh sách thiết bị...";
        try {
            let devs, limit;
            if (s.type === "admin") {
                devs = (await fbRequest("GET", "admin_devices")) || {};
                limit = ADMIN_MAX_DEVICES;
            } else {
                const d = (await fetchKeyData(s.key)) || {};
                devs = d.devices || {};
                limit = getDeviceLimit(s.key, d);
            }
            const ids = Object.keys(devs);
            let html = `<div style="font-weight:700; margin-bottom:6px;">📱 Thiết bị đang đăng nhập: ${ids.length}/${limit}</div>`;
            ids.forEach(id => {
                const dv = devs[id] || {};
                const t = dv.last_seen ? new Date(dv.last_seen) : null;
                const timeStr = t && !isNaN(t.getTime()) ? t.toLocaleString("vi-VN") : "?";
                html += `<div style="padding:5px 0; border-top:1px solid rgba(255,255,255,0.08);">${escapeHtml(dv.name || "Thiết bị")} <span style='color:#64748b;'>• v${escapeHtml(dv.version || "cũ")}</span>${id === DEVICE_ID ? " <b style='color:#34d399;'>(thiết bị này)</b>" : ""}<br><span style="color:#94a3b8; font-size:10px;">Hoạt động gần nhất: ${escapeHtml(timeStr)}</span></div>`;
            });
            el.innerHTML = html;
        } catch (e) {
            el.textContent = "❌ Không tải được danh sách thiết bị.";
        }
    }

    async function logoutOtherDevices() {
        const s = readSession();
        const st = $("gvh-system-status");
        if (!s) {
            st.style.color = "#f87171";
            st.textContent = "⚠️ Bạn chưa đăng nhập.";
            return;
        }
        if (!confirm("Đăng xuất khỏi TẤT CẢ thiết bị khác?\nThiết bị này vẫn giữ đăng nhập. Các máy kia sẽ bị đăng xuất trong tối đa ~1 phút.")) return;
        st.style.color = "#38bdf8";
        st.textContent = "🔄 Đang đăng xuất các thiết bị khác...";
        try {
            let cur;
            if (s.type === "admin") {
                cur = (await fbRequest("GET", "admin_devices")) || {};
            } else {
                const d = await fetchKeyData(s.key);
                if (!d || !d.expire_date) throw new Error("Key không còn hợp lệ");
                cur = d.devices || {};
            }
            const now = new Date().toISOString();
            const mine = Object.assign({ login_at: now }, cur[DEVICE_ID] || {}, { name: deviceLabel(), last_seen: now, version: CURRENT_VERSION });
            await fbRequest("PUT", sessionDevicesPath(s), { [DEVICE_ID]: mine });
            s.dev = true;
            store.set("gvh_session", JSON.stringify(s));
            st.style.color = "#34d399";
            st.textContent = "✓ Đã đăng xuất tất cả thiết bị khác!";
            loadDevicesInfo();
        } catch (e) {
            st.style.color = "#f87171";
            st.textContent = "❌ Lỗi: " + e.message;
        }
    }

    function unlockUI() {
        UNLOCKED = true;
        lockScreen.style.display = "none";
        btn.style.display = "flex";
    }

    async function verifyKey() {
        const rawKey = $("gvh-lock-input").value.trim();
        const errorEl = $("gvh-lock-error");

        if (!rawKey) {
            errorEl.style.color = "#f87171";
            errorEl.textContent = "⚠️ Vui lòng nhập mã Key!";
            return;
        }

        errorEl.style.color = "#38bdf8";
        errorEl.textContent = "🔄 Đang kiểm tra Key trực tuyến...";

        try {
            if (await sha256(rawKey) === MASTER_HASH) {
                try {
                    errorEl.textContent = "🔄 Đang kiểm tra thiết bị...";
                    const claim = await claimAdminDevice();
                    if (!claim.ok) {
                        errorEl.style.color = "#f87171";
                        errorEl.textContent = `❌ Mật khẩu này đã đủ ${claim.limit}/${claim.limit} thiết bị! Hãy đăng xuất ở thiết bị khác.`;
                        return;
                    }
                } catch (e) {
                    errorEl.style.color = "#f87171";
                    errorEl.textContent = "❌ Lỗi Firebase khi kiểm tra thiết bị (kiểm tra Rules cho nhánh admin_devices)!";
                    return;
                }
                store.set("gvh_session", JSON.stringify({ type: "admin", dev: true }));
                location.reload();
                return;
            }
        } catch (e) {}

        const keyName = sanitizeKeyName(rawKey);
        try {
            const data = await fetchKeyData(keyName);
            if (!data || !data.expire_date) {
                errorEl.style.color = "#f87171";
                errorEl.textContent = "❌ Key không tồn tại hoặc không hợp lệ!";
                return;
            }

            const expireDate = new Date(data.expire_date);
            if (isNaN(expireDate.getTime())) {
                errorEl.style.color = "#f87171";
                errorEl.textContent = "❌ Key bị lỗi dữ liệu ngày hết hạn!";
                return;
            }

            if (new Date() >= expireDate) {
                errorEl.style.color = "#f87171";
                errorEl.textContent = `❌ Key này đã HẾT HẠN vào ngày ${expireDate.toLocaleDateString('vi-VN')}!`;
                return;
            }

            errorEl.style.color = "#38bdf8";
            errorEl.textContent = "🔄 Đang kiểm tra thiết bị...";
            const claim = await claimDevice(keyName, data);
            if (!claim.ok) {
                errorEl.style.color = "#f87171";
                errorEl.textContent = `❌ Key này đã đủ ${claim.limit}/${claim.limit} thiết bị! Hãy đăng xuất ở thiết bị khác hoặc liên hệ admin.`;
                return;
            }

            const vipNow = isVipData(keyName, data);
            store.set("gvh_session", JSON.stringify({ type: "key", key: keyName, dev: true, vip: vipNow }));
            unlockUI();
            setVip(vipNow);
            startSessionWatch();
            alert(`🔓 Mở khóa thành công!${vipNow ? "\n⭐ Key VIP: bạn có nút 🎯 Tự chọn." : ""}\nHạn sử dụng Key của bạn đến: ${expireDate.toLocaleDateString('vi-VN')} ${expireDate.toLocaleTimeString('vi-VN')}`);
        } catch (e) {
            errorEl.style.color = "#f87171";
            errorEl.textContent = "❌ Lỗi kết nối đến Firebase, thử lại sau!";
        }
    }

    if (UNLOCKED) {
        lockScreen.style.display = "none";
        btn.style.display = "flex";
        startSessionWatch();
    } else {
        lockScreen.style.display = "flex";
        btn.style.display = "none";
    }

    $("gvh-lock-btn").onclick = verifyKey;
    $("gvh-lock-input").addEventListener("keydown", e => { if (e.key === "Enter") verifyKey(); });
    const confirmLogout = () => {
        if (confirm("Đăng xuất khỏi thiết bị này? Bạn sẽ cần nhập lại Key.")) logout();
    };
    $("gvh-logout").onclick = confirmLogout;
    $("gvh-logout-others").onclick = logoutOtherDevices;
    $("gvh-logout-head").onclick = confirmLogout;

    // CÁC HÀM XỬ LÝ ADMIN KEY FIREBASE
    if (isAdmin) {
        $("gvh-admin-create-btn").onclick = () => {
            const keyName = sanitizeKeyName($("gvh-admin-keyname").value);
            const days = parseInt($("gvh-admin-days").value, 10) || 30;
            const maxDev = getDeviceLimit(keyName, { max_devices: parseInt($("gvh-admin-maxdev").value, 10) || DEFAULT_MAX_DEVICES });
            const makeVip = $("gvh-admin-tier").value === "vip" || FORCED_VIP_KEYS.includes(String(keyName).toLowerCase());
            const statusEl = $("gvh-admin-status");

            if (!keyName) {
                statusEl.style.color = "#f87171";
                statusEl.textContent = "⚠️ Vui lòng nhập Tên Key!";
                return;
            }

            const expireDate = new Date();
            expireDate.setDate(expireDate.getDate() + days);

            gmx({
                method: "PUT",
                url: `${FIREBASE_URL}/keys/${encodeURIComponent(keyName)}.json`,
                headers: { "Content-Type": "application/json" },
                data: JSON.stringify({
                    expire_date: expireDate.toISOString(),
                    created_at: new Date().toISOString(),
                    days_valid: days,
                    max_devices: maxDev,
                    vip: makeVip
                }),
                onerror: function () {
                    statusEl.style.color = "#f87171";
                    statusEl.textContent = "❌ Lỗi mạng khi tạo Key!";
                },
                onload: function (res) {
                    if (res.status < 200 || res.status >= 300) {
                        statusEl.style.color = "#f87171";
                        statusEl.textContent = "❌ Không tạo được Key (kiểm tra Firebase Rules)!";
                        return;
                    }
                    statusEl.style.color = "#34d399";
                    statusEl.textContent = `✓ Đã tạo Key ${makeVip ? "⭐ VIP " : ""}[${keyName}] thành công (${days} ngày, tối đa ${maxDev} thiết bị)!`;
                    $("gvh-admin-keyname").value = "";
                    loadKeyList();
                }
            });
        };

        function loadKeyList() {
            const container = $("gvh-admin-key-list");
            container.innerHTML = "Đang tải danh sách...";

            gmx({
                method: "GET",
                url: `${FIREBASE_URL}/keys.json`,
                onerror: function () { container.innerHTML = "<div style='color:#f87171;'>❌ Lỗi mạng, bấm Làm mới để thử lại.</div>"; },
                ontimeout: function () { container.innerHTML = "<div style='color:#f87171;'>❌ Quá thời gian chờ, bấm Làm mới để thử lại.</div>"; },
                onload: function (res) {
                    let data;
                    try { data = JSON.parse(res.responseText); } catch (e) { container.innerHTML = "<div style='color:#f87171;'>❌ Dữ liệu lỗi, thử lại.</div>"; return; }
                    if (!data || typeof data !== "object") {
                        container.innerHTML = "<div style='color:#94a3b8;'>Chưa có Key nào được tạo.</div>";
                        return;
                    }

                    let html = "";
                    const now = new Date();

                    for (const k of Object.keys(data)) {
                        const rec = data[k] || {};
                        const exp = new Date(rec.expire_date);
                        const isExpired = isNaN(exp.getTime()) || now > exp;
                        const used = rec.devices ? Object.keys(rec.devices).length : 0;
                        const limit = getDeviceLimit(k, rec);
                        const forced = !!FORCED_DEVICE_LIMITS[String(k).toLowerCase()];
                        const vipOn = isVipData(k, rec);
                        html += `
                            <div style="background:rgba(15,23,42,0.6); padding:8px; border-radius:8px; margin-bottom:6px;">
                                <div style="display:flex; justify-content:space-between; align-items:center; gap:6px;">
                                    <div>
                                        <b style="color:${isExpired ? '#f87171' : '#38bdf8'};">${escapeHtml(k)}</b>${vipOn ? ' <span style="color:#fbbf24; font-size:10px; font-weight:800;">⭐ VIP</span>' : ''}<br>
                                        <span style="color:#94a3b8; font-size:10px;">Hạn: ${isNaN(exp.getTime()) ? 'Lỗi ngày' : exp.toLocaleDateString('vi-VN')} (${isExpired ? 'Hết hạn' : 'Đang chạy'}) • 📱 ${used}/${limit}${forced ? ' 🔒' : ''} • 🏷 ${escapeHtml(keyVersions(rec))}</span>
                                    </div>
                                    <button class="gvh-del-key-btn" data-key="${escapeHtml(k)}" style="background:#ef4444; border:none; color:white; padding:4px 8px; border-radius:6px; cursor:pointer;">Xóa</button>
                                </div>
                                <div style="display:flex; flex-wrap:wrap; gap:6px; margin-top:6px;">
                                    <button class="gvh-vip-key-btn" data-key="${escapeHtml(k)}" data-vip="${vipOn ? '1' : '0'}" style="flex:1 1 45%; background:${vipOn ? '#64748b' : '#d97706'}; border:none; color:white; padding:4px 8px; border-radius:6px; cursor:pointer; font-size:11px;">${vipOn ? '⭐ Tắt VIP' : '⭐ Bật VIP'}</button>
                                    <button class="gvh-ext-key-btn" data-key="${escapeHtml(k)}" style="flex:1 1 45%; background:#059669; border:none; color:white; padding:4px 8px; border-radius:6px; cursor:pointer; font-size:11px;">⏳ Gia hạn</button>
                                    <button class="gvh-lim-key-btn" data-key="${escapeHtml(k)}" data-limit="${limit}" style="flex:1 1 45%; background:#2563eb; border:none; color:white; padding:4px 8px; border-radius:6px; cursor:pointer; font-size:11px;">⚙ Sửa giới hạn</button>
                                    <button class="gvh-kick-key-btn" data-key="${escapeHtml(k)}" style="flex:1 1 45%; background:#f59e0b; border:none; color:white; padding:4px 8px; border-radius:6px; cursor:pointer; font-size:11px;">📵 Đăng xuất hết</button>
                                </div>
                            </div>
                        `;
                    }
                    container.innerHTML = html;
                    renderVersionStats(data);

                    container.querySelectorAll(".gvh-del-key-btn").forEach(btnDel => {
                        btnDel.onclick = (e) => {
                            const keyToDelete = e.currentTarget.getAttribute("data-key");
                            if (confirm(`Bạn có chắc muốn xóa Key: ${keyToDelete}?`)) {
                                gmx({
                                    method: "DELETE",
                                    url: `${FIREBASE_URL}/keys/${encodeURIComponent(keyToDelete)}.json`,
                                    onload: function () { loadKeyList(); }
                                });
                            }
                        };
                    });

                    container.querySelectorAll(".gvh-lim-key-btn").forEach(btnLim => {
                        btnLim.onclick = (e) => {
                            const k = e.currentTarget.getAttribute("data-key");
                            const cur = e.currentTarget.getAttribute("data-limit");
                            const fixed = FORCED_DEVICE_LIMITS[String(k).toLowerCase()];
                            if (fixed) { alert(`Key ${k} luôn cố định tối đa ${fixed} thiết bị, không thể sửa.`); return; }
                            const v = prompt(`Số thiết bị tối đa cho Key "${k}":`, cur);
                            if (v === null) return;
                            const n = parseInt(v, 10);
                            if (!(n >= 1 && n <= 100)) { alert("Số thiết bị phải từ 1 đến 100!"); return; }
                            fbRequest("PUT", `keys/${encodeURIComponent(k)}/max_devices`, n)
                                .then(loadKeyList)
                                .catch(() => alert("❌ Lỗi mạng khi sửa giới hạn!"));
                        };
                    });

                    container.querySelectorAll(".gvh-vip-key-btn").forEach(btnVip => {
                        btnVip.onclick = (e) => {
                            const k = e.currentTarget.getAttribute("data-key");
                            const on = e.currentTarget.getAttribute("data-vip") === "1";
                            if (FORCED_VIP_KEYS.includes(String(k).toLowerCase())) { alert(`Key ${k} luôn là VIP, không thể tắt.`); return; }
                            if (!confirm(on ? `Tắt VIP của Key "${k}"? Key sẽ mất nút 🎯 Tự chọn.` : `Bật VIP cho Key "${k}"?`)) return;
                            fbRequest("PUT", `keys/${encodeURIComponent(k)}/vip`, !on)
                                .then(loadKeyList)
                                .catch(() => alert("❌ Không đổi được cấp VIP (kiểm tra mạng / Firebase Rules)!"));
                        };
                    });

                    container.querySelectorAll(".gvh-ext-key-btn").forEach(btnExt => {
                        btnExt.onclick = async (e) => {
                            const k = e.currentTarget.getAttribute("data-key");
                            const v = prompt(`Gia hạn thêm bao nhiêu ngày cho Key "${k}"?`, "30");
                            if (v === null) return;
                            const n = parseInt(v, 10);
                            if (!(n >= 1 && n <= 3650)) { alert("Số ngày phải từ 1 đến 3650!"); return; }
                            try {
                                const cur = await fbRequest("GET", `keys/${encodeURIComponent(k)}/expire_date`);
                                const curD = cur ? new Date(cur) : null;
                                const base = (curD && !isNaN(curD.getTime()) && curD > new Date()) ? curD : new Date();
                                base.setDate(base.getDate() + n);
                                await fbRequest("PUT", `keys/${encodeURIComponent(k)}/expire_date`, base.toISOString());
                                loadKeyList();
                            } catch (err) { alert("❌ Không gia hạn được Key (kiểm tra mạng / Firebase Rules)!"); }
                        };
                    });

                    container.querySelectorAll(".gvh-kick-key-btn").forEach(btnKick => {
                        btnKick.onclick = (e) => {
                            const k = e.currentTarget.getAttribute("data-key");
                            if (!confirm(`Đăng xuất TẤT CẢ thiết bị đang dùng Key "${k}"?`)) return;
                            fbRequest("DELETE", `keys/${encodeURIComponent(k)}/devices`)
                                .then(loadKeyList)
                                .catch(() => alert("❌ Lỗi mạng khi đăng xuất thiết bị!"));
                        };
                    });
                }
            });
        }

        $("gvh-admin-refresh-btn").onclick = loadKeyList;
    }

    // CHUYỂN TAB CƠ BẢN
    document.querySelectorAll(".gvh-tab-btn").forEach(btnTab => {
        btnTab.onclick = () => {
            document.querySelectorAll(".gvh-tab-btn").forEach(b => b.classList.remove("active"));
            document.querySelectorAll(".gvh-tab-content").forEach(c => c.classList.remove("active"));
            btnTab.classList.add("active");
            const target = $(btnTab.dataset.tab);
            if (target) target.classList.add("active");
            if (btnTab.dataset.tab === "tab-notes") renderNotes();
            if (btnTab.dataset.tab === "tab-settings") loadDevicesInfo();
            if (btnTab.dataset.tab === "tab-admin" && isAdmin) loadKeyList();
        };
    });

    function renderNotes() {
        const container = $("gvh-notes-container");
        if (NOTES.length === 0) {
            container.innerHTML = `<div style="text-align:center; color:#94a3b8; margin-top:50px; font-size:13.5px;">Chưa có ghi chú nào.<br>Hãy thêm công thức hoặc đáp án ở khung bên dưới nhé!</div>`;
            return;
        }

        container.innerHTML = NOTES.map((note, index) => `
            <div class="gvh-note-card" data-index="${index}" style="animation-delay:${Math.min(index, 8) * 45}ms">
                <div class="gvh-note-text">${note.pinned
                    ? escapeHtml(note.text).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline;">$1</a>')
                    : escapeHtml(note.text)}</div>
                <div class="gvh-note-footer">
                    <span class="gvh-note-time">${escapeHtml(String(note.time))}</span>
                    <div class="gvh-note-actions">
                        <button class="gvh-copy-btn" data-index="${index}" title="Sao chép">📋 Copy</button>
                        ${note.pinned ? "" : `<button class="gvh-del-btn" data-index="${index}" title="Xóa">🗑 Xóa</button>`}
                    </div>
                </div>
            </div>
        `).join("");

        container.querySelectorAll(".gvh-copy-btn").forEach(btnCopy => {
            btnCopy.onclick = (e) => {
                const idx = parseInt(e.currentTarget.getAttribute("data-index"), 10);
                if (navigator.clipboard && NOTES[idx]) navigator.clipboard.writeText(NOTES[idx].text);
                const status = $("gvh-status");
                status.textContent = "✓ Đã copy ghi chú vào clipboard!";
                setTimeout(() => status.textContent = "", 2000);
            };
        });

        container.querySelectorAll(".gvh-del-btn").forEach(btnDel => {
            btnDel.onclick = (e) => {
                const idx = parseInt(e.currentTarget.getAttribute("data-index"), 10);
                if (!NOTES[idx] || NOTES[idx].pinned) return;
                const card = e.currentTarget.closest(".gvh-note-card");
                if (card) card.classList.add("gvh-note-out");
                setTimeout(() => {
                    NOTES.splice(idx, 1);
                    saveJSON("gvh_notes", NOTES);
                    renderNotes();
                    const status = $("gvh-status");
                    status.textContent = "🗑 Đã xóa ghi chú!";
                    setTimeout(() => status.textContent = "", 2000);
                }, card ? 220 : 0);
            };
        });
    }

    $("gvh-add-note-btn").onclick = () => {
        const text = $("gvh-new-note").value.trim();
        if (!text) return;
        const now = new Date();
        const timeStr = `${now.getHours().toString().padStart(2,'0')}:${now.getMinutes().toString().padStart(2,'0')} - ${now.getDate()}/${now.getMonth()+1}`;
        const pinnedCount = NOTES.filter(n => n && n.pinned).length;
        NOTES.splice(pinnedCount, 0, { text, time: timeStr });
        saveJSON("gvh_notes", NOTES);
        $("gvh-new-note").value = "";
        renderNotes();
    };

    function makeDraggable(element, handle) {
        let isDragging = false, hasMoved = false;
        let startX, startY, initialX, initialY, dx = 0, dy = 0, raf = 0;
        const isPanel = element === panel;
        handle.style.touchAction = "none";

        // Khung chính kéo bằng thuộc tính translate (chạy trên GPU, không bố cục lại mỗi lần di chuột);
        // nút nổi nhỏ nên vẫn dùng left/top nhưng gom theo từng khung hình.
        const apply = () => {
            raf = 0;
            if (isPanel) element.style.translate = dx + "px " + dy + "px";
            else { element.style.left = (initialX + dx) + "px"; element.style.top = (initialY + dy) + "px"; }
        };

        handle.addEventListener("pointerdown", (e) => {
            if (e.pointerType === "mouse" && e.button !== 0) return;
            if (e.target.closest('button, select, input, textarea, #gvh-shortcut-recorder, .gvh-tab-btn, .gvh-tab-content')) return;

            isDragging = true;
            hasMoved = false;
            dx = 0; dy = 0;
            startX = e.clientX;
            startY = e.clientY;

            const rect = element.getBoundingClientRect();
            const unscaledLeft = Math.round(rect.left + (rect.width - element.offsetWidth) / 2);
            const unscaledTop = Math.round(rect.top + (rect.height - element.offsetHeight) / 2);

            element.style.right = "auto";
            element.style.bottom = "auto";
            element.style.left = unscaledLeft + "px";
            element.style.top = unscaledTop + "px";

            initialX = unscaledLeft;
            initialY = unscaledTop;
            if (isPanel) element.classList.add("gvh-dragging");

            try { handle.setPointerCapture(e.pointerId); } catch (err) {}
        });

        handle.addEventListener("pointermove", (e) => {
            if (!isDragging) return;
            dx = e.clientX - startX;
            dy = e.clientY - startY;
            if (Math.abs(dx) > 3 || Math.abs(dy) > 3) hasMoved = true;
            if (!raf) raf = requestAnimationFrame(apply);
        });

        const endDrag = (e) => {
            if (!isDragging) return;
            isDragging = false;
            if (raf) { cancelAnimationFrame(raf); raf = 0; }
            if (isPanel) {
                // chốt vị trí thật (left/top), giữ khung nằm trong màn hình
                const w = element.offsetWidth, h = element.offsetHeight;
                const nx = Math.round(Math.max(8, Math.min(initialX + dx, window.innerWidth - w - 8)));
                const ny = Math.round(Math.max(8, Math.min(initialY + dy, window.innerHeight - h - 8)));
                element.style.left = nx + "px";
                element.style.top = ny + "px";
                element.style.translate = "none";
                element.classList.remove("gvh-dragging");
            } else apply();
            try { handle.releasePointerCapture(e.pointerId); } catch (err) {}
        };
        handle.addEventListener("pointerup", endDrag);
        handle.addEventListener("pointercancel", endDrag);

        return () => hasMoved;
    }

    const checkBtnMoved = makeDraggable(btn, btn);
    makeDraggable(panel, $("gvh-header"));


    // ===== Kéo 4 cạnh / 4 góc để đổi kích cỡ khung (nhớ kích cỡ; bấm đúp vào cạnh/góc để về mặc định) =====
    (() => {
        const MIN_W = 340, MIN_H = 380, KEY = "gvh_panel_size";
        const curScale = () => parseFloat(PANEL_SCALE) || 1;
        const applySize = (w, h) => { panel.classList.add("gvh-custom-size"); panel.style.width = w + "px"; panel.style.height = h + "px"; };
        try {
            const sz = JSON.parse(store.get(KEY, "null"));
            if (sz && sz.w >= MIN_W && sz.h >= MIN_H) applySize(Math.min(sz.w, Math.max(MIN_W, window.innerWidth - 16)), Math.min(sz.h, Math.max(MIN_H, window.innerHeight - 16)));
        } catch (e) {}

        const attach = (h, d) => {
            let start = null, raf = 0, last = null;
            const frame = () => {
                raf = 0;
                if (!start || !last) return;
                const dx = last.clientX - start.x, dy = last.clientY - start.y, s = start.s;
                const VM = 8, minVw = MIN_W * s, minVh = MIN_H * s;
                let vl = start.vl, vt = start.vt, vr = start.vr, vb = start.vb;
                if (d.includes("e")) vr = Math.min(start.vr + dx, window.innerWidth - VM);
                if (d.includes("w")) vl = Math.max(start.vl + dx, VM);
                if (d.includes("s")) vb = Math.min(start.vb + dy, window.innerHeight - VM);
                if (d.includes("n")) vt = Math.max(start.vt + dy, VM);
                if (vr - vl < minVw) { if (d.includes("w")) vl = vr - minVw; else vr = vl + minVw; }
                if (vb - vt < minVh) { if (d.includes("n")) vt = vb - minVh; else vb = vt + minVh; }
                const W = Math.round((vr - vl) / s), H = Math.round((vb - vt) / s);
                // đổi toạ độ nhìn thấy -> toạ độ bố cục (khung có thể đang thu/phóng quanh tâm)
                const L = Math.round(vl - W * (1 - s) / 2), T = Math.round(vt - H * (1 - s) / 2);
                panel.style.width = W + "px"; panel.style.height = H + "px";
                panel.style.left = L + "px"; panel.style.top = T + "px";
            };
            h.addEventListener("pointerdown", (e) => {
                if (e.pointerType === "mouse" && e.button !== 0) return;
                e.preventDefault(); e.stopPropagation();
                const r = panel.getBoundingClientRect();
                start = { x: e.clientX, y: e.clientY, vl: r.left, vt: r.top, vr: r.right, vb: r.bottom, s: curScale() };
                panel.style.right = "auto"; panel.style.bottom = "auto"; panel.style.translate = "none";
                panel.classList.add("gvh-resizing", "gvh-custom-size");
                h.classList.add("gvh-rz-active");
                try { h.setPointerCapture(e.pointerId); } catch (err) {}
            });
            h.addEventListener("pointermove", (e) => { if (!start) return; last = e; if (!raf) raf = requestAnimationFrame(frame); });
            const reset = () => {                              // về kích cỡ mặc định
                panel.style.width = ""; panel.style.height = ""; panel.classList.remove("gvh-custom-size");
                store.set(KEY, "null");
            };
            let lastTap = 0;
            const end = (e) => {
                if (!start) return;
                if (raf) { cancelAnimationFrame(raf); raf = 0; frame(); }
                const tapped = !last || (Math.abs(last.clientX - start.x) + Math.abs(last.clientY - start.y) < 4);
                start = null; last = null;
                panel.classList.remove("gvh-resizing"); h.classList.remove("gvh-rz-active");
                try { h.releasePointerCapture(e.pointerId); } catch (err) {}
                if (tapped) {                                    // bấm đúp (2 lần chạm nhanh) vào cạnh/góc -> về mặc định
                    const now = Date.now();
                    if (now - lastTap < 420) { lastTap = 0; reset(); return; }
                    lastTap = now;
                }
                store.set(KEY, JSON.stringify({ w: panel.offsetWidth, h: panel.offsetHeight }));
            };
            h.addEventListener("pointerup", end);
            h.addEventListener("pointercancel", end);
            h.addEventListener("dblclick", reset);
        };
        ["n", "s", "e", "w", "ne", "nw", "se", "sw"].forEach(d => {
            const h = document.createElement("div");
            h.className = "gvh-rz gvh-rz-" + d;
            h.title = "Kéo để đổi kích cỡ (bấm đúp: về mặc định)";
            panel.appendChild(h);
            attach(h, d);
        });
        // cửa sổ trình duyệt nhỏ lại -> khung không tràn ra ngoài
        window.addEventListener("resize", () => {
            if (!panel.classList.contains("gvh-custom-size")) return;
            const s = curScale();
            const maxW = Math.max(MIN_W, Math.floor((window.innerWidth - 16) / s)), maxH = Math.max(MIN_H, Math.floor((window.innerHeight - 16) / s));
            if (panel.offsetWidth > maxW) panel.style.width = maxW + "px";
            if (panel.offsetHeight > maxH) panel.style.height = maxH + "px";
        });
    })();

    // Mở xong thì chốt trạng thái (bỏ animation) để chữ được vẽ sắc nét; đóng lại thì bỏ chốt
    panel.addEventListener("animationend", (e) => {
        if (e.target === panel && e.animationName === "gvhFadeInUp" && panel.classList.contains("gvh-show")) panel.classList.add("gvh-settled");
    });
    new MutationObserver(() => {
        if (!panel.classList.contains("gvh-show") && panel.classList.contains("gvh-settled")) panel.classList.remove("gvh-settled");
    }).observe(panel, { attributes: true, attributeFilter: ["class"] });

    function togglePanel() {
        if (!UNLOCKED) return;
        if (panel.classList.contains("gvh-show")) {
            btn.classList.remove("gvh-open");
            panel.classList.remove("gvh-show");
            panel.classList.add("gvh-hide");
            setTimeout(() => {
                if (panel.classList.contains("gvh-hide")) panel.style.display = "none";
            }, 250);
        } else {
            const btnRect = btn.getBoundingClientRect();
            panel.style.display = "flex";
            const pw = panel.offsetWidth, ph = panel.offsetHeight;
            let targetLeft = btnRect.right - pw;
            let targetTop = btnRect.top - ph - 12;
            targetLeft = Math.max(8, Math.min(targetLeft, window.innerWidth - pw - 8));
            targetTop = Math.max(8, Math.min(targetTop, window.innerHeight - ph - 8));

            panel.style.left = Math.round(targetLeft) + "px";
            panel.style.top = Math.round(targetTop) + "px";
            panel.style.bottom = "auto";
            panel.style.right = "auto";

            panel.classList.remove("gvh-hide");
            void panel.offsetWidth;
            btn.classList.add("gvh-open");
            panel.classList.add("gvh-show");
        }
    }

    btn.onclick = () => {
        if (checkBtnMoved()) return;
        togglePanel();
    };

    document.addEventListener("keydown", (e) => {
        if (!UNLOCKED) return;
        if (recorder.classList.contains("recording")) return;

        const sc = TOGGLE_SHORTCUT;
        const matchCode = sc.code || "Space";
        const needCtrl = sc.ctrl !== undefined ? sc.ctrl : true;
        const needAlt = sc.alt || false;
        const needShift = sc.shift || false;

        if (e.code === matchCode && e.ctrlKey === needCtrl && e.altKey === needAlt && e.shiftKey === needShift) {
            e.preventDefault();
            togglePanel();
        }
    });

    function escapeHtml(str) {
        return String(str).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
    }

    // ===== Chuyển LaTeX -> chữ dễ đọc =====
    const LATEX_SYMBOLS = {
        times: "×", cdot: "·", div: "÷", pm: "±", mp: "∓", le: "≤", leq: "≤", leqslant: "≤", ge: "≥", geq: "≥", geqslant: "≥",
        ne: "≠", neq: "≠", approx: "≈", equiv: "≡", sim: "∼", cong: "≅", propto: "∝", ll: "≪", gg: "≫",
        to: "→", rightarrow: "→", leftarrow: "←", longrightarrow: "⟶", longleftarrow: "⟵", mapsto: "↦",
        Rightarrow: "⇒", Leftarrow: "⇐", Leftrightarrow: "⇔", leftrightarrow: "↔", implies: "⇒", iff: "⇔",
        Longrightarrow: "⟹", Longleftrightarrow: "⟺", uparrow: "↑", downarrow: "↓",
        pi: "π", alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", varepsilon: "ε", zeta: "ζ", eta: "η",
        theta: "θ", vartheta: "ϑ", iota: "ι", kappa: "κ", lambda: "λ", mu: "μ", nu: "ν", xi: "ξ", rho: "ρ",
        sigma: "σ", tau: "τ", upsilon: "υ", varphi: "φ", phi: "φ", chi: "χ", psi: "ψ", omega: "ω",
        Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Xi: "Ξ", Pi: "Π", Sigma: "Σ", Phi: "Φ", Psi: "Ψ", Omega: "Ω",
        infty: "∞", circ: "°", degree: "°", angle: "góc ", measuredangle: "góc ", sphericalangle: "góc ",
        triangle: "△", square: "□", perp: "⊥", parallel: "∥", bot: "⊥",
        in: "∈", notin: "∉", ni: "∋", cup: "∪", cap: "∩", subset: "⊂", subseteq: "⊆", supset: "⊃", supseteq: "⊇",
        setminus: "∖", emptyset: "∅", varnothing: "∅", forall: "∀", exists: "∃", neg: "¬", lnot: "¬", land: "∧", lor: "∨",
        wedge: "∧", vee: "∨", because: "∵", therefore: "∴", partial: "∂", nabla: "∇", star: "★",
        sum: "∑", prod: "∏", int: "∫", oint: "∮", dots: "…", ldots: "…", cdots: "⋯", vdots: "⋮", ddots: "⋱",
        lt: "<", gt: ">", mid: "|", vert: "|", lvert: "|", rvert: "|", Vert: "‖", lVert: "‖", rVert: "‖",
        lfloor: "⌊", rfloor: "⌋", lceil: "⌈", rceil: "⌉", langle: "⟨", rangle: "⟩",
        quad: " ", qquad: "  ", newline: "\n", ell: "ℓ", hbar: "ħ", prime: "′",
        bmod: " mod ", mod: " mod "
    };
    const LATEX_REMOVE = /^(?:displaystyle|textstyle|scriptstyle|scriptscriptstyle|limits|nolimits|nonumber|notag|hline|noindent|centering|hfill|vfill|smallskip|medskip|bigskip|allowbreak|relax|strut|mathstrut|protect|middle)$/;
    const BB_MAP = { R: "ℝ", N: "ℕ", Z: "ℤ", Q: "ℚ", C: "ℂ", P: "ℙ", H: "ℍ" };
    const SUP_MAP = { "0":"⁰","1":"¹","2":"²","3":"³","4":"⁴","5":"⁵","6":"⁶","7":"⁷","8":"⁸","9":"⁹","+":"⁺","-":"⁻","(":"⁽",")":"⁾","=":"⁼","n":"ⁿ","i":"ⁱ" };
    const SUB_MAP = { "0":"₀","1":"₁","2":"₂","3":"₃","4":"₄","5":"₅","6":"₆","7":"₇","8":"₈","9":"₉","+":"₊","-":"₋","(":"₍",")":"₎","=":"₌","a":"ₐ","e":"ₑ","h":"ₕ","i":"ᵢ","j":"ⱼ","k":"ₖ","l":"ₗ","m":"ₘ","n":"ₙ","o":"ₒ","p":"ₚ","r":"ᵣ","s":"ₛ","t":"ₜ","u":"ᵤ","v":"ᵥ","x":"ₓ" };
    const OB = "\u0007", CB = "\u0008", CELL_SEP = "\u2003";

    function mapScript(str, map, fallback) {
        let out = "";
        for (const ch of str) {
            if (!(ch in map)) return fallback + (str.length > 1 ? "(" + str + ")" : str);
            out += map[ch];
        }
        return out;
    }

    function readBraceGroup(s, i) {
        let depth = 0;
        for (let j = i; j < s.length; j++) {
            if (s[j] === "{") depth++;
            else if (s[j] === "}") { depth--; if (depth === 0) return [s.slice(i + 1, j), j + 1]; }
        }
        return null;
    }

    function readArg(s, i) {
        while (i < s.length && /\s/.test(s[i])) i++;
        if (i >= s.length) return null;
        if (s[i] === "{") return readBraceGroup(s, i);
        if (s[i] === "\\") { const m = /^\\(?:[A-Za-z]+|.)/.exec(s.slice(i)); return m ? [m[0], i + m[0].length] : null; }
        return [s[i], i + 1];
    }

    function replaceCmd(s, names, n, fn, allowOpt) {
        const re = new RegExp("\\\\(?:" + names + ")(?![A-Za-z])");
        for (let g = 0; g < 80; g++) {
            const m = re.exec(s);
            if (!m) break;
            let i = m.index + m[0].length, opt = null;
            if (allowOpt) {
                let k = i; while (k < s.length && /[ \t]/.test(s[k])) k++;
                if (s[k] === "[") { const j = s.indexOf("]", k); if (j > 0) { opt = s.slice(k + 1, j); i = j + 1; } }
            }
            const args = [];
            for (let a = 0; a < n; a++) {
                const r = readArg(s, i);
                if (!r) break;
                args.push(r[0]); i = r[1];
            }
            if (args.length < n) { s = s.slice(0, m.index) + s.slice(m.index + m[0].length); continue; }
            s = s.slice(0, m.index) + fn(args, opt) + s.slice(i);
        }
        return s;
    }

    function envToText(name, body) {
        const base = name.replace(/\*$/, "");
        if (/^(?:array|tabular|tabularx)$/.test(base)) body = body.replace(/^\s*\{[^{}]*\}/, "");
        body = body.replace(/\\(?:hline|midrule|toprule|bottomrule)/g, "");
        const rows = body.split(/\\\\(?:\s*\[[^\]]*\])?/).map(r => r.trim()).filter(Boolean)
            .map(r => r.split("&").map(c => L(c, true).trim()));
        const brackets = { pmatrix: ["(", ")"], bmatrix: ["[", "]"], Bmatrix: [OB, CB], vmatrix: ["|", "|"], Vmatrix: ["‖", "‖"] };
        if (base === "cases" || base === "dcases") return rows.map(r => OB + " " + r.join(CELL_SEP)).join("\n");
        if (brackets[base]) return rows.map(r => brackets[base][0] + " " + r.join(CELL_SEP) + " " + brackets[base][1]).join("\n");
        if (/^(?:matrix|smallmatrix)$/.test(base)) return rows.map(r => r.join(CELL_SEP)).join("\n");
        if (/^(?:array|tabular|tabularx)$/.test(base)) return rows.map(r => r.join(" | ")).join("\n");
        return rows.map(r => r.join(" ")).join("\n");
    }

    function convertEnvs(s) {
        const re = /\\begin\{([A-Za-z]+\*?)\}((?:(?!\\begin\{)[\s\S])*?)\\end\{\1\}/;
        for (let g = 0; g < 40; g++) {
            const m = re.exec(s);
            if (!m) break;
            s = s.slice(0, m.index) + envToText(m[1], m[2]) + s.slice(m.index + m[0].length);
        }
        return s.replace(/\\(?:begin|end)\s*\{[^{}]*\}(?:\s*\{[^{}]*\})?/g, "");
    }

    function L(s, math) {
        s = s.replace(/\\(?:left|right)\s*\./g, "");
        s = s.replace(/\\(?:left|right|bigl|bigr|Bigl|Bigr|biggl|biggr|Biggl|Biggr|bigg|Bigg|big|Big)(?![A-Za-z])\s*/g, "");
        s = convertEnvs(s);

        s = s.replace(/\\(?:textcolor|colorbox)\s*\{[^{}]*\}\s*/g, "\\text");
        s = s.replace(/\\(?:color|hspace\*?|vspace\*?|phantom|hphantom|vphantom|label|tag|ref|eqref)\s*\{[^{}]*\}/g, "");
        s = s.replace(/\\not\s*=/g, "≠").replace(/\\not\s*\\in(?![A-Za-z])/g, "∉").replace(/\\not(?![A-Za-z])/g, "");
        s = s.replace(/\\pmod\s*\{([^{}]*)\}/g, " (mod $1)");

        s = replaceCmd(s, "mathbb", 1, a => { const t = a[0].trim(); return BB_MAP[t] || L(t, false); });
        s = replaceCmd(s, "text|textbf|textit|textrm|textsf|texttt|textnormal|mathbf|mathrm|mathit|mathsf|mathtt|mathcal|mathscr|mathfrak|operatorname|mbox|boldsymbol|bm|pmb|emph|overline|underline|bar|cancel|bcancel|xcancel|sout|underbrace|overbrace", 1, a => L(a[0], false));
        s = replaceCmd(s, "boxed", 1, a => "[" + L(a[0], false) + "]");

        s = s.replace(/\\(?:widehat|hat)\s*\{([^{}]*)\}/g, (m, c, off, str) => (/[Gg]óc\s*\$?\s*$/.test(str.slice(Math.max(0, off - 8), off)) ? c : "góc " + c));
        s = s.replace(/\\(?:overrightarrow|overleftrightarrow|vec)\s*\{([^{}]*)\}/g, "vectơ $1");

        const wrap = x => /^[\p{L}\p{N}.,°×₀-₉⁰-⁹]+$/u.test(x) ? x : "(" + x + ")";
        s = replaceCmd(s, "dfrac|tfrac|cfrac|frac", 2, a => wrap(L(a[0], math)) + "/" + wrap(L(a[1], math)));
        s = replaceCmd(s, "dbinom|tbinom|binom", 2, a => "C(" + L(a[0], math) + ", " + L(a[1], math) + ")");
        s = replaceCmd(s, "overset|underset|stackrel", 2, a => L(a[1], false));
        s = replaceCmd(s, "xrightarrow|xleftarrow", 1, a => "→(" + L(a[0], false) + ")");
        s = replaceCmd(s, "sqrt", 1, (a, opt) => {
            const t = L(a[0], math);
            return (opt ? mapScript(opt.trim(), SUP_MAP, "^") : "") + "√" + (/^[\p{L}\p{N}.]+$/u.test(t) ? t : "(" + t + ")");
        }, true);

        s = s.replace(/\\\\(?=\S)/g, math ? "\n" : "\\\\");
        s = s.replace(/\\([A-Za-z]+)/g, (m, w) => (w in LATEX_SYMBOLS) ? LATEX_SYMBOLS[w] : (LATEX_REMOVE.test(w) ? "" : w));
        s = s.replace(/\\\|/g, "‖").replace(/\\[,;:! ]/g, " ").replace(/\\([{}%_&#$])/g, (m, c) => c === "{" ? OB : c === "}" ? CB : c);

        if (math) {
            s = s.replace(/\^\s*\{?\s*°\s*\}?/g, "°");
            s = s.replace(/\^\s*\{([^{}]*)\}|\^\s*([A-Za-z0-9+\-])/g, (m, a, b) => mapScript(a !== undefined ? a : b, SUP_MAP, "^"));
            s = s.replace(/_\s*\{([^{}]*)\}|_\s*([A-Za-z0-9])/g, (m, a, b) => mapScript(a !== undefined ? a : b, SUB_MAP, "_"));
            s = s.replace(/\\\\/g, "\n").replace(/&/g, " ").replace(/[{}]/g, "");
            s = s.replace(/[ \t]{2,}/g, " ").replace(/ *\n */g, "\n").trim();
        }
        return s;
    }

    function latexToText(s, math) {
        s = s.replace(/\\\{/g, OB).replace(/\\\}/g, CB);
        return L(s, math).split(OB).join("{").split(CB).join("}");
    }

    function formatMessageTextCore(text) {
        let raw = String(text);
        const stash = [];
        const keep = html => { stash.push(html); return "\u0001" + (stash.length - 1) + "\u0002"; };
        const keepBlock = html => { stash.push(html); return "\u0001B" + (stash.length - 1) + "\u0002"; };
        const blockStyle = "background:rgba(15,23,42,0.7); padding:10px; margin:8px 0; border-radius:10px; color:#7dd3fc; border:1px solid rgba(255,255,255,0.08); overflow-x:auto; max-width:100%; box-sizing:border-box;";
        const inlineStyle = "background:rgba(15,23,42,0.7); padding:2px 6px; border-radius:6px; color:#7dd3fc; border:1px solid rgba(255,255,255,0.08);";
        const mathBlockHtml = c => `<div style="${blockStyle}">${escapeHtml(latexToText(c, true).replace(/^\n+|\n+$/g, ""))}</div>`;
        const block = (m, c) => keepBlock(mathBlockHtml(c));
        const inline = (m, c) => keep(`<span style="${inlineStyle}">${escapeHtml(latexToText(c, true))}</span>`);

        raw = raw.replace(/\\\$/g, "\u0004");

        raw = raw.replace(/```([A-Za-z0-9_+-]*)[ \t]*\n?([\s\S]*?)```/g, (m, lang, code) => {
            code = code.replace(/\n$/, "");
            if (/^(?:latex|tex|math)$/i.test(lang)) code = latexToText(code, true);
            return keepBlock(`<pre style="${blockStyle} white-space:pre; font-family:monospace;">${escapeHtml(code)}</pre>`);
        });

        raw = raw.replace(/\$\$([\s\S]*?)\$\$/g, block);
        raw = raw.replace(/\\\[([\s\S]*?)\\\]/g, block);
        raw = raw.replace(/\\\(([\s\S]*?)\\\)/g, inline);
        raw = raw.replace(/\$([^\$\n]+?)\$/g, (m, c) => (/^\s|\s$/.test(c) ? m : inline(m, c)));
        raw = raw.replace(/\\begin\{([A-Za-z]+\*?)\}[\s\S]*?\\end\{\1\}/g, m => keepBlock(mathBlockHtml(m)));
        raw = raw.replace(/`([^`\n]+)`/g, (m, c) => keep(`<span style="font-family:monospace; ${inlineStyle}">${escapeHtml(latexToText(c, /\\/.test(c)))}</span>`));

        const cellsOf = line => line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map(c => c.trim());
        const fmtCell = c => escapeHtml(c).replace(/&lt;br\s*\/?&gt;/gi, " ").replace(/\*\*(.*?)\*\*/g, "<b>$1</b>");
        const lines = raw.split("\n"), outLines = [];
        for (let i = 0; i < lines.length;) {
            if (/^\s*\|.*\|\s*$/.test(lines[i]) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(lines[i + 1]) && lines[i + 1].includes("-")) {
                const head = cellsOf(lines[i]); i += 2;
                const body = [];
                while (i < lines.length && lines[i].includes("|") && lines[i].trim()) body.push(cellsOf(lines[i++]));
                const th = "border:1px solid rgba(255,255,255,0.18); padding:5px 9px; background:rgba(255,255,255,0.08); color:#fff; text-align:left;";
                const td = "border:1px solid rgba(255,255,255,0.12); padding:5px 9px;";
                outLines.push(keepBlock(`<div style="overflow-x:auto; max-width:100%; margin:8px 0;"><table style="border-collapse:collapse; white-space:normal; font-size:0.95em;"><tr>${head.map(c => `<th style="${th}">${fmtCell(c)}</th>`).join("")}</tr>${body.map(r => `<tr>${r.map(c => `<td style="${td}">${fmtCell(c)}</td>`).join("")}</tr>`).join("")}</table></div>`));
            } else outLines.push(lines[i++]);
        }
        raw = outLines.join("\n");

        raw = latexToText(raw, false);

        let clean = escapeHtml(raw);
        clean = clean.replace(/&lt;br\s*\/?&gt;/gi, "\n");
        clean = clean.replace(/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/gm, '<span style="display:block; border-top:1px solid rgba(255,255,255,0.18); margin:8px 0;"></span>');
        clean = clean.replace(/^&gt;\s?(.*)$/gm, '<span style="display:block; border-left:3px solid rgba(255,255,255,0.28); padding-left:10px; color:#cbd5e1;">$1</span>');
        clean = clean.replace(/^(\s*)[*\-]\s+/gm, "$1• ");
        clean = clean.replace(/^#{1,6}\s+(.*)$/gm, '<b style="color:#fff;">$1</b>');
        clean = clean.replace(/\*\*(.*?)\*\*/g, '<b style="color: #fff; font-weight: 700;">$1</b>');
        clean = clean.replace(/(^|[^*\w])\*([^*\s][^*\n]*?)\*(?![*\w])/g, "$1<i>$2</i>");
        clean = clean.replace(/\n?(\u0001B\d+\u0002)\n?/g, "$1");
        for (let k = 0; k < 4 && /\u0001B?\d+\u0002/.test(clean); k++) {
            clean = clean.replace(/\u0001B?(\d+)\u0002/g, (m, i) => stash[+i]);
        }
        clean = clean.replace(/([Gg]óc\s*(?:<span[^>]*>)?\s*)góc\s/g, "$1");
        return clean.replace(/\u0004/g, "$");
    }

    function formatMessageText(text) {
        try { return formatMessageTextCore(text); }
        catch (e) { console.error("[gvh] render error:", e); return escapeHtml(String(text)); }
    }

    function addMessage(text, type = "ai") {
        const div = document.createElement("div");
        div.className = "gvh-msg " + (type === "user" ? "gvh-user" : type === "error" ? "gvh-error" : "gvh-ai");
        if (type === "user" || type === "error") div.textContent = text;
        else div.innerHTML = formatMessageText(text);
        $("gvh-messages").appendChild(div);
        $("gvh-messages").scrollTop = $("gvh-messages").scrollHeight;
        return div;
    }

    // ===== PROMPT GIẢI BÀI =====
    const CAREFUL_RULES =
        "QUY TRÌNH BẮT BUỘC (không được bỏ bước nào):\n" +
        "1) ĐỌC KỸ: đọc toàn bộ đề, ghi lại mọi số liệu, điều kiện, đơn vị và YÊU CẦU CUỐI CÙNG (đề hỏi gì, tìm gì). Cẩn thận các bẫy thường gặp: đề hỏi câu SAI/KHÔNG đúng, lớn nhất/nhỏ nhất, đổi đơn vị, làm tròn, điều kiện xác định, nhiều đáp án đúng, dữ kiện thừa gây nhiễu.\n" +
        "2) GIẢI TỪNG BƯỚC: tính chậm, viết đủ các phép tính quan trọng, không nhẩm tắt, không đoán.\n" +
        "3) KIỂM TRA LẠI BẰNG CÁCH KHÁC: thay kết quả ngược vào đề, tính lại lần hai theo hướng khác, thử từng phương án, hoặc ước lượng độ lớn. Nếu hai cách cho kết quả khác nhau thì làm lại cho tới khi thống nhất rồi mới kết luận.\n" +
        "4) TRUNG THỰC: nếu đề thiếu dữ kiện, ảnh mờ/khó đọc hoặc bạn chưa chắc chắn thì nói rõ chỗ chưa chắc thay vì đoán bừa; tuyệt đối không bịa số liệu không có trong đề.\n" +
        "5) ĐÚNG ĐỊNH DẠNG: kết quả cuối phải đúng yêu cầu đề (đơn vị, số chữ số thập phân, dạng phân số/số thập phân, thứ tự).";
    const SOLVER_SYSTEM =
        "Bạn là gia sư giải toán và bài tập VioEdu, Violympic cực kỳ cẩn thận, ưu tiên ĐỘ CHÍNH XÁC hơn tốc độ.\n" + CAREFUL_RULES + "\n" +
        "CÁCH TRÌNH BÀY: lời giải gọn gàng nhưng đủ các bước chính; dòng cuối ghi 'ĐÁP ÁN:' rồi IN ĐẬM kết quả cuối cùng để học sinh điền ngay.\n" +
        "QUY TẮC ĐỊNH DẠNG BẮT BUỘC: KHÔNG BAO GIỜ dùng lệnh LaTeX như \\mathbf, \\widehat, \\left/\\right, \\frac... và KHÔNG dùng dấu $. Hình học viết dạng chữ đơn giản (ví dụ: góc C2, góc A, góc B). Viết công thức bằng chữ thường/ký hiệu Unicode (ví dụ S/72, 5 × 3, x², √2).";

    let THINK_MODE = store.get("gvh_think", "1") !== "0";
    const THINK_UNSUPPORTED = new Set();
    function requestGemini(prompt, useSearch, image = null, model = MODEL, onRetry = null, opts = {}) {
        if (isDs(model)) return requestDeepseek(prompt, image, dsId(model), onRetry, opts);
        if (isXk(model)) return requestXkiro(prompt, image, xkId(model), onRetry, opts);
        if (!API_KEY && dsReady() && !useSearch) return requestDeepseek(prompt, image, dsPrefModel(), onRetry, opts);
        if (!API_KEY && xkReady() && !useSearch) return requestXkiro(prompt, image, xkPrefModel(), onRetry, opts);   // chưa có key Gemini -> dùng xKiro free
        const wantThink = THINK_MODE && opts.think !== false && !THINK_UNSUPPORTED.has(model);
        return requestGeminiOnce(prompt, useSearch, image, model, onRetry, Object.assign({}, opts, { _think: wantThink })).catch(err => {
            if (wantThink && err && (err.status === 400 || /thinking/i.test(String(err.message)))) {
                THINK_UNSUPPORTED.add(model);
                return requestGeminiOnce(prompt, useSearch, image, model, onRetry, Object.assign({}, opts, { _think: false }));
            }
            throw err;
        }).catch(err => {
            // Gemini hết lượt (429) hoặc Flash Lite vẫn quá tải -> thử DeepSeek rồi xKiro free
            const quota = !!err && err.status === 429;
            const shouldFb = !useSearch && (quota || (err && err.overloaded && model === FALLBACK_MODEL));
            if (shouldFb && dsReady() && dsFallbackOn() && !opts._noDs) {
                console.info("[gvh] Gemini lỗi (" + (err.message || "") + ") -> chuyển sang DeepSeek: " + dsPrefModel());
                return requestDeepseek(prompt, image, dsPrefModel(), onRetry, opts).catch(dsErr => {
                    if (xkReady() && xkFallbackOn() && !opts._noXk) return requestXkiro(prompt, image, xkPrefModel(), onRetry, opts);
                    throw dsErr;
                });
            }
            if (shouldFb && xkReady() && xkFallbackOn() && !opts._noXk) {
                console.info("[gvh] Gemini lỗi (" + (err.message || "") + ") -> chuyển sang xKiro free: " + xkPrefModel());
                return requestXkiro(prompt, image, xkPrefModel(), onRetry, opts);
            }
            throw err;
        });
    }

    function requestGeminiOnce(prompt, useSearch, image = null, model = MODEL, onRetry = null, opts = {}) {
        return new Promise((resolve, reject) => {
            const parts = opts.parts ? opts.parts.slice() : [{ text: prompt }];

            const imgList = opts.parts ? [] : (opts.images || (image ? [image] : []));
            imgList.forEach(im => {
                if (im?.data && im?.mime_type) parts.push({ inline_data: { mime_type: im.mime_type, data: im.data } });
            });

            const body = {
                systemInstruction: { parts: [{ text: opts.system || SOLVER_SYSTEM }] },
                contents: [{ role: "user", parts: parts }]
            };
            const genCfg = {};
            if (opts.temperature !== undefined) genCfg.temperature = opts.temperature;
            if (opts.json) genCfg.responseMimeType = "application/json";
            if (opts._think) genCfg.thinkingConfig = { thinkingLevel: "high" };
            if (Object.keys(genCfg).length) body.generationConfig = genCfg;
            if (useSearch) body.tools = [{ google_search: {} }];

            const API_URL = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

            gmx({
                method: "POST",
                url: API_URL,
                headers: { "Content-Type": "application/json", "x-goog-api-key": API_KEY },
                data: JSON.stringify(body),
                timeout: opts._think ? 120000 : 60000,
                onload(response) {
                    let data;
                    try {
                        data = JSON.parse(response.responseText);
                    } catch {
                        reject(new Error("Phản hồi JSON lỗi từ hệ thống."));
                        return;
                    }

                    if (response.status < 200 || response.status >= 300) {
                        const errMessage = data?.error?.message || `Lỗi HTTP: ${response.status}`;
                        let err;
                        if (errMessage.toLowerCase().includes("rate limit") || errMessage.toLowerCase().includes("quota") || response.status === 429) {
                            err = new Error("API Key đã hết hạn mức hoặc vượt quá số lần sử dụng hàng ngày! Hãy đổi sang Flash Lite nhé.");
                        } else if (response.status === 503 || response.status === 500) {
                            err = new Error("Máy chủ Gemini đang quá tải, hãy thử lại sau ít giây.");
                            err.overloaded = true;
                        } else {
                            err = new Error(errMessage);
                        }
                        err.status = response.status;
                        reject(err);
                        return;
                    }
                    resolve(data);
                },
                onerror() { const e = new Error("Lỗi mạng kết nối Gemini API."); e.overloaded = true; reject(e); },
                ontimeout() { const e = new Error("Quá thời gian chờ phản hồi từ hệ thống."); e.overloaded = true; reject(e); }
            }, { retries: opts._think ? 1 : 2, baseDelay: 1500, timeout: opts._think ? 120000 : 60000, onRetry });
        });
    }

    const FALLBACK_MODEL = "gemini-3.5-flash-lite";

    function extractOutput(data) {
        try {
            if (data?.candidates?.[0]?.content?.parts) {
                let text = "";
                for (const part of data.candidates[0].content.parts) {
                    if (part.text) text += part.text;
                }
                return text.trim();
            }
        } catch (e) {
            console.error(e);
        }
        return "";
    }

    async function testAPI() {
        if (!hasAIKey()) throw new Error("Chưa nhập API key.");
        const statusEl = $("gvh-api-status");
        const provider = isDs(MODEL) ? "DeepSeek" : isXk(MODEL) ? "xKiro" : API_KEY ? "Gemini" : dsReady() ? "DeepSeek" : "xKiro";
        statusEl.style.color = "#38bdf8";
        statusEl.textContent = `🔄 Đang kiểm tra kết nối với ${provider}...`;
        const data = await requestGemini("Trả lời từ: OK", false);
        const text = extractOutput(data);
        if (!text) throw new Error("API không hợp lệ hoặc sai Key.");
        return text;
    }

    function selectedText() { return window.getSelection().toString().trim(); }

    let pastedImage = null;
    function clearPastedImage() {
        pastedImage = null;
        const preview = $("gvh-image-preview"), image = $("gvh-image"), name = $("gvh-image-name");
        if (preview) preview.style.display = "none";
        if (image) image.removeAttribute("src");
        if (name) name.textContent = "";
    }

    function setPastedImage(file) {
        if (!file || !file.type.startsWith("image/")) return false;
        const reader = new FileReader();
        reader.onload = () => {
            const result = String(reader.result || ""), comma = result.indexOf(",");
            if (comma < 0) return;
            pastedImage = { data: result.slice(comma + 1), mime_type: file.type, name: file.name || "Ảnh tải lên" };
            $("gvh-image").src = result;
            $("gvh-image-name").textContent = "🖼️ " + pastedImage.name;
            $("gvh-image-preview").style.display = "block";
            $("gvh-status").textContent = "🖼️ Đã đính kèm ảnh — Bấm 🤖 Giải bài";
        };
        reader.readAsDataURL(file);
        return true;
    }

    $("gvh-question").addEventListener("paste", event => {
        const items = event.clipboardData?.items;
        if (!items) return;
        for (const item of items) { if (item.kind === "file" && item.type.startsWith("image/")) { event.preventDefault(); setPastedImage(item.getAsFile()); } }
    });

    $("gvh-remove-image").onclick = () => clearPastedImage();
    $("gvh-image").onclick = async () => {
        try {
            const src = $("gvh-image").src;
            if (!src) return;
            const blob = await (await fetch(src)).blob();
            window.open(URL.createObjectURL(blob), "_blank");
        } catch (e) {}
    };

    async function ask(prompt, useSearch = false, image = null) {
        if (!hasAIKey()) { addMessage("❌ Vui lòng nhập API Key trong phần tab '🔑 API Key'.", "error"); return; }
        addMessage(prompt, "user");
        const loading = addMessage(useSearch ? "🔎 Đang tìm kiếm thông tin web..." : "✨ Đang phân tích...");
        loading.classList.add("gvh-loading");
        $("gvh-status").textContent = "Đang xử lý...";
        const setLoading = (t) => { try { loading.textContent = t; } catch (e) {} };
        const onRetry = (n, max) => setLoading(`⏳ Kết nối chậm, đang thử lại (${n}/${max})...`);
        try {
            let data;
            try {
                data = await requestGemini(prompt, useSearch, image, MODEL, onRetry);
            } catch (e1) {
                if (e1.overloaded && MODEL !== FALLBACK_MODEL && API_KEY) {
                    setLoading(`🔁 ${MODEL} đang bận, chuyển sang ${FALLBACK_MODEL}...`);
                    data = await requestGemini(prompt, useSearch, image, FALLBACK_MODEL, onRetry);
                } else throw e1;
            }
            const answer = extractOutput(data);
            loading.remove();
            if (!answer) addMessage("❌ Phản hồi trống.", "error");
            else addMessage(answer, "ai");
            $("gvh-status").textContent = "✓ Hoàn tất";
        } catch (error) {
            loading.remove();
            addMessage("❌ " + error.message, "error");
            $("gvh-status").textContent = "Lỗi kết nối";
        }
    }

    // ===== OCR & CHỤP MÀN HÌNH THÔNG MINH =====
    const OCR_SYSTEM = "Bạn là công cụ OCR chính xác cho đề toán và bài tập tiếng Việt. Chỉ chép lại nội dung nhìn thấy trong ảnh. Tuyệt đối không giải bài, không bình luận, không thêm lời dẫn hay kết luận.";
    const OCR_PROMPT = "Hãy chép lại CHÍNH XÁC toàn bộ đề bài trong ảnh, đúng thứ tự từ trên xuống dưới: đề, số liệu, công thức và các phương án A, B, C, D (nếu có). Công thức viết dạng chữ dễ đọc (a/b, x², √x, ×, ≤, ≥, π). Với bảng thì chép theo từng hàng; với hình vẽ thì mô tả rất ngắn trong dấu [ ] (ví dụ: [hình tam giác ABC, góc A = 90°]). Bỏ qua menu, nút bấm, đồng hồ, điểm số. KHÔNG giải bài.";
    const IMG_SKIP = /icon|logo|avatar|sprite|emoji|button|loading|spinner|badge|banner|star|medal|coin|crown/i;
    let ocrBusy = false;

    const sleep = ms => new Promise(r => setTimeout(r, ms));

    function canvasToImage(canvas, maxSide = 1800, bg = [255, 255, 255, 1]) {
        const m = Math.max(canvas.width, canvas.height) || 1;
        const k = m > maxSide ? maxSide / m : 1;
        const c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(canvas.width * k));
        c.height = Math.max(1, Math.round(canvas.height * k));
        const g = c.getContext("2d");
        g.fillStyle = `rgb(${Math.round(bg[0])},${Math.round(bg[1])},${Math.round(bg[2])})`; g.fillRect(0, 0, c.width, c.height);
        g.drawImage(canvas, 0, 0, c.width, c.height);
        const url = c.toDataURL("image/jpeg", 0.92);
        return { data: url.split(",")[1], mime_type: "image/jpeg" };
    }

    const GVH_DARK = [15, 23, 42, 1], GVH_LIGHT = [255, 255, 255, 1];

    function parseColor(str) {
        str = String(str || "");
        let m = /rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)/.exec(str);
        let k = 1;
        if (!m) { m = /color\(\s*srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+%?))?\s*\)/.exec(str); k = 255; }
        if (!m) return null;
        const a = m[4] === undefined ? 1 : (String(m[4]).endsWith("%") ? parseFloat(m[4]) / 100 : parseFloat(m[4]));
        return [m[1] * k, m[2] * k, m[3] * k, a];
    }
    const colorLum = c => (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255;
    const colorCss = c => `rgb(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])})`;

    function effectiveBackground(node) {
        let hasImage = false;
        for (let el = node; el && el.nodeType === 1; el = el.parentElement) {
            const cs = getComputedStyle(el);
            if (cs.backgroundImage && cs.backgroundImage !== "none") hasImage = true;
            const c = parseColor(cs.backgroundColor);
            if (c && c[3] >= 0.9) return { color: c, hasImage };
        }
        return { color: null, hasImage };
    }

    function avgTextLuminance(node) {
        const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT, {
            acceptNode: n => (n.nodeValue || "").trim().length > 1 ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT
        });
        let sum = 0, n = 0, t;
        while ((t = walker.nextNode()) && n < 80) {
            const el = t.parentElement;
            if (!el || el.closest("#gvh-panel, #gvh-button")) continue;
            const cs = getComputedStyle(el);
            const fill = parseColor(cs.webkitTextFillColor);
            const c = (fill && fill[3] > 0.1) ? fill : parseColor(cs.color);
            if (!c || c[3] < 0.1) continue;
            sum += colorLum(c); n++;
        }
        return n ? sum / n : null;
    }

    function planBackgrounds(node) {
        const { color, hasImage } = effectiveBackground(node);
        const t = avgTextLuminance(node);
        let primary;
        if (color && !(hasImage && t !== null && Math.abs(colorLum(color) - t) < 0.35)) primary = color;
        else if (t !== null) primary = t > 0.6 ? GVH_DARK : GVH_LIGHT;
        else primary = color || GVH_LIGHT;
        return [primary, colorLum(primary) > 0.5 ? GVH_DARK : GVH_LIGHT];
    }

    function canvasLooksBlank(canvas) {
        try {
            const k = Math.min(1, 400 / Math.max(canvas.width, canvas.height, 1));
            const w = Math.max(8, Math.round(canvas.width * k)), h = Math.max(8, Math.round(canvas.height * k));
            const s = document.createElement("canvas"); s.width = w; s.height = h;
            const g = s.getContext("2d", { willReadFrequently: true });
            g.imageSmoothingEnabled = false;
            g.drawImage(canvas, 0, 0, w, h);
            const d = g.getImageData(0, 0, w, h).data;
            const freq = new Map();
            for (let i = 0; i < d.length; i += 28) {
                const key = (d[i] >> 4) * 256 + (d[i + 1] >> 4) * 16 + (d[i + 2] >> 4);
                freq.set(key, (freq.get(key) || 0) + 1);
            }
            let best = 0, bestKey = 0;
            freq.forEach((v, key) => { if (v > best) { best = v; bestKey = key; } });
            const br = (bestKey >> 8) << 4, bg = ((bestKey >> 4) & 15) << 4, bb = (bestKey & 15) << 4;
            let diff = 0;
            for (let i = 0; i < d.length; i += 4) {
                if (Math.abs(d[i] - br) + Math.abs(d[i + 1] - bg) + Math.abs(d[i + 2] - bb) > 70) diff++;
            }
            return diff / (w * h) < 0.0015;
        } catch (e) { return false; }
    }

    function needsScreenCapture(node) {
        const root = node === document.body || node === document.documentElement;
        const nr = node.getBoundingClientRect();
        const area = root ? window.innerWidth * window.innerHeight : Math.max(1, nr.width * nr.height);
        const frames = node.tagName === "IFRAME" ? [node] : [...node.querySelectorAll("iframe")];
        for (const f of frames) {
            let ok = true;
            try { ok = !!(f.contentDocument && f.contentDocument.body); } catch (e) { ok = false; }
            if (ok) continue;
            const r = f.getBoundingClientRect();
            const w = Math.min(r.right, window.innerWidth) - Math.max(r.left, 0);
            const h = Math.min(r.bottom, window.innerHeight) - Math.max(r.top, 0);
            if (w > 0 && h > 0 && (w * h) / area > 0.25) return true;
        }
        return false;
    }

    // ===== KHUNG CÂU HỎI: chỉ quét đúng phần đề, không quét cả trang =====
    // Nhận diện khung câu hỏi (thẻ chứa số thứ tự "6/10", đề, nút Xác nhận và các ô đáp án) theo thứ tự ưu tiên:
    // 1) số thứ tự câu "n/m"  2) dòng "Hãy chọn ... đáp án"  3) nút Xác nhận / Kiểm tra.
    const QPROG_RE = /^\s*(\d{1,3})\s*\/\s*(\d{1,3})\s*$/;
    const QCTRL_RE = /^(xác nhận|kiểm tra|trả lời|câu tiếp theo|tiếp theo|tiếp tục|nộp bài|hoàn thành|kết thúc|tải lại câu hỏi|bỏ qua|làm lại|confirm|check|check answer|submit answer|verify|next|next question|continue|proceed|submit|finish|skip|retry)$/i;

    function qVisible(el) {
        if (!el || !el.getBoundingClientRect) return false;
        const r = el.getBoundingClientRect();
        if (r.width < 6 || r.height < 6) return false;
        const cs = getComputedStyle(el);
        return cs.display !== "none" && cs.visibility !== "hidden" && parseFloat(cs.opacity) > 0.05;
    }

    // Số thứ tự câu dạng "6/10" (loại trừ phân số nằm trong công thức, menu và giao diện script)
    function findQuestionProgress() {
        const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        let t;
        while ((t = w.nextNode())) {
            const v = t.nodeValue || "";
            const m = v.length <= 30 ? /^\s*(\d{1,3})\s*\/\s*(\d{1,3})(?![\d\/])([^A-Za-zÀ-ỹ]*)$/.exec(v) : null;
            if (!m) continue;
            const el = t.parentElement;
            if (!el || el.closest("#gvh-panel, #gvh-button, #gvh-lock-screen, nav, header, footer, aside, .katex, mjx-container, .MathJax, math") || !qVisible(el)) continue;
            const cur = +m[1], tot = +m[2];
            if (tot >= 2 && cur >= 1 && cur <= tot) return { el, cur, tot, text: cur + "/" + tot };
        }
        return null;
    }

    // Đi từ 1 phần tử lên tới thẻ bọc đủ lớn (khung câu hỏi), không lấy cả trang
    function qClimbToCard(el) {
        const vw = window.innerWidth, vh = window.innerHeight;
        for (let a = el && el.parentElement; a && a !== document.body && a !== document.documentElement; a = a.parentElement) {
            const r = a.getBoundingClientRect();
            if (r.width >= 400 && r.height >= 220) {
                if (r.width > vw * 0.97 && r.height > vh * 1.6) return null; // quá to = cả trang
                return a;
            }
        }
        return null;
    }

    function findQuestionCard() {
        try {
            const prog = findQuestionProgress();
            if (prog) { const c = qClimbToCard(prog.el); if (c) return c; }
            // Dòng "Hãy chọn ... đáp án"
            const re = /ch[ọo]n[^.]{0,25}đ[áa]p\s*[áa]n/i;
            let anchor = null;
            document.querySelectorAll("p, i, em, span, div, small, label").forEach(el => {
                if (el.closest("#gvh-panel, #gvh-button, #gvh-lock-screen")) return;
                const tx = (el.textContent || "").replace(/\s+/g, " ").trim();
                if (tx.length > 100 || !re.test(tx) || !qVisible(el)) return;
                if ([...el.children].some(c => re.test((c.textContent || "").replace(/\s+/g, " ")))) return;
                anchor = el;
            });
            if (anchor) { const c = qClimbToCard(anchor); if (c) return c; }
            // Nút Xác nhận
            let cb = null;
            document.querySelectorAll("button, [role='button'], div, span").forEach(el => {
                if (el.closest("#gvh-panel, #gvh-button, #gvh-lock-screen")) return;
                if (/^(xác nhận|kiểm tra|confirm|check|check answer|submit answer)$/i.test((el.textContent || "").trim()) && el.children.length <= 1 && qVisible(el)) cb = el;
            });
            if (cb) { const c = qClimbToCard(cb); if (c) return c; }
        } catch (e) { console.warn("[gvh] findQuestionCard:", e); }
        return null;
    }

    // Hàng thống kê quanh số thứ tự (6/10 ✓6 ✗0) — không phải nội dung đề
    function qStatRow(card, prog) {
        if (!prog) return null;
        let row = prog.el;
        for (let a = prog.el.parentElement; a && a !== card; a = a.parentElement) {
            if (a.getBoundingClientRect().height < 70) row = a; else break;
        }
        return row;
    }

    // Quét câu hỏi trong khung: đề + các đáp án đánh số A, B, C, D (nếu nhận ra được nhóm đáp án)
    function scanQuestionText(card) {
        const prog = findQuestionProgress();
        const statRow = qStatRow(card, prog);
        let group = null;
        try { group = autoFindOptionGroup(card); } catch (e) {}
        const optEls = group ? group.els : [];
        const skipEl = el => (statRow && statRow.contains(el)) || optEls.some(o => o.contains(el));
        const skipText = s => QCTRL_RE.test(s);
        const stem = extractPageText(card, { exclude: skipEl, skipText });
        let text = stem;
        if (optEls.length) {
            const opts = optEls.map((o, i) => String.fromCharCode(65 + i) + ". " + (extractPageText(o, { skipText }) || "(đáp án dạng hình ảnh)"));
            text = stem + "\n\n" + opts.join("\n");
        }
        return { text, stem, optionCount: optEls.length, prog };
    }

    function findMainContentArea() {
        const selectors = [
            "main", "[role='main']",
            ".question-content", ".exam-content", ".test-content", ".lesson-content",
            ".content-wrapper", ".main-content", ".page-content", ".exercise-content",
            "#content", "#main", "#question-content", ".question-wrapper", ".exam-wrapper"
        ];
        let best = null, bestArea = 0;
        for (const sel of selectors) {
            let els;
            try { els = document.querySelectorAll(sel); } catch (e) { continue; }
            els.forEach(el => {
                const r = el.getBoundingClientRect();
                if (r.width < 250 || r.height < 150) return;
                const cs = getComputedStyle(el);
                if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity) < 0.05) return;
                if (el.closest("#gvh-panel, #gvh-button, #gvh-lock-screen")) return;
                const area = r.width * r.height;
                if (area > bestArea) { best = el; bestArea = area; }
            });
        }
        return best;
    }

    function extractPageText(node, opts = {}) {
        if (!node) return "";
        const MATH_SEL = ".katex, mjx-container, .MathJax, .MathJax_Display, .mjx-chtml, .MathJax_CHTML, .MathJax_SVG, .MathJax_MathML, math";
        const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT, {
            acceptNode: n => {
                if (!n.nodeValue || !n.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
                const p = n.parentElement;
                if (!p) return NodeFilter.FILTER_REJECT;
                if (p.closest("#gvh-panel, #gvh-button, #gvh-lock-screen, .gvh-msg, nav, header, footer, aside, .menu, .sidebar")) return NodeFilter.FILTER_REJECT;
                if (opts.exclude && opts.exclude(p)) return NodeFilter.FILTER_REJECT;
                const cs = getComputedStyle(p);
                if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity) < 0.05) return NodeFilter.FILTER_REJECT;
                const tag = p.tagName;
                if (tag === "SCRIPT" || tag === "STYLE" || tag === "NOSCRIPT") return NodeFilter.FILTER_REJECT;
                return NodeFilter.FILTER_ACCEPT;
            }
        });
        const parts = [], seenMath = new Set();
        let t;
        while ((t = walker.nextNode())) {
            const p = t.parentElement;
            // Công thức KaTeX/MathJax có nhiều lớp chữ trùng nhau -> chỉ lấy 1 lần, ưu tiên mã TeX gốc
            let m = p && p.closest(MATH_SEL);
            while (m && m.parentElement) { const outer = m.parentElement.closest(MATH_SEL); if (!outer) break; m = outer; } // lấy thẻ công thức ngoài cùng (tránh tính trùng chữ hiển thị + chữ ẩn)
            if (m) {
                if (seenMath.has(m)) continue;
                seenMath.add(m);
                const a = m.querySelector('annotation[encoding="application/x-tex"]');
                let tex = a ? a.textContent : "";
                if (!tex) { const h = m.querySelector(".katex-html, mjx-assistive-mml, .MJX_Assistive_MathML"); tex = (h || m).textContent; }
                tex = (tex || "").replace(/\s+/g, " ").trim();
                if (tex) parts.push(tex);
                continue;
            }
            const s = t.nodeValue.trim();
            if (!s) continue;
            if (opts.skipText && opts.skipText(s)) continue;                  // chữ trên nút điều khiển (Xác nhận, Câu tiếp theo...)
            if (/^\d{1,2}\s*:\s*\d{2}(\s*:\s*\d{2})?$/.test(s)) continue;   // đồng hồ
            if (/^[\s:.\-–—|/\\]+$/.test(s)) continue;                       // chỉ toàn dấu
            parts.push(s);                                                    // giữ cả số đứng riêng (vd: 5, 12, 3.5)
        }
        return parts.join(" ").replace(/[ \t]{2,}/g, " ").trim();
    }

    async function captureScreenNative() {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
            throw new Error("Trình duyệt không hỗ trợ chụp màn hình native");
        }
        let stream;
        try {
            stream = await navigator.mediaDevices.getDisplayMedia({ video: { displaySurface: "browser" }, audio: false });
        } catch (e) {
            throw new Error(e && e.name === "NotAllowedError" ? "Bạn đã hủy hoặc chưa cho phép chụp màn hình." : ((e && e.message) || "Không mở được hộp thoại chụp màn hình"));
        }
        // Ẩn panel/nút của script trong lúc chụp để không lọt vào ảnh
        const hidden = [panel, btn, lockScreen].map(el => [el, el.style.visibility]);
        try {
            const video = document.createElement("video");
            video.muted = true;
            video.srcObject = stream;
            await new Promise((res, rej) => {
                video.onloadedmetadata = res;
                video.onerror = () => rej(new Error("Không đọc được luồng màn hình"));
                setTimeout(() => rej(new Error("Quá thời gian mở luồng màn hình")), 8000);
            });
            await video.play();
            hidden.forEach(([el]) => { el.style.visibility = "hidden"; });
            await sleep(350);
            await new Promise(res => {
                if (video.requestVideoFrameCallback) { video.requestVideoFrameCallback(() => res()); setTimeout(res, 1200); }
                else setTimeout(res, 500);
            });
            const canvas = document.createElement("canvas");
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            if (!canvas.width || !canvas.height) throw new Error("Khung hình chụp rỗng");
            canvas.getContext("2d").drawImage(video, 0, 0);
            return canvas;
        } finally {
            hidden.forEach(([el, v]) => { el.style.visibility = v; });
            stream.getTracks().forEach(t => t.stop());
        }
    }

    // ===== v13.7: chụp bằng GVH_ENGINE (dựng bản sao nhúng sẵn style/ảnh/font, thử nhiều cách, tự kiểm tra ảnh trắng) =====
    const ENG = GVH_ENGINE;

    function unansweredBigFrame(node, r) {
        try { return needsScreenCapture(node) && (r.frames || []).some(f => !f.answered); } catch (e) { return false; }
    }

    async function captureWholePage(onStatus, opts = {}) {
        const note = onStatus || (() => {});
        let r = null, err = null;
        try {
            r = await ENG.capture(document.body, { full: true, mainEl: findMainContentArea(), onStatus: note });
        } catch (e) { err = e; console.warn("[gvh] chụp toàn trang:", e); }
        if (r && !(opts.allowNative && unansweredBigFrame(document.body, r))) {
            return { canvas: r.canvas, method: "fullpage", via: r.method, diag: r.diag };
        }
        if (opts.allowNative) {
            note(r ? "🖼️ Đề nằm trong iframe khác nguồn — chụp tab thật (chỉ lấy phần đang hiển thị)..." : "🖼️ Chụp DOM thất bại — chụp tab thật...");
            try { return { canvas: await captureScreenNative(), method: "native" }; }
            catch (e) { if (r) return { canvas: r.canvas, method: "fullpage", via: r.method, diag: r.diag }; throw err || e; }
        }
        if (r) return { canvas: r.canvas, method: "fullpage", via: r.method, diag: r.diag };
        throw err || new Error("Không chụp được toàn trang");
    }

    async function captureElementSmart(node, onStatus, forceFullPage = false, opts = {}) {
        if (forceFullPage) return captureWholePage(onStatus, opts);
        const note = onStatus || (() => {});
        let r = null, err = null;
        try { r = await ENG.capture(node, { full: false, expand: true, onStatus: note }); }
        catch (e) { err = e; console.warn("[gvh] chụp vùng đề:", e); }
        if (r && !(opts.allowNative && unansweredBigFrame(node, r))) {
            return { canvas: r.canvas, method: "region", via: r.method, diag: r.diag };
        }
        if (opts.allowNative) {
            note(r ? "🖼️ Đề nằm trong iframe khác nguồn — chụp tab thật..." : "🖼️ Chụp DOM thất bại — chụp tab thật...");
            try { return { canvas: await captureScreenNative(), method: "native" }; }
            catch (e) { if (r) return { canvas: r.canvas, method: "region", via: r.method, diag: r.diag }; throw err || e; }
        }
        if (r) return { canvas: r.canvas, method: "region", via: r.method, diag: r.diag };
        note("🔁 Chụp vùng đề lỗi — thử chụp toàn trang...");
        return captureWholePage(onStatus, opts);
    }

    function attachCapturedImage(imgBase64, label, width, height) {
        pastedImage = { data: imgBase64.data, mime_type: imgBase64.mime_type, name: label };
        $("gvh-image").src = "data:" + imgBase64.mime_type + ";base64," + imgBase64.data;
        $("gvh-image-name").textContent = `🖼️ ${label}${width ? ` (${width}×${height})` : ""}`;
        $("gvh-image-preview").style.display = "block";
    }

    // Trang có ảnh/hình/canvas nằm trong đề (không phải icon) -> chữ quét được chưa đủ, cần OCR
    function pageHasContentImages(target) {
        const root = target || document.body;
        const big = (el, w, h) => { const r = el.getBoundingClientRect(); return r.width >= w && r.height >= h; };
        for (const im of root.querySelectorAll("img")) {
            if (im.closest("#gvh-panel, #gvh-button, #gvh-lock-screen")) continue;
            if (IMG_SKIP.test(im.currentSrc || im.src || "")) continue;
            if (big(im, 24, 16)) return true;
        }
        for (const c of root.querySelectorAll("canvas")) {
            if (!c.closest("#gvh-panel, #gvh-button, #gvh-lock-screen") && big(c, 60, 40)) return true;
        }
        for (const sv of root.querySelectorAll("svg")) {
            if (!sv.closest("#gvh-panel, #gvh-button, #gvh-lock-screen") && big(sv, 80, 50)) return true;
        }
        return false;
    }

    // ===== OCR v13.7: chụp (nhiều cách) + đọc ảnh trực tiếp trong đề + cắt lát ảnh dài + tự đổi model =====
    const OCR_MULTI_PROMPT = "Dưới đây là các ảnh nằm trong một đề bài (ảnh 1, ảnh 2, ...). Với MỖI ảnh, chép lại chính xác mọi chữ, số, công thức, bảng (theo từng hàng); nếu là hình vẽ thì mô tả rất ngắn trong dấu [ ] (ví dụ: [hình tam giác ABC, góc A = 90°]). Mỗi ảnh bắt đầu bằng một dòng 'Ảnh N:' rồi tới nội dung. KHÔNG giải bài, không bình luận.";
    const OCR_TILE_NOTE = (i, n) => `\n(Đây là phần ${i}/${n} của một ảnh rất dài, các phần liền nhau có chồng lấn một chút. Dòng chữ nào bị cắt dở ở mép ảnh thì bỏ qua, trừ mép trên của phần đầu và mép dưới của phần cuối.)`;

    function canvasToOcrImage(canvas, maxSide = 2400) {
        const m = Math.max(canvas.width, canvas.height) || 1, k = m > maxSide ? maxSide / m : 1;
        const c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(canvas.width * k)); c.height = Math.max(1, Math.round(canvas.height * k));
        const g = c.getContext("2d");
        g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
        g.drawImage(canvas, 0, 0, c.width, c.height);
        const png = c.width * c.height <= 3.2e6;           // ảnh nhỏ: PNG để chữ không bị nhoè
        const url = png ? c.toDataURL("image/png") : c.toDataURL("image/jpeg", 0.94);
        return { data: url.split(",")[1], mime_type: png ? "image/png" : "image/jpeg" };
    }

    // OCR bằng Gemini: tắt chế độ suy nghĩ (chỉ chép chữ), tự đổi model khi quá tải
    async function ocrRequest(prompt, images, onStatus) {
        const opts = { system: OCR_SYSTEM, temperature: 0, think: false, images };
        const retry = (n, max) => onStatus(`⏳ Kết nối chậm, đang thử lại OCR (${n}/${max})...`);
        let data;
        try {
            data = await requestGemini(prompt, false, null, MODEL, retry, opts);
        } catch (e1) {
            if (e1.overloaded && MODEL !== FALLBACK_MODEL && API_KEY) {
                onStatus(`🔁 ${MODEL} đang bận, chuyển sang ${FALLBACK_MODEL}...`);
                data = await requestGemini(prompt, false, null, FALLBACK_MODEL, retry, opts);
            } else throw e1;
        }
        return String(extractOutput(data) || "").replace(/^```[a-z]*\n?|```$/gi, "").trim();
    }
    async function ocrImage(img, onStatus) { return ocrRequest(OCR_PROMPT, [img], onStatus); }

    // Ảnh chụp dài -> cắt lát có chồng lấn, OCR từng lát rồi ghép lại
    async function ocrFromCanvas(canvas, onStatus) {
        const tiles = ENG.tileCanvas(canvas);
        const outs = [];
        for (let i = 0; i < tiles.length; i++) {
            if (tiles.length > 1) onStatus(`✨ Gemini đang đọc phần ${i + 1}/${tiles.length}...`);
            const img = canvasToOcrImage(tiles[i], tiles.length > 1 ? 2200 : 3000);
            let t = await ocrRequest(OCR_PROMPT + (tiles.length > 1 ? OCR_TILE_NOTE(i + 1, tiles.length) : ""), [img], onStatus);
            if (!t) {                                                     // trống -> thử lại một lần với ảnh nhỏ hơn
                onStatus("🔁 OCR trả về trống, thử lại với ảnh khác...");
                t = await ocrRequest(OCR_PROMPT, [canvasToOcrImage(tiles[i], 1600)], onStatus);
            }
            outs.push(t);
        }
        return tiles.length > 1 ? ENG.mergeTiles(outs) : (outs[0] || "");
    }

    // Đọc trực tiếp các ảnh <img>/<canvas>/<svg> trong đề (KHÔNG cần chụp màn hình -> không bao giờ bị ảnh trắng)
    async function ocrDirectImages(target, onStatus) {
        onStatus("🖼️ Đang lấy ảnh trực tiếp trong đề...");
        let imgs = [];
        try { imgs = await ENG.collectImages(target, { max: 8, skip: IMG_SKIP }); } catch (e) { console.warn("[gvh] lấy ảnh:", e); }
        if (!imgs.length) return { text: "", count: 0 };
        const outs = [];
        for (let i = 0; i < imgs.length; i += 4) {
            const batch = imgs.slice(i, i + 4);
            onStatus(`✨ Gemini đang đọc ${batch.length} ảnh trong đề (${i + 1}-${i + batch.length}/${imgs.length})...`);
            const t = await ocrRequest(OCR_MULTI_PROMPT, batch.map(b => ({ data: b.data, mime_type: b.mime_type })), onStatus);
            if (t) outs.push(t);
        }
        return { text: outs.join("\n\n"), count: imgs.length };
    }

    // Phương án cuối cho nút 📸: dựng ảnh từ chữ + hình trong đề (luôn có nội dung)
    async function buildFallbackAttachment(card, target) {
        const txt = card ? scanQuestionText(card).text : extractPageText(target);
        let imgs = [];
        try { imgs = await ENG.collectImages(target, { max: 6, skip: IMG_SKIP, maxSide: 1200 }); } catch (e) {}
        if (!txt && !imgs.length) return null;
        const cv = await ENG.composeFallback(txt, imgs);
        return cv;
    }

    $("gvh-capture").onclick = async (e) => {
        if (ocrBusy) { alert("Đang xử lý, đợi chút..."); return; }
        ocrBusy = true;
        const nativeCapture = e.shiftKey;
        const regionOnly = e.altKey && !nativeCapture;
        const fullPage = !regionOnly && !nativeCapture;
        const st = $("gvh-status");
        const onStatus = t => { try { st.textContent = t; } catch (err) {} };
        try {
            onStatus(nativeCapture
                ? "📸 Đang mở hộp thoại chụp màn hình..."
                : fullPage
                    ? "📸 Đang chụp TOÀN TRANG..."
                    : "📸 Đang chụp vùng đề...");

            let canvas, label, via = "";
            if (nativeCapture) {
                canvas = await captureScreenNative();
                label = "Chụp tab";
            } else if (fullPage) {
                const r = await captureWholePage(onStatus, { allowNative: true });
                canvas = r.canvas; via = r.via || "";
                label = r.method === "native" ? "Chụp tab" : "Toàn trang";
            } else {
                const target = findQuestionCard() || findMainContentArea() || document.body;
                const r = await captureElementSmart(target, onStatus, false, { allowNative: true });
                canvas = r.canvas; via = r.via || "";
                label = r.method === "native" ? "Chụp tab" : "Vùng đề";
            }

            const img = canvasToImage(canvas, fullPage ? 3200 : nativeCapture ? 2200 : 1800);
            clearPastedImage();
            attachCapturedImage(img, label, canvas.width, canvas.height);
            const blank = canvasLooksBlank(canvas);
            onStatus(blank
                ? `⚠️ Ảnh ${canvas.width}×${canvas.height} có vẻ trống — thử Shift+bấm 📸 (chụp thẳng tab) hoặc bấm 🔍 Quét đề`
                : `✓ Đã chụp ${canvas.width}×${canvas.height}${via ? " (" + via + ")" : ""} — Bấm 🔍 Quét đề hoặc 🤖 Giải bài`);
        } catch (err) {
            console.warn("[gvh] chụp lỗi:", err);
            // Mọi cách chụp đều hỏng -> dựng ảnh từ chữ + hình trong đề để vẫn có ảnh đính kèm
            let rescued = false;
            try {
                const card = findQuestionCard();
                const target = card || findMainContentArea() || document.body;
                const cv = await buildFallbackAttachment(card, target);
                if (cv) {
                    clearPastedImage();
                    attachCapturedImage(canvasToImage(cv, 2400), "Ảnh dựng lại (chữ + hình)", cv.width, cv.height);
                    addMessage("⚠️ Không chụp trực tiếp được nên script đã DỰNG LẠI ảnh từ chữ và hình trong đề (đã đính kèm). Chi tiết: " + String(err.message).slice(0, 400), "error");
                    onStatus("✓ Đã dựng ảnh từ chữ + hình trong đề — Bấm 🤖 Giải bài");
                    rescued = true;
                }
            } catch (e2) { console.warn("[gvh] dựng ảnh dự phòng lỗi:", e2); }
            if (!rescued) { addMessage("❌ Lỗi chụp: " + err.message, "error"); onStatus(""); }
        } finally {
            ocrBusy = false;
        }
    };

    $("gvh-ocr").onclick = async (e) => {
        if (ocrBusy) { alert("Đang xử lý, vui lòng đợi..."); return; }
        const forceOCR = e.shiftKey;
        const textOnly = e.altKey;
        const onStatus = (t) => { try { $("gvh-status").textContent = t; } catch (err) {} };
        ocrBusy = true;
        try {
            onStatus("🔍 Đang quét đề...");

            // Chỉ quét đúng khung câu hỏi (không quét tab, menu, tên tài khoản...). Không nhận ra khung thì mới quét vùng chính của trang.
            const card = findQuestionCard();
            const target = card || findMainContentArea() || document.body;
            let pageText, scanInfo = "";
            if (card) {
                const q = scanQuestionText(card);
                pageText = q.text;
                scanInfo = (q.prog ? `câu ${q.prog.text}, ` : "") + (q.optionCount ? `${q.optionCount} đáp án, ` : "");
            } else {
                pageText = extractPageText(target);
                if (target !== document.body && pageText.length < 50) pageText = extractPageText(document.body);
            }

            // Chữ trong iframe khác nguồn (nếu script chạy được trong khung đó)
            try {
                const cf = ENG.crossFrames(document.body);
                if (cf.length) {
                    const ans = await ENG.askFrames(cf, "text", 2500);
                    const ft = [...ans.values()].map(a => (a && a.text || "").replace(/\s+/g, " ").trim()).filter(t => t.length > 3).join("\n");
                    if (ft) { pageText = pageText ? pageText + "\n\n[Nội dung trong khung nhúng]\n" + ft : ft; scanInfo += "có khung nhúng, "; }
                }
            } catch (e) {}

            let combined = pageText || "";
            if (pageText.length >= 12) {
                $("gvh-question").value = pageText;
                onStatus(`📄 Đã quét ${card ? "khung câu hỏi" : "vùng chính của trang"} (${scanInfo}${pageText.length} ký tự)`);
            }

            const hasImgs = pageHasContentImages(target);
            const shouldOCR = !textOnly && (forceOCR || !pageText || pageText.length < (card ? 12 : 50) || hasImgs);
            const notes = [];

            if (shouldOCR && !hasAIKey()) {
                notes.push("⚠️ Đề có ảnh/hình nhưng chưa có API Key nên chưa OCR được — nhập key ở tab 🔑 API Key.");
            } else if (shouldOCR) {
                let ocrText = "", shot = null, how = [];
                // Cách 1: chụp vùng đề (nhiều cách) rồi OCR
                try {
                    onStatus("🖼️ Đang chụp vùng đề + OCR bằng Gemini Vision...");
                    const result = card ? await captureElementSmart(card, onStatus, false) : await captureWholePage(onStatus);
                    shot = result.canvas;
                    onStatus("✨ Gemini đang đọc chữ trong ảnh...");
                    ocrText = await ocrFromCanvas(shot, onStatus);
                    if (ocrText) how.push("ảnh chụp" + (result.via ? " – " + result.via : ""));
                } catch (err1) {
                    console.warn("[gvh] OCR ảnh chụp lỗi:", err1);
                    notes.push("ℹ️ Chụp/OCR ảnh toàn vùng không được (" + String(err1 && err1.message || "không rõ").slice(0, 220) + ") — chuyển sang đọc trực tiếp ảnh trong đề.");
                }
                // Cách 2: đọc thẳng từng ảnh trong đề (không phụ thuộc ảnh chụp) khi cách 1 hỏng/trống, hoặc khi bấm Shift
                if (!ocrText || ocrText.length < 8 || (forceOCR && hasImgs)) {
                    try {
                        const d = await ocrDirectImages(target, onStatus);
                        if (d.text) {
                            ocrText = ocrText ? ocrText + "\n\n[Ảnh trong đề]\n" + d.text : d.text;
                            how.push(d.count + " ảnh trực tiếp");
                        }
                    } catch (err2) { notes.push("⚠️ Đọc ảnh trực tiếp lỗi: " + String(err2 && err2.message || "không rõ")); }
                }
                // Cách 3: chưa có gì -> hỏi người dùng có muốn chụp tab thật không
                if (!ocrText && !pageText) {
                    try {
                        if (confirm("Không đọc được đề bằng DOM/ảnh. Chụp màn hình thật của tab để OCR? (Chrome sẽ hiện hộp thoại chọn tab)")) {
                            const cv = await captureScreenNative();
                            onStatus("✨ Gemini đang đọc ảnh chụp tab...");
                            ocrText = await ocrFromCanvas(cv, onStatus);
                            if (ocrText) how.push("chụp tab thật");
                        }
                    } catch (err3) { notes.push("⚠️ Chụp tab lỗi: " + String(err3 && err3.message || "không rõ")); }
                }
                if (ocrText) {
                    combined = combined ? combined + "\n\n[Phần bổ sung từ OCR ảnh]\n" + ocrText : ocrText;
                    $("gvh-question").value = combined;
                    onStatus("✓ OCR xong (" + how.join(" + ") + ")");
                } else {
                    notes.push("⚠️ OCR không đọc được chữ nào trong ảnh." + (combined ? " (đã giữ phần chữ quét được)." : ""));
                }
            }

            notes.forEach(n => addMessage(n, "error"));
            if (!combined && !$("gvh-question").value.trim()) {
                onStatus("⚠️ Không tìm thấy nội dung — thử Shift+bấm 🔍 hoặc Shift+bấm 📸 Chụp bài");
            } else {
                onStatus(card ? "✓ Đã quét xong khung câu hỏi — Bấm 🤖 Giải bài" : "✓ Đã quét xong — Bấm 🤖 Giải bài");
            }
        } catch (err) {
            addMessage("❌ Lỗi quét đề: " + err.message, "error");
            onStatus("");
        } finally {
            ocrBusy = false;
        }
    };

    $("gvh-ask").onclick = async () => {
        const text = $("gvh-question").value.trim();
        const img = pastedImage;
        if (!text && !img) {
            addMessage("❌ Vui lòng nhập câu hỏi hoặc đính kèm ảnh!", "error");
            return;
        }
        $("gvh-question").value = "";
        clearPastedImage();
        await ask(text || "(Hãy đọc đề trong ảnh và giải chi tiết)", false, img);
    };

    $("gvh-search").onclick = async () => {
        const text = $("gvh-question").value.trim() || selectedText();
        if (!text) { addMessage("❌ Vui lòng nhập câu hỏi hoặc bôi đen văn bản trên trang!", "error"); return; }
        $("gvh-question").value = "";
        await ask(text, true);
    };

    $("gvh-clear").onclick = () => {
        $("gvh-messages").innerHTML = "";
        addMessage("🗑 Đã xóa lịch sử chat. Sẵn sàng giải bài mới!", "ai");
    };

    $("gvh-save-api").onclick = async () => {
        const key = $("gvh-key").value.trim();
        const model = $("gvh-model").value;
        const st = $("gvh-api-status");
        const dsInput = $("gvh-ds-key").value.trim();
        const xkInput = $("gvh-xk-key").value.trim();
        if (!key && !dsInput && !dsReady() && !xkInput && !xkReady()) {
            st.style.color = "#f87171";
            st.textContent = "⚠️ Vui lòng nhập ít nhất một API Key!";
            return;
        }
        if (isDs(model) && !dsInput && !dsReady()) {
            st.style.color = "#f87171";
            st.textContent = "⚠️ Bạn đang chọn model DeepSeek — hãy dán DeepSeek API Key!";
            return;
        }
        if (isXk(model) && !xkInput && !xkReady()) {
            st.style.color = "#f87171";
            st.textContent = "⚠️ Bạn đang chọn model xKiro — hãy dán xKiro API Key!";
            return;
        }
        API_KEY = key;
        MODEL = model;
        store.set("gvh_api_key", key);
        store.set("gvh_model", model);
        store.set("gvh_ds_key", dsInput);
        store.set("gvh_ds_fallback", $("gvh-ds-fallback").checked ? "1" : "0");
        store.set("gvh_xk_key", xkInput);
        store.set("gvh_xk_fallback", $("gvh-xk-fallback").checked ? "1" : "0");
        if (isDs(model)) store.set("gvh_ds_pref", dsId(model));
        if (isXk(model)) store.set("gvh_xk_pref", xkId(model));
        try {
            await testAPI();
            const label = isDs(MODEL) ? "DeepSeek" : isXk(MODEL) ? "xKiro (free)" : API_KEY ? "Gemini" : dsReady() ? "DeepSeek" : "xKiro (free)";
            st.style.color = "#34d399";
            st.textContent = "✓ Kết nối thành công với " + label + "!";
        } catch (e) {
            st.style.color = "#f87171";
            st.textContent = "❌ " + e.message;
        }
    };

    $("gvh-ds-refresh").onclick = () => {
        const ds = $("gvh-ds-status");
        const key = ($("gvh-ds-key").value.trim() || dsKey());
        if (!key) { ds.style.color = "#f87171"; ds.textContent = "⚠️ Hãy dán DeepSeek API Key vào ô trên rồi bấm lại."; return; }
        ds.style.color = "#38bdf8"; ds.textContent = "🔄 Đang lấy danh sách model...";
        gmx({
            method: "GET", url: DEEPSEEK_BASE + "/models", headers: { "Authorization": "Bearer " + key }, timeout: 20000,
            onload(r) {
                try {
                    const d = JSON.parse(r.responseText);
                    if (r.status < 200 || r.status >= 300) throw new Error((d && d.error && d.error.message) || ("HTTP " + r.status));
                    const list = (d.data || d.models || []).map(m => (typeof m === "string" ? m : m && m.id)).filter(Boolean);
                    store.set("gvh_ds_models", JSON.stringify(list));
                    dsRebuildOptions();
                    ds.style.color = "#34d399";
                    ds.textContent = list.length ? `✓ Đã cập nhật ${list.length} model DeepSeek: ` + list.join(", ") : "ℹ️ Không thấy model nào trong tài khoản.";
                } catch (e) { ds.style.color = "#f87171"; ds.textContent = "❌ " + e.message; }
            },
            onerror() { ds.style.color = "#f87171"; ds.textContent = "❌ Lỗi mạng khi kết nối DeepSeek."; },
            ontimeout() { ds.style.color = "#f87171"; ds.textContent = "❌ DeepSeek phản hồi quá lâu."; }
        }, { retries: 1, baseDelay: 1000, timeout: 20000 });
    };

    $("gvh-xk-refresh").onclick = () => {
        const xs = $("gvh-xk-status");
        const key = ($("gvh-xk-key").value.trim() || xkKey());
        if (!key) { xs.style.color = "#f87171"; xs.textContent = "⚠️ Hãy dán key xKiro của bạn vào ô trên rồi bấm lại."; return; }
        xs.style.color = "#38bdf8"; xs.textContent = "🔄 Đang lấy danh sách model...";
        gmx({
            method: "GET", url: XKIRO_BASE + "/models", headers: { "Authorization": "Bearer " + key }, timeout: 20000,
            onload(r) {
                try {
                    const d = JSON.parse(r.responseText);
                    if (r.status < 200 || r.status >= 300) throw new Error((d && d.error && d.error.message) || ("HTTP " + r.status));
                    const all = (d.data || d.models || []).map(m => (typeof m === "string" ? m : m && m.id)).filter(Boolean);
                    const free = all.filter(isOkXk);
                    store.set("gvh_xk_models", JSON.stringify(free));
                    xkRebuildOptions();
                    xs.style.color = "#34d399";
                    xs.textContent = free.length ? `✓ Có ${free.length} model free + nhanh (đã thêm vào danh sách Model ở trên): ` + free.slice(0, 6).map(xkShort).join(", ") : "ℹ️ Không thấy model free + nhanh nào trong tài khoản này.";
                } catch (e) { xs.style.color = "#f87171"; xs.textContent = "❌ " + e.message; }
            },
            onerror() { xs.style.color = "#f87171"; xs.textContent = "❌ Lỗi mạng khi kết nối xKiro."; },
            ontimeout() { xs.style.color = "#f87171"; xs.textContent = "❌ xKiro phản hồi quá lâu."; }
        }, { retries: 1, baseDelay: 1000, timeout: 20000 });
    };

    // Áp dụng giao diện NGAY, không cần tải lại trang (kéo thanh trượt / đổi lựa chọn là thấy đổi luôn)
    function applyAppearanceLive() {
        CURRENT_THEME = $("gvh-theme-select").value;
        CUSTOM_COLOR = $("gvh-custom-color").value;
        const eff = $("gvh-effect-select").value;
        if (eff !== CURRENT_EFFECT) {
            if (CURRENT_EFFECT && CURRENT_EFFECT !== "none") panel.classList.remove(CURRENT_EFFECT);
            CURRENT_EFFECT = eff;
            if (eff && eff !== "none") panel.classList.add(eff);
        }
        FONT_SIZE = $("gvh-fontsize-select").value;
        BG_OPACITY = $("gvh-opacity-range").value;
        BORDER_RADIUS = $("gvh-radius-select").value;
        PANEL_SCALE = $("gvh-scale-range").value;
        ANIM = $("gvh-anim-select").value;
        updateThemeStyles();
    }
    ["gvh-theme-select", "gvh-custom-color", "gvh-effect-select", "gvh-fontsize-select", "gvh-opacity-range", "gvh-radius-select", "gvh-scale-range", "gvh-anim-select"].forEach(id => {
        const el = $(id);
        if (!el) return;
        el.addEventListener("input", applyAppearanceLive);
        el.addEventListener("change", applyAppearanceLive);
    });

    $("gvh-save-appearance").onclick = () => {
        applyAppearanceLive();
        const settings = {
            theme: $("gvh-theme-select").value,
            customColor: $("gvh-custom-color").value,
            effect: $("gvh-effect-select").value,
            fontSize: $("gvh-fontsize-select").value,
            opacity: $("gvh-opacity-range").value,
            radius: $("gvh-radius-select").value,
            scale: $("gvh-scale-range").value,
            anim: $("gvh-anim-select").value
        };
        saveJSON("gvh_appearance_settings", settings);
        const b = $("gvh-save-appearance"), old = b.textContent;
        b.textContent = "✓ Đã lưu & áp dụng ngay!";
        setTimeout(() => { b.textContent = old; }, 1800);
    };

    $("gvh-save-system").onclick = () => {
        if (tempShortcut) {
            TOGGLE_SHORTCUT = tempShortcut;
            saveJSON("gvh_shortcut_obj", tempShortcut);
            const st = $("gvh-system-status");
            st.style.color = "#34d399";
            st.textContent = "✓ Đã lưu phím tắt: " + tempShortcut.display;
            setTimeout(() => { st.textContent = ""; }, 3000);
        }
    };

    const hidePanel = () => {
        btn.classList.remove("gvh-open");
        panel.classList.remove("gvh-show");
        panel.classList.add("gvh-hide");
        setTimeout(() => { if (panel.classList.contains("gvh-hide")) panel.style.display = "none"; }, 250);
    };
    $("gvh-minimize-btn").onclick = hidePanel;
    $("gvh-close").onclick = hidePanel;

    $("gvh-question").addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            $("gvh-ask").click();
        }
    });

    // ============================================================
    // 🔄 CẬP NHẬT TỪ XA & KIỂM TRA PHIÊN BẢN ĐANG DÙNG
    // ============================================================
    const UPDATE_CHECK_INTERVAL = 30 * 60 * 1000;
    let updateInfo = safeJSON("gvh_update_cache");

    function keyVersions(rec) {
        const devs = (rec && rec.devices) || {};
        const set = new Set(Object.keys(devs).map(id => (devs[id] && devs[id].version) || "cũ"));
        return set.size ? Array.from(set).map(v => v === "cũ" ? v : "v" + v).join(", ") : "—";
    }

    function renderVersionStats(data) {
        const el = $("gvh-admin-version-stats");
        if (!el) return;
        const count = {};
        let total = 0;
        for (const k of Object.keys(data || {})) {
            const devs = (data[k] && data[k].devices) || {};
            for (const id of Object.keys(devs)) {
                const v = (devs[id] && devs[id].version) || "cũ";
                count[v] = (count[v] || 0) + 1;
                total++;
            }
        }
        const vs = Object.keys(count).sort((a, b) => a === "cũ" ? 1 : b === "cũ" ? -1 : cmpVer(b, a));
        el.innerHTML = total
            ? vs.map(v => `<div>• <b>${escapeHtml(v === "cũ" ? "Bản cũ (chưa báo phiên bản)" : "v" + v)}</b>: ${count[v]} thiết bị</div>`).join("")
            : "Chưa có thiết bị nào.";
    }

    function updateState() {
        const u = updateInfo || {};
        return {
            latest: u.latest || null,
            notes: u.notes || "",
            hasNew: !!u.latest && cmpVer(u.latest, CURRENT_VERSION) > 0,
            forced: !!u.min && cmpVer(CURRENT_VERSION, u.min) < 0 && !isAdmin
        };
    }

    function openUpdatePage() {
        if (!UPDATE_URL) { alert("Chưa cấu hình link cập nhật. Hãy liên hệ admin để lấy bản mới."); return; }
        try {
            if (typeof GM_openInTab === "function") GM_openInTab(UPDATE_URL, { active: true });
            else window.open(UPDATE_URL, "_blank");
        } catch (e) { window.open(UPDATE_URL, "_blank"); }
    }

    function showForcedOverlay(on, s) {
        let ov = $("gvh-force-update");
        if (!on) { if (ov) ov.remove(); return; }
        if (ov) return;
        ov = document.createElement("div");
        ov.id = "gvh-force-update";
        ov.style.cssText = "position:fixed; inset:0; z-index:2147483647; display:flex; align-items:center; justify-content:center; background:rgba(11,17,32,0.92); font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;";
        const box = document.createElement("div");
        box.style.cssText = "background:#1e293b; color:#e2e8f0; padding:26px; border-radius:20px; max-width:360px; text-align:center; border:1px solid rgba(255,255,255,0.15);";
        const h = document.createElement("div");
        h.style.cssText = "font-size:18px; font-weight:800; margin-bottom:8px;";
        h.textContent = "🔄 Cần cập nhật phiên bản";
        const p = document.createElement("div");
        p.style.cssText = "font-size:13px; line-height:1.6; color:#cbd5e1; margin-bottom:16px; white-space:pre-wrap;";
        p.textContent = `Bạn đang dùng v${CURRENT_VERSION}, bản này không còn được hỗ trợ.\nHãy cập nhật lên v${s.latest || (updateInfo && updateInfo.min) || ""} để tiếp tục.` + (s.notes ? `\n\n📝 ${s.notes}` : "");
        const b1 = document.createElement("button");
        b1.textContent = "⬇ Cập nhật ngay";
        b1.style.cssText = "background:linear-gradient(135deg,#10b981,#047857); color:#fff; border:none; padding:10px 16px; border-radius:12px; font-weight:700; cursor:pointer; margin-right:8px;";
        b1.onclick = openUpdatePage;
        const b2 = document.createElement("button");
        b2.textContent = "🔁 Tôi đã cập nhật, tải lại";
        b2.style.cssText = "background:rgba(255,255,255,0.1); color:#e2e8f0; border:none; padding:10px 16px; border-radius:12px; cursor:pointer;";
        b2.onclick = () => location.reload();
        box.append(h, p, b1, b2);
        ov.appendChild(box);
        document.body.appendChild(ov);
    }

    function renderUpdateUI() {
        const s = updateState();
        const banner = $("gvh-update-banner");
        if (banner) {
            banner.style.display = s.hasNew ? "flex" : "none";
            $("gvh-update-banner-text").textContent = `🚀 Có bản mới v${s.latest} (đang dùng v${CURRENT_VERSION})`;
        }
        if ($("gvh-ver-current")) $("gvh-ver-current").textContent = "v" + CURRENT_VERSION;
        if ($("gvh-ver-latest")) $("gvh-ver-latest").textContent = s.latest ? "v" + s.latest : "chưa rõ";
        if ($("gvh-ver-update-btn")) $("gvh-ver-update-btn").style.display = s.hasNew ? "block" : "none";
        if ($("gvh-ver-notes")) $("gvh-ver-notes").textContent = s.hasNew && s.notes ? "📝 " + s.notes : "";
        showForcedOverlay(s.forced, s);
    }

    async function checkForUpdate(manual) {
        const st = $("gvh-update-status");
        if (manual && st) { st.style.color = "#38bdf8"; st.textContent = "🔄 Đang kiểm tra phiên bản mới..."; }
        try {
            const cfg = (await fbRequest("GET", "app_config")) || {};
            const latest = VER_RE.test(String(cfg.latest || "")) ? String(cfg.latest) : null;
            const min = VER_RE.test(String(cfg.min_version || "")) ? String(cfg.min_version) : null;
            const notes = typeof cfg.notes === "string" ? cfg.notes.slice(0, 500) : "";
            updateInfo = { latest, min, notes };
            store.set("gvh_update_cache", JSON.stringify(updateInfo));
            store.set("gvh_update_checked", String(Date.now()));
            renderUpdateUI();
            if (manual && st) {
                const s = updateState();
                st.style.color = s.hasNew ? "#fbbf24" : "#34d399";
                st.textContent = s.hasNew ? `🚀 Có bản mới v${s.latest}!` : "✓ Bạn đang dùng bản mới nhất.";
                setTimeout(() => { st.textContent = ""; }, 5000);
            }
        } catch (e) {
            if (manual && st) { st.style.color = "#f87171"; st.textContent = "❌ Không kiểm tra được (lỗi mạng), thử lại sau."; }
        }
    }

    function maybeAutoCheck() {
        if (document.hidden || navigator.onLine === false) return;
        const last = parseInt(store.get("gvh_update_checked", "0"), 10) || 0;
        if (Date.now() - last >= UPDATE_CHECK_INTERVAL) checkForUpdate(false);
    }

    $("gvh-ver-check-btn").onclick = () => checkForUpdate(true);
    $("gvh-ver-update-btn").onclick = openUpdatePage;
    $("gvh-update-banner-btn").onclick = openUpdatePage;

    if (isAdmin) {
        $("gvh-admin-latest").value = (updateInfo && updateInfo.latest) || CURRENT_VERSION;
        $("gvh-admin-minver").value = (updateInfo && updateInfo.min) || "";
        $("gvh-admin-notes").value = (updateInfo && updateInfo.notes) || "";
        $("gvh-admin-pub-btn").onclick = async () => {
            const st = $("gvh-admin-status");
            const latest = $("gvh-admin-latest").value.trim();
            const min = $("gvh-admin-minver").value.trim();
            const notes = $("gvh-admin-notes").value.trim().slice(0, 500);
            if (!VER_RE.test(latest) || (min && !VER_RE.test(min))) {
                st.style.color = "#f87171";
                st.textContent = "⚠️ Phiên bản phải dạng số, ví dụ 13.1";
                return;
            }
            if (min && cmpVer(min, latest) > 0) {
                st.style.color = "#f87171";
                st.textContent = "⚠️ Phiên bản tối thiểu không được lớn hơn phiên bản mới nhất.";
                return;
            }
            if (min && !confirm(`Mọi thiết bị đang dùng bản thấp hơn v${min} sẽ bị KHÓA tới khi cập nhật. Tiếp tục?`)) return;
            try {
                await fbRequest("PUT", "app_config", { latest, min_version: min, notes, updated_at: new Date().toISOString() });
                st.style.color = "#34d399";
                st.textContent = `✓ Đã đăng bản v${latest}. Người dùng sẽ thấy thông báo trong tối đa ~30 phút.`;
                checkForUpdate(false);
            } catch (e) {
                st.style.color = "#f87171";
                st.textContent = "❌ Lỗi khi đăng (kiểm tra Rules Firebase cho nhánh app_config).";
            }
        };
    }

    // ============================================================
    // 🎯 TỰ CHỌN ĐÁP ÁN & 🚀 TỰ LÀM TẤT CẢ
    // ============================================================
    let autoBusy = false;
    let autoStopFlag = false;
    const AUTO_SYSTEM = "Bạn là gia sư giải toán và bài tập VioEdu, Violympic cực kỳ cẩn thận, ưu tiên ĐỘ CHÍNH XÁC hơn tốc độ.\n" + CAREFUL_RULES + "\nBạn trả lời DUY NHẤT bằng một JSON hợp lệ, không kèm bất kỳ chữ nào ngoài JSON, không dùng markdown. Phần lời giải nằm trong trường \"work\" và \"check\" của JSON (phải viết TRƯỚC khi đưa ra đáp án).";
    const AUTO_UI_SKIP = "#gvh-panel, #gvh-button, #gvh-lock-screen";
    const AUTO_NAV_SKIP = "nav, header, footer, aside, .menu, .sidebar";
    const AUTO_SELECTOR = '[class*="answer" i], [class*="option" i], [class*="choice" i], [class*="radio" i], [class*="dap-an" i], [class*="dapan" i], [role="radio"], [role="checkbox"], [role="option"]';
    const AUTO_CLASS_RE = /answer|option|choice|radio|dap-?an|(^|[\s_-])(opt|ans)([\s_-]|$)/i;
    const AUTO_SELECTED_RE = /(^|[\s_-])(selected|active|checked|chosen|picked)([\s_-]|$)/i;
    const autoRgb = c => `rgb(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])})`;

    function autoDocs() {
        const docs = [document];
        document.querySelectorAll("iframe").forEach(f => {
            try { const d = f.contentDocument; if (d && d.body) docs.push(d); } catch (e) {}
        });
        return docs;
    }

    function autoVisible(el) {
        if (!el || !el.getBoundingClientRect || !el.ownerDocument.defaultView) return false;
        const r = el.getBoundingClientRect();
        if (r.width < 8 || r.height < 8) return false;
        const cs = el.ownerDocument.defaultView.getComputedStyle(el);
        return cs.display !== "none" && cs.visibility !== "hidden" && parseFloat(cs.opacity) > 0.05;
    }

    const AUTO_MATH_SEL = "img, svg, canvas, .katex, mjx-container, .MathJax, .MathJax_Display, math";
    function autoText(el) {
        const c = el.cloneNode(true);
        c.querySelectorAll(".katex").forEach(k => {
            const a = k.querySelector('annotation[encoding="application/x-tex"]');
            if (a) k.replaceWith(c.ownerDocument.createTextNode(" " + a.textContent + " "));
        });
        c.querySelectorAll(".katex-mathml, mjx-assistive-mml, .MJX_Assistive_MathML, .MathJax_Preview, script, style").forEach(n => n.remove());
        return (c.textContent || "").replace(/\s+/g, " ").trim();
    }
    const autoClass = el => (typeof el.className === "string" ? el.className : "");

    function autoHolder(inp) {
        let best = null, el = inp.parentElement;
        for (let i = 0; i < 5 && el; i++, el = el.parentElement) {
            if (el.querySelectorAll("input[type=radio], input[type=checkbox]").length > 1) break;
            if (autoVisible(el)) best = el;
        }
        return best || (autoVisible(inp) ? inp : null);
    }

    // Thanh menu / liên kết điều hướng / thanh cố định trên đầu trang: KHÔNG BAO GIỜ là ô đáp án
    const AUTO_NAVWORD_RE = /^(vào thi|thành tích|tin tức|thể lệ|đổi quà|trang chủ|thông báo|đăng xuất|đăng nhập|đăng ký|tài khoản|giới thiệu|liên hệ|hỗ trợ|cài đặt)\b/i;
    function autoInNav(el) {
        const doc = el.ownerDocument, win = doc.defaultView;
        for (let a = el, d = 0; a && a.nodeType === 1 && a !== doc.body && a !== doc.documentElement && d < 14; a = a.parentElement, d++) {
            if (a.matches("nav, header, footer, aside, [role='navigation'], [role='menubar'], [role='tablist']")) return true;
            if (/nav|menu|topbar|toolbar|breadcrumb|sidebar|header/i.test(autoClass(a) + " " + (a.id || ""))) {
                const r = a.getBoundingClientRect();
                if (r.height < 160 || r.width < 320) return true; // thanh ngang mỏng hoặc cột bên (không tính khung bọc cả trang)
            }
            const pos = win.getComputedStyle(a).position;
            if (pos === "fixed" || pos === "sticky") { const r = a.getBoundingClientRect(); if (r.top < 140 && r.height < 170) return true; }
        }
        const link = el.closest("a[href]");
        return !!link && !/^(#|javascript:|$)/i.test((link.getAttribute("href") || "").trim());
    }

    function autoGeoCandidates(doc, card) {
        const win = doc.defaultView, out = [];
        const all = doc.body.querySelectorAll("div, li, label, button, a, td, section, p, span");
        let n = 0;
        for (const el of all) {
            if (++n > 6000) break;
            if (el.closest(AUTO_UI_SKIP) || el.closest(AUTO_NAV_SKIP)) continue;
            if (card && !card.contains(el)) continue;
            const r = el.getBoundingClientRect();
            if (r.width < 60 || r.width > 800 || r.height < 26 || r.height > 260) continue;
            const cs = win.getComputedStyle(el);
            if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity) < 0.05) continue;
            const boxy = cs.cursor === "pointer" || cs.boxShadow !== "none"
                || (cs.backgroundColor !== "rgba(0, 0, 0, 0)" && cs.backgroundColor !== "transparent")
                || ["Top", "Right", "Bottom", "Left"].some(s => parseFloat(cs["border" + s + "Width"]) > 0 && cs["border" + s + "Style"] !== "none");
            if (!boxy) continue;
            if (autoInNav(el)) continue;
            if (el.querySelector("input[type=text], input[type=number], textarea, button")) continue;
            const hasMath = !!el.querySelector(AUTO_MATH_SEL);
            const txt = autoText(el);
            if ((!txt && !hasMath) || txt.length > 120) continue;
            out.push(el);
        }
        return out;
    }

    function autoFindAnchor(doc) {
        const re = /ch[ọo]n[^.]{0,25}đ[áa]p\s*[áa]n/i;
        let found = null;
        // Thẻ sâu nhất có chữ khớp: chịu được trường hợp "Hãy chọn <b>1</b> đáp án đúng"
        doc.querySelectorAll("p, i, em, span, div, small, label, li").forEach(el => {
            if (el.closest(AUTO_UI_SKIP)) return;
            const t = (el.textContent || "").replace(/\s+/g, " ").trim();
            if (t.length > 100 || !re.test(t) || !autoVisible(el)) return;
            if ([...el.children].some(c => re.test((c.textContent || "").replace(/\s+/g, " ")))) return;
            found = el.getBoundingClientRect();
        });
        return found;
    }

    const autoDebug = { cands: 0 };
    function autoFindOptionGroup(area) {
        const card = findQuestionCard();
        let g = autoFindOptionGroupCore(area, card);
        if (!g && card) g = autoFindOptionGroupCore(area, null); // không thấy trong khung thì tìm rộng ra (vẫn loại trừ menu)
        return g;
    }

    function autoFindOptionGroupCore(area, card) {
        let best = null;
        autoDebug.cands = 0;
        autoDebug.top = [];
        for (const doc of autoDocs()) {
            const win = doc.defaultView;
            const set = new Set();
            doc.querySelectorAll("input[type=radio], input[type=checkbox]").forEach(inp => {
                if (inp.closest(AUTO_UI_SKIP) || inp.disabled) return;
                if (card && doc === document && !card.contains(inp)) return;
                const h = autoHolder(inp);
                if (h && !autoInNav(h)) set.add(h);
            });
            doc.querySelectorAll(AUTO_SELECTOR).forEach(el => {
                if (el.closest(AUTO_UI_SKIP) || el.closest(AUTO_NAV_SKIP) || !autoVisible(el)) return;
                if (card && doc === document && !card.contains(el)) return;
                if (autoInNav(el)) return;
                const r = el.getBoundingClientRect();
                if (r.width > 900 || r.height > 500) return;
                if (!autoText(el) && !el.querySelector("img, svg, canvas, input")) return;
                if (el.querySelector("input[type=text], input[type=number], textarea")) return;
                set.add(el);
            });
            try { autoGeoCandidates(doc, doc === document ? card : null).forEach(el => set.add(el)); } catch (e) {}
            const anchor = autoFindAnchor(doc);
            let list = [...set];
            autoDebug.cands += list.length;
            list = list.filter(a => list.filter(b => b !== a && a.contains(b)).length < 2);
            list = list.filter(a => !list.some(b => b !== a && b.contains(a)));

            const buckets = new Map();
            const add = (key, el) => { if (!key) return; if (!buckets.has(key)) buckets.set(key, []); buckets.get(key).push(el); };
            list.forEach(el => {
                let p = el.parentElement;
                for (let lvl = 0; lvl < 4 && p; lvl++, p = p.parentElement) add(p, el); // ô đáp án có thể lồng sâu 1-4 tầng thẻ
                add("sig:" + el.tagName + "." + autoClass(el).replace(/(^|\s)(active|selected|checked|chosen|picked|hover|focus|disabled)(?=\s|$)/g, " ").trim().replace(/\s+/g, " "), el); // cùng loại thẻ + cùng class
            });

            buckets.forEach(els => {
                const n = els.length;
                if (n < 2 || n > 10 || !els.every(e => e.tagName === els[0].tagName)) return;
                const rects = els.map(e => e.getBoundingClientRect());
                const ws = rects.map(r => r.width), hs0 = rects.map(r => r.height);
                if (Math.max(...ws) / Math.max(1, Math.min(...ws)) > 1.8 || Math.max(...hs0) / Math.max(1, Math.min(...hs0)) > 3) return; // các ô đáp án phải gần cùng cỡ
                if (els.filter(e => AUTO_NAVWORD_RE.test(autoText(e))).length >= Math.ceil(n * 0.5)) return; // chữ như "Vào thi / Thành tích" => menu
                let score = 0;
                if (n >= 3 && n <= 5) score += 4; else if (n === 2) score += 2;
                if (els.some(e => e.matches("input") || e.querySelector("input[type=radio], input[type=checkbox]"))) score += 3;
                if (els.filter(e => win.getComputedStyle(e).cursor === "pointer").length >= n * 0.6) score += 2;
                if (els.every(e => autoText(e) || e.querySelector("img, svg, canvas"))) score += 1;
                if (doc === document && area && els.every(e => area.contains(e))) score += 2;
                const hs = els.map(e => e.getBoundingClientRect().height);
                if (Math.max(...hs) / Math.max(1, Math.min(...hs)) < 2.5) score += 1;
                score += 1;
                if (els.every(e => AUTO_CLASS_RE.test(autoClass(e)))) score += 2;
                if (rects.every(r => r.width >= 150 && r.height >= 40)) score += 1; // ô đáp án thường to
                if (new Set(els.map(e => e.tagName + autoClass(e).replace(/\b(active|selected|checked|chosen|picked)\b/g, "").trim())).size === 1) score += 1;
                if (anchor) {
                    const top = Math.min(...rects.map(r => r.top));
                    if (top >= anchor.bottom - 8) { score += 4; if (top - anchor.bottom < 400) score += 1; } else score -= 6; // ô đáp án luôn nằm dưới dòng hướng dẫn
                }
                if (autoDebug.top) autoDebug.top.push({ score, texts: els.map(e => autoText(e).slice(0, 18)) });
                if (score >= 5 && (!best || score > best.score)) {
                    const sorted = els.slice().sort((a, b) => (a.compareDocumentPosition(b) & 4) ? -1 : 1);
                    best = { els: sorted, score, doc };
                }
            });
        }
        return best;
    }

    function autoFindTextInputs(area) {
        const out = [];
        autoDocs().forEach(doc => {
            doc.querySelectorAll('input:not([type]), input[type=text], input[type=number], input[type=tel], input[type=search], textarea, [contenteditable=""], [contenteditable="true"]').forEach(el => {
                if (el.closest(AUTO_UI_SKIP) || el.closest(AUTO_NAV_SKIP) || el.disabled || el.readOnly || !autoVisible(el)) return;
                if (doc === document && area && !area.contains(el)) return;
                out.push(el);
            });
        });
        return out.slice(0, 12);
    }

    function autoFetchBlob(url) {
        return new Promise((resolve, reject) => {
            gmx({
                method: "GET", url, responseType: "blob", timeout: 15000,
                onload: r => (r.status >= 200 && r.status < 300 && r.response) ? resolve(r.response) : reject(new Error("HTTP " + r.status)),
                onerror: () => reject(new Error("net")), ontimeout: () => reject(new Error("timeout"))
            }, { retries: 1 });
        });
    }
    function autoDrawable(src, w, h) {
        const c = document.createElement("canvas");
        c.width = w || 300; c.height = h || 150;
        const g = c.getContext("2d");
        g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
        g.drawImage(src, 0, 0, c.width, c.height);
        g.getImageData(0, 0, 1, 1);
        return c;
    }
    async function autoImgToCanvas(img) {
        try { if (img.complete && img.naturalWidth) return autoDrawable(img, img.naturalWidth, img.naturalHeight); } catch (e) {}
        const src = img.currentSrc || img.src;
        if (!src) throw new Error("no src");
        let blob;
        try { blob = await (await fetch(src)).blob(); } catch (e) { blob = await autoFetchBlob(src); }
        return new Promise((resolve, reject) => {
            const u = URL.createObjectURL(blob), im = new Image();
            im.onload = () => { try { resolve(autoDrawable(im, im.naturalWidth || 400, im.naturalHeight || 200)); } catch (e) { reject(e); } finally { URL.revokeObjectURL(u); } };
            im.onerror = () => { URL.revokeObjectURL(u); reject(new Error("decode")); };
            im.src = u;
        });
    }
    async function autoElementImage(el) {
        const img = el.querySelector("img");
        if (img) { try { return canvasToImage(await autoImgToCanvas(img), 700); } catch (e) {} }
        let bg = [255, 255, 255, 1];
        try { bg = planBackgrounds(el)[0]; } catch (e) {}
        try { const r = await ENG.capture(el, { bridge: false, maxScale: 1.5, crop: false }); return canvasToImage(r.canvas, 700, bg); } catch (e) {}
        if (typeof html2canvas === "undefined") throw new Error("no html2canvas");
        const c = await html2canvas(el, { useCORS: true, allowTaint: false, backgroundColor: autoRgb(bg), scale: 1.5, logging: false });
        return canvasToImage(c, 700, bg);
    }

    async function autoAskGemini(parts, onRetry) {
        const opts = { system: AUTO_SYSTEM, temperature: 0, json: true, parts };
        let data;
        try {
            data = await requestGemini("", false, null, MODEL, onRetry, opts);
        } catch (e) {
            if (e.overloaded && MODEL !== FALLBACK_MODEL && API_KEY) data = await requestGemini("", false, null, FALLBACK_MODEL, onRetry, opts);
            else throw e;
        }
        return extractOutput(data);
    }
    function autoParseJson(txt) {
        const t = String(txt || "").trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
        try { return JSON.parse(t); } catch (e) {}
        const m = t.match(/\{[\s\S]*\}/);
        if (m) { try { return JSON.parse(m[0]); } catch (e) {} }
        return null;
    }
    function autoChoiceIndexes(v, max) {
        const out = [];
        [].concat(v === undefined || v === null ? [] : v).forEach(x => {
            let n = typeof x === "number" ? x : parseInt(String(x).trim(), 10);
            if (isNaN(n)) { const m = String(x).trim().toUpperCase().match(/^[A-J]/); if (m) n = m[0].charCodeAt(0) - 64; }
            if (n >= 1 && n <= max && !out.includes(n)) out.push(n);
        });
        return out;
    }

    function autoIsSelected(el) {
        const inp = el.matches("input") ? el : el.querySelector("input[type=radio], input[type=checkbox]");
        if (inp) return !!inp.checked;
        const aria = el.getAttribute("aria-checked") || el.getAttribute("aria-selected") || el.getAttribute("aria-pressed");
        return aria === "true" || AUTO_SELECTED_RE.test(autoClass(el));
    }
    function autoMark(el, color = "#22c55e") {
        const oldO = el.style.outline, oldOff = el.style.outlineOffset;
        el.style.outline = "3px solid " + color; el.style.outlineOffset = "2px";
        setTimeout(() => { el.style.outline = oldO; el.style.outlineOffset = oldOff; }, 5000);
    }
    async function autoClick(el) {
        const doc = el.ownerDocument, win = doc.defaultView;
        const inp = el.matches("input") ? el : el.querySelector("input[type=radio], input[type=checkbox]");
        try { el.scrollIntoView({ block: "center", inline: "nearest" }); } catch (e) {}
        await sleep(80);
        const r = el.getBoundingClientRect();
        const x = r.left + r.width / 2, y = r.top + r.height / 2;
        let t = doc.elementFromPoint(x, y);
        if (!t || !(el.contains(t) || t.contains(el))) t = el;
        const mk = (type, C, extra) => new C(type, Object.assign({ bubbles: true, cancelable: true, composed: true, view: win, clientX: x, clientY: y, button: 0, buttons: type.endsWith("down") ? 1 : 0 }, extra || {}));
        const ptr = { pointerId: 1, pointerType: "mouse", isPrimary: true };
        if (win.PointerEvent) t.dispatchEvent(mk("pointerdown", win.PointerEvent, ptr));
        t.dispatchEvent(mk("mousedown", win.MouseEvent));
        if (win.PointerEvent) t.dispatchEvent(mk("pointerup", win.PointerEvent, ptr));
        t.dispatchEvent(mk("mouseup", win.MouseEvent));
        t.dispatchEvent(mk("click", win.MouseEvent));
        await sleep(120);
        if (inp && !inp.checked) { try { inp.click(); } catch (e) {} await sleep(80); }
    }
    function autoFill(el, value) {
        const win = el.ownerDocument.defaultView;
        el.focus();
        if (el.isContentEditable) { el.textContent = value; }
        else {
            const proto = el.tagName === "TEXTAREA" ? win.HTMLTextAreaElement.prototype : win.HTMLInputElement.prototype;
            const setter = Object.getOwnPropertyDescriptor(proto, "value");
            if (setter && setter.set) setter.set.call(el, value); else el.value = value;
        }
        ["input", "change"].forEach(t => el.dispatchEvent(new win.Event(t, { bubbles: true })));
        el.dispatchEvent(new win.KeyboardEvent("keyup", { bubbles: true, key: "0" }));
    }
    const autoHint = el => ([el.getAttribute("placeholder"), el.getAttribute("aria-label"), el.getAttribute("title"), el.getAttribute("name"), el.parentElement ? autoText(el.parentElement).slice(0, 80) : ""].filter(Boolean).join(" | ")).slice(0, 120);

    async function confirmVipAccess() {
        const s = readSession();
        if (!s) return false;
        if (s.type === "admin") return true;
        try {
            const d = await fetchKeyData(s.key);
            const exp = d && d.expire_date ? new Date(d.expire_date) : null;
            if (!exp || isNaN(exp.getTime()) || new Date() >= exp) return false;
            const v = isVipData(s.key, d);
            if (v !== IS_VIP) setVip(v);
            return v;
        } catch (e) { return IS_VIP; }
    }

    // ===== v13.8: Ô THẢ XUỐNG (thẻ <select> + dropdown tự vẽ: phải bấm mở ô thì đáp án mới hiện ra) =====
    const AUTO_DD_ROLE_SEL = '[role="combobox"], [aria-haspopup="listbox"], [aria-haspopup="true"], [data-toggle="dropdown"], [data-bs-toggle="dropdown"]';
    const AUTO_OPT_SEL = '[role="option"], [role="menuitem"], li, [class*="option" i], [class*="item" i], [class*="choice" i], [data-value], [data-key]';
    const AUTO_POP_SEL = '[role="listbox"], [role="menu"], ul, ol, [class*="dropdown-menu" i], [class*="menu" i], [class*="list" i], [class*="popup" i], [class*="panel" i], [class*="options" i]';
    function autoIsDdToken(t) {
        return /(^|[_-])(dropdown|select|combo|combobox|picker|chooser)([_-]|$)/i.test(t) &&
            !/selected|select-?(all|none)|option|item|menu|list|result|popup|panel|content|icon|arrow|caret|user-?select|text-?select/i.test(t);
    }
    function autoFindDropdowns(area, excludeEls) {
        const found = [];
        const skipEls = excludeEls || [];
        autoDocs().forEach(doc => {
            doc.querySelectorAll("select, " + AUTO_DD_ROLE_SEL + ", [class]").forEach(el => {
                const isSel = el.tagName === "SELECT";
                if (!isSel) {
                    let ok = el.matches(AUTO_DD_ROLE_SEL);
                    if (!ok) { const c = autoClass(el); if (c) ok = c.split(/\s+/).some(autoIsDdToken); }
                    if (!ok) return;
                    if (el.matches("input:not([readonly]), textarea") || el.isContentEditable) return;
                }
                if (el.disabled || el.getAttribute("aria-disabled") === "true") return;
                if (el.closest(AUTO_UI_SKIP) || el.closest(AUTO_NAV_SKIP)) return;
                if (doc === document && area && !area.contains(el)) return;
                if (skipEls.some(o => o === el || o.contains(el) || el.contains(o))) return;
                if (!autoVisible(el)) return;
                const r = el.getBoundingClientRect();
                if (r.width < 24 || r.height < 14) return;
                if (autoInNav(el)) return;
                found.push({ el, kind: isSel ? "native" : "custom" });
            });
        });
        // chỉ giữ phần tử trong cùng (không lấy cả khung bao ngoài)
        let list = found.filter(a => !found.some(b => b !== a && a.el.contains(b.el)));
        const card = findQuestionCard();
        if (card) { const inCard = list.filter(d => card.contains(d.el)); if (inCard.length) list = inCard; }
        return list.slice(0, 12);
    }
    function autoNativeOptions(sel) {
        return [...sel.options].map((o, i) => ({ i, text: (o.textContent || "").replace(/\s+/g, " ").trim(), value: o.value, disabled: o.disabled }))
            .filter(o => !o.disabled && !(o.value === "" && (o.text === "" || /^(-+|\.{2,}|chọn|select|choose|vui lòng chọn)/i.test(o.text))));
    }
    function autoVisibleSet(sel) {
        const s = new Set();
        autoDocs().forEach(d => d.querySelectorAll(sel).forEach(e => { if (!e.closest(AUTO_UI_SKIP) && autoVisible(e)) s.add(e); }));
        return s;
    }
    function autoNewOptions(before, trigger) {
        const cands = [];
        autoDocs().forEach(d => d.querySelectorAll(AUTO_OPT_SEL).forEach(e => {
            if (before.has(e) || e === trigger || e.contains(trigger) || e.closest(AUTO_UI_SKIP) || !autoVisible(e)) return;
            cands.push(e);
        }));
        return cands.filter(e => !cands.some(o => o !== e && e.contains(o)))
            .filter(e => { const t = autoText(e); return (t && t.length <= 200) || e.querySelector(AUTO_MATH_SEL); });
    }
    function autoPopupFallback(beforePop, trigger) {
        let best = null, bestN = 0;
        autoDocs().forEach(d => d.querySelectorAll(AUTO_POP_SEL).forEach(c => {
            if (beforePop.has(c) || c === trigger || c.contains(trigger) || c.closest(AUTO_UI_SKIP) || !autoVisible(c)) return;
            const kids = [...c.children].filter(k => autoVisible(k) && (autoText(k) || k.querySelector(AUTO_MATH_SEL)));
            if (kids.length >= 2 && kids.length <= 40 && kids.length > bestN) { best = kids; bestN = kids.length; }
        }));
        return best || [];
    }
    async function autoOpenDropdown(dd) {
        const before = autoVisibleSet(AUTO_OPT_SEL), beforePop = autoVisibleSet(AUTO_POP_SEL);
        const read = () => { let o = autoNewOptions(before, dd.el); if (!o.length) o = autoPopupFallback(beforePop, dd.el); return o; };
        await autoClick(dd.el);
        let opts = [];
        for (let t = 0; t < 9 && !opts.length; t++) { await sleep(t ? 200 : 120); opts = read(); }
        if (!opts.length) {                      // một số ô chỉ mở bằng click gốc
            try { dd.el.click(); } catch (e) {}
            for (let t = 0; t < 4 && !opts.length; t++) { await sleep(200); opts = read(); }
        }
        return opts;
    }
    async function autoCloseDropdown(dd, opts) {
        const doc = dd.el.ownerDocument, win = doc.defaultView;
        const esc = t => new win.KeyboardEvent(t, { key: "Escape", code: "Escape", keyCode: 27, which: 27, bubbles: true, cancelable: true });
        [dd.el, doc.activeElement, doc].forEach(x => { try { if (x) { x.dispatchEvent(esc("keydown")); x.dispatchEvent(esc("keyup")); } } catch (e) {} });
        await sleep(180);
        if (opts && opts.some(autoVisible)) { await autoClick(dd.el); await sleep(220); }
    }
    function autoDdContext(el, k) {
        try {
            let p = el.parentElement, hops = 0;
            while (p && hops < 4 && autoText(p).length < 20) { p = p.parentElement; hops++; }
            if (!p) return "";
            const path = [];
            for (let n = el; n && n !== p; n = n.parentNode) path.unshift([...n.parentNode.childNodes].indexOf(n));
            const c = p.cloneNode(true);
            let t = c;
            for (const idx of path) t = t && t.childNodes[idx];
            if (t && t.parentNode) t.parentNode.replaceChild(c.ownerDocument.createTextNode(` ⟦ô ${k}⟧ `), t);
            c.querySelectorAll('[role="listbox"], [role="menu"], [role="option"], select, option, ul.menu, [class*="dropdown-menu" i]').forEach(n => n.remove());
            return autoText(c).slice(0, 260);
        } catch (e) { return ""; }
    }
    function autoDdCurrent(dd) {
        try {
            if (dd.kind === "native") { const o = dd.el.options[dd.el.selectedIndex]; return o ? (o.textContent || "").replace(/\s+/g, " ").trim() : ""; }
            return autoText(dd.el).slice(0, 60);
        } catch (e) { return ""; }
    }
    // Mở lần lượt từng ô, đọc danh sách lựa chọn rồi đóng lại
    async function autoScanDropdowns(dds, onStatus) {
        const info = [];
        for (let i = 0; i < dds.length; i++) {
            if (autoStopFlag) break;
            const dd = dds[i];
            onStatus(`🔽 Đang mở ô thả xuống ${i + 1}/${dds.length} để đọc các lựa chọn...`);
            let options = [];
            if (dd.kind === "native") options = autoNativeOptions(dd.el).map(o => ({ text: o.text, ref: o }));
            else {
                const els = await autoOpenDropdown(dd);
                options = els.slice(0, 30).map(e => ({ text: autoText(e) }));
                await autoCloseDropdown(dd, els);
            }
            if (options.length) info.push({ dd, options, context: autoDdContext(dd.el, info.length + 1), current: autoDdCurrent(dd) });
        }
        return info;
    }
    function autoDdIndex(v, options) {
        const s = String(v === undefined || v === null ? "" : v).trim();
        if (/^\d+$/.test(s)) { const n = parseInt(s, 10); return n >= 1 && n <= options.length ? n - 1 : -1; }
        const norm = x => String(x || "").replace(/\s+/g, " ").trim().toLowerCase();
        return options.findIndex(o => norm(o.text) === norm(s));
    }
    async function autoPickDropdown(d, idx) {
        const want = d.options[idx];
        if (d.dd.kind === "native") {
            const sel = d.dd.el, o = sel.options[want.ref.i];
            if (!o) return false;
            const win = sel.ownerDocument.defaultView;
            try { sel.focus(); } catch (e) {}
            const setter = Object.getOwnPropertyDescriptor(win.HTMLSelectElement.prototype, "value");
            if (setter && setter.set) setter.set.call(sel, o.value); else sel.value = o.value;
            o.selected = true;
            ["input", "change"].forEach(t => sel.dispatchEvent(new win.Event(t, { bubbles: true })));
            return sel.selectedIndex === want.ref.i;
        }
        const els = await autoOpenDropdown(d.dd);
        if (!els.length) return false;
        let target = els.length === d.options.length ? els[idx] : null;
        if (!target && want.text) target = els.find(e => autoText(e) === want.text) || null;
        if (!target) { await autoCloseDropdown(d.dd, els); return false; }
        autoMark(target);
        await autoClick(target);
        await sleep(250);
        if (els.some(autoVisible)) await autoCloseDropdown(d.dd, els);
        return true;
    }

    async function autoSolveOnce(ev, dry, fresh, onStatus, onRetry) {
        onStatus("🎯 Đang tìm các ô đáp án trên màn hình...");
        const area = findMainContentArea();
        const group = autoFindOptionGroup(area);
        const inputs = autoFindTextInputs(area);
        const ddFound = autoFindDropdowns(area, group ? group.els : []);
        if (!group && !inputs.length && !ddFound.length) throw new Error(`Không tìm thấy ô đáp án / ô nhập / ô thả xuống nào trên trang (đã xét ${autoDebug.cands} thẻ). Hãy cuộn tới phần câu hỏi rồi thử lại.`);

        let qText = (fresh ? "" : $("gvh-question").value.trim()) || extractPageText(area || document.body);
        qText = qText.slice(0, 5000);
        const optEls = group ? group.els : [];
        const root = area || document.body;
        const hasContentImg = [...root.querySelectorAll("img")].some(im =>
            !im.closest(AUTO_UI_SKIP) && !optEls.some(o => o.contains(im)) && !IMG_SKIP.test(im.currentSrc || im.src || "") && im.getBoundingClientRect().width >= 24);
        const hasMathMarkup = [...root.querySelectorAll(".katex, mjx-container, .MathJax, math")].some(m => !optEls.some(o => o.contains(m)));
        let qImg = null;
        if (pastedImage && !fresh) qImg = pastedImage;
        else if ((ev && ev.shiftKey) || hasContentImg || hasMathMarkup || qText.length < 25) {
            onStatus("📸 Đề có ảnh/công thức, đang chụp vùng đề...");
            try { const r = await captureWholePage(onStatus); qImg = canvasToImage(r.canvas, 2400); } catch (e) {}
        }

        let ddInfo = [];
        if (ddFound.length) { try { ddInfo = await autoScanDropdowns(ddFound, onStatus); } catch (e) { console.warn("[gvh] đọc ô thả xuống lỗi:", e); } }
        const parts = [{ text: "ĐỀ BÀI (chữ đọc từ trang, có thể thiếu công thức dạng ảnh):\n" + (qText || "(không có chữ, xem ảnh)") }];
        if (qImg) { parts.push({ text: "ẢNH CHỤP ĐỀ:" }); parts.push({ inline_data: { mime_type: qImg.mime_type, data: qImg.data } }); }
        const optInfo = [];
        if (group) {
            parts.push({ text: "\nCÁC LỰA CHỌN (đánh số theo thứ tự hiển thị trên màn hình):" });
            let imgCount = 0;
            for (let i = 0; i < optEls.length; i++) {
                const txt = autoText(optEls[i]);
                const needImg = (!txt || optEls[i].querySelector(AUTO_MATH_SEL)) && imgCount < 8;
                let oi = null;
                if (needImg) {
                    onStatus(`🖼️ Đang đọc ảnh đáp án ${i + 1}/${optEls.length}...`);
                    try { oi = await autoElementImage(optEls[i]); imgCount++; } catch (e) {}
                }
                optInfo.push({ text: txt, hasImg: !!oi });
                parts.push({ text: `[${i + 1}] ${txt || (oi ? "(xem ảnh)" : "(trống)")}` });
                if (oi) parts.push({ inline_data: { mime_type: oi.mime_type, data: oi.data } });
            }
        }
        if (inputs.length) {
            parts.push({ text: "\nCÁC Ô NHẬP ĐÁP ÁN (đánh số theo thứ tự):\n" + inputs.map((el, i) => `{${i + 1}} ${autoHint(el) || "(ô nhập)"}`).join("\n") });
        }
        if (ddInfo.length) {
            parts.push({ text: "\nCÁC Ô THẢ XUỐNG (mỗi ô mở ra một danh sách riêng, phải chọn ĐÚNG MỘT lựa chọn cho mỗi ô; ⟦ô k⟧ đánh dấu vị trí ô trong đề):" });
            ddInfo.forEach((d, i) => {
                parts.push({ text: `<${i + 1}> ngữ cảnh: ${d.context || "(không rõ)"}${d.current ? " | đang hiển thị: " + d.current : ""}\n` + d.options.map((o, j) => `   (${j + 1}) ${o.text || "(không có chữ)"}`).join("\n") });
            });
        }
        parts.push({ text: `\nHãy giải bài THẬT CẨN THẬN rồi trả về DUY NHẤT một JSON dạng (giữ đúng thứ tự các trường):\n{"work":"lời giải từng bước, đủ phép tính","check":"kiểm tra lại bằng cách khác và kết quả kiểm tra","choices":[số thứ tự các lựa chọn ĐÚNG],"inputs":{"1":"giá trị ô nhập 1"},"dropdowns":{"1":số thứ tự lựa chọn của ô thả xuống 1},"note":"giải thích rất ngắn (tối đa 25 từ)"}\n- Phải điền "work" và "check" xong rồi mới quyết định "choices"/"inputs". Nếu bước kiểm tra cho kết quả khác thì giải lại và sửa cho đến khi hai cách khớp nhau.\n- Với câu chọn đáp án: so sánh với TỪNG phương án, loại trừ các phương án sai trước khi chọn.\n- Nếu đề thiếu dữ kiện / ảnh không rõ / không chắc chắn: để "choices" là [] và "inputs" là {} và ghi lý do vào "note", KHÔNG đoán bừa.\n- Câu chọn 1 đáp án: "choices" có đúng 1 số. Câu chọn nhiều đáp án: liệt kê tất cả đáp án đúng.\n- Câu điền kết quả: để "choices" là [] và điền "inputs" theo số thứ tự ô nhập; viết số/chữ đúng định dạng đề yêu cầu, không kèm đơn vị nếu ô đã có sẵn đơn vị.\n- Câu có Ô THẢ XUỐNG: điền "dropdowns" theo số ô <k>, giá trị là SỐ THỨ TỰ (1,2,3...) của lựa chọn đúng trong danh sách của chính ô đó; mỗi ô chọn đúng 1 lựa chọn, cân nhắc cả ngữ cảnh xung quanh ô.\n- Nếu không có lựa chọn thì "choices" là [], nếu không có ô nhập thì "inputs" là {}, nếu không có ô thả xuống thì "dropdowns" là {}.` });

        onStatus("🧠 Gemini đang giải bài...");
        const raw = await autoAskGemini(parts, onRetry);
        if (autoStopFlag) throw new Error("Đã dừng theo yêu cầu.");
        const res = autoParseJson(raw);
        if (!res) throw new Error("AI trả lời không đúng định dạng, hãy thử lại.");

        const report = [];
        let choices = autoChoiceIndexes(res.choices !== undefined ? res.choices : (res.choice !== undefined ? res.choice : res.answer), optEls.length);
        const hasRadio = optEls.some(e => e.matches("input[type=radio]") || e.querySelector("input[type=radio]"));
        if (hasRadio && choices.length > 1) choices = [choices[0]];

        for (const n of choices) {
            const el = optEls[n - 1];
            if (autoInNav(el)) { report.push(`Bỏ qua đáp án ${n}: đây là menu/liên kết của trang, không bấm`); continue; }
            autoMark(el);
            const label = optInfo[n - 1].text ? optInfo[n - 1].text.slice(0, 60) : "(đáp án dạng ảnh)";
            if (dry) { report.push(`Đáp án ${n}: ${label} — đã đánh dấu khung xanh (chưa bấm)`); continue; }
            if (autoIsSelected(el)) { report.push(`Đáp án ${n}: ${label} — đã được chọn sẵn`); continue; }
            await autoClick(el);
            report.push(`Đáp án ${n}: ${label} — đã bấm chọn`);
            await sleep(150);
        }

        const iv = res.inputs;
        if (iv && inputs.length) {
            const entries = Array.isArray(iv) ? iv.map((v, i) => [String(i + 1), v]) : Object.entries(iv);
            for (const [k, v] of entries) {
                const el = inputs[parseInt(k, 10) - 1];
                if (!el || v === undefined || v === null || String(v).trim() === "") continue;
                autoMark(el);
                if (dry) { report.push(`Ô nhập ${k}: ${v} — gợi ý (chưa điền)`); continue; }
                autoFill(el, String(v).trim());
                report.push(`Ô nhập ${k}: đã điền "${String(v).trim()}"`);
            }
        }

        const dv = res.dropdowns;
        if (dv && ddInfo.length) {
            const entries = Array.isArray(dv) ? dv.map((v, i) => [String(i + 1), v]) : Object.entries(dv);
            for (const [k, v] of entries) {
                if (autoStopFlag) throw new Error("Đã dừng theo yêu cầu.");
                const d = ddInfo[parseInt(k, 10) - 1];
                if (!d) continue;
                const idx = autoDdIndex(v, d.options);
                if (idx < 0) continue;
                const label = (d.options[idx].text || "(không có chữ)").slice(0, 60);
                autoMark(d.dd.el);
                if (dry) { report.push(`Ô thả xuống ${k}: "${label}" — gợi ý (chưa chọn)`); continue; }
                const ok = await autoPickDropdown(d, idx);
                report.push(`Ô thả xuống ${k}: ${ok ? "đã chọn" : "KHÔNG chọn được"} "${label}"`);
                await sleep(200);
            }
        }

        if (!report.length) throw new Error("AI không chọn được đáp án nào khớp với các ô trên trang." + (res.note ? " Ghi chú của AI: " + String(res.note).slice(0, 200) : ""));
        const note = res.note ? "\n💡 " + String(res.note).slice(0, 200) : "";
        return { report, note };
    }

    const AUTO_KW_CONFIRM = ["xác nhận", "trả lời", "gửi đáp án", "kiểm tra", "chốt", "đồng ý", "confirm", "submit answer", "check answer", "check", "verify", "send answer"];
    const AUTO_KW_NEXT = ["câu tiếp", "câu sau", "tiếp theo", "tiếp tục", "làm tiếp", "bài tiếp", "next", "continue", "proceed"];
    const AUTO_FINAL_RE = /nộp|kết thúc|hoàn thành|thoát|xem kết quả|làm lại|finish|submit(?! answer\b)/i;
    const autoFlag = k => store.get(k, "1") !== "0";
    function autoKw(key, def) {
        const raw = String(store.get(key, "") || "").trim();
        const list = raw ? raw.split(",").map(x => x.trim().toLowerCase()).filter(Boolean) : [];
        return list.length ? list : def;
    }
    function autoInFinalDialog(el) {
        const d = el.closest('[role="dialog"], [class*="modal" i], [class*="popup" i]');
        return !!d && AUTO_FINAL_RE.test(autoText(d).slice(0, 300).toLowerCase());
    }
    function autoButtons() {
        const out = [];
        autoDocs().forEach(doc => {
            doc.querySelectorAll('button, a[href], input[type=button], input[type=submit], [role="button"], [class*="btn" i], [class*="button" i]').forEach(el => {
                if (el.closest(AUTO_UI_SKIP) || !autoVisible(el)) return;
                const raw = (el.tagName === "INPUT" ? el.value : autoText(el)) || el.getAttribute("aria-label") || el.getAttribute("title") || "";
                const text = String(raw).replace(/\s+/g, " ").trim().toLowerCase();
                if (!text || text.length > 40) return;
                const disabled = !!el.disabled || el.getAttribute("aria-disabled") === "true" || /(^|[\s_-])disabled([\s_-]|$)/i.test(autoClass(el));
                out.push({ el, text, disabled });
            });
        });
        return out.filter(b => !out.some(o => o !== b && b.el.contains(o.el) && o.text === b.text));
    }
    function autoFindButton(kind) {
        const kws = kind === "confirm" ? autoKw("gvh_kw_confirm", AUTO_KW_CONFIRM) : autoKw("gvh_kw_next", AUTO_KW_NEXT);
        const cands = autoButtons().filter(b => !b.disabled && !AUTO_FINAL_RE.test(b.text) && !autoInFinalDialog(b.el) && kws.some(k => b.text.includes(k)));
        cands.sort((a, b) => a.text.length - b.text.length);
        return cands[0] || null;
    }
    function autoFinalVisible() { return autoButtons().find(b => !b.disabled && AUTO_FINAL_RE.test(b.text)) || null; }
    function autoButtonsHint() {
        const t = [...new Set(autoButtons().map(b => b.text))].slice(0, 10);
        return t.length ? "Các nút đang thấy: " + t.join(" | ") + ". Nếu nút có tên khác, hãy nhập chữ đó vào ô trong Setting." : "Không thấy nút nào trên trang.";
    }
    async function autoPress(el) {
        const doc = el.ownerDocument, win = doc.defaultView;
        try { el.scrollIntoView({ block: "center", inline: "nearest" }); } catch (e) {}
        await sleep(80);
        const r = el.getBoundingClientRect();
        const x = r.left + r.width / 2, y = r.top + r.height / 2;
        const mk = (type, C, extra) => new C(type, Object.assign({ bubbles: true, cancelable: true, composed: true, view: win, clientX: x, clientY: y, button: 0, buttons: type.endsWith("down") ? 1 : 0 }, extra || {}));
        const ptr = { pointerId: 1, pointerType: "mouse", isPrimary: true };
        if (win.PointerEvent) el.dispatchEvent(mk("pointerdown", win.PointerEvent, ptr));
        el.dispatchEvent(mk("mousedown", win.MouseEvent));
        if (win.PointerEvent) el.dispatchEvent(mk("pointerup", win.PointerEvent, ptr));
        el.dispatchEvent(mk("mouseup", win.MouseEvent));
        el.click();
        await sleep(150);
    }

    async function autoWaitFor(fn, timeoutMs, stepMs = 250) {
        const t0 = Date.now();
        for (;;) {
            let v = null; try { v = fn(); } catch (e) {}
            if (v) return v;
            if (autoStopFlag || Date.now() - t0 >= timeoutMs) return null;
            await sleep(stepMs);
        }
    }

    function autoSignature() {
        try {
            const area = findMainContentArea();
            const group = autoFindOptionGroup(area);
            const inputs = autoFindTextInputs(area);
            const opts = group ? group.els.map(e => autoText(e)).join("|") : "";
            const q = String(extractPageText(area || document.body) || "").replace(/\d{1,2}\s*:\s*\d{2}(\s*:\s*\d{2})?/g, "").replace(/\s+/g, " ").slice(0, 300);
            let ddn = 0; try { ddn = autoFindDropdowns(area, group ? group.els : []).length; } catch (e) {}
            return q + "##" + opts + "##" + inputs.length + "##" + ddn;
        } catch (e) { return ""; }
    }

    async function autoSubmitAndAdvance(onStatus) {
        // Violympic: bấm Xác nhận là trang TỰ sang câu tiếp theo, nên chỉ cần chờ câu mới hiện ra.
        // Nút "Câu tiếp theo" chỉ là phương án dự phòng (nếu trang không tự chuyển).
        const out = { confirmed: false, advanced: false, reason: "" };
        const doConfirm = autoFlag("gvh_auto_confirm"), doNext = autoFlag("gvh_auto_next");
        const before = autoSignature();
        if (doConfirm) {
            onStatus("✅ Đang tìm nút Xác nhận...");
            const cb = await autoWaitFor(() => autoFindButton("confirm"), 3000);
            if (cb) {
                await autoPress(cb.el);
                out.confirmed = true;
                onStatus("⏳ Đã xác nhận, đang chờ trang tự sang câu mới...");
                const changed = await autoWaitFor(() => autoSignature() !== before, 7000, 400);
                if (changed) { await sleep(500); out.advanced = true; return out; }
            }
        }
        if (autoStopFlag) { out.reason = "stopped"; return out; }
        if (doNext) {
            onStatus("➡️ Trang chưa tự chuyển, đang tìm nút Câu tiếp theo...");
            const nb = await autoWaitFor(() => autoFindButton("next"), 2500);
            if (nb) {
                await autoPress(nb.el);
                onStatus("⏳ Đang chờ câu mới hiện ra...");
                const changed = await autoWaitFor(() => autoSignature() !== before, 8000, 500);
                out.advanced = !!changed;
                if (!changed) out.reason = "same";
                return out;
            }
        }
        if (autoFinalVisible()) out.reason = "final";
        else out.reason = out.confirmed ? "stuck" : "none";
        return out;
    }

    function autoSubmitReport(r) {
        const l = [];
        if (r.confirmed) l.push("✅ Đã bấm nút Xác nhận");
        else if (autoFlag("gvh_auto_confirm")) l.push("⚠️ Không thấy nút Xác nhận để bấm");
        if (r.advanced) l.push("➡️ Đã sang câu tiếp theo");
        if (r.reason === "final") l.push("🏁 Đã tới bước Nộp bài / Kết thúc — script KHÔNG tự bấm, hãy tự kiểm tra rồi nộp.");
        else if (r.reason === "same") l.push("⚠️ Đã bấm Câu tiếp theo nhưng trang chưa đổi sang câu mới.");
        else if (r.reason === "stuck") l.push("⚠️ Đã bấm Xác nhận nhưng trang chưa sang câu mới (có thể đã hết câu hoặc trang đang tải). " + autoButtonsHint());
        else if (r.reason === "none") l.push("⚠️ Không thấy nút Xác nhận. " + autoButtonsHint());
        else if (autoFlag("gvh_auto_confirm") && !r.confirmed && !r.advanced) l.push(autoButtonsHint());
        return l.join("\n");
    }

    $("gvh-auto").onclick = async (ev) => {
        if (!(await confirmVipAccess())) {
            addMessage("🔒 Nút 🎯 Tự chọn chỉ dành cho Key VIP và Admin. Hãy liên hệ admin để nâng cấp Key.", "error");
            return;
        }
        if (autoBusy || ocrBusy) { alert("Đang xử lý, vui lòng đợi..."); return; }
        if (!hasAIKey()) { addMessage("❌ Vui lòng nhập API Key trong phần tab '🔑 API Key'.", "error"); return; }
        autoBusy = true; ocrBusy = true;
        const autoBtn = $("gvh-auto"), st = $("gvh-status");
        autoBtn.disabled = true;
        autoStopFlag = false;
        const onStatus = (t) => { try { st.textContent = t; } catch (e) {} };
        const onRetry = (n, max) => onStatus(`⏳ Kết nối chậm, đang thử lại (${n}/${max})...`);
        const dry = !!(ev && ev.altKey) || store.get("gvh_auto_click", "1") === "0";
        try {
            const r = await autoSolveOnce(ev, dry, false, onStatus, onRetry);
            const willSubmit = !dry && (autoFlag("gvh_auto_confirm") || autoFlag("gvh_auto_next"));
            addMessage("🎯 " + (dry ? "Gợi ý đáp án (chế độ chỉ đánh dấu):" : "Tự chọn đáp án:") + "\n• " + r.report.join("\n• ") + r.note +
                (willSubmit ? "" : "\n(Hãy kiểm tra lại rồi tự bấm Nộp bài / Câu tiếp.)"), "ai");
            if (dry) onStatus("✓ Đã đánh dấu đáp án — bạn tự bấm chọn");
            else if (willSubmit) {
                const sres = await autoSubmitAndAdvance(onStatus);
                const rep = autoSubmitReport(sres);
                if (rep) addMessage(rep, "ai");
                onStatus(sres.advanced ? "✓ Đã chọn, xác nhận và sang câu mới" : sres.confirmed ? "✓ Đã chọn và xác nhận" : "✓ Đã chọn xong — hãy kiểm tra rồi nộp");
            } else onStatus("✓ Đã chọn xong — hãy kiểm tra rồi nộp");
        } catch (err) {
            console.error("[gvh] tự chọn đáp án lỗi:", err);
            addMessage("❌ Tự chọn đáp án thất bại: " + (err && err.message ? err.message : "không rõ"), "error");
            onStatus("❌ Tự chọn thất bại");
        } finally {
            autoBusy = false; ocrBusy = false;
            autoBtn.disabled = false;
        }
    };

    let autoAllRunning = false;
    $("gvh-auto-all").onclick = async (ev) => {
        const allBtn = $("gvh-auto-all"), st = $("gvh-status");
        const onStatus = (t) => { try { st.textContent = t; } catch (e) {} };
        if (autoAllRunning) { autoStopFlag = true; onStatus("⏹ Sẽ dừng sau khi xong thao tác hiện tại..."); return; }
        if (!(await confirmVipAccess())) {
            addMessage("🔒 Nút 🚀 Tự làm tất cả chỉ dành cho Key VIP và Admin. Hãy liên hệ admin để nâng cấp Key.", "error");
            return;
        }
        if (autoBusy || ocrBusy) { alert("Đang xử lý, vui lòng đợi..."); return; }
        if (!hasAIKey()) { addMessage("❌ Vui lòng nhập API Key trong phần tab '🔑 API Key'.", "error"); return; }
        if (store.get("gvh_auto_click", "1") === "0") { addMessage("⚠️ Hãy bật 'Tự bấm chọn đáp án' trong tab Setting trước khi dùng 🚀 Tự làm tất cả.", "error"); return; }
        if (!autoFlag("gvh_auto_confirm")) { addMessage("⚠️ 🚀 cần bật 'tự bấm Xác nhận' trong tab Setting (Violympic tự sang câu sau khi xác nhận).", "error"); return; }
        const max = Math.max(1, Math.min(200, parseInt(store.get("gvh_auto_max", "30"), 10) || 30));
        autoAllRunning = true; autoStopFlag = false; autoBusy = true; ocrBusy = true;
        const oldLabel = allBtn.textContent;
        allBtn.textContent = "⏹ Dừng";
        $("gvh-auto").disabled = true;
        const onRetry = (n, m) => onStatus(`⏳ Kết nối chậm, đang thử lại (${n}/${m})...`);
        let done = 0, lastSig = null, why = "";
        try {
            while (done < max && !autoStopFlag) {
                if (done > 0 && done % 5 === 0 && !(await confirmVipAccess())) { why = "Key không còn quyền VIP."; break; }
                const sig = autoSignature();
                if (lastSig !== null && sig === lastSig) { why = "Trang không chuyển sang câu mới."; break; }
                lastSig = sig;
                onStatus(`🚀 Câu ${done + 1}/${max}: đang giải...`);
                const r = await autoSolveOnce(ev, false, true, onStatus, onRetry);
                if (autoStopFlag) { why = "Bạn đã bấm dừng."; done++; addMessage(`🚀 Câu ${done}: ` + r.report.join(" • ") + " (đã dừng trước khi xác nhận)", "ai"); break; }
                const sres = await autoSubmitAndAdvance(onStatus);
                done++;
                addMessage(`🚀 Câu ${done}: ` + r.report.join(" • ") + r.note + (sres.confirmed ? " ✅" : ""), "ai");
                if (!sres.advanced) {
                    why = sres.reason === "final" ? "Đã tới bước Nộp bài / Kết thúc — hãy tự kiểm tra rồi nộp."
                        : sres.reason === "stopped" ? "Bạn đã bấm dừng."
                        : autoSubmitReport(sres).replace(/\n/g, " ");
                    break;
                }
                await sleep(1000);
            }
            if (!why) why = done >= max ? `Đã đạt giới hạn ${max} câu cho mỗi lần chạy.` : "Bạn đã bấm dừng.";
        } catch (err) {
            console.error("[gvh] tự làm tất cả lỗi:", err);
            why = "Lỗi: " + (err && err.message ? err.message : "không rõ");
        } finally {
            autoAllRunning = false; autoStopFlag = false; autoBusy = false; ocrBusy = false;
            allBtn.textContent = oldLabel;
            $("gvh-auto").disabled = false;
        }
        addMessage(`🚀 Dừng sau ${done} câu. ${why}\n(Hãy tự kiểm tra lại các câu đã làm.)`, "ai");
        onStatus(`🚀 Đã làm ${done} câu — dừng`);
    };

    // Công tắc: suy nghĩ kỹ
    (() => {
        const tg = $("gvh-think-toggle");
        if (!tg) return;
        tg.checked = THINK_MODE;
        tg.onchange = () => { THINK_MODE = tg.checked; store.set("gvh_think", tg.checked ? "1" : "0"); };
    })();

    // Công tắc & ô nhập: xác nhận / câu tiếp / chữ trên nút / số câu tối đa
    (() => {
        const bind = (id, key) => { const tg = $(id); if (!tg) return; tg.checked = store.get(key, "1") !== "0"; tg.onchange = () => store.set(key, tg.checked ? "1" : "0"); };
        bind("gvh-auto-confirm-toggle", "gvh_auto_confirm");
        bind("gvh-auto-next-toggle", "gvh_auto_next");
        const txt = (id, key) => { const el = $(id); if (!el) return; el.value = store.get(key, ""); el.onchange = () => store.set(key, el.value.trim()); };
        txt("gvh-kw-confirm", "gvh_kw_confirm");
        txt("gvh-kw-next", "gvh_kw_next");
        txt("gvh-auto-max", "gvh_auto_max");
    })();

    // Công tắc: tự bấm hay chỉ đánh dấu
    (() => {
        const tg = $("gvh-auto-click-toggle");
        if (!tg) return;
        tg.checked = store.get("gvh_auto_click", "1") !== "0";
        tg.onchange = () => store.set("gvh_auto_click", tg.checked ? "1" : "0");
    })();

    // Gợn sóng khi bấm nút
    panel.addEventListener("pointerdown", (ev) => {
        if (ANIM === "off") return;
        const b = ev.target.closest && ev.target.closest(".gvh-action-btn, #gvh-actions button, .gvh-tab-btn, .gvh-icon, .gvh-note-actions button");
        if (!b || b.disabled) return;
        const r = b.getBoundingClientRect();
        const k = parseFloat(PANEL_SCALE) || 1;
        const size = Math.max(r.width, r.height) / k * 2;
        const sp = document.createElement("span");
        sp.className = "gvh-ripple";
        sp.style.cssText = `width:${size}px;height:${size}px;left:${(ev.clientX - r.left) / k - size / 2}px;top:${(ev.clientY - r.top) / k - size / 2}px;`;
        b.appendChild(sp);
        setTimeout(() => sp.remove(), 650);
    });

    // Rung hộp mở khóa khi nhập sai
    (() => {
        const er = $("gvh-lock-error"), box = $("gvh-lock-box");
        if (!er || !box) return;
        new MutationObserver(() => {
            if (/^(❌|⚠️)/.test(er.textContent)) {
                box.classList.remove("gvh-shake");
                void box.offsetWidth;
                box.classList.add("gvh-shake");
            }
        }).observe(er, { childList: true, characterData: true, subtree: true });
    })();

    applyVipUI();
    renderUpdateUI();
    setTimeout(maybeAutoCheck, 2500);
    setInterval(maybeAutoCheck, 5 * 60 * 1000);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) maybeAutoCheck(); });

})();
