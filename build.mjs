#!/usr/bin/env node
/**
 * مذاكرة تجارة — مولّد الموقع الثابت.
 *
 * الاستخدام:
 *   node build.mjs                                  يبني الموقع في مكانه (جذر المشروع)
 *   node build.mjs --out _preview --examples        يبني نسخة معاينة فيها المادة التجريبية
 *
 * المحتوى: ملف subject-<slug>.json لكل مادة. أي ملف بيبدأ بـ _ بيتجاهل (زي _TEMPLATE.json).
 * مفيش أي مكتبات خارجية: Node بس.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const argOf = (name, def) => {
  const i = argv.indexOf(name);
  if (i < 0) return def;
  const v = argv[i + 1];
  return v && !v.startsWith('--') ? v : def;
};
const OUT = path.resolve(ROOT, argOf('--out', '.'));
const WITH_EXAMPLES = argv.includes('--examples');

const config = JSON.parse(fs.readFileSync(path.join(ROOT, 'site.config.json'), 'utf8'));
const SITE = String(config.siteName || 'على ريشة');
const TAGLINE = String(config.siteTagline || '');
const HEADING = String(config.siteHeading || 'ملخصات وأسئلة لكلية التجارة');
const BASE = String(config.baseUrl || '').replace(/\/+$/, '');

/* ------------------------------------------------------------------ */
/* الإعلانات (Google AdSense) — كل حاجة بتتوقف على معرّف الناشر        */
/* سيب adsenseClient فاضي = مفيش إعلانات ومفيش أي أثر في الصفحات.       */
/* ------------------------------------------------------------------ */
const ADS_CLIENT = String(config.adsenseClient || '').trim();
const ADS_SLOT_HOME = String(config.adsenseSlotHome || '').trim();
const ADS_SLOT_LESSON = String(config.adsenseSlotLesson || '').trim();
const ADS_ON = /^ca-pub-\d{16}$/.test(ADS_CLIENT);

function adsHead() {
  if (!ADS_ON) return '';
  return `<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADS_CLIENT}" crossorigin="anonymous"></script>\n`;
}

// مكان إعلان واحد بس. لو معرّف الناشر أو رقم الوحدة مش موجود، بيرجع فاضي خالص.
function adSlot(placement, slotId) {
  if (!ADS_ON || !slotId) return '';
  return `<div class="ad-slot" data-placement="${placement}"><ins class="adsbygoogle" style="display:block" data-ad-client="${ADS_CLIENT}" data-ad-slot="${slotId}" data-ad-format="auto" data-full-width-responsive="true"></ins><script>(adsbygoogle=window.adsbygoogle||[]).push({});</script></div>`;
}

const notes = [];

/* ------------------------------------------------------------------ */
/* نصوص وتنسيق                                                         */
/* ------------------------------------------------------------------ */

const esc = (s) =>
  String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[c]));

/** تنسيق بسيط: **عريض**، `كود`، فقرات، قوائم نقط وترقيم. مفيش HTML خام. */
function inline(s) {
  return esc(s)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`]+)`/g, '<code>$1</code>');
}

// شيل حرف الاختيار (أ/ب/ج/د أو رقم) من أول الإجابة
const stripOptPrefix = (a) => {
  const s = String(a || '');
  const m = s.match(/^(\s*(?:\*\*)?)\s*(?:\(\s*([\u0621-\u064A]|\d{1,2})\s*\)|([\u0621-\u064A]|\d{1,2})\s*[\)\-\u2013])\s*/u);
  return m ? m[1] + s.slice(m[0].length) : s;
};

function mdLite(src) {
  const lines = String(src || '').replace(/\r\n/g, '\n').split('\n');
  const out = [];
  let para = [];
  let list = null;
  let table = null;

  // جداول ماركداون: | عمود | عمود |  +  صف فاصل |---|---|
  const cellsOf = (line) =>
    line.replace(/^\s*\|/, '').replace(/\|\s*$/, '').split('|').map((c) => c.trim());
  const isSepRow = (cells) => cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));
  const flushTable = () => {
    if (!table) return;
    const rows = table.rows;
    const hasHead = rows.length > 1 && isSepRow(rows[1]);
    const head = hasHead
      ? `<thead><tr>${rows[0].map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead>`
      : '';
    const body = rows
      .filter((r, i) => !(hasHead && i === 1))
      .slice(hasHead ? 1 : 0)
      .map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`)
      .join('');
    if (head || body) out.push(`<div class="table-wrap"><table>${head}<tbody>${body}</tbody></table></div>`);
    table = null;
  };

  const flushPara = () => {
    if (para.length) {
      out.push(`<p>${inline(para.join(' '))}</p>`);
      para = [];
    }
  };
  const flushList = () => {
    if (list) {
      out.push(`<${list.tag}>${list.items.map((i) => `<li>${inline(i)}</li>`).join('')}</${list.tag}>`);
      list = null;
    }
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      flushPara();
      flushList();
      continue;
    }
    if (line.startsWith('|')) {
      flushPara();
      flushList();
      if (!table) table = { rows: [] };
      table.rows.push(cellsOf(line));
      continue;
    }
    const bullet = line.match(/^[-*•]\s+(.*)$/);
    const numbered = line.match(/^\d+[.)]\s+(.*)$/);
    if (bullet) {
      flushTable();
      flushPara();
      if (!list || list.tag !== 'ul') {
        flushList();
        list = { tag: 'ul', items: [] };
      }
      list.items.push(bullet[1]);
      continue;
    }
    if (numbered) {
      flushTable();
      flushPara();
      if (!list || list.tag !== 'ol') {
        flushList();
        list = { tag: 'ol', items: [] };
      }
      list.items.push(numbered[1]);
      continue;
    }
    flushTable();
    flushList();
    para.push(line);
  }
  flushTable();
  flushPara();
  flushList();
  return out.join('\n');
}

/** نفس تطبيع البحث اللي في app.js — بيتستخدم لبناء فهرس البحث. */
function norm(s) {
  return String(s || '')
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/ة/g, 'ه')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

const lessonWord = (n) => (n === 1 ? 'درس واحد' : `${n} دروس`);
const questionWord = (n) => (n === 1 ? 'سؤال واحد' : `${n} أسئلة`);

/* ------------------------------------------------------------------ */
/* تحميل المحتوى                                                       */
/* ------------------------------------------------------------------ */

function contentFiles() {
  const files = fs
    .readdirSync(ROOT)
    .filter((f) => /^subject-.+\.json$/i.test(f))
    .sort()
    .map((f) => ({ label: f, full: path.join(ROOT, f) }));

  if (WITH_EXAMPLES) {
    const ex = path.join(ROOT, '_example');
    if (fs.existsSync(ex)) {
      for (const f of fs.readdirSync(ex).filter((f) => f.endsWith('.json')).sort()) {
        files.push({ label: path.join('_example', f), full: path.join(ex, f) });
      }
    }
  }
  return files;
}

function normalizeSubject(data, label) {
  const slug = String(
    data.slug || path.basename(label).replace(/^subject-/i, '').replace(/\.json$/i, '')
  ).toLowerCase();
  if (!/^[a-z0-9-]+$/.test(slug)) {
    throw new Error(`${label}: الـ slug لازم حروف إنجليزي صغيرة وأرقام وشرطات بس (اللي عندك: "${slug}")`);
  }
  const title = String(data.title || '').trim();
  if (!title) throw new Error(`${label}: حقل title فاضي`);

  const seen = new Set();
  const lessons = (Array.isArray(data.lessons) ? data.lessons : []).map((l, i) => {
    const id = String(l.id || i + 1).trim();
    if (!/^[a-z0-9-]+$/i.test(id)) throw new Error(`${label}: معرّف الدرس "${id}" مش صالح (حروف إنجليزي وأرقام وشرطات)`);
    if (seen.has(id)) throw new Error(`${label}: معرّف درس مكرر "${id}"`);
    seen.add(id);
    const ltitle = String(l.title || '').trim();
    if (!ltitle) throw new Error(`${label}: الدرس رقم ${i + 1} من غير عنوان`);

    const questions = (Array.isArray(l.questions) ? l.questions : [])
      .map((q) => ({ q: String(q.q || '').trim(), a: stripOptPrefix(String(q.a || '').trim()) }))
      .filter((q) => {
        if (!q.q) {
          notes.push(`${label}: سؤال من غير نص في درس "${ltitle}" — اتخطى`);
          return false;
        }
        if (!q.a) {
          notes.push(`${label}: سؤال من غير إجابة في درس "${ltitle}" — اتخطى`);
          return false;
        }
        return true;
      });

    return {
      id,
      title: ltitle,
      summary: String(l.summary || '').trim(),
      images: (Array.isArray(l.images) ? l.images : [])
        .map((im) => ({ src: String(im.src || '').trim(), alt: String(im.alt || '').trim() }))
        .filter((im) => im.src),
      questions,
      group: String(l.group || '').trim(),
      url: `lesson-${slug}-${id}.html`,
    };
  });

  // per-group numbering: كل قسم بيبدأ من 1 لوحده
  const groupTotals = {};
  for (const l of lessons) groupTotals[l.group || ''] = (groupTotals[l.group || ''] || 0) + 1;
  const groupSeen = {};
  for (const l of lessons) {
    const g = l.group || '';
    groupSeen[g] = (groupSeen[g] || 0) + 1;
    l.num = groupSeen[g];
    l.groupCount = groupTotals[g];
  }

  return {
    slug,
    title,
    description: String(data.description || '').trim(),
    term: String(data.term || '').trim(),
    badge: String(data.badge || '').trim(),
    updated: String(data.updated || '').trim(),
    lessons,
    url: `subject-${slug}.html`,
    printUrl: `print-${slug}.html`,
    questions: lessons.reduce((n, l) => n + l.questions.length, 0),
    file: label,
  };
}

/* ------------------------------------------------------------------ */
/* القالب العام                                                        */
/* ------------------------------------------------------------------ */

function shell({ title, desc, canonicalPath, body, current = '', bodyClass = '' }) {
  const pageTitle = title ? `${title} | ${SITE}` : `${SITE}${TAGLINE ? ` | ${TAGLINE}` : ''}`;
  const canonical = canonicalPath ? `${BASE}/${canonicalPath}` : '';
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(pageTitle)}</title>
<meta name="description" content="${esc(desc)}">
${canonical ? `<link rel="canonical" href="${esc(canonical)}">` : ''}
<meta property="og:type" content="website">
<meta property="og:site_name" content="${esc(SITE)}">
<meta property="og:title" content="${esc(title || SITE)}">
<meta property="og:description" content="${esc(desc)}">
${canonical ? `<meta property="og:url" content="${esc(canonical)}">` : ''}
<meta name="theme-color" content="#144234">
<link rel="manifest" href="manifest.webmanifest">
<link rel="icon" type="image/png" sizes="192x192" href="icon-192.png">
<link rel="apple-touch-icon" href="icon-192.png">
<link rel="stylesheet" href="style.css">
<script src="app.js" defer></script>
${adsHead()}</head>
<body${bodyClass ? ` class="${bodyClass}"` : ''}>
<a class="skip" href="#main">تخطَّ إلى المحتوى</a>
<header class="site-header">
  <div class="wrap">
    <a class="brand" href="index.html">${esc(SITE)}</a>
    <nav class="nav">
      <a href="index.html"${current === 'home' ? ' aria-current="page"' : ''}>المواد</a>
      <a href="search.html"${current === 'search' ? ' aria-current="page"' : ''}>بحث</a>
    </nav>
  </div>
</header>
<main id="main" class="wrap">
${body}
</main>
<footer class="site-footer">
  <div class="wrap">
    <p>Created by Hussein</p>
    <p class="footer-fine">بدون جمع بيانات شخصية. · <a href="privacy.html">سياسة الخصوصية</a></p>
  </div>
</footer>
</body>
</html>
`;
}

function searchForm(value = '') {
  return `<form class="search-form" action="search.html" method="get" role="search">
  <label class="sr-only" for="q">ابحث في المحتوى</label>
  <input id="q" name="q" type="search" placeholder="ابحث عن درس أو سؤال…" autocomplete="off" value="${esc(value)}">
  <button type="submit">بحث</button>
</form>`;
}

/* ------------------------------------------------------------------ */
/* الصفحات                                                             */
/* ------------------------------------------------------------------ */

function buildHome(subjects) {
  const cards = subjects
    .map(
      (s) => `    <li>
      <a class="card" href="${esc(s.url)}">
        ${s.badge ? `<span class="card-kicker">${esc(s.badge)}</span>` : s.lessons.length ? `<span class="card-kicker">${lessonWord(s.lessons.length)}</span>` : ''}
        <h3>${esc(s.title)}</h3>
        ${s.description ? `<p>${esc(s.description)}</p>` : ''}
      </a>
    </li>`
    )
    .join('\n');

  const list = subjects.length
    ? `  <ul class="subjects">
${cards}
  </ul>`
    : `  <div class="empty">
    <p class="empty-title">المواد لسه بتترفع</p>
    <p>أول ما أول ملخص يخلص، هتلاقي المادة هنا بدروسها وأسئلتها. مفيش مواد وهمية ولا محتوى منقول.</p>
  </div>`;

  const body = `<section class="hero">
  <h1>${esc(HEADING)}</h1>
  <p class="lead">كل مادة بدروسها، وكل درس ملخصه وأسئلته بإجاباته، مرتبة عشان ترجع لها قبل الامتحان بسرعة.</p>
  ${searchForm()}
</section>

${adSlot('home', ADS_SLOT_HOME)}

<section class="section">
  <h2 class="section-title">المواد</h2>
${list}
</section>`;

  return shell({
    title: HEADING,
    desc: `${HEADING} — ملخصات وأسئلة بإجاباتها لكلية التجارة، جامعة العاصمة.`,
    canonicalPath: 'index.html',
    body,
    current: 'home',
  });
}

const groupLabel = (g) => (g === 'sections' ? 'السكاشن' : g === 'lectures' ? 'المحاضرات' : g === 'exercises' ? 'تمارين محلولة' : '');

function groupRuns(lessons) {
  // كل جروب بيتجمع في رَن واحد مهما كان ترتيب الـ id، بترتيب أول ظهور للجروب
  const order = [];
  const map = new Map();
  lessons.forEach((l, i) => {
    const g = l.group || '';
    if (!map.has(g)) {
      map.set(g, { g, items: [] });
      order.push(g);
    }
    map.get(g).items.push([l, i]);
  });
  return order.map((g) => map.get(g));
}

function buildSubject(s) {
  const lessons = s.lessons.length
    ? groupRuns(s.lessons)
        .map((run) => {
          const head = groupLabel(run.g) ? `<h2 class="group-head">${esc(groupLabel(run.g))}</h2>` : '';
          const items = run.items
            .map(
              ([l, i]) => `  <li>
    <a href="${esc(l.url)}">
      <span class="lesson-num">${l.num}</span>
      <span class="lesson-title">${esc(l.title)}</span>
      <span class="lesson-meta">${l.questions.length ? questionWord(l.questions.length) : 'ملخص'}</span>
    </a>
  </li>`
            )
            .join('\n');
          return `${head}
<ol class="lessons">
${items}
</ol>`;
        })
        .join('\n')
    : `<div class="empty"><p class="empty-title">الدروس لسه</p><p>أول درس في المادة دي هيتضاف قريب.</p></div>`;

  const body = `<nav class="crumbs" aria-label="مسار التصفح">
  <a href="index.html">المواد</a> <span class="sep">/</span> <span>${esc(s.title)}</span>
</nav>

<div class="page-head">
  ${s.badge ? `<span class="card-kicker">${esc(s.badge)}</span>` : ''}
  <h1>${esc(s.title)}</h1>
  ${s.description ? `<p class="lead">${esc(s.description)}</p>` : ''}
  <p class="meta-line">${s.lessons.length ? lessonWord(s.lessons.length) : 'لسه فاضية'}${s.questions ? ` · ${questionWord(s.questions)}` : ''}${s.term ? ` · ${esc(s.term)}` : ''}</p>
</div>

${s.exam ? `<p class="exam-link"><a href="${esc(s.exam.url)}">${esc(s.exam.title)}</a></p>` : ''}

<section class="section">
${lessons}
</section>

<p class="print-link"><a href="${esc(s.printUrl)}">طباعة المادة كاملة (ملخصات + إجابات)</a></p>`;

  return shell({
    title: s.title,
    desc: s.description || `${s.title} — ملخصات وأسئلة بإجاباتها.`,
    canonicalPath: s.url,
    body,
  });
}

function figures(l) {
  if (!l.images.length) return '';
  return `<div class="lesson-figures">
${l.images
  .map(
    (im) => `  <figure class="lesson-figure">
    <img src="${esc(im.src)}" alt="${esc(im.alt)}" loading="lazy" decoding="async">
    ${im.alt ? `<figcaption>${esc(im.alt)}</figcaption>` : ''}
  </figure>`
  )
  .join('\n')}
</div>`;
}

function buildLesson(s, l, index) {
  const prev = s.lessons[index - 1];
  const next = s.lessons[index + 1];
  const qa = l.questions.length
    ? `<section class="qa">
  <div class="qa-head">
    <h2>أسئلة وأجوبة</h2>
    <button class="btn no-print" type="button" data-print>طباعة</button>
  </div>
${l.questions
  .map(
    (q, i) => `  <details class="q">
    <summary><span class="q-num">سؤال ${i + 1}</span><span class="q-text">${inline(q.q)}</span><span class="q-hint">إظهار الإجابة</span></summary>
    <div class="a">${mdLite(q.a)}</div>
  </details>`
  )
  .join('\n')}
</section>`
    : `<p class="meta-line no-print">الدرس ده ملخص بس، من غير أسئلة.</p>`;

  const nav = `<nav class="lesson-nav no-print" aria-label="تنقل بين الدروس">
  ${prev ? `<a class="lesson-nav-link" href="${esc(prev.url)}"><span class="lesson-nav-dir">الدرس السابق</span><span>${esc(prev.title)}</span></a>` : '<span></span>'}
  ${next ? `<a class="lesson-nav-link next" href="${esc(next.url)}"><span class="lesson-nav-dir">الدرس التالي</span><span>${esc(next.title)}</span></a>` : '<span></span>'}
</nav>`;

  const body = `<nav class="crumbs" aria-label="مسار التصفح">
  <a href="index.html">المواد</a> <span class="sep">/</span> <a href="${esc(s.url)}">${esc(s.title)}</a> <span class="sep">/</span> <span>${esc(l.title)}</span>
</nav>

<div class="page-head">
  <h1>${esc(l.title)}</h1>
  <p class="meta-line">${esc(s.title)} · الدرس ${l.num} من ${l.groupCount}</p>
</div>

<article class="summary">
${l.summary ? mdLite(l.summary) : '<p class="meta-line">الملخص لسه.</p>'}
${figures(l)}
</article>

${qa}

${adSlot('lesson', ADS_SLOT_LESSON)}

${nav}`;

  return shell({
    title: `${l.title} — ${s.title}`,
    desc: `${l.title} من مادة ${s.title}: ملخص الدرس${l.questions.length ? ` و${questionWord(l.questions.length)} بإجاباتها` : ''}.`,
    canonicalPath: l.url,
    body,
  });
}

function printGroupUrl(s, g) {
  return `print-${s.slug}-${g}.html`;
}

function printLessonsHtml(run) {
  return run.items
    .map(([l, i]) => `<section class="print-lesson">
  <h2><span class="print-num">${l.num}.</span> ${esc(l.title)}</h2>
  ${l.summary ? `<div class="print-summary">${mdLite(l.summary)}</div>` : ''}
  ${figures(l)}
  ${
    l.questions.length
      ? `<ol class="print-qa">
${l.questions
  .map(
    (q) => `    <li>
      <p class="print-q">${inline(q.q)}</p>
      <div class="print-a">${mdLite(q.a)}</div>
    </li>`
  )
  .join('\n')}
  </ol>`
      : ''
  }
</section>`)
    .join('\n');
}

function buildPrintGroup(s, run, pageUrl, labelSuffix) {
  const baseLabel = groupLabel(run.g) || s.title;
  const label = labelSuffix ? `${baseLabel} — ${labelSuffix}` : baseLabel;
  const body = `<nav class="crumbs no-print" aria-label="مسار التصفح">
  <a href="index.html">المواد</a> <span class="sep">/</span> <a href="${esc(s.url)}">${esc(s.title)}</a> <span class="sep">/</span> <a href="${esc(s.printUrl)}">طباعة</a> <span class="sep">/</span> <span>${esc(label)}</span>
</nav>

<div class="page-head print-head">
  <h1>${esc(s.title)} — ${esc(label)}</h1>
  <p class="meta-line">${lessonWord(run.items.length)}</p>
  <button class="btn no-print" type="button" data-print>طباعة</button>
</div>

<div class="print-body">
<h2 class="print-group">${esc(label)}</h2>
${printLessonsHtml(run)}
</div>`;

  return shell({
    title: `طباعة ${s.title} — ${label}`,
    desc: `نسخة للطباعة من ${s.title} — ${label}: الملخصات والأسئلة بإجاباتها.`,
    canonicalPath: pageUrl || printGroupUrl(s, run.g),
    body,
    bodyClass: 'is-print',
  });
}

// كل صفحة طباعة بتشيل 6 دروس بالكتير عشان تفضل أصغر من حد الرفع
const PRINT_PAGE_MAX = 6;
function printPages(s) {
  const pages = [];
  for (const run of groupRuns(s.lessons)) {
    const label = groupLabel(run.g) || s.title;
    const chunks = [];
    for (let i = 0; i < run.items.length; i += PRINT_PAGE_MAX) chunks.push(run.items.slice(i, i + PRINT_PAGE_MAX));
    if (chunks.length === 1) {
      pages.push({ url: printGroupUrl(s, run.g), run, label, suffix: '' });
      continue;
    }
    chunks.forEach((items, idx) => {
      const first = items[0][0].num;
      const last = items[items.length - 1][0].num;
      pages.push({
        url: `print-${s.slug}-${run.g}-${idx + 1}.html`,
        run: { g: run.g, items },
        label,
        suffix: `جزء ${idx + 1} (${first}–${last})`,
      });
    });
  }
  return pages;
}

function buildPrint(s) {
  const runs = groupRuns(s.lessons);
  if (runs.length > 1) {
    const links = printPages(s)
      .map((pg) => {
        const name = pg.suffix ? `${pg.label} — ${pg.suffix}` : pg.label;
        return `  <li><a href="${esc(pg.url)}">${esc(name)}</a> <span class="meta-line">(${lessonWord(pg.run.items.length)})</span></li>`;
      })
      .join('\n');
    const body = `<nav class="crumbs no-print" aria-label="مسار التصفح">
  <a href="index.html">المواد</a> <span class="sep">/</span> <a href="${esc(s.url)}">${esc(s.title)}</a> <span class="sep">/</span> <span>طباعة</span>
</nav>

<div class="page-head print-head">
  <h1>طباعة ${esc(s.title)}</h1>
  <p class="meta-line">${s.term ? `${esc(s.term)} · ` : ''}${lessonWord(s.lessons.length)}${s.questions ? ` · ${questionWord(s.questions)}` : ''}</p>
</div>

<p class="lead">المادة مقسومة على أقسامها عشان كل صفحة تفضل قابلة للطباعة. اختار القسم اللي عايز تطبعه:</p>
<ul class="print-parts">
${links}
</ul>`;

    return shell({
      title: `طباعة ${esc(s.title)}`,
      desc: `نسخ الطباعة لمادة ${s.title} مقسومة على أقسامها.`,
      canonicalPath: s.printUrl,
      body,
      bodyClass: 'is-print',
    });
  }

  const run = runs[0] || { g: '', items: [] };
  const head = groupLabel(run.g) ? `<h2 class="print-group">${esc(groupLabel(run.g))}</h2>` : '';
  const blocks = `${head}\n${printLessonsHtml(run)}`;

  const body = `<nav class="crumbs no-print" aria-label="مسار التصفح">
  <a href="index.html">المواد</a> <span class="sep">/</span> <a href="${esc(s.url)}">${esc(s.title)}</a> <span class="sep">/</span> <span>طباعة</span>
</nav>

<div class="page-head print-head">
  <h1>${esc(s.title)}</h1>
  <p class="meta-line">${s.term ? `${esc(s.term)} · ` : ''}${lessonWord(s.lessons.length)}${s.questions ? ` · ${questionWord(s.questions)}` : ''}</p>
  <button class="btn no-print" type="button" data-print>طباعة</button>
</div>

<div class="print-body">
${blocks}
</div>`;

  return shell({
    title: `طباعة ${s.title}`,
    desc: `نسخة للطباعة من ${s.title}: كل الملخصات وكل الأسئلة بإجاباتها.`,
    canonicalPath: s.printUrl,
    body,
    bodyClass: 'is-print',
  });
}

function buildSearch() {
  const body = `<div class="page-head">
  <h1>بحث</h1>
  <p class="lead">ابحث في كل الملخصات والأسئلة. اكتب كلمة، أو أكتر من كلمة، وكلهم لازم يكونوا موجودين.</p>
</div>

${searchForm()}

<p class="search-status" id="search-status" aria-live="polite"></p>
<div class="results" id="results"></div>
<noscript><p class="meta-line">البحث محتاج جافاسكريبت. تقدر تتصفح المواد من <a href="index.html">المواد</a>.</p></noscript>`;

  return shell({
    title: 'بحث',
    desc: `ابحث في ملخصات وأسئلة ${SITE}.`,
    canonicalPath: 'search.html',
    body,
    current: 'search',
  });
}

function build404() {
  const body = `<div class="page-head">
  <h1>الصفحة مش موجودة</h1>
  <p class="lead">يمكن الرابط قديم أو فيه غلطة.</p>
  <p><a href="index.html">ارجع للمواد</a></p>
</div>`;
  return shell({ title: 'الصفحة مش موجودة', desc: 'الصفحة مش موجودة.', body });
}

function buildPrivacy() {
  const body = `<div class="page-head">
  <h1>سياسة الخصوصية</h1>
  <p class="lead">آخر تحديث: ديسمبر ٢٠٢٦</p>
</div>

<p>الصفحة دي بتوضّح إيه البيانات اللي بتتعامل معاها منصة «على ريشة» (الموقع وتطبيق أندرويد)، وإيه اللي مش بنعمله.</p>

<h2>إيه اللي مش بنجمعه</h2>
<ul>
<li>مفيش تسجيل حساب ولا تسجيل دخول، فمفيش اسم ولا بريد إلكتروني ولا رقم تليفون بنطلبه.</li>
<li>مفيش أدوات تحليلات ولا تتبع من عندنا. الإعلانات اللي بتظهر جاية من Google AdSense، وتفاصيلها تحت.</li>
<li>مفيش بيع أو مشاركة لأي بيانات مع أي جهة.</li>
</ul>

<h2>إيه اللي بيتحفظ على جهازك</h2>
<p>الموقع ممكن يحفظ تفضيلات عرض بسيطة في التخزين المحلي للمتصفح (زي فتح أو قفل الإجابات، أو آخر مادة فتحتها)، ودي بتفضل على جهازك ومش بتتبعت لأي حد.</p>

<h2>البحث</h2>
<p>البحث بيتم جوه متصفحك على فهرس بيحمّله الموقع نفسه، ومفيش كلمات بحث بتتبعت لأي خدمة خارجية.</p>

<h2>الإعلانات</h2>
<p>الموقع بيعرض إعلانات من Google AdSense عشان يغطي تكلفة الاستضافة وتجهيز المواد. Google ومزوّدو الإعلانات المعتمدون معاها ممكن يستخدموا ملفات تعريف ارتباط (cookies) عشان يعرضوا إعلانات على أساس زياراتك للموقع ده أو مواقع تانية.</p>
<p>تقدر توقف الإعلانات المخصصة من إعدادات إعلانات Google: <a href="https://www.google.com/settings/ads" rel="noopener">google.com/settings/ads</a>، أو توقف ملفات تعريف الارتباط لمزوّدي إعلانات تالتين من <a href="https://www.aboutads.info/choices/" rel="noopener">aboutads.info/choices</a>. إيقاف التخصيص مش بيمنع ظهور الإعلانات، بس بيخليها أقل ارتباطًا باهتماماتك.</p>
<p>إحنا مش بنستلم ولا بنخزّن أي بيانات شخصية من الإعلانات، ومفيش بيع لبيانات.</p>

<h2>الاستضافة</h2>
<p>الموقع مستضاف على GitHub Pages، ودي خدمة استضافة ممكن تسجّل بيانات تقنية تلقائية (زي عنوان IP ونوع المتصفح) لتشغيل الخدمة وحمايتها، ودي بتم وفق سياسة الخصوصية الخاصة بـ GitHub. إحنا مش بنوصل للسجلات دي ولا بنستخدمها.</p>

<h2>تطبيق أندرويد</h2>
<p>تطبيق أندرويد بيعرض نفس الموقع، ومش بيطلب أي أذونات (لا كاميرا، لا موقع، لا جهات اتصال، لا إشعارات)، ومش بيجمع أي بيانات إضافية.</p>

<h2>الأطفال</h2>
<p>المحتوى تعليمي لطلاب الجامعة، ومفيش أي جمع لبيانات شخصية من أي مستخدم في أي سن.</p>

<h2>تغييرات على السياسة</h2>
<p>لو حصل تغيير في الصفحة دي، بيتنشر هنا وبيتغيّر تاريخ آخر تحديث فوق.</p>

<h2>التواصل</h2>
<p>لأي سؤال عن الخصوصية، يمكن التواصل مع مطوّر التطبيق من خلال صفحة التطبيق على Google Play.</p>`;
  return shell({
    title: 'سياسة الخصوصية',
    desc: 'سياسة خصوصية منصة على ريشة: مفيش حسابات، والبيانات بتفضل على جهازك، وتفاصيل إعلانات Google AdSense وملفات تعريف الارتباط.',
    canonicalPath: 'privacy.html',
    body,
  });
}

/* ------------------------------------------------------------------ */
/* فهرس البحث + sitemap                                                */
/* ------------------------------------------------------------------ */

function buildIndex(subjects) {
  const items = [];
  for (const s of subjects) {
    items.push({
      t: s.title,
      u: s.url,
      k: 'مادة',
      s: s.description || '',
      h: norm([s.title, s.description, s.term].join(' ')),
    });
    for (const l of s.lessons) {
      const plain = l.summary
        .replace(/^\s*[-*•]\s+/gm, '')
        .replace(/^\s*\d+[.)]\s+/gm, '')
        .replace(/[*`]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      items.push({
        t: l.title,
        u: l.url,
        k: s.title,
        s: plain.slice(0, 170),
        h: norm([l.title, l.summary, l.questions.map((q) => `${q.q} ${q.a}`).join(' ')].join(' ')).slice(0, 4000),
      });
    }
  }
  return JSON.stringify(items);
}

function buildExam(exam) {
  const qs = exam.questions
    .map(
      (q) => `<section class="exam-q" id="q${q.n}">
  <h2 class="exam-q-head"><span class="q-num">سؤال ${q.n}</span> ${esc(q.title)}</h2>
${mdLite(q.body)}
</section>`
    )
    .join('\n');

  const ans = exam.questions
    .map(
      (q) => `<section class="exam-a" id="a${q.n}">
  <h3 class="exam-a-head"><span class="q-num">سؤال ${q.n}</span> ${esc(q.title)}</h3>
${mdLite(q.answer)}
</section>`
    )
    .join('\n');

  const body = `<nav class="crumbs" aria-label="مسار التصفح">
  <a href="index.html">المواد</a> <span class="sep">/</span> <a href="subject-${esc(exam.subjectSlug)}.html">${esc(exam.subjectTitle)}</a> <span class="sep">/</span> <span>امتحان تجريبى</span>
</nav>

<div class="page-head">
  <h1>${esc(exam.title)}</h1>
  ${exam.intro ? `<p class="lead">${esc(exam.intro)}</p>` : ''}
</div>

<section class="section exam-sheet">
${qs}
</section>

<section class="section exam-answers" id="answers">
  <h2 class="section-title">الإجابات</h2>
${ans}
</section>`;

  return shell({
    title: exam.title,
    desc: `${exam.title} — ${exam.subjectTitle}: أسئلة بإجاباتها فى آخر الصفحة.`,
    canonicalPath: exam.url,
    body,
  });
}

function buildSitemap(subjects, stamps) {
  const urls = [{ u: 'index.html', p: 1.0 }, { u: 'search.html', p: 0.3 }];
  for (const s of subjects) {
    urls.push({ u: s.url, p: 0.8, last: s.updated || stamps.get(s.file) });
    if (s.exam) urls.push({ u: s.exam.url, p: 0.6, last: s.updated || stamps.get(s.file) });
    urls.push({ u: s.printUrl, p: 0.4, last: s.updated || stamps.get(s.file) });
    const sRuns = groupRuns(s.lessons);
    if (sRuns.length > 1) for (const pg of printPages(s)) urls.push({ u: pg.url, p: 0.3, last: s.updated || stamps.get(s.file) });
    for (const l of s.lessons) urls.push({ u: l.url, p: 0.7, last: s.updated || stamps.get(s.file) });
  }
  const entries = urls
    .map(
      (x) => `  <url>
    <loc>${BASE}/${x.u}</loc>${x.last ? `\n    <lastmod>${x.last}</lastmod>` : ''}
    <priority>${x.p.toFixed(1)}</priority>
  </url>`
    )
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries}
</urlset>
`;
}

/* ------------------------------------------------------------------ */
/* البناء                                                              */
/* ------------------------------------------------------------------ */

function writeOut(name, content) {
  const full = path.join(OUT, name);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, 'utf8');
}

function main() {
  const files = contentFiles();
  const subjects = files.map(({ label, full }) => {
    const data = JSON.parse(fs.readFileSync(full, 'utf8'));
    return normalizeSubject(data, label);
  });

  const slugs = new Set();
  for (const s of subjects) {
    if (slugs.has(s.slug)) throw new Error(`الـ slug "${s.slug}" مستخدم في أكتر من ملف`);
    slugs.add(s.slug);
  }

  // امتحانات تجريبية: exam-<slug>.json
  const exams = fs
    .readdirSync(ROOT)
    .filter((f) => /^exam-.+\.json$/i.test(f))
    .sort()
    .map((f) => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8')));
  for (const ex of exams) {
    const owner = subjects.find((x) => x.slug === ex.subjectSlug);
    if (owner) owner.exam = { url: ex.url, title: ex.title };
  }

  const stamps = new Map();
  for (const { label, full } of files) {
    stamps.set(label, fs.statSync(full).mtime.toISOString().slice(0, 10));
  }

  fs.mkdirSync(OUT, { recursive: true });

  // لو البناء في مجلد تاني (معاينة)، ناخد معانا ملفات التنسيق
  if (path.resolve(OUT) !== path.resolve(ROOT)) {
    for (const asset of ['style.css', 'app.js']) {
      fs.copyFileSync(path.join(ROOT, asset), path.join(OUT, asset));
    }
  }

  writeOut('index.html', buildHome(subjects));
  writeOut('search.html', buildSearch());
  writeOut('privacy.html', buildPrivacy());
  writeOut('404.html', build404());
  // فهرس البحث مقسوم على ملفين: كل ملف أصغر من حد الرفع، والبحث بيقرا الاتنين
  const idxItems = JSON.parse(buildIndex(subjects));
  const third = Math.ceil(idxItems.length / 3);
  writeOut('search-index.json', JSON.stringify(idxItems.slice(0, third)));
  writeOut('search-index-2.json', JSON.stringify(idxItems.slice(third, third * 2)));
  writeOut('search-index-3.json', JSON.stringify(idxItems.slice(third * 2)));
  for (const ex of exams) writeOut(ex.url, buildExam(ex));
  writeOut('sitemap.xml', buildSitemap(subjects, stamps));
  writeOut('robots.txt', `User-agent: *\nAllow: /\n\nSitemap: ${BASE}/sitemap.xml\n`);
  // ads.txt — placeholder لحد ما معرّف الناشر ييجي، وبعدها بيتولّد تلقائي
  writeOut(
    'ads.txt',
    ADS_ON
      ? `google.com, ${ADS_CLIENT.replace('ca-', '')}, DIRECT, f08c47fec0942fa0\n`
      : '# ads.txt — معرّف الناشر بيتحط هنا لما حساب AdSense يتفتح\n# بعد كده الملف بيتولّد تلقائي من site.config.json (adsenseClient)\n# google.com, pub-0000000000000000, DIRECT, f08c47fec0942fa0\n'
  );

  for (const s of subjects) {
    writeOut(s.url, buildSubject(s));
    writeOut(s.printUrl, buildPrint(s));
    const printRuns = groupRuns(s.lessons);
    if (printRuns.length > 1) for (const pg of printPages(s)) writeOut(pg.url, buildPrintGroup(s, pg.run, pg.url, pg.suffix));
    s.lessons.forEach((l, i) => writeOut(l.url, buildLesson(s, l, i)));
  }

  const pages = 3 + subjects.length * 2 + subjects.reduce((n, s) => n + s.lessons.length, 0);
  console.log(`اتبنى في: ${path.relative(process.cwd(), OUT) || '.'}`);
  console.log(`المواد: ${subjects.length} · الدروس: ${subjects.reduce((n, s) => n + s.lessons.length, 0)} · الأسئلة: ${subjects.reduce((n, s) => n + s.questions, 0)} · الصفحات: ${pages}`);
  if (notes.length) {
    console.log('\nملاحظات:');
    for (const n of notes) console.log(`  - ${n}`);
  }
}

main();
