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
const SITE = String(config.siteName || 'مذاكرة تجارة');
const TAGLINE = String(config.siteTagline || '');
const HEADING = String(config.siteHeading || 'ملخصات وأسئلة لكلية التجارة');
const BASE = String(config.baseUrl || '').replace(/\/+$/, '');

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

function mdLite(src) {
  const lines = String(src || '').replace(/\r\n/g, '\n').split('\n');
  const out = [];
  let para = [];
  let list = null;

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
    const bullet = line.match(/^[-*•]\s+(.*)$/);
    const numbered = line.match(/^\d+[.)]\s+(.*)$/);
    if (bullet) {
      flushPara();
      if (!list || list.tag !== 'ul') {
        flushList();
        list = { tag: 'ul', items: [] };
      }
      list.items.push(bullet[1]);
      continue;
    }
    if (numbered) {
      flushPara();
      if (!list || list.tag !== 'ol') {
        flushList();
        list = { tag: 'ol', items: [] };
      }
      list.items.push(numbered[1]);
      continue;
    }
    flushList();
    para.push(line);
  }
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
      .map((q) => ({ q: String(q.q || '').trim(), a: String(q.a || '').trim() }))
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
      url: `lesson-${slug}-${id}.html`,
    };
  });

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
<meta name="theme-color" content="#f6f4ee">
<link rel="stylesheet" href="style.css">
<script src="app.js" defer></script>
</head>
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
    <p>${esc(SITE)} — ملخصات وأسئلة من ملاحظات حسين الشخصية.</p>
    <p class="footer-fine">بدون إعلانات، وبدون تتبع.</p>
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
  <p class="lead">كل مادة بدروسها، وكل درس ملخصه وأسئلته بإجاباتها. من ملاحظاتي الشخصية، مرتبة عشان ترجع لها قبل الامتحان بسرعة.</p>
  ${searchForm()}
</section>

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

function buildSubject(s) {
  const lessons = s.lessons.length
    ? `<ol class="lessons">
${s.lessons
  .map(
    (l, i) => `  <li>
    <a href="${esc(l.url)}">
      <span class="lesson-num">${i + 1}</span>
      <span class="lesson-title">${esc(l.title)}</span>
      <span class="lesson-meta">${l.questions.length ? questionWord(l.questions.length) : 'ملخص'}</span>
    </a>
  </li>`
  )
  .join('\n')}
</ol>`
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
    (q) => `  <details class="q">
    <summary><span class="q-text">${inline(q.q)}</span><span class="q-hint">إظهار الإجابة</span></summary>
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
  <p class="meta-line">${esc(s.title)} · الدرس ${index + 1} من ${s.lessons.length}</p>
</div>

<article class="summary">
${l.summary ? mdLite(l.summary) : '<p class="meta-line">الملخص لسه.</p>'}
${figures(l)}
</article>

${qa}

${nav}`;

  return shell({
    title: `${l.title} — ${s.title}`,
    desc: `${l.title} من مادة ${s.title}: ملخص الدرس${l.questions.length ? ` و${questionWord(l.questions.length)} بإجاباتها` : ''}.`,
    canonicalPath: l.url,
    body,
  });
}

function buildPrint(s) {
  const blocks = s.lessons
    .map(
      (l, i) => `<section class="print-lesson">
  <h2><span class="print-num">${i + 1}.</span> ${esc(l.title)}</h2>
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
</section>`
    )
    .join('\n');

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
        h: norm([l.title, l.summary, l.questions.map((q) => `${q.q} ${q.a}`).join(' ')].join(' ')),
      });
    }
  }
  return JSON.stringify(items);
}

function buildSitemap(subjects, stamps) {
  const urls = [{ u: 'index.html', p: 1.0 }, { u: 'search.html', p: 0.3 }];
  for (const s of subjects) {
    urls.push({ u: s.url, p: 0.8, last: s.updated || stamps.get(s.file) });
    urls.push({ u: s.printUrl, p: 0.4, last: s.updated || stamps.get(s.file) });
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
  writeOut('404.html', build404());
  writeOut('search-index.json', buildIndex(subjects));
  writeOut('sitemap.xml', buildSitemap(subjects, stamps));
  writeOut('robots.txt', `User-agent: *\nAllow: /\n\nSitemap: ${BASE}/sitemap.xml\n`);

  for (const s of subjects) {
    writeOut(s.url, buildSubject(s));
    writeOut(s.printUrl, buildPrint(s));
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
