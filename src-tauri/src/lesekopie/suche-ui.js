// Search over all pages of the Lesekopie (data from suche.js: title t, book b, link u, text x).
(function () {
  var data = window.FOLIO_SUCHE || [];
  var q = document.getElementById("q");
  var hits = document.getElementById("hits");
  var books = document.getElementById("books");
  function fold(s) {
    return s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  }
  var folded = data.map(function (d) {
    return fold(d.t + " " + d.x);
  });
  function el(tag, text) {
    var e = document.createElement(tag);
    if (text) e.textContent = text;
    return e;
  }
  function snippet(d, words) {
    var x = d.x;
    var at = fold(x).indexOf(words[0]);
    if (at < 0) return x.slice(0, 160);
    var from = Math.max(0, at - 60);
    return (from > 0 ? "… " : "") + x.slice(from, from + 180) + (from + 180 < x.length ? " …" : "");
  }
  function show() {
    var words = fold(q.value).split(/\s+/).filter(Boolean);
    hits.textContent = "";
    books.hidden = words.length > 0;
    if (!words.length) return;
    var found = [];
    for (var i = 0; i < data.length; i++) {
      var f = folded[i];
      if (words.every(function (w) { return f.indexOf(w) >= 0; })) {
        var inTitle = words.every(function (w) { return fold(data[i].t).indexOf(w) >= 0; });
        found.push({ d: data[i], rank: inTitle ? 0 : 1 });
      }
    }
    found.sort(function (a, b) { return a.rank - b.rank; });
    if (!found.length) {
      hits.appendChild(el("li", "Nichts gefunden."));
      return;
    }
    found.slice(0, 100).forEach(function (h) {
      var li = el("li");
      var a = el("a", h.d.t);
      a.href = h.d.u;
      li.appendChild(a);
      li.appendChild(document.createTextNode(" · " + h.d.b));
      li.appendChild(el("small", snippet(h.d, words)));
      hits.appendChild(li);
    });
  }
  q.addEventListener("input", show);
  q.addEventListener("keydown", function (e) {
    if (e.key === "Enter") {
      var first = hits.querySelector("a");
      if (first) location.href = first.getAttribute("href");
    }
  });
})();
