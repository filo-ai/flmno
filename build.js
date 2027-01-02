#!/usr/bin/env node
/**
 * flmno site builder
 * ------------------
 * Reads content.json and writes one HTML file per project into projects/<slug>/index.html
 *
 * Usage:
 *   node build.js              → rebuild all projects
 *   node build.js galen-tines-zine   → rebuild one project
 */

const fs   = require("fs");
const path = require("path");

const ROOT    = __dirname;
const CONTENT = JSON.parse(fs.readFileSync(path.join(ROOT, "content.json"), "utf8"));

// ── Helpers ────────────────────────────────────────────────────────────────

function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const isVideo = (src) => /\.(mp4|webm|mov)$/i.test(src || "");

// Resize remote /media/ images on request; local /assets/ files pass through untouched
function imgFit(url, h = 900, q = 82, w = Math.round(h * 1.8)) {
  if (!url || !url.startsWith("/media/") || url.includes("/v1/")) return url;
  const m = url.match(/^\/media\/[^/]+~mv2\.[a-z]+/i);
  if (!m) return url;
  const fname = m[0].split("/").pop();
  return `${m[0]}/v1/fit/w_${w},h_${h},q_${q},usm_0.33_1.00_0.20,enc_avif,quality_auto/${fname}`;
}

function imgFill(url, w, h, q = 82) {
  if (!url || !url.startsWith("/media/") || url.includes("/v1/")) return url;
  if (!h) return imgFit(url, w, q, w);
  const fname = url.split("/").pop();
  return `${url}/v1/fill/w_${w},h_${h},al_c,q_${q},usm_0.33_1.00_0.20,enc_avif,quality_auto/${fname}`;
}

// Image or looping video, whichever the source is
const VIDEO_DIMS = {};
function videoRatio(src) {
  if (src in VIDEO_DIMS) return VIDEO_DIMS[src];
  let r = "";
  try {
    const out = require("child_process").execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", path.join(__dirname, src)], { encoding: "utf8" }).trim();
    const [w, h] = out.split(",").map(Number);
    if (w && h) r = ` style="aspect-ratio:${w}/${h}"`;
  } catch {}
  return (VIDEO_DIMS[src] = r);
}
function media(src, url, attrs = "", alt = "", sizes = "") {
  return isVideo(src)
    ? `<video src="${src}" autoplay muted loop playsinline preload="metadata" aria-label="${esc(alt)}"${videoRatio(src)}${attrs}></video>`
    : `<img src="${url}" alt="${esc(alt)}" class="fade-img" onload="this.classList.add('is-loaded')" onerror="this.classList.add('is-loaded')"${sizeAttrs(src, sizes)}${attrs}>`;
}

const ARROW  = `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 20V4M5 11l7-7 7 7" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const EXPAND = `<svg viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M8 1h5v5M6 13H1V8"/></svg>`;
const CLOSE  = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M2 2l12 12M14 2L2 14"/></svg>`;

// ── Sections ────────────────────────────────────────────────────────────────


// ── Responsive images: smaller copies (-800/-1400.webp) listed in assets/images/sizes.json ──
// Cache-busting: a short hash of the shared page CSS/JS, so browsers fetch new versions after each deploy
const ASSET_V = (() => { const h = (f) => { try { return require("crypto").createHash("sha1").update(fs.readFileSync(path.join(__dirname, "projects", f))).digest("hex").slice(0, 8); } catch { return "0"; } }; return { css: h("case-study.css"), js: h("case-study.js") }; })();
const SIZES = (() => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, "assets", "images", "sizes.json"), "utf8")); } catch { return {}; } })();
const variant = (src, vw) => src.replace(/\.[a-z0-9]+$/i, `-${vw}.webp`);
function sizeAttrs(src, sizes) {
  const e = SIZES[src];
  if (!e) return "";
  let out = ` width="${e.w}" height="${e.h}"`;
  if (e.v.length && sizes) out += ` srcset="${[...e.v.map(vw => `${variant(src, vw)} ${vw}w`), `${src} ${e.w}w`].join(", ")}" sizes="${sizes}"`;
  return out;
}
const ph = (src) => (SIZES[src]?.c || "#141417");
const smallest = (src) => (SIZES[src]?.v.length ? variant(src, SIZES[src].v[0]) : src);

// ── Alt text: explicit override in content.json ("alts": { "<path>": "text" }), else drafted from the filename ──
let PAGE = { slug: "", title: "", alts: {}, pdfs: {}, gallery: [], notes: {}, carousel: [], triples: 0, quads: [], fulls: [], scrollshots: false };
function altFor(src, i) {
  if (PAGE.alts[src]) return PAGE.alts[src];
  let name = src.split("/").pop().replace(/\.[a-z0-9]+$/i, "").split("--").pop();
  const generic = /~mv2|^[0-9a-f]{6}_[0-9a-f]{12,}|^img[_-]?\d+$|^asset[-_ ]?\d+|^\d+$|f000$/i.test(name) || name.length < 3;
  if (generic) return `${PAGE.title}, image ${i + 1}`;
  name = name.replace(/[-_]+/g, " ").replace(/\b(\d+x|final|edited|copy|flmno|v\d+)\b/gi, "").replace(/\s+\d+$/, "").replace(/\s+/g, " ").trim();
  if (!name) return `${PAGE.title}, image ${i + 1}`;
  return `${PAGE.title}: ${name.charAt(0).toUpperCase()}${name.slice(1)}`;
}


// ── One label for every image: small eyebrow + Reckless title ──
const imgLabel = (eyebrow, title, tag = "span", note = "") => (!eyebrow && !title && !note) ? "" :
  `<${tag} class="img-label"${tag === "span" ? ' aria-hidden="true"' : ""}>${eyebrow ? `<span class="img-label__eyebrow">${esc(eyebrow)}</span>` : ""}<span class="img-label__title">${esc(title)}</span>${note ? `<span class="img-label__note">${esc(note)}</span>` : ""}</${tag}>`;
// Word-linked photo: a word in a story that shows its photo on hover (tap on phones)
const peek = (t, src) => { const z = SIZES[src]; const small = z && (z.v || []).includes(800) ? src.replace(/\.webp$/, "-800.webp") : src; return `<span class="cs-peek" tabindex="0" role="button" aria-expanded="false">${t}<span class="cs-peek__card" aria-hidden="true"><img src="${small}" alt="" loading="lazy" draggable="false"></span></span>`; };
const descFor = (src, i) => { const a = altFor(src, i); return a.includes(": ") ? a.split(": ").slice(1).join(": ") : ""; };
const tagsFor = (href) => {
  const m = String(href || "").match(/projects\/([^/"]+)|^\.\.\/([^/"]+)\//);
  const slug = m && (m[1] || m[2]);
  if (HOME_HOVER[slug]) return HOME_HOVER[slug];
  return (PROJECT_TAG_LIST[slug] || []).map(t => FILTER_LABELS[t] || t).join(", ") || "Project";
};

function renderEmbed(e) {
  if (!e?.url) return "";
  const host = e.url.replace(/^https?:\/\//, "").replace(/\/$/, "");
  return `
    <section class="cs-embed" aria-label="Live website">
      <div class="cs-embed__window">
        <div class="cs-embed__bar"><span class="cs-embed__dots" aria-hidden="true"><i></i><i></i><i></i></span><span class="cs-embed__url">${esc(host)}</span><a class="cs-embed__open" href="${esc(e.url)}" target="_blank" rel="noopener">Open site &#8599;</a></div>
        <iframe class="cs-embed__frame" src="${esc(e.url)}" title="${esc(e.title || "Live website")}" loading="lazy" referrerpolicy="no-referrer"></iframe>
      </div>
    </section>`;
}

function renderGrid(gallery) {
  if (!gallery?.length) return "";
  const tiles = gallery.map((src, i) =>
    `        <li class="cs-grid__item"><figure style="background-color:${(PAGE.light || []).includes(src) ? "#f1f0ea" : ph(src)}">${media(src, imgFit(src, 600, 80), ' loading="lazy" draggable="false"', altFor(src, i), "(max-width: 680px) 50vw, 320px")}<figcaption>${esc(descFor(src, i))}</figcaption></figure></li>`
  ).join("\n");
  return `
    <section class="cs-grid" aria-label="Project images">
      <ul class="cs-grid__list">
${tiles}
      </ul>
    </section>`;
}

// One card per brochure (content.json "guides"): tap the picture or the button for that guide's own story
function renderGuides(guides, gallery = []) {
  const cards = guides.map((g, n) =>
    `      <figure class="cs-guides__card">
        <button class="cs-guides__img" type="button" data-open="${esc(g.key)}" aria-label="${esc(g.name)}${g.pill ? ` (${esc(g.pill)})` : ""}: read the full story" style="background-color:${ph(g.image)}">${g.pill ? `<span class="cs-guides__pill">${esc(g.pill)}</span>` : ""}${media(g.image, g.image, ` draggable="false"${n === 0 ? ` style="view-transition-name: p-${PAGE.slug}"` : ""}`, altFor(g.image, n), "(max-width: 680px) 82vw, 34vw")}<span class="cs-pill cs-guides__cta" aria-hidden="true">Read the full story ${EXPAND}</span></button>
        <figcaption>${esc(g.name)}</figcaption>
      </figure>`).join("\n");
  const stills = gallery.filter(s => !isVideo(s));
  const explore = stills.length > 1 ? `
      <figure class="cs-guides__card cs-guides__card--explore">
        <button class="cs-explore" type="button" data-open="gallery">
          <span class="cs-explore__stack" aria-hidden="true">
${stills.slice(0, 3).map(t => `            <span class="cs-explore__thumb"><img src="${imgFill(smallest(t), 280, 280, 75)}" alt="" loading="lazy" draggable="false"></span>`).join("\n")}
          </span>
          <span class="cs-explore__label"><span>Explore the gallery</span>${EXPAND}</span>
        </button>
      </figure>` : "";
  return `
    <section class="cs-guides" aria-label="Brochures">
${cards}${explore}
    </section>`;
}

function renderCarousel(gallery) {
  if (!gallery?.length) return "";
  const lead = (PAGE.carousel && PAGE.carousel.length ? PAGE.carousel : gallery).slice(0, 3);
  const slides = lead.map((src, i) =>
    `      <button class="cs-carousel__item" type="button" data-open="gallery" aria-label="Open gallery" style="background-color:${ph(src)}">` +
    `${media(src, imgFit(src, 900, 82), ` loading="eager" draggable="false"${i === 0 ? ` style="view-transition-name: p-${PAGE.slug}"` : ""}`, altFor(src, i), "(max-width: 680px) 85vw, 480px")}${imgLabel("", descFor(src, i), "span", PAGE.notes[src])}</button>`
  ).join("\n");

  const stills = gallery.filter(s => !isVideo(s));
  const rest   = stills.slice(3).length ? stills.slice(3) : stills;
  const thumbs = [...rest, ...rest, ...rest].slice(0, 3);
  const thumbHtml = thumbs.map(t =>
    `          <span class="cs-explore__thumb"><img src="${imgFill(smallest(t), 280, 280, 75)}" alt="" loading="lazy" draggable="false"></span>`
  ).join("\n");

  return `
    <section class="cs-carousel"${PAGE.scrollshots ? " data-shots" : ""} aria-label="Project images">
${slides}
      <button class="cs-explore" type="button" data-open="gallery">
        <span class="cs-explore__stack" aria-hidden="true">
${thumbHtml}
        </span>
        <span class="cs-explore__label"><span>Explore the gallery</span>${EXPAND}</span>
      </button>
    </section>`;
}

function renderInstagramFeed(posts) {
  if (!posts?.length) return "";
  // Instagram's public embed: no account connection or token needed
  const items = posts.map(u => {
    const url = u.split("?")[0];
    return `      <div class="cs-feed__item"><blockquote class="instagram-media" data-instgrm-permalink="${url}" data-instgrm-version="14"><a href="${url}" target="_blank" rel="noopener">View this post on Instagram</a></blockquote></div>`;
  }).join("\n");
  return `
    <section class="cs-feed" aria-label="Instagram posts">
${items}
    </section>
    <script async src="https://www.instagram.com/embed.js"></script>`;
}

// Carousel posts on the wall: the Related Work flipbook, in miniature (4:5 cards)
function igStack(images) {
  const cards = images.map((s, i) => `<div class="cs-flipbook-card${i === 0 ? " is-active" : ""}" style="--tx:${i ? "25%" : "0%"};--tz:${-Math.min(i, 4) * 200}px;--ry:${i ? "-25deg" : "0deg"};--op:${i <= 1 ? 1 : 0};z-index:${100 - i * 10}"><img src="${esc(s)}" alt="" draggable="false" loading="lazy" decoding="async"></div>`).join("");
  const slides = images.map((s, i) => `<span class="cs-flipbook-slide" role="img" aria-label="Image ${i + 1} of ${images.length}"></span>`).join("");
  return `<div class="ig-stack cs-more"><div class="cs-flipbook-wrap"><div class="cs-flipbook-stage"><div class="cs-flipbook-stack">${cards}</div></div><div class="cs-flipbook-scroller">${slides}</div></div></div>`;
}

function renderInstagramCards(cards) {
  // Native cards built from each post's own cover and caption, one row that scrolls
  const firstLine = c => {
    const lines = c.caption.split("\n").map(l => l.trim()).filter(Boolean);
    const t = c.title.toLowerCase();
    const norm = x => x.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (lines.length > 1 && norm(lines[0]).startsWith(norm(t).slice(0, 10))) lines.shift();
    let out = "";
    for (const l of lines) { out = out ? out + " " + l : l; if (out.length >= 120) break; }
    return out;
  };
  // Captions: speaker labels ("Bear:") become small headers, short "Key: value" lines get a bold key,
  // bullet lines become a list, and park URLs are clickable
  const capLink = s => s.replace(/\b((?:https?:\/\/)?(?:go\.)?nps\.gov\/[^\s<)\]]*[^\s<)\].,!?])/gi, u => `<a href="${u.startsWith("http") ? u : "https://" + u}" target="_blank" rel="noopener">${u}</a>`);
  const capLine = l => {
    const e = capLink(esc(l));
    if (/^[^:]{1,40}:$/.test(l) && !/https?:/.test(l) && l.split(" ").length <= 5) return { label: e.slice(0, -1) };
    const m = l.match(/^([A-Z][A-Za-z’' ]{1,26}):\s+(.+)$/);
    if (m && m[1].split(" ").length <= 3 && !/^https?$/i.test(m[1])) return { text: `<b class="cap-key">${esc(m[1])}:</b> ${capLink(esc(m[2]))}` };
    return { text: e };
  };
  const paras = text => text.split(/\n\s*\n/).map(p => {
    const lines = p.trim().split("\n").map(l => l.trim()).filter(Boolean);
    if (lines.length && lines.every(l => /^[•\-–]\s/.test(l))) return `<ul class="cap-list">${lines.map(l => `<li>${capLine(l.replace(/^[•\-–]\s+/, "")).text}</li>`).join("")}</ul>`;
    let out = "", buf = [];
    const flush = () => { if (buf.length) { out += `<p>${buf.join("<br>")}</p>`; buf = []; } };
    lines.forEach(l => {
      const r = capLine(l);
      if (r.label) { flush(); out += `<p class="cap-label">${r.label}</p>`; }
      else if (/^[•]\s/.test(l)) { flush(); out += `<ul class="cap-list"><li>${capLine(l.replace(/^•\s+/, "")).text}</li></ul>`; }
      else buf.push(r.text);
    });
    flush();
    return out;
  }).join("").replace(/<\/ul><ul class="cap-list">/g, "");
  const items = cards.map(c => `      <article class="ig-card" id="post-${String(c.title).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}" data-url="${esc(c.url || "")}"${c.video ? ` data-video="${esc(c.video)}"` : ""}${c.poster ? ` data-poster="${esc(c.poster)}"` : ""}${c.sound ? ` data-sound="${esc(c.sound)}"` : ""}${c.made ? ` data-made="${esc(c.made)}"` : ""}${c.audio ? ` data-audio="${esc(c.audio)}"` : ""}${c.repost ? ` data-repost-by="${esc(c.repost.by)}" data-repost-url="${esc(c.repost.url)}"` : ""}${c.full ? ` data-full="${esc(c.full)}"` : ""}${c.images?.length ? ` data-images="${esc(c.images.join(" "))}"` : ""} data-date="${esc(c.date)}" data-format="${esc(c.format)}" data-credit="${esc(c.credit || "")}">
        <div class="ig-card__media"><img src="${esc(c.img)}" alt="" loading="lazy" decoding="async"${c.pos ? ` style="object-position:${esc(c.pos)}"` : ""}>${c.images?.length > 1 ? `<span class="ig-card__multi" aria-label="Carousel, ${c.images.length} images" title="${c.images.length} images"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="7" width="14" height="14" rx="2.5"/><path d="M7 3h11.5A2.5 2.5 0 0 1 21 5.5V17"/></svg></span>`  : c.video ? `<span class="ig-card__multi" aria-label="Video" title="Video"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M9 6.8v10.4l8.4-5.2z" fill="currentColor"/></svg></span>` : ""}${c.unreleased ? `<span class="ig-card__flag">${esc(c.flag || "Unreleased")}</span>` : ""}</div>
        <div class="ig-card__body">
          <h3 class="ig-card__title">${esc(c.title)}</h3>
          <p class="ig-card__text">${esc(firstLine(c))}</p>
          <button class="cs-pill ig-card__more" type="button" data-open="post" aria-label="Read more: ${esc(c.title)}"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 11.5l7-7M6 4.5h5.5V10"/></svg></button>
        </div>
        <div class="ig-card__full" hidden>${paras(c.caption)}</div>${c.comments?.length ? `
        <div class="ig-card__comments" hidden>${c.comments.map(m => `<figure class="ig-quote"><blockquote>${esc(m.text)}</blockquote><figcaption>${m.handle ? `<strong>@${esc(m.handle)}</strong>${m.name ? ` · ${esc(m.name)}` : ""}` : m.by ? esc(m.by) : "Instagram comment"}</figcaption></figure>`).join("")}</div>` : ""}
      </article>`).join("\n");
  return `
    <section class="ig-wall" aria-label="Instagram posts">
      <div class="ig-wall__row">
${items}
      </div>
    </section>
    <dialog class="cs-sheet" data-key="post" aria-label="Instagram post">
      <button class="cs-sheet__close" type="button" aria-label="Close">${CLOSE}</button>
      <div class="cs-sheet__head">
        <span class="cs-sheet__grab" aria-hidden="true"></span>
        <h2 class="cs-sheet__title"></h2>
      </div>
      <div class="cs-sheet__scroll">
        <article class="cs-read ig-read"></article>
      </div>
    </dialog>`;
}

function renderMeta(meta) {
  if (!meta || !Object.keys(meta).length) return "";
  const rows = Object.entries(meta)
    .filter(([, v]) => v && v.trim() && v.trim() !== "—")
    .map(([k, v]) => `        <div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`)
    .join("\n");
  return `      <dl class="cs-meta">\n${rows}\n      </dl>`;
}

// Back-to-back photo groups share one wrapper (invisible on wide screens, one swipe row on phones)
const joinPhotoRows = (html) => html.replace(/(?:^ *<div class="cs-g cs-g--(?:grid|wide|pages)[^\n]*<\/div>(?:\n|$))+/gm, (run) => run.split("<figure").length < 3 ? run : `        <div class="cs-g-run">\n${run.replace(/\n$/, "")}\n        </div>\n`);

const downloadPill = (d) => `<a class="cs-pill" href="${esc(d.url)}" download>${esc(d.label)} <span aria-hidden="true">↓</span></a>`;

function renderStory(fill, hasFullStory, visit, downloads = [], header = null) {
  const head = header ? `        <figure class="cs-story__header" style="background-color:${ph(header)}">${media(header, imgFit(header, 1800, 85), ' loading="eager" draggable="false"', altFor(header, 0), "(max-width: 680px) 100vw, 1200px")}</figure>\n` : "";
  const text = (fill ? `        <h1 class="cs-story__text">${esc(fill)}</h1>` : "");
  let btn  = hasFullStory
    ? `        <button class="cs-pill" type="button" data-open="story">Read the full story <span class="cs-pill__time">${hasFullStory} min read</span> ${EXPAND}</button>`
    : "";
  // optional second pill: a link out to the live site (content.json "visit": {"url","label"})
  if (visit?.url) {
    const out = `        <a class="cs-pill" href="${esc(visit.url)}" target="_blank" rel="noopener">${esc(visit.label || "Visit the site")} <svg class="ext-arrow" viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 11 11 5M6 5h5v5"/></svg></a>`;
    btn = `        <div class="cs-pills">\n${btn}\n${out}\n        </div>`;
  }
  // optional download pills (content.json "downloads": [{"label","url"}])
  if (downloads.length) btn = `        <div class="cs-pills">\n${btn}\n${downloads.map(d => `        ${downloadPill(d)}`).join("\n")}\n        </div>`;
  return `      <section class="cs-story">\n${head}${text}\n${btn}\n      </section>`;
}

function renderImpact(cards, quotes = []) {
  const row = (title, items, mod = "") => `
    <section class="cs-impact${mod}">
      <div class="cs-impact__head"><h2>${title}</h2></div>
      <div class="cs-impact__track">
${items.join("\n")}
      </div>
    </section>`;
  const said = (quotes || []).map(q => `        <figure class="cs-impact__card cs-impact__card--quote">
          <blockquote>${esc(q.text)}</blockquote>
          <figcaption>${q.name ? `<strong>${esc(q.name)}</strong>` : ""}${esc(q.role)}</figcaption>
        </figure>`);
  const facts = (cards || []).map(c => `        <div class="cs-impact__card is-placeholder">
          <div class="cs-impact__card__body">
            <h3>${esc(c.title)}</h3>
            <p>${esc(c.body)}</p>
          </div>
        </div>`);
  return (said.length ? row("Testimonials", said, " cs-impact--quotes") : "") + (facts.length ? row("Highlights", facts) : "");
}

function renderRelated(related, opts = {}) {
  const linked = opts.linked !== false;
  related = (related || []).filter(n => n.image);
  if (!related.length) return "";
    const cards = related.map((n, i) => {
    const imgUrl = n.image ? imgFit(n.image, 900, 82) : "";
    const imgTag = imgUrl ? `<img src="${imgUrl}" alt="" loading="lazy" class="fade-img" onload="this.classList.add('is-loaded')" onerror="this.classList.add('is-loaded')"${sizeAttrs(n.image, "(max-width: 680px) 85vw, 480px")}>` : "";
    const tx = i === 0 ? "0%" : "25%";
    const tz = `${-Math.min(i, 4) * 200}px`;
    const ry = i === 0 ? "0deg" : "-25deg";
    const op = i <= 1 ? "1" : "0";
    return `          <div class="cs-flipbook-card${i === 0 ? " is-active" : ""}" aria-hidden="true" style="--tx:${tx};--tz:${tz};--ry:${ry};--op:${op};z-index:${100 - i * 10};background-color:${ph(n.image)}">
            ${imgTag}
            ${linked ? imgLabel(tagsFor(n.href), n.title) + soonPill(n.href) : `<span class="cs-read__cap">${esc(n.title)}${n.eyebrow ? ` — ${esc(n.eyebrow)}` : ""}</span>`}
          </div>`;
  }).join("\n");
  const slides = related.map((n) =>
    linked
      ? `          <a class="cs-flipbook-slide" href="${esc(n.href)}" draggable="false" aria-label="${esc(n.title)}"></a>`
      : `          <span class="cs-flipbook-slide" role="img" aria-label="${esc(n.title)}"></span>`
  ).join("\n");
  return `
    <section class="cs-more${opts.cls ? " " + opts.cls : ""}">${opts.bare ? "" : `
      <div class="cs-more__head">
        <h1 class="cs-more__title">${esc(opts.title || "Related Work")}</h1>
      </div>`}
      <div class="cs-flipbook-wrap">
        <div class="cs-flipbook-stage">
          <div class="cs-flipbook-stack">
${cards}
          </div>
        </div>
        <div class="cs-flipbook-scroller">
${slides}
        </div>
      </div>
    </section>`;
}

// Gallery rows, every one filling the full width at one height:
// a landscape alone, a landscape with one or two portraits, or two or three portraits (never a portrait alone when it can be helped).
// content.json galleryRows sets rows by hand; anything not in them is grouped here, in order.
function autoRows(list) {
  const ar = (src) => { const d = SIZES[src] || SIZES[src.replace(/\.mp4$/, "-poster.webp")]; return d ? d.w / d.h : 1; };
  const H = (src) => ar(src) >= 1.15, PANO = (src) => ar(src) > 2.2;
  const rows = []; let i = 0;
  while (i < list.length) {
    if (PANO(list[i])) { rows.push([list[i]]); i++; continue; }
    if (H(list[i])) {
      let r = 0; while (i + 1 + r < list.length && !H(list[i + 1 + r])) r++;
      if (r === 1 || r === 2) { rows.push(list.slice(i, i + 1 + r)); i += 1 + r; }
      else { rows.push([list[i]]); i++; }
      continue;
    }
    let r = 0; while (i + r < list.length && !H(list[i + r])) r++;
    if (r === 1) {
      const next = list[i + 1];
      if (next && !PANO(next)) { rows.push([list[i], next]); i += 2; }
      else if (rows.length && rows[rows.length - 1].length < 3 && !PANO(rows[rows.length - 1][0])) { rows[rows.length - 1].push(list[i]); i++; }
      else { rows.push([list[i]]); i++; }
      continue;
    }
    const sizes = r % 3 === 0 ? Array(r / 3).fill(3) : r % 3 === 1 ? [2, 2, ...Array((r - 4) / 3).fill(3)] : [2, ...Array((r - 2) / 3).fill(3)];
    sizes.forEach((n) => { rows.push(list.slice(i, i + n)); i += n; });
  }
  return rows;
}

function renderGallerySheet(title, gallery) {
  if (!gallery?.length) return "";
  const ar = (src) => { const d = SIZES[src] || SIZES[src.replace(/\.mp4$/, "-poster.webp")]; return d ? d.w / d.h : 1; };
  const fig = (src, cls, extra) => { const i = gallery.indexOf(src); return `        <figure${cls ? ` class="${cls}"` : ""}${PAGE.pdfs[src] ? ` data-pdf="${esc(PAGE.pdfs[src])}"` : ""} style="background-color:${ph(src)}${extra || ""}">${media(src, imgFill(src, 1400, null, 85), ' loading="lazy"', altFor(src, i), cls === "full" ? "(max-width: 680px) 100vw, 960px" : "(max-width: 680px) 100vw, 480px")}${imgLabel("", descFor(src, i), "figcaption", PAGE.notes[src])}</figure>`; };
  let figs, galCls, manual;
  if (!PAGE.scrollshots) {
    const inRows = new Set((PAGE.rows || []).flat());
    const rows = [...(PAGE.rows || []).map((r) => r.filter((src) => gallery.includes(src))).filter((r) => r.length), ...autoRows(gallery.filter((src) => !inRows.has(src)))];
    // vary where the landscape sits in mixed rows (left, right, middle) so the grid doesn't repeat one rhythm
    let m = 0;
    rows.forEach((r, k) => {
      const hi = r.findIndex((src) => ar(src) >= 1.15);
      if (r.length < 2 || hi < 0 || r.every((src) => ar(src) >= 1.15)) return;
      const [h] = r.splice(hi, 1), pos = m++ % 3;
      r.splice(pos === 0 ? 0 : pos === 1 || r.length < 2 ? r.length : 1, 0, h);
    });
    figs = rows.map((r) => `        <div class="cs-grow${r.length === 1 && ar(r[0]) < 1.15 ? " is-lone" : ""}">\n${r.map((src) => fig(src, "", `;--ar:${ar(src).toFixed(4)}`)).join("\n")}\n        </div>`).join("\n");
    galCls = " cs-gallery--rows"; manual = true;
  } else {
    const T = PAGE.triples || 0;
    let slot = 0;
    const rowKind = {};
    const rowSpan = {};
    // Justified rows: each image's width in the row follows its aspect ratio, so every row fills edge to edge at one height
    if (PAGE.rows) PAGE.rows.forEach((r) => {
      const ar = r.map((src) => { const d = SIZES[src] || { w: 1, h: 1 }; return d.w / d.h; });
      const sum = ar.reduce((a, b) => a + b, 0); let used = 0;
      r.forEach((src, k) => {
        const d = SIZES[src] || { w: 1, h: 1 };
        rowKind[src] = r.length === 1 ? "full" : (d.w > d.h ? "ph" : "pv");
        const s = k === r.length - 1 ? 48 - used : Math.max(1, Math.round(48 * ar[k] / sum)); used += s; rowSpan[src] = r.length === 1 ? 48 : s;
      });
    });
    const kinds = gallery.map((src, i) => {
      if (PAGE.rows) return rowKind[src] || "full";
      if (i < T) return "third";
      if ((PAGE.quads || []).includes(src)) return "quad";
      if ((PAGE.fulls || []).includes(src)) { slot = 1; return "full"; }
      if (slot === 0) { slot = 1; return "full"; }
      slot = slot === 1 ? 2 : 0; return "";
    });
    figs = gallery.map((src, i) =>
      `        <figure${kinds[i] ? ` class="${kinds[i]}"` : ""}${PAGE.pdfs[src] ? ` data-pdf="${esc(PAGE.pdfs[src])}"` : ""} style="background-color:${ph(src)}${rowSpan[src] ? `;--span:${rowSpan[src]}` : ""}">${media(src, imgFill(src, 1400, null, 85), ' loading="lazy"', altFor(src, i), kinds[i] === "full" ? "(max-width: 680px) 100vw, 960px" : "(max-width: 680px) 100vw, 480px")}${imgLabel("", descFor(src, i), "figcaption", PAGE.notes[src])}</figure>`
    ).join("\n");
    galCls = PAGE.rows ? " cs-gallery--pairs" : PAGE.triples || (PAGE.quads || []).length ? " cs-gallery--six" : "";
    manual = PAGE.rows || PAGE.triples || (PAGE.quads || []).length || (PAGE.fulls || []).length;
  }
  return `
  <dialog class="cs-sheet" data-key="gallery" aria-label="${esc(title)} gallery">
    <button class="cs-sheet__close" type="button" aria-label="Close">${CLOSE}</button>
    <div class="cs-sheet__head">
      <span class="cs-sheet__grab" aria-hidden="true"></span>
      <h2 class="cs-sheet__title">${esc(title)}</h2>
    </div>
    <div class="cs-zoom" hidden role="dialog" aria-label="Image viewer">
      <p class="cs-zoom__count" aria-live="polite"><span class="cs-zoom__count-n">1</span> / ${gallery.length}</p>
      <img class="cs-zoom__img" alt="" draggable="false">
      <a class="cs-zoom__pdf" href="#" target="_blank" rel="noopener" hidden>${esc(PAGE.pdfLabel || "View the full poster (PDF)")} <svg class="ext-arrow" viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 11 11 5M6 5h5v5"/></svg></a>
      <button class="cs-sheet__close cs-zoom__close" type="button" aria-label="Close image">${CLOSE}</button>
    </div>
    <div class="cs-sheet__scroll">
      <div class="cs-gallery${galCls}"${PAGE.scrollshots ? " data-scrollshots" : ""}${manual ? " data-manual" : ""}>
${figs}
      </div>
    </div>
  </dialog>`;
}

function renderStorySheet(title, story, meta, inspo = [], key = "story", inspoTitle = "Inspiration") {
  if (!story?.length) return "";
  let firstDone = false, inspoUsed = false;
  const inspoHtml = inspo.length ? `\n        <h3 class="cs-read__h">${esc(inspoTitle)}</h3>\n${renderRelated(inspo, { linked: false, bare: true, cls: "cs-more--inspo" })}` : "";
  const zoomCount = story.reduce((n, it) => n + [...(it.strip || []), ...(it.grid || []), ...(it.pages || []), it.hero, it.wide, it.tour?.img].filter((src) => src && !isVideo(src)).length, inspo.length);
  const paras = story.map((it) => {
    if (typeof it === "string") {
      const cls = firstDone ? "" : ' class="first"'; firstDone = true;
      return `        <p${cls}>${esc(it).replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t, u) => u.startsWith("img:") ? peek(t, u.slice(4)) : /^https?:/.test(u) ? `<a href="${u}" target="_blank" rel="noopener">${t}</a>` : `<a href="${u}">${t}</a>`).replace(/\*([^*\s][^*]*?)\*/g, "<em>$1</em>")}</p>`;
    }
    if (it.inspiration) { inspoUsed = true; return inspoHtml; }
    if (it.h) return `        <h3 class="cs-read__h">${esc(it.h)}</h3>`;
    if (it.epigraph) return `        <p class="cs-read__epigraph">${it.epigraph.map(esc).join("<br>")}</p>`;
    if (it.lines) return `        <p class="cs-read__lines">${it.lines.map(esc).join("<br>")}</p>`;
    if (it.specimen) {
      const sp = it.specimen;
      const cards = sp.marks.map((m) => `<li class="cs-spec__card"><span class="cs-spec__g" lang="lut">${esc(m.g)}</span><span class="cs-spec__name">${esc(m.name)}</span><span class="cs-spec__say">${esc(m.say)}</span><span class="cs-spec__ex" lang="lut">${esc(m.ex)}</span></li>`).join("");
      const words = (sp.words || []).map(([w, g]) => `<span class="cs-spec__word"><b lang="lut">${esc(w)}</b><i>${esc(g)}</i></span>`).join("");
      return `        <figure class="cs-spec"><figcaption class="cs-spec__head"><span class="cs-spec__title">${esc(sp.title)}</span><span class="cs-spec__sub">${esc(sp.sub)}</span></figcaption><ul class="cs-spec__grid">${cards}</ul>${words ? `<div class="cs-spec__words">${words}</div>` : ""}</figure>`;
    }
    if (it.pull) return `        <p class="cs-read__pull">${it.pull.map(esc).join("<br>")}</p>`;
    if (it.links) return `        <p class="cs-read__links">${it.links.map(([t, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(t)} <svg class="ext-arrow" viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 11 11 5M6 5h5v5"/></svg></a>`).join("")}</p>`;
    if (it.download) return it.next
      ? `        <div class="cs-g-actions">${downloadPill(it.download)}<button type="button" class="cs-pill" data-next="${esc(it.next)}">${it.next === "close" ? "Back to all guides" : `Next guide <span aria-hidden="true">→</span>`}</button>${(it.watch || []).map(([t, u]) => `<a class="cs-pill cs-pill--watch" href="${esc(u)}">${esc(t)} <span aria-hidden="true">→</span></a>`).join("")}</div>`
      : `        <p>${downloadPill(it.download)}</p>`;
    if (it.quote) return `        <blockquote class="cs-read__quote">${esc(it.quote)}</blockquote>`;
    if (it.terms) return `        <dl class="cs-read__terms">${it.terms.map(([t, d]) => `<div><dt>${esc(t)}</dt><dd>${esc(d)}</dd></div>`).join("")}</dl>`;
    if (it.tour) {
      // A tall image that pans and zooms from stop to stop as the story scrolls (tap for the full viewer)
      const { img, stops } = it.tour, d = SIZES[img] || { w: 1, h: 1 };
      return `        <div class="cs-tour" data-stops="${esc(JSON.stringify(stops))}" data-ar="${(d.h / d.w).toFixed(4)}" style="--n:${stops.length};--ar:${d.w}/${d.h}">
          <div class="cs-tour__pin">
            <figure class="cs-tour__frame cs-read__zoom"><img src="${img}" alt="${esc(altFor(img, -1))}" loading="lazy" draggable="false"><p class="cs-tour__cap" aria-live="polite">${esc(stops[0].cap)}</p></figure>
          </div>
        </div>`;
    }
    if (it.img) {
      const i = (PAGE.gallery || []).indexOf(it.img);
      // place: "wide" breaks out past the text column; "left" / "right" hang in the margin beside the text
      const place = ["wide", "left", "right"].includes(it.place) ? ` is-${it.place}` : "";
      return `        <figure class="cs-read__fig${place}" style="background-color:${ph(it.img)}">${media(it.img, imgFit(it.img, 900, 82), ' loading="lazy"', altFor(it.img, i), "(max-width: 680px) 100vw, 760px")}<figcaption>${esc(descFor(it.img, i))}</figcaption></figure>`;
    }
    // NPS guide layout: hero, photo grids, a wide photo and the brochure pages
    if (it.hero || it.grid || it.wide || it.pages) {
      const one = (src, cls = "", style = "") => {
        const cap = esc(descFor(src, -1)).replace(/\(([A-Z][a-z]+(?: (?!sp\.)[a-z]+)?)( sp\.)?\)/, (_, n, sp) => `(<em>${n}</em>${sp || ""})`);
        const caption = cls.includes("cs-g__plain") ? "" : `<figcaption>${cap}</figcaption>`;
        if (isVideo(src)) {
          const poster = src.replace(/\.mp4$/, "-poster.webp");
          return `<figure class="cs-g__fig cs-read__clip ${cls}" tabindex="0"><div class="cs-g__img" style="background-color:${ph(poster)}"><video src="${src}" poster="${poster}" muted loop playsinline preload="none" aria-label="${esc(altFor(src, -1))}"></video></div>${caption}</figure>`;
        }
        return `<figure class="cs-g__fig cs-read__zoom ${cls}"><div class="cs-g__img" style="background-color:${ph(src)}${style}">${media(src, src, ' loading="lazy" draggable="false"', altFor(src, -1), "(max-width: 680px) 100vw, 1040px")}</div>${caption}</figure>`;
      };
      if (it.hero) return `        <div class="cs-g cs-g--hero" style="--pos:${it.pos || "50%"}">${one(it.hero, "cs-g__plain")}</div>`;
      if (it.wide) { const d = SIZES[it.wide] || { w: 3, h: 2 }; return `        <div class="cs-g cs-g--wide">${one(it.wide, "", `;aspect-ratio:${d.w}/${d.h}`)}</div>`; }
      if (it.pages) return `        <div class="cs-g cs-g--pages">${it.pages.map((src) => one(src, "cs-g__plain")).join("")}</div>`;
      return `        <div class="cs-g cs-g--grid cs-g--${it.cols}">${it.grid.map((src) => one(src)).join("")}</div>`;
    }
    // a stacked deck of photos, the same flip stack as Related Work (content.json: {"stack": [srcs]})
    if (it.stack) return renderRelated(it.stack.map((src) => ({ image: src, title: descFor(src, -1) || altFor(src, -1) })), { linked: false, bare: true, cls: "cs-more--inspo cs-more--story" });
    if (it.strip) {
      // Guide rows with parallax set a bracketed scientific name in italics
      const cap = (src) => { const t = esc(descFor(src, -1)); return it.parallax ? t.replace(/\(([A-Z][a-z]+(?: (?!sp\.)[a-z]+)?)( sp\.)?\)/, (_, n, sp) => `(<em>${n}</em>${sp ? ' <span class="sp">sp.</span>' : ""})`) : t; };
      const figs = it.strip.map((src) => { const d = SIZES[src], wide = it.parallax && d && d.w > d.h && !/--guide-(front|back)(-v\d+)?\./.test(src); return isVideo(src) ? `<figure class="cs-read__fig cs-read__clip" tabindex="0" style="background-color:${ph(src.replace(/\.mp4$/, "-poster.webp"))}"><video src="${src}" poster="${src.replace(/\.mp4$/, "-poster.webp")}" muted loop playsinline preload="none" aria-label="${esc(altFor(src, -1))}"></video><figcaption>${cap(src)}</figcaption></figure>` : `<figure class="cs-read__fig cs-read__zoom${/--guide-(front|back)(-v\d+)?\./.test(src) ? " is-page" : ""}${wide ? " is-wide" : ""}${it.fit ? " is-fit" : ""}" style="${wide || (it.fit && d) ? `--ar:${(d.w / d.h).toFixed(3)};` : ""}background-color:${ph(src)}">${media(src, src, ' loading="lazy" draggable="false"', altFor(src, -1), "360px")}<figcaption>${cap(src)}</figcaption></figure>`; }).join("");
      return `        <div class="cs-read__strip${it.parallax ? " cs-read__strip--parallax" : ""}" tabindex="0" aria-label="Brochure pages and photos, scroll sideways">${figs}</div>`;
    }
    if (it.imgs) {
      const figs = it.imgs.map((src) => {
        const i = (PAGE.gallery || []).indexOf(src);
        return `<figure class="cs-read__fig" style="background-color:${ph(src)}">${media(src, imgFit(src, 700, 80), ' loading="lazy"', altFor(src, i), "(max-width: 680px) 50vw, 250px")}<figcaption>${esc(descFor(src, i))}</figcaption></figure>`;
      }).join("");
      return `        <div class="cs-read__row cs-read__row--${it.imgs.length}">${figs}</div>`;
    }
    return "";
  }).join("\n");
  const credits = meta
    ? Object.entries(meta)
        .filter(([, v]) => v && v.trim())
        .map(([k, v]) => `          <dt>${esc(k)}</dt><dd>${esc(v)}</dd>`)
        .join("\n")
    : "";
  const hr = credits ? `\n      <hr>\n      <dl>\n${credits}\n      </dl>` : "";
  return `
  <dialog class="cs-sheet${key === "story" ? "" : " cs-sheet--guide"}" data-key="${esc(key)}" aria-label="${esc(title)}: the full story">
    <button class="cs-sheet__close" type="button" aria-label="Close">${CLOSE}</button>
    <div class="cs-sheet__head">
      <span class="cs-sheet__grab" aria-hidden="true"></span>
      <h2 class="cs-sheet__title">${esc(title)}</h2>
    </div>
${zoomCount ? `    <div class="cs-zoom" hidden role="dialog" aria-label="Image viewer">
      <p class="cs-zoom__count" aria-live="polite"><span class="cs-zoom__count-n">1</span> / ${zoomCount}</p>
      <img class="cs-zoom__img" alt="" draggable="false">
      <button class="cs-sheet__close cs-zoom__close" type="button" aria-label="Close image">${CLOSE}</button>
    </div>
` : ""}    <div class="cs-sheet__scroll">
      <article class="cs-read">
${joinPhotoRows(paras)}${inspoUsed ? "" : inspoHtml}${hr}
      </article>
    </div>
  </dialog>`;
}

// ── Stats row (social-media only) ─────────────────────────────────────────

function renderStats(stats) {
  if (!stats?.length) return "";
  // Stats as cards, in the same scrolling row style as the testimonials
  const cards = stats.map(s => `        <figure class="cs-impact__card cs-impact__card--quote cs-impact__card--stat">
          <p class="cs-stat__num">${esc(s.value)}</p>
          <figcaption>${esc(s.label)}</figcaption>
        </figure>`).join("\n");
  return `
    <section class="cs-impact cs-impact--quotes cs-impact--stats">
      <div class="cs-impact__head"><h2>By the Numbers</h2></div>
      <div class="cs-impact__track">
${cards}
      </div>
    </section>`;
}

// ── Page assembly ──────────────────────────────────────────────────────────


// ── Link-preview (Open Graph) image for a project ──
function ogImage(slug, gallery) {
  const SITE = "https://flmno.com";
  const first = (gallery || [])[0];
  const PREFER_OG = new Set(["lunar-trailblazer-science"]);   // custom share image beats the first gallery image
  if (first && first.startsWith("/media/") && !(PREFER_OG.has(slug) && fs.existsSync(path.join(__dirname, "assets", "og", `${slug}.jpg`)))) {
    const m = first.match(/^\/media\/[^/]+~mv2\.[a-z]+/i);
    if (m) return `${SITE}${m[0]}/v1/fill/w_1200,h_630,al_c,q_85/${m[0].split("/").pop()}`;
  }
  if (fs.existsSync(path.join(__dirname, "assets", "og", `${slug}.jpg`))) return `${SITE}/assets/og/${slug}.jpg`;
  return `${SITE}/assets/og/flmno.jpg`;
}


// ── Breadcrumb categories: read from the homepage tiles + filter labels ──
const HOME_HTML = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
const HOME_HOVER = {};
for (const m of HOME_HTML.matchAll(/href="projects\/([^/"]+)\/[^"]*"[\s\S]*?<div class="frost-overlay">\s*<p>([^<]*)<\/p>/g)) if (!(m[1] in HOME_HOVER)) HOME_HOVER[m[1]] = m[2].trim().replace(/&amp;/g, "&");
const PROJECT_TAGS = {};
const PROJECT_TAG_LIST = {};
for (const m of HOME_HTML.matchAll(/<article class="work-item[^"]*" data-tags="([^"]*)">\s*<a[^>]*href="projects\/([^/"]+)\//g)) {
  PROJECT_TAGS[m[2]] = m[1].trim().split(/\s+/)[0];
  PROJECT_TAG_LIST[m[2]] = m[1].trim().split(/\s+/);
}
// ── More Work: other homepage projects that share this project's tags ──
const HOME_TILES = [];
for (const m of HOME_HTML.matchAll(/<article class="work-item[^"]*" data-tags="([^"]*)">\s*<a[^>]*href="projects\/([^/"]+)\/[^"]*">[\s\S]*?<div class="tile-image"><img[^>]*?src="([^"]+)"[\s\S]*?<h2>([^<]+)<\/h2>/g)) {
  HOME_TILES.push({ slug: m[2], tags: m[1].trim().split(/\s+/), image: m[3].replace(/\/v1\/fill\/.*$/, ""), title: m[4].trim() });
}
// ── "Coming soon" projects: any homepage tile carrying the pill ──
const SOON = new Map([...HOME_HTML.matchAll(/href="projects\/([^/"]+)\/(?:index\.html)?">\s*<span class="tile-soon">([^<]*)<\/span>/g)].map(m => [m[1], m[2]]));
const soonPill = (href) => {
  const m = String(href || "").match(/(?:projects\/|^\.\.\/)([^/"]+)\//);
  return m && SOON.has(m[1]) ? `\n            <span class="tile-soon">${SOON.get(m[1])}</span>` : "";
};
function relatedByTags(slug, fallback, max = 6) {
  const me = HOME_TILES.find(t => t.slug === slug);
  if (!me) return fallback;
  const picks = HOME_TILES
    .map((t, order) => ({ t, order, shared: t.tags.filter(x => me.tags.includes(x)).length, primary: t.tags.includes(me.tags[0]) ? 1 : 0 }))
    .filter(x => x.t.slug !== slug && x.shared > 0)
    .sort((a, b) => b.primary - a.primary || b.shared - a.shared || a.order - b.order)
    .slice(0, max)
    .map(({ t }) => ({ title: t.title.replace(/&amp;/g, "&"), href: `../${t.slug}/`, image: t.image }));
  return picks.length ? picks : fallback;
}
const FILTER_LABELS = {};
for (const m of HOME_HTML.matchAll(/data-filter="([^"]+)">([^<]+)<\/button>/g)) FILTER_LABELS[m[1]] = m[2].trim();

function crumbsFor(slug) {
  const tag = PROJECT_TAGS[slug], label = tag && FILTER_LABELS[tag];
  const items = [`<li><a href="/">flmno</a></li>`, `<li><a href="/#work">Work</a></li>`];
  if (label) items.push(`<li><a href="/?filter=${tag}#work">${esc(label)}</a></li>`);
  return `<nav class="cs-crumbs" aria-label="Breadcrumb"><ol>${items.join("")}</ol></nav>`;
}

function crumbsSchema(slug, title) {
  const tag = PROJECT_TAGS[slug], label = tag && FILTER_LABELS[tag];
  const list = [{ name: "Work", item: "https://flmno.com/" }];
  if (label) list.push({ name: label, item: `https://flmno.com/?filter=${tag}` });
  list.push({ name: title, item: `https://flmno.com/projects/${slug}/` });
  return JSON.stringify({ "@context": "https://schema.org", "@type": "BreadcrumbList",
    itemListElement: list.map((x, i) => ({ "@type": "ListItem", position: i + 1, ...x })) }).replace(/</g, "\\u003c");
}

function workSchema(slug, title, desc, meta, image) {
  const year = (meta.Year || "").match(/\d{4}/);
  return JSON.stringify({ "@context": "https://schema.org", "@type": "CreativeWork",
    name: title, description: desc || undefined, url: `https://flmno.com/projects/${slug}/`,
    image, creator: { "@id": "https://flmno.com/#person" },
    ...(year ? { dateCreated: year[0] } : {}),
    ...(meta.Client ? { sourceOrganization: { "@type": "Organization", name: meta.Client } } : {}),
    }).replace(/</g, "\\u003c");
}

function buildPage(slug, project) {
  const {
    title, teaser, story = [], meta = {}, gallery = [],
    instagram_posts, related = [], impact = [], testimonials = [], stats,
  } = project;
  PAGE = { slug, title, alts: project.alts || {}, pdfs: project.pdfs || {}, gallery: project.gallery || [], light: project.light || [], notes: project.notes || {}, carousel: project.carousel || [], triples: project.triples || 0, fulls: project.fulls || [], rows: project.galleryRows || null, quads: project.quads || [], scrollshots: !!project.scrollshots, pdfLabel: project.pdfLabel || null };

  // Excerpt for the scroll-lit preview: first sentence(s) up to ~240 chars
  function excerpt(text, limit = 240) {
    if (!text || text.length <= limit) return text;
    const sentences = text.split(/(?<=[.!?])\s+/);
    let out = "";
    for (const s of sentences) {
      if (out.length + s.length + 1 > limit) break;
      out = (out + " " + s).trim();
    }
    return out || text.slice(0, limit).replace(/\W+$/, "") + "…";
  }

  const fillText = (project.lede && project.lede.replace(/\s+/g, " ")) || (story.length ? excerpt(story.filter(s => typeof s === "string").join(" ")) : teaser);
  const hasGallery = gallery.length > 0;
  const hasStory   = story.length > 0;
  // reading time for the full story: words in its paragraphs at ~230 words a minute
  const storyWords = story.filter(s => typeof s === "string").join(" ").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").split(/\s+/).filter(Boolean).length;
  const storyViews = story.filter(s => s && typeof s === "object" && !s.h).reduce((n, s) => n + (s.tour ? (s.tour.stops || []).length : s.grid ? s.grid.length : 1), 0);
  const readMins   = hasStory ? Math.max(1, Math.round(storyWords / 230 + storyViews * 10 / 60)) : 0;  // + ~10 s per photo or tour stop
  const hasIG      = instagram_posts?.length > 0;

  const preload = hasGallery && !isVideo(gallery[0])
    ? `\n  <link rel="preload" as="image" href="${imgFit(gallery[0], 900, 82)}">`
    : "";

  return `<!doctype html>
<html lang="en">
<head>
  <script>(function(){var d=document.documentElement;function s(){d.style.setProperty("--vw",d.clientWidth+"px")}s();addEventListener("resize",s);if(window.ResizeObserver)new ResizeObserver(s).observe(d)})();</script>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="robots" content="noai, noimageai" />
  <title>${esc(title)} | flmno</title>
  <meta name="description" content="${esc(project.desc || teaser || fillText || "")}">
  <link rel="canonical" href="https://flmno.com/projects/${slug}/">
  <meta property="og:type" content="article">
  <meta property="og:site_name" content="flmno">
  <meta property="og:title" content="${esc(title)} | flmno">
  <meta property="og:description" content="${esc(project.desc || teaser || fillText || "")}">
  <meta property="og:url" content="https://flmno.com/projects/${slug}/">
  <meta property="og:image" content="${ogImage(slug, gallery)}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta name="twitter:card" content="summary_large_image">
  <script type="application/ld+json">${crumbsSchema(slug, title)}</script>
  <script type="application/ld+json">${workSchema(slug, title, project.desc || teaser || fillText, meta, ogImage(slug, gallery))}</script>
  <link rel="preload" href="/assets/fonts/RecklessStandardM-TRIAL-Medium.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="preload" href="/assets/fonts/ApercuPro-Light.woff2" as="font" type="font/woff2" crossorigin>
  <script type="speculationrules">{"prefetch":[{"where":{"href_matches":"/projects/*"},"eagerness":"moderate"}]}</script>
  <noscript><style>img.fade-img{opacity:1!important}</style></noscript>
  <link rel="stylesheet" href="../case-study.css?v=${ASSET_V.css}">
  <script defer src="/_vercel/insights/script.js"></script>${preload}
  <link rel="icon" href="/favicon.ico" sizes="any">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="apple-touch-icon" href="/apple-touch-icon.png">
</head>
<body>
  <a href="/" id="mobile-logo" aria-label="flmno home"><span class="logo-word">flmno</span></a>
  <header class="cs-header">
    <a class="cs-header__brand site-logo" href="/" id="site-logo" aria-label="flmno home"><span class="logo-word">flmno</span></a>
    <a class="cs-header__back" href="/#work"><svg class="return-icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>Return home</a>
  </header>
  <a class="cs-scroll-cue" href="#" aria-label="Scroll down">
    <svg width="24" height="40" viewBox="0 0 24 40" fill="none" aria-hidden="true">
      <line x1="12" y1="0" x2="12" y2="32" stroke="currentColor" stroke-width="1.2"/>
      <path d="M4 24 L12 34 L20 24" stroke="currentColor" stroke-width="1.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>
  </a>

  <main>
    <div class="cs-hero-stage">
    <section class="cs-hero grid">
      <div class="cs-hero__head">
        ${crumbsFor(slug)}
        <h1 class="cs-hero__title">${esc(title)}</h1>
      </div>
${renderStory(project.lede || fillText, readMins, project.visit, project.downloads, project.storyHeader)}
    </section>${fillText ? `\n      <div class="cs-hero-spacer" aria-hidden="true"></div>` : ""}
    </div>
${project.guides ? renderGuides(project.guides, gallery) : project.grid ? renderGrid(gallery) : renderCarousel(gallery)}
${renderEmbed(project.embed)}
${project.instagram_cards?.length ? renderInstagramCards(project.instagram_cards) : hasIG ? renderInstagramFeed(instagram_posts) : ""}
${renderImpact(impact, testimonials)}
${renderStats(stats)}
${renderRelated(relatedByTags(slug, related))}
  </main>
  <footer class="site-footer">
    <p>Seattle, WA · © <span class="js-year">${new Date().getFullYear()}</span> Filo Merid · flmno · <a href="/privacy/">Privacy</a></p>
    <p class="site-footer__rights">All work shown here is my own. No AI, just pure human slop. Do not copy, reuse, or use it to train AI without my permission.</p>
  </footer>
${project.grid || (project.guides && gallery.length < 2) ? "" : renderGallerySheet(title, gallery)}
${renderStorySheet(title, story, meta, (project.inspiration || []).map(n => ({ title: n.title, eyebrow: n.source, image: n.image })), "story", project.inspirationTitle || "Inspiration")}${(project.guides || []).map(g => renderStorySheet(g.name, g.story, meta, [], g.key)).join("")}
  <script src="../case-study.js?v=${ASSET_V.js}"></script>
</body>
</html>
`.replace(/\n{3,}/g, "\n\n"); // collapse excessive blank lines
}

// ── Runner ─────────────────────────────────────────────────────────────────

const targetSlug = process.argv[2] || null;
const projects   = CONTENT.projects;
let built = 0, skipped = 0;
const builtSlugs = [];

for (const [slug, project] of Object.entries(projects)) {
  if (targetSlug && slug !== targetSlug) { skipped++; continue; }

  const dir = path.join(ROOT, "projects", slug);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const html = buildPage(slug, project);
  fs.writeFileSync(path.join(dir, "index.html"), html.replace(/<figcaption><\/figcaption>/g, ""), "utf8");
  console.log(`  built  ${slug}`);
  built++;
  builtSlugs.push(slug);
}

console.log(`\n✓ ${built} page${built !== 1 ? "s" : ""} built${skipped ? `, ${skipped} skipped` : ""}.`);

// ── sitemap.xml + robots.txt (help search engines find every project) ──
{
  const SITE_URL = "https://flmno.com";
  const today = new Date().toISOString().slice(0, 10);
  const urls = [`${SITE_URL}/`, ...builtSlugs.map((s) => `${SITE_URL}/projects/${s}/`)];
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${u}</loc><lastmod>${today}</lastmod></url>`).join("\n")}
</urlset>
`;
  fs.writeFileSync(path.join(__dirname, "sitemap.xml"), xml);
  // AI training and AI assistant crawlers are turned away; ordinary search engines are still welcome
  const AI_BOTS = ["GPTBot", "ChatGPT-User", "OAI-SearchBot", "ClaudeBot", "Claude-User", "Claude-SearchBot", "anthropic-ai", "Claude-Web", "CCBot", "Google-Extended", "GoogleOther", "Applebot-Extended", "PerplexityBot", "Perplexity-User", "Bytespider", "Amazonbot", "Meta-ExternalAgent", "Meta-ExternalFetcher", "FacebookBot", "cohere-ai", "cohere-training-data-crawler", "Diffbot", "omgili", "omgilibot", "ImagesiftBot", "Timpibot", "YouBot", "AI2Bot", "Ai2Bot-Dolma", "DuckAssistBot", "MistralAI-User", "Kangaroo Bot", "img2dataset", "Webzio-Extended", "PanguBot", "TikTokSpider", "Brightbot", "Novellum"];
  fs.writeFileSync(path.join(__dirname, "robots.txt"), `# No AI training, scraping or AI answers from this site's work.\n${AI_BOTS.map(n => `User-agent: ${n}`).join("\n")}\nDisallow: /\n\nUser-agent: *\nAllow: /\n\nSitemap: ${SITE_URL}/sitemap.xml\n`);
  console.log(`✓ sitemap.xml (${urls.length} URLs) + robots.txt`);
}
