const __RM = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
/* flmno case study — interactions */
(() => {
  /* ── Sheets (gallery + story), URL-synced like ?gallery=true ── */
  const sheets = {};
  document.querySelectorAll(".cs-sheet").forEach((sheet) => {
    const key = sheet.dataset.key;
    sheets[key] = sheet;

    const close = () => {
      if (!sheet.open) return;
      sheet.classList.remove("is-open");
      sheet.dispatchEvent(new Event("closing"));
      document.documentElement.style.overflow = "";
      const url = new URL(location.href);
      url.searchParams.delete(key);
      history.replaceState(null, "", url);
      setTimeout(() => sheet.close(), 500);
    };
    sheet._close = close;

    sheet.querySelector(".cs-sheet__close").addEventListener("click", close);
    sheet.addEventListener("cancel", (e) => { e.preventDefault(); close(); });
    sheet.addEventListener("click", (e) => { if (e.target === sheet) close(); });
  });

  function open(key) {
    const sheet = sheets[key];
    if (!sheet || sheet.open) return;
    sheet.showModal();
    sheet.querySelector(".cs-sheet__scroll").scrollTop = 0;
    document.documentElement.style.overflow = "hidden";
    requestAnimationFrame(() => requestAnimationFrame(() => { sheet.classList.add("is-open"); window.dispatchEvent(new Event("resize")); }));
    const url = new URL(location.href);
    url.searchParams.set(key, "true");
    history.replaceState(null, "", url);
  }

  document.querySelectorAll("[data-open]").forEach((el) =>
    el.addEventListener("click", () => open(el.dataset.open))
  );

  /* "Next guide": the sheet stays put and only its story cross-fades to the next one */
  document.querySelectorAll("[data-next]").forEach((el) =>
    el.addEventListener("click", () => {
      const from = el.closest(".cs-sheet"), to = sheets[el.dataset.next];
      if (el.dataset.next === "close") return from._close();
      if (!to || from.classList.contains("is-leaving")) return;
      from.classList.add("is-leaving");
      setTimeout(() => {
        if (!from.classList.contains("is-open")) return from.classList.remove("is-leaving"); // closed meanwhile
        from.classList.add("is-swap");
        to.classList.add("is-swap", "is-open");   // already in place, so it doesn't slide up again
        to.showModal();
        to.querySelector(".cs-sheet__scroll").scrollTop = 0;
        from.classList.remove("is-open", "is-leaving");
        from.close();
        const url = new URL(location.href);
        url.searchParams.delete(from.dataset.key);
        url.searchParams.set(el.dataset.next, "true");
        history.replaceState(null, "", url);
        requestAnimationFrame(() => requestAnimationFrame(() => {
          from.classList.remove("is-swap");
          to.classList.remove("is-swap");
          window.dispatchEvent(new Event("resize"));
        }));
      }, 220);
    })
  );

  /* ── Gallery sheet: iOS-style drag — follows the finger, background lightens, flick or pull to dismiss ── */
  const IOS = "cubic-bezier(0.32, 0.72, 0, 1)";
  Object.values(sheets).filter((s) => s.querySelector(".cs-sheet__head")).forEach((sheet) => {
    const head = sheet.querySelector(".cs-sheet__head");
    const scroller = sheet.querySelector(".cs-sheet__scroll");
    let armed = false, dragging = false, fromHead = false, y0 = 0, dy = 0, lastY = 0, lastT = 0, v = 0;
    const paint = (y) => {
      sheet.style.transition = "none";
      sheet.style.transform = `translateY(${y}px)`;
      sheet.style.setProperty("--drag", Math.max(0, Math.min(1, y / sheet.offsetHeight)).toFixed(3));
    };
    const clear = () => { sheet.style.transform = ""; sheet.style.transition = ""; sheet.style.removeProperty("--drag"); };
    const start = (y, onHead) => {
      if (sheet.dataset.zoom || !sheet.classList.contains("is-open")) return;
      armed = true; dragging = false; fromHead = onHead; y0 = lastY = y; dy = 0; v = 0; lastT = performance.now();
    };
    const move = (y, e) => {
      if (!armed) return;
      const d = y - y0;
      if (!dragging) {
        if (d > 6 && (fromHead || scroller.scrollTop <= 0)) { dragging = true; y0 = y; }
        else if (Math.abs(d) > 6) { armed = false; return; }
        else return;
      }
      if (e.cancelable) e.preventDefault();
      const raw = y - y0;
      dy = raw >= 0 ? raw : -Math.pow(-raw, 0.6);           // pulling up meets a soft resistance
      const now = performance.now();
      v = 0.8 * ((y - lastY) / Math.max(1, now - lastT)) + 0.2 * v;
      lastY = y; lastT = now;
      paint(dy);
    };
    const end = () => {
      if (!armed) return;
      armed = false;
      if (!dragging) return;
      dragging = false;
      const h = sheet.offsetHeight;
      if (dy > h * 0.25 || (v > 0.5 && dy > 24)) {
        const ms = Math.max(180, Math.min(380, (h - dy) / Math.max(v, 1.2)));
        sheet.style.transition = `transform ${ms}ms cubic-bezier(0.2, 0.8, 0.2, 1)`;
        sheet.style.transform = "translateY(100%)";
        sheet.style.setProperty("--drag", "1");
        sheet._close();
        setTimeout(clear, 520);
      } else {
        sheet.style.transition = `transform 0.5s ${IOS}`;
        sheet.style.transform = "translateY(0)";
        sheet.style.setProperty("--drag", "0");
        setTimeout(() => { if (!dragging) clear(); }, 520);
      }
    };
    sheet.addEventListener("touchstart", (e) => start(e.touches[0].clientY, !!e.target.closest(".cs-sheet__head")), { passive: true });
    sheet.addEventListener("touchmove", (e) => move(e.touches[0].clientY, e), { passive: false });
    sheet.addEventListener("touchend", end);
    sheet.addEventListener("touchcancel", end);
    // mouse: drag the top bar
    head.addEventListener("pointerdown", (e) => {
      if (e.pointerType !== "mouse" || e.target.closest("button")) return;
      start(e.clientY, true);
      const mm = (ev) => move(ev.clientY, ev);
      const mu = () => { end(); removeEventListener("pointermove", mm); removeEventListener("pointerup", mu); };
      addEventListener("pointermove", mm); addEventListener("pointerup", mu);
    });
  });

  /* ── Swipe down to close sheet (story sheet) ── */
  Object.values(sheets).filter((s) => !s.querySelector(".cs-sheet__head")).forEach((sheet) => {
    let startY = 0, dy = 0, active = false;
    sheet.addEventListener("touchstart", (e) => {
      if (sheet.dataset.zoom) { active = false; return; }
      startY = e.touches[0].clientY; dy = 0; active = true;
    }, { passive: true });
    sheet.addEventListener("touchmove", (e) => {
      if (!active) return;
      dy = e.touches[0].clientY - startY;
      if (dy > 0) { sheet.style.cssText += `transform:translateY(${dy}px);transition:none`; }
    }, { passive: true });
    sheet.addEventListener("touchend", () => {
      active = false;
      sheet.style.transform = "";
      sheet.style.transition = "";
      if (dy > 160) sheet._close();
      dy = 0;
    });
  });

  const params = new URLSearchParams(location.search);
  Object.keys(sheets).forEach((k) => { if (params.get(k) === "true") open(k); });

  /* ── Gallery layout: landscapes full width, portraits paired ── */
  const gallery = document.querySelector(".cs-gallery");
  if (gallery) {
    const figs = [...gallery.children];
    const layout = () => {
      if (gallery.hasAttribute("data-manual")) return;
      let run = [];
      const flush = () => { if (run.length % 2) run[run.length - 1].classList.add("full"); run = []; };
      figs.forEach((f) => {
        const img = f.querySelector("img, video");
        if (f.classList.contains("is-scroll")) return;
        f.classList.remove("full");
        const iw = img.naturalWidth || img.videoWidth, ih = img.naturalHeight || img.videoHeight;
        const wide = iw && iw / ih > 1.15;
        if (wide) { flush(); f.classList.add("full"); } else run.push(f);
      });
      flush();
    };
    figs.forEach((f) => { const m = f.querySelector("img, video"); m.addEventListener("load", layout); m.addEventListener("loadedmetadata", layout); });
    layout();
  }

  /* ── Carousel: native scroll + drag with momentum ── */
  document.querySelectorAll(".cs-carousel").forEach((el) => {
    let down = false, moved = false, startX = 0, startScroll = 0, lastX = 0, v = 0, raf;

    el.addEventListener("pointerdown", (e) => {
      if (e.pointerType !== "mouse") return;           // touch uses native scrolling
      down = true; moved = false;
      startX = lastX = e.clientX; startScroll = el.scrollLeft; v = 0;
      cancelAnimationFrame(raf);
    });
    window.addEventListener("pointermove", (e) => {
      if (!down) return;
      const dx = e.clientX - startX;
      if (!moved && Math.abs(dx) > 5) { moved = true; el.classList.add("is-dragging"); }
      if (moved) { el.scrollLeft = startScroll - dx; v = e.clientX - lastX; lastX = e.clientX; }
    });
    window.addEventListener("pointerup", () => {
      if (!down) return;
      down = false;
      if (!moved) return;
      el.classList.remove("is-dragging");
      const glide = () => {
        if (Math.abs(v) < 0.4) return;
        el.scrollLeft -= v; v *= 0.93;
        raf = requestAnimationFrame(glide);
      };
      glide();
      // swallow the click that follows a drag
      const swallow = (e) => { e.stopPropagation(); e.preventDefault(); };
      el.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => el.removeEventListener("click", swallow, { capture: true }), 60);
    });
  });

  /* ── Story text: first sentence in serif, rest in sans, scroll-lit ── */
  document.querySelectorAll(".cs-story__text").forEach((el) => {
    const raw = el.textContent.trim();

    // Split on the first sentence boundary (. ! ?)
    const m = raw.match(/^(.+?[.!?])\s+([\s\S]+)$/) || [null, raw, ""];
    const [, first, rest] = m;

    // Wrap each character in a span for the lit effect
    const wrapChars = (text, cls) =>
      text.split(/\s+/).map((word) =>
        `<span class="w ${cls}">${[...word].map((c) =>
          `<span class="c">${c === "&" ? "&amp;" : c === "<" ? "&lt;" : c}</span>`
        ).join("")}</span>`
      ).join(" ");

    // blank lines in the text are kept as paragraph breaks
    const paras = (rest ? wrapChars(rest, "s2") : "");
    const [lead, ...more] = raw.split(/\n\s*\n/);
    if (more.length) {
      const lm = lead.match(/^(.+?[.!?])\s+([\s\S]+)$/) || [null, lead, ""];
      el.innerHTML = [wrapChars(lm[1], "s1") + (lm[2] ? " " + wrapChars(lm[2], "s2") : ""), ...more.map((t) => wrapChars(t, "s2"))]
        .join('<span class="cs-para"></span>');
    } else el.innerHTML = wrapChars(first, "s1") + (paras ? " " + paras : "");

    el.classList.add("is-lighting");                 // JS is running: button waits for the reveal
    const chars  = el.querySelectorAll(".c");
    const stage  = el.closest(".cs-hero-stage");
    const hero   = el.closest(".cs-hero");
    const spacer = stage && stage.querySelector(".cs-hero-spacer");
    let lastN = -1, ticking = false;

    // Pin the hero exactly where it sits on load, so it holds still while lighting up
    const pinAt = () => {
      if (stage && hero) hero.style.top = Math.max(0, stage.getBoundingClientRect().top + scrollY) + "px";
    };

    const update = () => {
      const dist   = spacer && spacer.offsetHeight ? spacer.offsetHeight : 0;
      const raw    = dist ? Math.min(1, Math.max(0, scrollY / dist)) : 1;
      const eased  = 1 - Math.pow(1 - raw, 1.45);              // same curve as the homepage
      const n      = raw >= .985 ? chars.length : Math.floor(eased * chars.length);
      if (n !== lastN) { chars.forEach((c, i) => c.classList.toggle("on", i < n)); lastN = n; }
      if (raw >= .985) el.classList.add("is-lit");      // stays revealed once shown
    };
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => { update(); ticking = false; });
    };
    addEventListener("scroll", onScroll, { passive: true });
    addEventListener("resize", () => { pinAt(); update(); });
    pinAt();
    update();
  });

  /* ── Related projects: horizontal scroll strip with drag + momentum ── */
  document.querySelectorAll(".cs-related").forEach((el) => {
    let down = false, moved = false, startX = 0, startScroll = 0, lastX = 0, v = 0, raf;

    el.addEventListener("pointerdown", (e) => {
      down = true; moved = false;
      startX = lastX = e.clientX; startScroll = el.scrollLeft; v = 0;
      cancelAnimationFrame(raf);
    });
    window.addEventListener("pointermove", (e) => {
      if (!down) return;
      const dx = e.clientX - startX;
      if (!moved && Math.abs(dx) > 5) { moved = true; el.classList.add("is-dragging"); }
      if (moved) { el.scrollLeft = startScroll - dx; v = lastX - e.clientX; lastX = e.clientX; }
    });
    window.addEventListener("pointerup", () => {
      if (!down) return; down = false;
      if (!moved) return;
      el.classList.remove("is-dragging");
      const glide = () => {
        if (Math.abs(v) < 0.3) return;
        el.scrollLeft += v; v *= 0.9;
        raf = requestAnimationFrame(glide);
      };
      glide();
      el.addEventListener("click", (e) => { e.stopPropagation(); e.preventDefault(); }, { capture: true, once: true });
      setTimeout(() => { moved = false; }, 80);
    });
  });
})();

  /* ── Impact track drag ── */
  document.querySelectorAll(".cs-impact__track").forEach((el) => {
    let down = false, startX = 0, startScroll = 0, v = 0, moved = false, raf;
    el.addEventListener("pointerdown", (e) => {
      down = true; moved = false;
      startX = e.clientX; startScroll = el.scrollLeft; v = 0;
      cancelAnimationFrame(raf);
    });
    window.addEventListener("pointermove", (e) => {
      if (!down) return;
      const dx = e.clientX - startX;
      if (!moved && Math.abs(dx) > 5) { moved = true; el.classList.add("is-dragging"); }
      if (moved) { el.scrollLeft = startScroll - dx; v = -(e.clientX - startX - (moved ? dx : 0)) || (el.scrollLeft - (startScroll - dx)); }
    });
    window.addEventListener("pointerup", () => {
      if (!down) return; down = false;
      if (!moved) return;
      el.classList.remove("is-dragging");
    });
  });

/* ── First-visit interaction hints ── */
(function () {
  const ARROW_LR = `<svg width="28" height="10" viewBox="0 0 28 10" fill="none" aria-hidden="true"><path d="M1 5h26M21 1l4 4-4 4" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M7 1L3 5l4 4" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

  function showHint(el, text, key, delay) {
    try { if (localStorage.getItem("hint_" + key)) return; } catch(e) {}

    const hint = document.createElement("div");
    hint.className = "hint hint--below";
    hint.innerHTML = ARROW_LR + `<span>${text}</span>`;
    el.style.position = "relative";
    el.appendChild(hint);

    setTimeout(() => {
      hint.classList.add("is-visible");

      const hideTimer = setTimeout(() => {
        hint.classList.remove("is-visible");
        hint.classList.add("is-hiding");
        setTimeout(() => hint.remove(), 550);
        try { localStorage.setItem("hint_" + key, "1"); } catch(e) {}
      }, 2800);

      const dismiss = () => {
        clearTimeout(hideTimer);
        hint.classList.remove("is-visible");
        hint.classList.add("is-hiding");
        setTimeout(() => hint.remove(), 550);
        try { localStorage.setItem("hint_" + key, "1"); } catch(e) {}
      };
      el.addEventListener("pointerdown", dismiss, { once: true });
      el.addEventListener("scroll", dismiss, { once: true, passive: true });
      el.addEventListener("touchstart", dismiss, { once: true, passive: true });
    }, delay);
  }

  const carousel = document.querySelector(".cs-carousel");
  if (carousel) {
    /* right-arrow cue over the image row; fades the moment the row is moved */
    const wrap = document.createElement("div");
    wrap.className = "cs-carousel-wrap";
    carousel.parentNode.insertBefore(wrap, carousel);
    wrap.appendChild(carousel);
    const cue = document.createElement("div");
    cue.className = "cs-swipe-cue";
    cue.setAttribute("aria-hidden", "true");
    cue.innerHTML = '<svg width="40" height="24" viewBox="0 0 40 24" fill="none"><line x1="0" y1="12" x2="32" y2="12" stroke="currentColor" stroke-width="1.4"/><path d="M24 4 L34 12 L24 20" stroke="currentColor" stroke-width="1.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    wrap.appendChild(cue);
    const goneNow = () => { cue.classList.remove("is-visible"); cue.classList.add("is-gone"); };
    setTimeout(() => {
      if (carousel.scrollWidth <= carousel.clientWidth + 4 || carousel.scrollLeft > 4) return;
      cue.classList.add("is-visible");
      ["scroll", "wheel", "touchstart", "pointerdown"].forEach((ev) => carousel.addEventListener(ev, goneNow, { once: true, passive: true }));
    }, 900);
  }

  const related = document.querySelector(".cs-related");
  if (related) showHint(related, "Drag or scroll to browse", "related", 1000);

  const impact = document.querySelector(".cs-impact__track");
  if (impact) showHint(impact, "Drag or scroll to browse", "impact", 1100);
})();

/* ── Random logo frame on each page load ── */
(function () {
  const FRAMES = 4;
  const frame  = Math.floor(Math.random() * FRAMES);
  const padded = String(frame).padStart(2, "0");
  // Resolve path relative to current page
  const isProject = location.pathname.includes("/projects/");
  const base = isProject ? "../../assets/logo-frames/" : "/assets/logo-frames/";
  const logo = document.getElementById("nav-logo");
  if (logo) logo.src = base + "f" + padded + ".webp";
})();


/* ══ COLLINS flipbook — scroll-driven ══ */
(() => {
  const init = wrap => {
    const scroller = wrap.querySelector('.cs-flipbook-scroller');
    const slides   = [...wrap.querySelectorAll('.cs-flipbook-slide')];
    const cards    = [...wrap.querySelectorAll('.cs-flipbook-card')];
    if (!scroller || !cards.length) return;

    let slideW = 1, ticking = false;
    const progress = () => scroller.scrollLeft / slideW;
    const activeIndex = () => Math.round(progress());

    function measure() {
      slideW = (cards[0].offsetWidth || 300) * 0.55;   // shorter swipe per card = cards keep up with the finger
      scroller.style.setProperty('--fb-w', slideW + 'px');
    }

    function render() {
      const p = progress();
      cards.forEach((card, i) => {
        const d = i - p, abs = Math.abs(d), dir = d < 0 ? -1 : 1, k = Math.min(abs, 1);
        card.style.setProperty('--tx', `${dir * k * 25}%`);
        card.style.setProperty('--tz', `${-Math.min(abs, 4) * 200}px`);
        card.style.setProperty('--ry', `${-dir * k * 25}deg`);
        card.style.setProperty('--op', String(Math.max(0, Math.min(1, 2 - abs))));
        card.style.zIndex = String(100 - Math.round(abs * 10));
        card.classList.toggle('is-active', abs < 0.5);
      });
    }

    scroller.addEventListener('scroll', () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => { render(); ticking = false; });
    }, { passive: true });

    // Desktop mouse drag with inertia (touch + trackpad use native scrolling)
    let down = false, dragged = false, startX = 0, startLeft = 0, lastX = 0, lastT = 0, vel = 0;
    scroller.addEventListener('pointerdown', e => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      down = true; dragged = false; vel = 0;
      startX = lastX = e.clientX; startLeft = scroller.scrollLeft; lastT = performance.now();
    });
    window.addEventListener('pointermove', e => {
      if (!down) return;
      const dx = e.clientX - startX;
      if (!dragged && Math.abs(dx) > 5) { dragged = true; scroller.classList.add('is-dragging'); }
      if (!dragged) return;
      const now = performance.now();
      vel = (e.clientX - lastX) / Math.max(now - lastT, 1);
      lastX = e.clientX; lastT = now;
      scroller.scrollLeft = startLeft - dx;
    });
    window.addEventListener('pointerup', () => {
      if (!down) return;
      down = false;
      if (!dragged) return;
      const projected = (scroller.scrollLeft - vel * 350) / slideW;   // longer, gliding throw
      const target = Math.max(0, Math.min(slides.length - 1, Math.round(projected)));
      scroller.scrollTo({ left: target * slideW, behavior: __RM ? 'auto' : 'smooth' });
      setTimeout(() => scroller.classList.remove('is-dragging'), 450);
    });

    // Tap: front card opens the project; a side card slides to the front
    slides.forEach((slide, i) => {
      slide.addEventListener('click', e => {
        if (dragged) { e.preventDefault(); dragged = false; return; }
        if (i !== activeIndex()) {
          e.preventDefault();
          scroller.scrollTo({ left: i * slideW, behavior: __RM ? 'auto' : 'smooth' });
        } else if (wrap.closest('.cs-more--inspo')) {
          const sh = wrap.closest('.cs-sheet');
          if (sh && sh._openZoom) sh._openZoom(i);
        }
      });
    });

    window.addEventListener('resize', () => {
      const idx = activeIndex();
      measure();
      scroller.scrollLeft = idx * slideW;
      render();
    });

    measure();
    render();
  };
  window.csFlipbook = init;
  document.querySelectorAll('.cs-flipbook-wrap').forEach(init);
})();

/* ══ Cycling logo on project pages ══ */
(function () {
  if (__RM) return;
  const TOTAL = 7, STEP = 40, BASE = '../../assets/logos/logo-';
  let idx = 1, dir = 1, lastStep = 0;
  function setLogo(n) {
    document.querySelectorAll('#site-logo-img, #mobile-logo-img').forEach(img => {
      if (img) img.src = BASE + n + '.svg';
    });
  }
  window.addEventListener('scroll', () => {
    const s = Math.floor(window.scrollY / STEP);
    const delta = s - lastStep;
    if (!delta) return;
    lastStep = s;
    for (let i = 0; i < Math.abs(delta); i++) {
      idx += dir;
      if (idx >= TOTAL) { idx = TOTAL; dir = -1; }
      else if (idx <= 1) { idx = 1; dir = 1; }
    }
    setLogo(idx);
  }, { passive: true });
})();

/* ── Block image saving in gallery ── */
document.addEventListener('contextmenu', e => {
  if (e.target.closest('.cs-sheet, .cs-gallery')) {
    e.preventDefault();
  }
});

/* ── "Swipe to browse" hint: fades a few seconds after the flipbook is seen, or on first swipe ── */
(() => {
  const hint = document.querySelector('.cs-more__sub');
  const wrap = document.querySelector('.cs-flipbook-wrap');
  if (!hint || !wrap) return;
  let done = false;
  const fade = () => { if (!done) { done = true; hint.classList.add('is-faded'); } };
  new IntersectionObserver((entries, obs) => {
    if (entries.some(e => e.isIntersecting)) { obs.disconnect(); setTimeout(fade, 3500); }
  }, { threshold: 0.5 }).observe(wrap);
  wrap.querySelector('.cs-flipbook-scroller')?.addEventListener('scroll', () => setTimeout(fade, 600), { once: true, passive: true });
})();

/* ── Measure the pinned mobile title bar so content starts right below it ── */
(() => {
  const head = document.querySelector('.cs-hero__head');
  if (!head) return;
  // measure at full size only, so the page doesn't jump when the bar shrinks
  const set = () => { if (!head.classList.contains('is-compact')) document.documentElement.style.setProperty('--cs-titlebar-h', head.offsetHeight + 'px'); };

  // Title stays large while the story lights up; once lit, the story text scrolls up into the
  // bar and pushes it smaller 1:1 with scroll (mobile). Scroll-linked, so it reverses naturally.
  const mq = matchMedia('(max-width: 680px)');
  const crumbs = head.querySelector('.cs-crumbs');
  let crumbsH = 0, range = 70, ticking = false;
  const measure = () => { if (!head.style.getPropertyValue('--k') || head.style.getPropertyValue('--k') === '0.0000' || head.style.getPropertyValue('--k') === '0') { crumbsH = crumbs ? crumbs.offsetHeight : 0; head.style.setProperty('--ch', crumbsH + 'px');
    if (mq.matches) { const full = head.offsetHeight; head.style.setProperty('--k', '1'); range = Math.max(1, full - head.offsetHeight); head.style.setProperty('--k', '0'); } } };
  const update = () => {
    ticking = false;
    const spacer = document.querySelector('.cs-hero-spacer');
    const dist = spacer ? spacer.offsetHeight : 0;
    if (!mq.matches) { head.style.removeProperty('--k'); head.classList.remove('is-compact'); document.documentElement.style.removeProperty('--title-k'); document.documentElement.classList.remove('title-shrinking'); return; }
    const start = dist + 4;                               // text meets the bar's bottom edge
    const k = Math.min(1, Math.max(0, (scrollY - start) / range));
    head.style.setProperty('--k', k.toFixed(4));
    head.classList.toggle('is-compact', k >= 1);
    document.documentElement.classList.toggle('title-shrinking', k > 0);
    document.documentElement.style.setProperty('--title-k', k.toFixed(4));
  };
  addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(update); } }, { passive: true });
  addEventListener('resize', () => { measure(); update(); });
  measure(); update();
  set();
  addEventListener('resize', set);
  document.fonts?.ready.then(set);
})();

/* ── Gallery: live image counter + arrow-key navigation ── */
(() => {
  const sheet = document.querySelector('.cs-sheet[data-key="gallery"]');
  if (!sheet) return;
  const scroll = sheet.querySelector('.cs-sheet__scroll');
  const figs = [...sheet.querySelectorAll('.cs-gallery figure')];
  const out = sheet.querySelector('.cs-sheet__count-n');
  if (!scroll || !figs.length) return;
  let current = 0;
  const ratios = new Map();
  const show = (i) => { current = i; if (out) out.textContent = String(i + 1); };
  const io = new IntersectionObserver((entries) => {
    entries.forEach((e) => ratios.set(e.target, e.intersectionRatio));
    let best = 0, bestR = -1;
    figs.forEach((f, i) => { const r = ratios.get(f) || 0; if (r > bestR + 0.001) { bestR = r; best = i; } });
    show(best);
  }, { root: scroll, threshold: [0, .25, .5, .75, 1] });
  figs.forEach((f) => io.observe(f));

  document.addEventListener('keydown', (e) => {
    if (!sheet.open || sheet.dataset.zoom) return;
    const next = e.key === 'ArrowDown' || e.key === 'ArrowRight';
    const prev = e.key === 'ArrowUp' || e.key === 'ArrowLeft';
    if (!next && !prev) return;
    e.preventDefault();
    const i = Math.max(0, Math.min(figs.length - 1, current + (next ? 1 : -1)));
    figs[i].scrollIntoView({ block: 'center', behavior: __RM ? 'auto' : 'smooth' });
    show(i);
  });
})();

/* ══ Reading progress: the line under the title fills as you read ══ */
(() => {
  const head = document.querySelector('.cs-hero__head');
  if (!head) return;
  let t = false;
  const set = () => {
    const max = document.documentElement.scrollHeight - innerHeight;
    head.style.setProperty('--read', max > 0 ? Math.min(1, scrollY / max).toFixed(4) : '0');
    t = false;
  };
  addEventListener('scroll', () => { if (!t) { t = true; requestAnimationFrame(set); } }, { passive: true });
  addEventListener('resize', set);
  set();
})();


/* ══ Gallery: full-screen viewer — tap to open, pinch/double-tap to zoom, swipe for next ══ */
document.querySelectorAll('.cs-sheet').forEach((sheet) => {
  const zoom = sheet.querySelector('.cs-zoom');
  if (!zoom) return;
  const img = zoom.querySelector('.cs-zoom__img');
  const figs = (sheet.dataset.key === 'gallery'
    ? [...sheet.querySelectorAll('.cs-gallery figure')]
    : [...sheet.querySelectorAll('.cs-read__zoom, .cs-more--inspo .cs-flipbook-card')]).filter(f => f.querySelector('img'));
  if (!figs.length) return;
  let index = 0, z = 1, px = 0, py = 0;
  const apply = () => { img.style.setProperty('--z', z); img.style.setProperty('--x', px + 'px'); img.style.setProperty('--y', py + 'px'); };
  const reset = () => { z = 1; px = 0; py = 0; apply(); };
  const show = (i) => {
    index = (i + figs.length) % figs.length;
    const src = figs[index].querySelector('img');
    img.src = src.getAttribute('src'); img.alt = src.alt; reset();
    if (typeof pts !== 'undefined') { pts.clear(); } zoom.classList.remove('is-gesturing');
    const n = zoom.querySelector('.cs-zoom__count-n'); if (n) n.textContent = String(index + 1);
    const pdf = zoom.querySelector('.cs-zoom__pdf'), href = figs[index].dataset.pdf;
    if (pdf) { pdf.hidden = !href; if (href) pdf.href = href; }
  };
  const open = (i) => {
    show(i); zoom.hidden = false; sheet.dataset.zoom = '1';
    requestAnimationFrame(() => zoom.classList.add('is-open'));
  };
  const close = () => {
    zoom.classList.remove('is-open'); delete sheet.dataset.zoom;
    setTimeout(() => { zoom.hidden = true; img.removeAttribute('src'); }, 250);
  };
  figs.forEach((f, i) => f.addEventListener('click', () => open(i)));
  zoom.querySelector('.cs-zoom__close').addEventListener('click', (e) => { e.stopPropagation(); close(); });
  sheet.addEventListener('cancel', (e) => { if (sheet.dataset.zoom) { e.preventDefault(); e.stopImmediatePropagation(); close(); } }, true);
  document.addEventListener('keydown', (e) => {
    if (!sheet.dataset.zoom) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); show(index + 1); }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); show(index - 1); }
  });
  /* zoom about a point (coordinates relative to the screen centre), pan kept inside the image edges */
  const MAXZ = 6;
  const clampPan = () => {
    const w = img.offsetWidth * z, h = img.offsetHeight * z;
    const mx = Math.max(0, (w - innerWidth) / 2), my = Math.max(0, (h - innerHeight) / 2);
    px = Math.min(mx, Math.max(-mx, px)); py = Math.min(my, Math.max(-my, py));
  };
  const zoomAt = (nz, cx, cy, base) => {          // base = { z, px, py } the gesture started from
    nz = Math.min(MAXZ, Math.max(1, nz));
    const u = { x: (cx - base.px) / base.z, y: (cy - base.py) / base.z };
    z = nz; px = cx - u.x * nz; py = cy - u.y * nz;
    if (z === 1) { px = 0; py = 0; }
    clampPan(); apply();
  };
  const rel = (e) => ({ x: e.clientX - innerWidth / 2, y: e.clientY - innerHeight / 2 });
  let wheelT;
  zoom.addEventListener('wheel', (e) => {
    e.preventDefault();
    zoom.classList.add('is-gesturing'); clearTimeout(wheelT); wheelT = setTimeout(() => zoom.classList.remove('is-gesturing'), 140);
    if (e.ctrlKey || e.metaKey) {                  // pinch on a trackpad / ctrl + wheel: zoom toward the cursor
      const c = rel(e);
      zoomAt(z * Math.exp(-e.deltaY * 0.012), c.x, c.y, { z, px, py });
    } else if (z > 1) {                            // two-finger scroll while zoomed: move around the image
      px -= e.deltaX; py -= e.deltaY; clampPan(); apply();
    } else if (Math.abs(e.deltaY) > 4 && !e.deltaMode) {   // plain wheel on a fitted image: zoom in a notch
      const c = rel(e);
      if (e.deltaY < 0) zoomAt(z * 1.25, c.x, c.y, { z, px, py });
    }
  }, { passive: false });
  // stop iOS from zooming the whole page under the viewer
  ['gesturestart', 'gesturechange', 'gestureend'].forEach(t => zoom.addEventListener(t, (e) => e.preventDefault()));
  const pts = new Map();
  let start = null, lastTap = 0, lastTapAt = null, moved = false;
  const mid = () => { const v = [...pts.values()]; return { x: v.reduce((a, p) => a + p.x, 0) / v.length - innerWidth / 2, y: v.reduce((a, p) => a + p.y, 0) / v.length - innerHeight / 2 }; };
  const dist = () => { const [a, b] = [...pts.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  const snap = () => { const m = mid(); start = { x: m.x, y: m.y, px, py, z, d: pts.size === 2 ? dist() : 0 }; };
  zoom.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.cs-zoom__close, .cs-zoom__pdf')) return;
    try { zoom.setPointerCapture(e.pointerId); } catch (_) {}
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    zoom.classList.add('is-gesturing');
    if (pts.size === 1) moved = false;
    snap();
  });
  zoom.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId) || !start) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const m = mid();
    if (pts.size >= 2) {                           // pinch: scale about the fingers' midpoint, and follow them
      moved = true;
      zoomAt(start.z * dist() / (start.d || dist()), m.x, m.y, { z: start.z, px: start.px + (m.x - start.x), py: start.py + (m.y - start.y) });
    } else {
      const dx = m.x - start.x, dy = m.y - start.y;
      if (Math.abs(dx) > 6 || Math.abs(dy) > 6) moved = true;
      if (z > 1) { px = start.px + dx; py = start.py + dy; clampPan(); apply(); }
    }
  });
  const end = (e) => {
    if (!pts.has(e.pointerId)) return;
    const gone = pts.get(e.pointerId);
    pts.delete(e.pointerId);
    if (pts.size) { snap(); return; }              // one finger left: carry on panning from here
    zoom.classList.remove('is-gesturing');
    if (!start) return;
    const dx = gone.x - innerWidth / 2 - start.x, dy = gone.y - innerHeight / 2 - start.y;
    if (z <= 1.02) {
      reset();
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)) { show(index + (dx < 0 ? 1 : -1)); start = null; return; }
    }
    if (!moved) {
      const now = Date.now(), c = { x: gone.x - innerWidth / 2, y: gone.y - innerHeight / 2 };
      if (now - lastTap < 300) {                   // double tap / click: in about the tap point, or back out
        const base = { z, px, py };
        if (z > 1) { z = 1; px = 0; py = 0; apply(); } else zoomAt(2.5, c.x, c.y, base);
        lastTap = 0;
      } else lastTap = now;
    }
    start = null;
  };
  zoom.addEventListener('pointerup', end);
  zoom.addEventListener('pointercancel', end);
  zoom.addEventListener('lostpointercapture', (e) => { if (pts.has(e.pointerId)) end(e); });
  sheet._openZoom = open;
});

/* ── Flipbook: the card under the pointer shows its label (cards sit beneath the swipe layer) ── */
document.querySelectorAll('.cs-flipbook-wrap').forEach((wrap) => {
  const cards = [...wrap.querySelectorAll('.cs-flipbook-card')];
  wrap.querySelectorAll('.cs-flipbook-slide').forEach((slide, i) => {
    slide.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse' && cards[i]) cards[i].classList.add('is-hover'); });
    slide.addEventListener('pointerleave', () => { if (cards[i]) cards[i].classList.remove('is-hover'); });
  });
});

/* ── Logo + nav buttons: hidden while you scroll down, back as soon as you scroll up (desktop and phones) ── */
(() => {
  const root = document.documentElement;
  let lastY = scrollY, acc = 0, ticking = false;
  const tick = () => {
    ticking = false;
    const y = scrollY, max = root.scrollHeight - innerHeight;
    if (y <= 80) { root.classList.remove('nav-away'); acc = 0; lastY = Math.max(0, y); return; }
    if (y < 0 || y > max) return;                       // ignore rubber-banding past the ends
    const dy = y - lastY; lastY = y;
    if (dy === 0) return;
    acc = (Math.sign(dy) === Math.sign(acc)) ? acc + dy : dy;   // distance travelled in the current direction
    if (acc > 12) root.classList.add('nav-away');            // takes a deliberate scroll down to hide…
    else if (acc < -12) root.classList.remove('nav-away');   // …and comes back on a small scroll up
  };
  addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(tick); } }, { passive: true });
  // keyboard users: Tab always brings the buttons back
  addEventListener('keydown', (e) => { if (e.key === 'Tab') root.classList.remove('nav-away'); });
})();

/* ── No saving images anywhere on project pages ── */
document.addEventListener('contextmenu', (e) => { if (e.target.closest('img, video, .cs-carousel__item, .cs-gallery figure, .cs-flipbook-wrap, .cs-zoom')) e.preventDefault(); });
document.addEventListener('dragstart', (e) => { if (e.target.closest('img, video, .cs-carousel__item, .cs-flipbook-wrap')) e.preventDefault(); });

/* ── Screenshot deterrent: images go dark when a screenshot shortcut is pressed or the page loses focus ── */
(() => {
  const root = document.documentElement;
  let t;
  const on = (ms) => { root.classList.add('img-shield'); clearTimeout(t); if (ms) t = setTimeout(off, ms); };
  const off = () => { clearTimeout(t); root.classList.remove('img-shield'); };
  addEventListener('keydown', (e) => {
    const k = (e.key || '').toLowerCase();
    if (k === 'printscreen' || k === 'snapshot' ||
        ((e.metaKey || e.ctrlKey) && e.shiftKey && ['3', '4', '5', '6', 's', '#', '$', '%', '^'].includes(k)) ||
        (e.metaKey && e.shiftKey) ) on(3000);
    if (k === 'printscreen') { try { navigator.clipboard.writeText(''); } catch (_) {} }
  }, true);
  addEventListener('keyup', (e) => { if ((e.key || '').toLowerCase() === 'printscreen') { on(3000); try { navigator.clipboard.writeText(''); } catch (_) {} } }, true);
  document.addEventListener('visibilitychange', () => { document.hidden ? on() : setTimeout(off, 150); });
  addEventListener('beforeprint', () => on());
  addEventListener('afterprint', () => off());
})();

/* ── "Coming soon" pill: read the image under it; light image → dark text ── */
(() => {
  const pills = document.querySelectorAll('.tile-soon');
  if (!pills.length) return;
  const cv = document.createElement('canvas'); cv.width = 24; cv.height = 12;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  const check = (pill, img) => {
    try {
      const w = img.naturalWidth, h = img.naturalHeight;
      if (!w || !h) return;
      // the exact pixels under the pill (object-fit: cover mapping), with a little margin
      cx.clearRect(0, 0, 24, 12);
      const ir = img.getBoundingClientRect(), pr = pill.getBoundingClientRect();
      let sx, sy, sw, sh;
      if (ir.width && pr.width) {
        const sc = Math.max(ir.width / w, ir.height / h);
        const ox = (ir.width - w * sc) / 2, oy = (ir.height - h * sc) / 2;
        sx = (pr.left - ir.left - ox - 6) / sc; sy = (pr.top - ir.top - oy - 6) / sc;
        sw = (pr.width + 12) / sc; sh = (pr.height + 12) / sc;
        sx = Math.max(0, Math.min(w - 1, sx)); sy = Math.max(0, Math.min(h - 1, sy));
        sw = Math.max(1, Math.min(w - sx, sw)); sh = Math.max(1, Math.min(h - sy, sh));
      } else if (pill.classList.contains('svc-plus')) { sx = w * 0.8; sy = 0; sw = w * 0.2; sh = h * 0.2; }
      else { sx = 0; sy = h * 0.72; sw = w * 0.6; sh = h * 0.28; }
      cx.drawImage(img, sx, sy, sw, sh, 0, 0, 24, 12);
      const d = cx.getImageData(0, 0, 24, 12).data;
      let sum = 0, n = 0, bright = 0;
      for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 16) continue; const L = (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255; sum += L; if (L > 0.62) bright++; n++; }
      // dark text when the area is light overall, or when a good share of it is bright (snow, sky, paper)
      if (n) pill.classList.toggle('is-light', sum / n > 0.55 || bright / n > 0.3);
    } catch (e) {}
  };
  pills.forEach((pill) => {
    const host = pill.closest('.work-tile, .cs-flipbook-card');
    const img = host && host.querySelector('img');
    if (!img) return;
    if (img.complete && img.naturalWidth) check(pill, img);
    else img.addEventListener('load', () => check(pill, img), { once: true });
  });
})();


/* ── Phones: extend the frosted title-bar glass above the screen edge so it reaches the very top (status bar / browser chrome) ── */
(() => {
  if (!document.querySelector('.cs-hero__head')) return;
  const g = document.createElement('div');
  g.className = 'cs-topglass';
  g.setAttribute('aria-hidden', 'true');
  document.body.appendChild(g);
})();


/* ══ Project pages: scroll-down arrow (same look and bob as the homepage), fades in after load, out once you scroll ══ */
(() => {
  const cue = document.querySelector('.cs-scroll-cue');
  if (!cue) return;
  let ready = false;
  const sync = () => cue.classList.toggle('is-visible', ready && window.scrollY < 80);
  setTimeout(() => { ready = true; sync(); }, 1200);
  addEventListener('scroll', sync, { passive: true });
  cue.addEventListener('click', (e) => {
    e.preventDefault();
    window.scrollBy({ top: Math.round(window.innerHeight * 0.85), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  });
})();

/* ══ Return home appears only once you've scrolled past the intro (so the scroll arrow never points at it) ══ */
(() => {
  const root = document.documentElement;
  const target = document.querySelector('.cs-hero-stage') || document.querySelector('.cs-carousel');
  if (!target) { root.classList.add('back-ready'); return; }
  const sync = () => {
    const r = target.getBoundingClientRect();
    root.classList.toggle('back-ready', r.bottom < window.innerHeight * 0.55);
  };
  sync();
  addEventListener('scroll', sync, { passive: true });
  addEventListener('resize', sync);
})();

/* ══ Gallery sheet: images sharing a row get the same height (the taller one is cropped a little, never gaps) ══ */
(() => {
  const gal = document.querySelector('.cs-gallery');
  if (!gal) return;
  const dims = (m) => {
    const w = +m.getAttribute('width') || m.naturalWidth || m.videoWidth || 0;
    const h = +m.getAttribute('height') || m.naturalHeight || m.videoHeight || 0;
    return w && h ? h / w : 0;
  };
  let lastW = 0, busy = false;
  const apply = () => {
    if (busy) return; busy = true;
    const figs = [...gal.querySelectorAll(':scope > figure')];
    figs.forEach((f) => { f.style.removeProperty('height'); const m = f.querySelector('img, video'); if (m) { ['height', 'width', 'object-fit'].forEach((p) => m.style.removeProperty(p)); } });
    if (gal.clientWidth) {
      const rows = new Map();
      figs.forEach((f) => { const k = Math.round(f.offsetTop); (rows.get(k) || rows.set(k, []).get(k)).push(f); });
      rows.forEach((row) => {
        if (row.length < 2 || row.some((f) => f.classList.contains('quad'))) return;
        const sc = row.find((f) => f.classList.contains('is-scroll'));
        if (sc) {
          const h = Math.round(sc.getBoundingClientRect().height);
          row.filter((f) => !f.classList.contains('is-scroll')).forEach((f) => {
            const m = f.querySelector('img, video'); if (!m) return;
            f.style.setProperty('height', h + 'px', 'important');
            m.style.setProperty('height', '100%', 'important'); m.style.setProperty('width', '100%', 'important'); m.style.setProperty('object-fit', 'cover', 'important');
          });
          return;
        }
        const hs = row.map((f) => { const m = f.querySelector('img, video'); const r = m ? dims(m) : 0; return r ? f.clientWidth * r : 0; });
        if (hs.some((h) => !h)) return;
        const target = Math.round(Math.max(Math.min(...hs), 0.7 * Math.max(...hs)));
        row.forEach((f) => {
          f.style.setProperty('height', target + 'px', 'important');
          const m = f.querySelector('img, video');
          m.style.setProperty('height', '100%', 'important');
          m.style.setProperty('width', '100%', 'important');
          m.style.setProperty('object-fit', 'cover', 'important');
        });
      });
    }
    busy = false;
  };
  if ('ResizeObserver' in window) new ResizeObserver(() => { const w = gal.clientWidth; if (w !== lastW) { lastW = w; apply(); } }).observe(gal);
  gal.querySelectorAll('img, video').forEach((m) => { m.addEventListener('load', apply); m.addEventListener('loadedmetadata', apply); });
  addEventListener('resize', apply);
})();


/* ══ Scrollshots: long page screenshots sit in a normal-sized window and scroll inside it ══ */
(() => {
  const gal = document.querySelector('.cs-gallery[data-scrollshots]');
  if (!gal) return;
  const TALL = 1.7;                                   // height / width above this = a long screenshot
  const ARROW = '<svg width="24" height="40" viewBox="0 0 24 40" fill="none" aria-hidden="true"><line x1="12" y1="0" x2="12" y2="32" stroke="currentColor" stroke-width="1.4"/><path d="M4 24 L12 34 L20 24" stroke="currentColor" stroke-width="1.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const make = (f, m) => {
    if (f.classList.contains('is-scroll')) return;
    f.classList.add('is-scroll'); f.classList.remove('full');
    const box = document.createElement('div');
    box.className = 'cs-scrollshot';
    m.parentNode.insertBefore(box, m); box.appendChild(m);
    const cue = document.createElement('span');
    cue.className = 'cs-scrollshot__cue'; cue.setAttribute('aria-hidden', 'true'); cue.innerHTML = ARROW;
    f.appendChild(cue);
    const done = () => cue.classList.add('is-gone');
    box.addEventListener('scroll', () => { if (box.scrollTop > 4) done(); }, { passive: true });
    box.addEventListener('wheel', done, { passive: true, once: true });
    box.addEventListener('touchstart', done, { passive: true, once: true });
    box.addEventListener('keydown', done, { once: true });
    box.tabIndex = 0;
  };
  const check = (f) => {
    const m = f.querySelector('img, video'); if (!m) return;
    const w = +m.getAttribute('width') || m.naturalWidth || m.videoWidth || 0;
    const h = +m.getAttribute('height') || m.naturalHeight || m.videoHeight || 0;
    if (w && h && h / w > TALL) { make(f, m); window.dispatchEvent(new Event('resize')); }
  };
  [...gal.querySelectorAll(':scope > figure')].forEach((f) => {
    const m = f.querySelector('img, video'); if (!m) return;
    check(f);
    m.addEventListener('load', () => check(f)); m.addEventListener('loadedmetadata', () => check(f));
  });
})();

/* Instagram cards: Read more (or the card) opens the post in the same sheet as "Read the full story" */
(() => {
  const wall = document.querySelector('.ig-wall'), sheet = document.querySelector('.cs-sheet[data-key="post"]');
  if (!wall || !sheet) return;
  const read = sheet.querySelector('.ig-read'), esc = s => s.replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  if (sheet.open && !read.innerHTML.trim()) sheet._close();
  wall.addEventListener('click', e => {
    const c = e.target.closest('.ig-card'); if (!c) return;
    if (e.defaultPrevented) return;   // a swipe or a side card in a carousel stack: browse, don't open
    const btn = c.querySelector('.ig-card__more');
    if (!e.target.closest('.ig-card__more')) { btn.click(); return; }
    openPost(c);
  });
  read.addEventListener('click', e => {
    if (!e.target.closest('.ig-next')) return;
    const cards = [...wall.querySelectorAll('.ig-card')];
    openPost(cards[(cards.indexOf(current) + 1) % cards.length]);
    read.setAttribute('tabindex', '-1'); read.focus({ preventScroll: true });
  });
  let current;
  function openPost(c) {
    current = c;
    const img = c.querySelector('.ig-card__media img');
    sheet.querySelector('.cs-sheet__title').textContent = c.querySelector('.ig-card__title').textContent;
    const rows = [['Posted', c.dataset.date], ['Format', c.dataset.format], ['Made with', c.dataset.made], ['Audio', c.dataset.audio], ['Credit', c.dataset.credit]].filter(r => r[1]);
    const stack = (c.dataset.images || '').split(' ').filter(Boolean);
    const media = stack.length > 1
      ? `<div class="ig-flip cs-more cs-more--inspo" tabindex="0" aria-label="${stack.length} images, swipe to browse"><div class="cs-flipbook-wrap"><div class="cs-flipbook-stage"><div class="cs-flipbook-stack">${stack.map((s, i) => `<div class="cs-flipbook-card"><img src="${esc(s)}" alt="" draggable="false"${i > 1 ? ' loading="lazy"' : ''}></div>`).join('')}</div></div><div class="cs-flipbook-scroller">${stack.map((s, i) => `<span class="cs-flipbook-slide" role="img" aria-label="Image ${i + 1} of ${stack.length}"></span>`).join('')}</div></div></div>`
      : c.dataset.video
      ? `<video class="ig-read__img" src="${esc(c.dataset.video)}" poster="${esc(c.dataset.poster || img.getAttribute('src'))}" controls controlslist="nodownload" disablepictureinpicture playsinline preload="metadata"></video>`
      : c.dataset.full
      ? `<img class="ig-read__img ig-read__img--full" src="${esc(c.dataset.full)}" alt="">`
      : `<img class="ig-read__img" src="${esc(img.getAttribute('src'))}" alt="" style="object-position:${esc(img.style.objectPosition || '50% 50%')}">`;
    read.classList.remove('ig-read--stack');   // every post: media left, text right
    read.innerHTML = `<div class="ig-read__media">${media}</div><div class="ig-read__text">`
      + c.querySelector('.ig-card__full').innerHTML.replace('<p>', '<p class="first">')
      + (c.dataset.url ? `<a class="cs-pill ig-read__link" href="${esc(c.dataset.url)}" target="_blank" rel="noopener">View on Instagram <svg class="ext-arrow" viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 11 11 5M6 5h5v5"/></svg></a>` : '')
      + (c.querySelector('.ig-card__comments') ? `<section class="ig-quotes"><h3 class="ig-quotes__title">From the comments</h3>${c.querySelector('.ig-card__comments').innerHTML}</section>` : '')
      + `<hr><dl>${rows.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}${c.dataset.repostUrl ? `<dt>Reposted by</dt><dd><a class="ig-read__repost" href="${esc(c.dataset.repostUrl)}" target="_blank" rel="noopener">${esc(c.dataset.repostBy)}<svg class="ext-arrow" viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 11 11 5M6 5h5v5"/></svg></a></dd>` : ''}</dl><button type="button" class="cs-pill ig-next">Next post <span aria-hidden="true">→</span></button></div>`;
    sheet.querySelector('.cs-sheet__scroll').scrollTop = 0;
    pin();
    const flip = read.querySelector('.ig-flip'); if (flip) { initFlip(flip); addControls(flip); }
    playSound(c.dataset.sound);
  }

  /* Posts with a soundtrack: a 'Tap for sound' button starts it; it stops when the post closes or moves on */
  const snd = new Audio(); snd.preload = 'none';
  const ICON_ON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/></svg>';
  const ICON_OFF = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="M16 9.5l5 5M21 9.5l-5 5"/></svg>';
  sheet.addEventListener('closing', () => stopSound());
  function stopSound() { snd.pause(); snd.removeAttribute('src'); snd.load(); }
  function playSound(src) {
    stopSound();
    if (!src) return;
    const m = read.querySelector('.ig-read__media');
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'ig-sound';
    let heard = false;
    const show = () => { const on = !snd.paused; if (on) heard = true; btn.classList.toggle('is-invite', !heard); btn.innerHTML = on ? ICON_ON : heard ? ICON_OFF : ICON_OFF + '<span>Tap for sound</span>'; btn.setAttribute('aria-label', on ? 'Mute sound' : 'Play sound'); };
    btn.addEventListener('click', () => { snd.paused ? snd.play().catch(() => {}) : snd.pause(); });
    snd.onplay = snd.onpause = show;
    const row = m.querySelector('.ig-controls');
    if (row) { btn.classList.add('ig-ctrl'); row.appendChild(btn); }
    else {
      m.appendChild(btn);
      // sit on the front image's corner
      const place = () => { const f = m.querySelector('.ig-read__img'); if (!f) return; const a = f.getBoundingClientRect(), b = m.getBoundingClientRect(); btn.style.left = Math.round(a.left - b.left + 12) + 'px'; btn.style.top = Math.round(a.top - b.top + 12) + 'px'; };
      requestAnimationFrame(() => requestAnimationFrame(place));
    }
    snd.src = src; snd.currentTime = 0;
    show();   // starts muted: the visitor taps to hear it
  }

  /* Lock the media where it opens: it stays put while the text scrolls past */
  const scroller = sheet.querySelector('.cs-sheet__scroll');
  function pin() {
    const m = read.querySelector('.ig-read__media'); if (!m) return;
    if (!matchMedia('(min-width: 900px)').matches) { read.style.removeProperty('--ig-top'); read.style.removeProperty('--ig-max'); return; }
    read.style.removeProperty('--ig-top'); read.style.removeProperty('--ig-max');
    const s = scroller.scrollTop; scroller.scrollTop = 0;
    const top = Math.round(m.getBoundingClientRect().top - scroller.getBoundingClientRect().top);
    const wide = matchMedia('(min-width: 900px)').matches;
    // measured against where the sheet comes to rest, not where it is mid-slide
    const rest = (parseFloat(getComputedStyle(sheet).top) || 0) + (scroller.getBoundingClientRect().top - sheet.getBoundingClientRect().top);
    const max = Math.round(wide ? window.innerHeight - rest - top - 32 : Math.min(window.innerHeight * 0.42, 420));
    read.style.setProperty('--ig-top', top + 'px');
    read.style.setProperty('--ig-max', Math.max(220, max) + 'px');
    if (wide) {   // at the very end of the text the media must still fit, or it gets nudged up
      scroller.scrollTop = scroller.scrollHeight;
      const t = read.querySelector('.ig-read__text').getBoundingClientRect().bottom;
      const over = scroller.getBoundingClientRect().top + top + m.offsetHeight - t;
      if (over > 0) read.style.setProperty('--ig-max', Math.max(220, max - over - 16) + 'px');
    }
    scroller.scrollTop = s;
  }
  window.addEventListener('resize', () => { if (sheet.open) pin(); });

  /* Back / forward buttons under a carousel (the sound toggle joins them when a post has music) */
  function addControls(flip) {
    const sc = flip.querySelector('.cs-flipbook-scroller');
    const row = document.createElement('div'); row.className = 'ig-controls';
    const mk = (label, d, path) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'ig-ctrl'; b.setAttribute('aria-label', label);
      b.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
      b.addEventListener('click', () => sc.scrollBy({ left: d * sc.querySelector('.cs-flipbook-slide').offsetWidth, behavior: 'smooth' })); return b; };
    row.append(mk('Previous image', -1, 'M14.5 6l-6 6 6 6'), mk('Next image', 1, 'M9.5 6l6 6-6 6'));
    flip.after(row);
  }

  /* Carousel posts use the related-work flipbook: swipe, drag or arrow keys */
  function initFlip(flip) {
    const wrap = flip.querySelector('.cs-flipbook-wrap'), sc = flip.querySelector('.cs-flipbook-scroller');
    // wait until the sheet has laid out, so the cards can be measured
    requestAnimationFrame(() => window.csFlipbook(wrap));
    flip.addEventListener('keydown', e => {
      const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (!d) return;
      e.preventDefault();
      sc.scrollBy({ left: d * sc.querySelector('.cs-flipbook-slide').offsetWidth, behavior: 'smooth' });
    });
  }
  // stop the video when the sheet closes
  new MutationObserver(() => { if (!sheet.open) { sheet.querySelectorAll('video').forEach(v => v.pause()); stopSound(); } }).observe(sheet, { attributes: true, attributeFilter: ['open'] });

  /* Mouse wheel over the row: glide sideways, slow and smooth; hands back to the page at either end */
  const row = wall.querySelector('.ig-wall__row');
  let target = row.scrollLeft, raf = 0;
  const step = () => {
    const d = target - row.scrollLeft;
    if (Math.abs(d) < 0.5) { row.scrollLeft = target; raf = 0; return; }
    row.scrollLeft += d * 0.09;
    raf = requestAnimationFrame(step);
  };
  row.addEventListener('scroll', () => { if (!raf) target = row.scrollLeft; }, { passive: true });
  row.addEventListener('wheel', e => {
    if (e.ctrlKey) return;
    const dx = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : 0;
    if (dx) { target = row.scrollLeft; return; }            // trackpad sideways swipe: leave it native
    let dy = e.deltaY * (e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? row.clientWidth : 1);
    const max = row.scrollWidth - row.clientWidth;
    const base = raf ? target : row.scrollLeft;
    if ((dy < 0 && base <= 0) || (dy > 0 && base >= max - 1)) return;   // at an end: let the page scroll
    e.preventDefault();
    target = Math.max(0, Math.min(max, base + dy * 0.7));
    if (!raf) raf = requestAnimationFrame(step);
  }, { passive: false });
  // Deep link: ?post=<card id without "post-"> opens that post
  const wantPost = new URLSearchParams(location.search).get('post');
  const deepCard = wantPost && document.getElementById('post-' + wantPost);
  if (deepCard && wall.contains(deepCard)) requestAnimationFrame(() => { deepCard.scrollIntoView({ block: 'center' }); deepCard.querySelector('.ig-card__more').click(); });
})();

/* title-bar fade: only after the visitor scrolls (so it never covers the intro at load) */
(function(){
  var root=document.documentElement;
  function f(){root.classList.toggle('cs-scrolled',(window.scrollY||0)>4)}
  addEventListener('scroll',f,{passive:true}); f();
})();

/* Story sheet photo row: drag with a mouse (touch and trackpads scroll natively) */
document.querySelectorAll('.cs-read__strip').forEach((row) => {
  let x0 = null, left = 0, dragged = false;
  row.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    x0 = e.clientX; left = row.scrollLeft; dragged = false;
  });
  addEventListener('pointermove', (e) => {
    if (x0 === null) return;
    const d = e.clientX - x0;
    if (Math.abs(d) > 5) { dragged = true; row.classList.add('is-dragging'); }
    if (dragged) row.scrollLeft = left - d;
  });
  addEventListener('pointerup', () => { x0 = null; row.classList.remove('is-dragging'); });
  row.addEventListener('click', (e) => { if (dragged) { e.stopPropagation(); e.preventDefault(); dragged = false; } }, true);
});

/* Story sheet photo row: a mouse scroll wheel moves it sideways; at either end the story scrolls on as usual */
document.querySelectorAll('.cs-read__strip').forEach((row) => {
  let target = null, raf = 0;
  const stop = () => { cancelAnimationFrame(raf); raf = 0; target = null; };
  const step = () => {
    const d = target - row.scrollLeft;
    if (__RM || Math.abs(d) < 2) { row.scrollLeft = target; stop(); return; }
    row.scrollLeft += Math.sign(d) * Math.max(1, Math.abs(d) * 0.22);
    raf = requestAnimationFrame(step);
  };
  row.addEventListener('wheel', (e) => {
    if (e.ctrlKey || e.metaKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) { stop(); return; }   // pinch or sideways trackpad: native
    const max = row.scrollWidth - row.clientWidth;
    const from = target === null ? row.scrollLeft : target;
    if ((e.deltaY < 0 && from <= 0) || (e.deltaY > 0 && from >= max - 1)) return;
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? row.clientWidth : 1;
    target = Math.min(max, Math.max(0, from + e.deltaY * unit));
    if (!raf) raf = requestAnimationFrame(step);
  }, { passive: false });
  row.addEventListener('pointerdown', stop);
});

/* NPS Brochures guide row: mouse wheel glides it sideways (handing back to the page at either end), mouse drag pans it */
document.querySelectorAll('.cs-guides').forEach((row) => {
  let target = row.scrollLeft, raf = 0;
  const step = () => {
    const d = target - row.scrollLeft;
    if (Math.abs(d) < 0.5) { row.scrollLeft = target; raf = 0; return; }
    row.scrollLeft += d * 0.12;
    raf = requestAnimationFrame(step);
  };
  row.addEventListener('scroll', () => { if (!raf) target = row.scrollLeft; }, { passive: true });
  row.addEventListener('wheel', (e) => {
    if (e.ctrlKey) return;
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) { target = row.scrollLeft; return; }   // trackpad sideways swipe: native
    const dy = e.deltaY * (e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? row.clientWidth : 1);
    const max = row.scrollWidth - row.clientWidth;
    const base = raf ? target : row.scrollLeft;
    if ((dy < 0 && base <= 0) || (dy > 0 && base >= max - 1)) return;                   // at an end: page scrolls on
    e.preventDefault();
    target = Math.max(0, Math.min(max, base + dy * 0.8));
    if (!raf) raf = requestAnimationFrame(step);
  }, { passive: false });
  let x0 = null, left = 0, dragged = false;
  row.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse' || e.button !== 0) return; x0 = e.clientX; left = row.scrollLeft; dragged = false; });
  addEventListener('pointermove', (e) => {
    if (x0 === null) return;
    const d = e.clientX - x0;
    if (Math.abs(d) > 5) dragged = true;
    if (dragged) { row.scrollLeft = left - d; target = row.scrollLeft; }
  });
  addEventListener('pointerup', () => { x0 = null; });
  row.addEventListener('click', (e) => { if (dragged) { e.stopPropagation(); e.preventDefault(); dragged = false; } }, true);
});

/* Guide row clips: autoplay (muted, looping) while on screen; with reduced motion, click or tap to play */
(() => {
  const clips = document.querySelectorAll('.cs-read__clip');
  if (!clips.length) return;
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const play = (v) => { v.play().catch(() => {}); };
  const seen = calm ? null : new IntersectionObserver((es) => es.forEach((e) => {
    const v = e.target.querySelector('video');
    if (e.isIntersecting) play(v); else v.pause();
  }), { threshold: 0.15 });
  clips.forEach((fig) => {
    const v = fig.querySelector('video');
    v.muted = true;
    if (seen) seen.observe(fig);
    else fig.addEventListener('click', () => (v.paused ? play(v) : v.pause()));
  });
})();

/* Guide row parallax: each photo drifts inside its frame as the row and the story scroll */
(() => {
  const figs = [...document.querySelectorAll('.cs-g--grid figure:not(.cs-read__clip), .cs-g--wide figure')];
  if (!figs.length || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  let raf = 0;
  const clamp = (n) => Math.max(-1, Math.min(1, n));
  const update = () => {
    raf = 0;
    figs.forEach((f) => {
      const r = f.getBoundingClientRect();
      if (!r.width) return;
      f.style.setProperty('--px', (-4.5 * clamp((r.left + r.width / 2 - innerWidth / 2) / (innerWidth / 2))).toFixed(2) + '%');
      f.style.setProperty('--py', (-4.5 * clamp((r.top + r.height / 2 - innerHeight / 2) / (innerHeight / 2))).toFixed(2) + '%');
    });
  };
  const queue = () => { if (!raf) raf = requestAnimationFrame(update); };
  addEventListener('scroll', queue, { passive: true, capture: true });
  addEventListener('resize', queue);
  const seen = new IntersectionObserver(queue);
  figs.forEach((f) => seen.observe(f));
})();

/* ── Word-linked photos: hover on desktop, tap on phones, Enter/Space on keyboard ── */
(() => {
  const place = (el) => {
    const card = el.querySelector(".cs-peek__card"); if (!card) return;
    el.style.setProperty("--peek-shift", "0px"); el.classList.remove("is-below");
    const w = card.offsetWidth, h = card.offsetHeight || w * 0.75, r = el.getBoundingClientRect();
    const box = (el.closest(".cs-read, .cs-sheet, [role=dialog]") || document.documentElement).getBoundingClientRect();
    const top = Math.max(box.top, 0) + 64;                       // keep clear of the title bar
    if (r.top - h - 12 < top) el.classList.add("is-below");
    const mid = r.left + r.width / 2, pad = 12;
    const minL = Math.max(box.left, 0) + pad, maxR = Math.min(box.right, innerWidth) - pad;
    let shift = 0;
    if (mid - w / 2 < minL) shift = minL - (mid - w / 2);
    else if (mid + w / 2 > maxR) shift = maxR - (mid + w / 2);
    el.style.setProperty("--peek-shift", shift + "px");
  };
  const open = (el) => { document.querySelectorAll(".cs-peek.is-open").forEach(o => o !== el && close(o)); place(el); el.classList.add("is-open"); el.setAttribute("aria-expanded", "true"); };
  const close = (el) => { el.classList.remove("is-open"); el.setAttribute("aria-expanded", "false"); };
  const hover = matchMedia("(hover: hover) and (pointer: fine)");
  document.addEventListener("pointerover", (e) => { const el = e.target.closest?.(".cs-peek"); if (el && e.pointerType === "mouse") open(el); });
  document.addEventListener("pointerout", (e) => { const el = e.target.closest?.(".cs-peek"); if (el && e.pointerType === "mouse" && !el.contains(e.relatedTarget)) close(el); });
  document.addEventListener("click", (e) => {
    const el = e.target.closest?.(".cs-peek");
    if (el) { e.preventDefault(); if (e.pointerType === "mouse") { open(el); return; } el.classList.contains("is-open") ? close(el) : open(el); return; }
    document.querySelectorAll(".cs-peek.is-open").forEach(close);
  });
  document.addEventListener("keydown", (e) => {
    const el = e.target.closest?.(".cs-peek");
    if (el && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); el.classList.contains("is-open") ? close(el) : open(el); }
    if (e.key === "Escape") document.querySelectorAll(".cs-peek.is-open").forEach(close);
  });
  document.addEventListener("scroll", () => document.querySelectorAll(".cs-peek.is-open").forEach(el => el.matches(":hover") ? place(el) : close(el)), { capture: true, passive: true });
})();

/* ══ Story tour: a tall panel pans and zooms between stops as the sheet scrolls ══ */
(() => {
  if (__RM) return;
  document.querySelectorAll('.cs-tour').forEach((tour) => {
    const sheet = tour.closest('.cs-sheet'), scroller = sheet.querySelector('.cs-sheet__scroll');
    const frame = tour.querySelector('.cs-tour__frame'), img = frame.querySelector('img'), cap = tour.querySelector('.cs-tour__cap');
    const stops = JSON.parse(tour.dataset.stops), ar = +tour.dataset.ar;
    let ticking = false;
    tour.classList.add('is-live');
    // where one stop puts the image: scale, then offsets that keep it inside the frame
    const place = (s, W, H) => {
      const k = s.w >= 1 && s.full ? Math.min(1, H / (W * ar)) : 1 / s.w;
      const fit = (c, size, view) => size <= view ? (view - size) / 2 : Math.min(0, Math.max(view - size, view / 2 - c * size));
      return [k, fit(s.x, W * k, W), fit(s.y, W * ar * k, H)];
    };
    const render = () => {
      ticking = false;
      const W = frame.clientWidth, H = frame.clientHeight;
      if (!W || !H) return;
      const top = parseFloat(getComputedStyle(tour.firstElementChild).top) || 0;
      const run = tour.offsetHeight - tour.firstElementChild.offsetHeight;
      const p = Math.min(1, Math.max(0, (scroller.getBoundingClientRect().top + top - tour.getBoundingClientRect().top) / run));
      const at = p * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(at));
      const t = Math.min(1, Math.max(0, (at - i - 0.2) / 0.6)), e = t * t * (3 - 2 * t);   // rest on each stop, glide between
      const a = place(stops[i], W, H), b = place(stops[i + 1], W, H);
      const [k, x, y] = a.map((v, n) => v + (b[n] - v) * e);
      img.style.transform = `translate(${x}px, ${y}px) scale(${k})`;
      const text = stops[e < 0.5 ? i : i + 1].cap;
      if (cap.textContent !== text) cap.textContent = text;
    };
    const queue = () => { if (!ticking) { ticking = true; requestAnimationFrame(render); } };
    scroller.addEventListener('scroll', queue, { passive: true });
    addEventListener('resize', queue);
    img.addEventListener('load', queue);
  });
})();

document.querySelectorAll('.js-year').forEach(el => { el.textContent = String(new Date().getFullYear()); });
