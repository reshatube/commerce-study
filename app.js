/* مذاكرة تجارة — الجافاسكريبت كله هنا، وصغير عن قصد (اتنين كيلو تقريبًا). */
(function () {
  'use strict';

  /* -------------------------------------------------------------- */
  /* تطبيع النص العربي للبحث                                        */
  /* -------------------------------------------------------------- */
  function norm(s) {
    return String(s == null ? '' : s)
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

  function escHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* -------------------------------------------------------------- */
  /* الطباعة: نفتح كل الإجابات قبل الطباعة                          */
  /* -------------------------------------------------------------- */
  function openAllAnswers() {
    var list = document.querySelectorAll('details');
    for (var i = 0; i < list.length; i++) list[i].open = true;
  }

  window.addEventListener('beforeprint', openAllAnswers);

  document.addEventListener('click', function (e) {
    var el = e.target;
    if (el && el.closest && el.closest('[data-print]')) {
      openAllAnswers();
      window.print();
    }
  });

  /* -------------------------------------------------------------- */
  /* البحث                                                          */
  /* -------------------------------------------------------------- */
  var results = document.getElementById('results');
  if (!results) return;

  var input = document.getElementById('q');
  var status = document.getElementById('search-status');
  var index = [];
  var ready = false;
  var timer = null;

  function setStatus(text) {
    if (status) status.textContent = text;
  }

  function snippetFor(item, terms) {
    var text = item.s || '';
    if (!text) return '';
    // لو الكلمة ظاهرة في المقتطف، نبدأ من عندها شوية
    var raw = text;
    for (var i = 0; i < terms.length; i++) {
      var pos = norm(raw).indexOf(terms[i]);
      if (pos > 40) {
        raw = '…' + raw.slice(Math.max(0, pos - 20));
        break;
      }
    }
    return raw.length > 180 ? raw.slice(0, 180).replace(/\s+\S*$/, '') + '…' : raw;
  }

  function render() {
    var rawQuery = input ? input.value : '';
    var query = norm(rawQuery);
    results.innerHTML = '';

    if (!ready) {
      setStatus('بنجهّز البحث…');
      return;
    }
    if (!query) {
      setStatus('اكتب كلمة للبحث، زي اسم درس أو جزء من سؤال.');
      return;
    }
    if (query.length < 2) {
      setStatus('اكتب حرفين على الأقل.');
      return;
    }

    var terms = query.split(' ').filter(Boolean);
    var hits = [];
    for (var i = 0; i < index.length; i++) {
      var item = index[i];
      var hay = item.h || '';
      var ok = true;
      for (var j = 0; j < terms.length; j++) {
        if (hay.indexOf(terms[j]) === -1) {
          ok = false;
          break;
        }
      }
      if (ok) hits.push(item);
    }

    setStatus(hits.length ? hits.length + (hits.length === 1 ? ' نتيجة' : ' نتائج') : 'مفيش نتائج لـ «' + rawQuery.trim() + '»');

    var frag = document.createDocumentFragment();
    for (var k = 0; k < hits.length; k++) {
      var hit = hits[k];
      var a = document.createElement('a');
      a.className = 'result';
      a.href = hit.u;
      var snip = snippetFor(hit, terms);
      a.innerHTML =
        '<span class="result-kicker">' + escHtml(hit.k) + '</span>' +
        '<h3>' + escHtml(hit.t) + '</h3>' +
        (snip ? '<p>' + escHtml(snip) + '</p>' : '');
      frag.appendChild(a);
    }
    results.appendChild(frag);
  }

  function schedule() {
    if (timer) clearTimeout(timer);
    timer = setTimeout(render, 120);
  }

  var params = new URLSearchParams(window.location.search);
  var initial = params.get('q') || '';
  if (input && initial) input.value = initial;

  setStatus('بنجهّز البحث…');

  var PARTS = ['search-index.json', 'search-index-2.json', 'search-index-3.json'];
  Promise.all(
    PARTS.map(function (f) {
      return fetch(f, { cache: 'force-cache' })
        .then(function (r) {
          return r.ok ? r.json() : [];
        })
        .catch(function () {
          return [];
        });
    })
  )
    .then(function (parts) {
      index = parts.reduce(function (acc, part) {
        return acc.concat(Array.isArray(part) ? part : []);
      }, []);
      if (!index.length) throw new Error('empty index');
      ready = true;
      render();
    })
    .catch(function () {
      setStatus('تعذّر تحميل فهرس البحث. جرّب تحديث الصفحة، أو تصفّح المواد من «المواد».');
    });

  if (input) {
    input.addEventListener('input', schedule);
    input.focus({ preventScroll: true });
  }
})();
