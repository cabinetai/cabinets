/* Health & Fitness: reads a product barcode (EAN-13, UPC-A, EAN-8) from a picture, for browsers without
   BarcodeDetector (Safari, Firefox). Small on purpose: it scans rows and columns of the picture, turns each into bar
   and space widths, and keeps a number only when its check digit adds up and two lines agree. Nothing leaves the page.
     HFBarcode.fromSource(videoOrImageOrBitmap) -> "5012345678900" | null
     HFBarcode.decode(imageData) -> the same, from pixels
     HFBarcode.check("5012345678900") -> true when the check digit adds up
     HFBarcode.upcE("01234565") -> the UPC-A it stands for */
(function () {
  "use strict";
  // Widths of the four runs of each digit, in modules: L (odd parity) and, reversed, G (even parity). R = L's widths.
  var L = ["3211", "2221", "2122", "1411", "1132", "1231", "1114", "1312", "1213", "3112"].map(function (s) { return s.split("").map(Number); });
  var G = L.map(function (p) { return p.slice().reverse(); });
  // The first digit, from the left half's L and G pattern (GS1 EAN-13).
  var FIRST = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];

  function check(code) {
    if (!/^\d{8,14}$/.test(code || "")) return false;
    var s = 0, n = code.length;
    for (var i = 0; i < n - 1; i++) { var d = +code[n - 2 - i]; s += i % 2 === 0 ? d * 3 : d; }
    return (10 - (s % 10)) % 10 === +code[n - 1];
  }
  function upcE(c) {
    if (!/^[01]\d{7}$/.test(c || "")) return null;
    var x = c.slice(1, 7), last = +x[5], m, p;
    if (last <= 2) { m = x[0] + x[1] + x[5] + "00"; p = "00" + x[2] + x[3] + x[4]; }
    else if (last === 3) { m = x[0] + x[1] + x[2] + "00"; p = "000" + x[3] + x[4]; }
    else if (last === 4) { m = x[0] + x[1] + x[2] + x[3] + "0"; p = "0000" + x[4]; }
    else { m = x.slice(0, 5); p = "0000" + x[5]; }
    return c[0] + m + p + c[7];
  }
  /** The digit four runs stand for, from the tables given: { d, t } or null. */
  function digit(r, i, tables) {
    var s = r[i] + r[i + 1] + r[i + 2] + r[i + 3], m = s / 7, bd = -1, bt = 0, be = 9;
    for (var t = 0; t < tables.length; t++) for (var d = 0; d < 10; d++) {
      var p = tables[t][d], e = Math.abs(r[i] / m - p[0]) + Math.abs(r[i + 1] / m - p[1]) + Math.abs(r[i + 2] / m - p[2]) + Math.abs(r[i + 3] / m - p[3]);
      if (e < be) { be = e; bd = d; bt = t; }
    }
    return be < 1.5 ? { d: bd, t: bt, m: m } : null;
  }
  function guard(r, i, n) { var s = 0; for (var k = 0; k < n; k++) s += r[i + k]; var m = s / n; for (k = 0; k < n; k++) if (r[i + k] / m < 0.4 || r[i + k] / m > 2) return 0; return m; }
  function near(a, b) { return a / b > 0.6 && a / b < 1.6; }
  /** runs: widths, starting with a bar at i. EAN-13 is 59 runs, EAN-8 43. */
  function ean13(r, i) {
    if (i + 59 > r.length) return null;
    var m = guard(r, i, 3); if (!m) return null;
    if (i > 0 && r[i - 1] < m * 2) return null; // the quiet space before it
    var left = "", par = "", right = "";
    for (var k = 0; k < 6; k++) { var x = digit(r, i + 3 + 4 * k, [L, G]); if (!x || !near(x.m, m)) return null; left += x.d; par += x.t ? "G" : "L"; }
    if (!guard(r, i + 27, 5)) return null;
    for (k = 0; k < 6; k++) { var y = digit(r, i + 32 + 4 * k, [L]); if (!y || !near(y.m, m)) return null; right += y.d; }
    if (!guard(r, i + 56, 3)) return null;
    var first = FIRST.indexOf(par); if (first < 0) return null;
    var code = first + left + right;
    return check(code) ? code : null;
  }
  function ean8(r, i) {
    if (i + 43 > r.length) return null;
    var m = guard(r, i, 3); if (!m) return null;
    if (i > 0 && r[i - 1] < m * 2) return null;
    var code = "";
    for (var k = 0; k < 4; k++) { var x = digit(r, i + 3 + 4 * k, [L]); if (!x || !near(x.m, m)) return null; code += x.d; }
    if (!guard(r, i + 19, 5)) return null;
    for (k = 0; k < 4; k++) { var y = digit(r, i + 24 + 4 * k, [L]); if (!y || !near(y.m, m)) return null; code += y.d; }
    if (!guard(r, i + 40, 3)) return null;
    return check(code) ? code : null;
  }
  /** One line of brightness: every code found on it, read both ways. */
  function line(v, out) {
    var n = v.length, lo = 255, hi = 0, i;
    for (i = 0; i < n; i++) { if (v[i] < lo) lo = v[i]; if (v[i] > hi) hi = v[i]; }
    if (hi - lo < 40) return;
    // Two thresholds: the middle of the line, and the mean around each point (for light that falls off).
    var win = Math.max(8, n >> 3), sum = new Float64Array(n + 1);
    for (i = 0; i < n; i++) sum[i + 1] = sum[i] + v[i];
    var ths = [function () { return (lo + hi) / 2; }, function (k) { var a = Math.max(0, k - win), b = Math.min(n, k + win); return (sum[b] - sum[a]) / (b - a) - 2; }];
    for (var t = 0; t < ths.length; t++) {
      var runs = [], dark = [], cur = v[0] < ths[t](0), len = 0;
      for (i = 0; i < n; i++) { var d = v[i] < ths[t](i); if (d === cur) len++; else { runs.push(len); dark.push(cur); cur = d; len = 1; } }
      runs.push(len); dark.push(cur);
      for (var dir = 0; dir < 2; dir++) {
        var r = dir ? runs.slice().reverse() : runs, dk = dir ? dark.slice().reverse() : dark;
        for (i = 0; i < r.length; i++) if (dk[i]) { var c = ean13(r, i) || ean8(r, i); if (c) out.push(c); }
      }
    }
  }
  function decode(img) {
    var w = img.width, h = img.height, px = img.data, found = [], i, k;
    var lum = function (x, y) { var o = (y * w + x) * 4; return px[o] * 0.299 + px[o + 1] * 0.587 + px[o + 2] * 0.114; };
    var rows = Math.min(48, h), cols = Math.min(48, w);
    // Each line is three rows (or columns) side by side, averaged: less of a photo's grain.
    for (k = 1; k < rows; k++) { var y = Math.min(h - 2, Math.max(1, Math.round((h * k) / rows))), v = new Float32Array(w); for (i = 0; i < w; i++) v[i] = (lum(i, y - 1) + lum(i, y) + lum(i, y + 1)) / 3; line(v, found); }
    for (k = 1; k < cols; k++) { var x = Math.min(w - 2, Math.max(1, Math.round((w * k) / cols))), u = new Float32Array(h); for (i = 0; i < h; i++) u[i] = (lum(x - 1, i) + lum(x, i) + lum(x + 1, i)) / 3; line(u, found); }
    // A code held at a slant: lines across the picture at 12, 24 and 36 degrees each way, through its middle band.
    if (found.length < 2) for (var a = -3; a <= 3; a++) {
      if (!a) continue;
      var th = a * 12 * Math.PI / 180, dx = Math.cos(th), dy = Math.sin(th), len = Math.round(Math.hypot(w, h));
      for (k = 1; k < 24; k++) {
        var cx = w / 2 - dy * (k - 12) * h / 24, cy = h / 2 + dx * (k - 12) * h / 24, s = new Float32Array(len), n = 0;
        for (i = 0; i < len; i++) { var px2 = Math.round(cx + dx * (i - len / 2)), py2 = Math.round(cy + dy * (i - len / 2)); if (px2 > 0 && py2 > 0 && px2 < w - 1 && py2 < h - 1) s[n++] = (lum(px2, py2) + lum(px2 - Math.round(dy), py2 + Math.round(dx)) + lum(px2 + Math.round(dy), py2 - Math.round(dx))) / 3; }
        if (n > 95) line(s.subarray(0, n), found);
      }
    }
    // Two lines that agree, so one smudge never makes a number.
    var count = {};
    for (i = 0; i < found.length; i++) { count[found[i]] = (count[found[i]] || 0) + 1; }
    var best = null; for (var c in count) if (count[c] >= 2 && (!best || count[c] > count[best])) best = c;
    return best;
  }
  var canvas = null;
  function fromSource(src) {
    var w = src.videoWidth || src.naturalWidth || src.width, h = src.videoHeight || src.naturalHeight || src.height;
    if (!w || !h) return null;
    // About 1000px on the long side: a big photo is quicker to read smaller, a small one reads better made bigger.
    var k = 1000 / Math.max(w, h);
    canvas = canvas || document.createElement("canvas");
    canvas.width = Math.round(w * k); canvas.height = Math.round(h * k);
    var ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.imageSmoothingQuality = "high"; ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
    return decode(ctx.getImageData(0, 0, canvas.width, canvas.height));
  }
  window.HFBarcode = { decode: decode, fromSource: fromSource, check: check, upcE: upcE };
})();
