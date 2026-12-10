(function () {
  var ph = document.querySelector(".gd-ph");
  if (!ph) return;
  var phone = ph.querySelector(".phone");
  var imgs = ph.querySelectorAll("img"), cap = ph.querySelector(".gd-cap");
  var secs = document.querySelectorAll(".gd-sec[data-screen]");
  var tap = document.createElement("span");
  tap.className = "gd-tap"; tap.setAttribute("aria-hidden", "true");
  phone.appendChild(tap);
  var cur = -1, curSec = null;
  function show(i, sec) {
    if (sec === curSec) return;
    curSec = sec;
    secs.forEach(function (s) { s.classList.toggle('act', s === sec); });
    imgs.forEach(function (im, k) {
      im.classList.toggle("on", k === i);
      im.classList.toggle("before", k < i);
    });
    cur = i;
    if (cap) cap.textContent = sec.getAttribute("data-cap") || "";
    var t = (sec.getAttribute("data-tap") || "").split(",");
    tap.classList.remove("go");
    if (t.length === 2) {
      tap.style.left = t[0] + "%"; tap.style.top = t[1] + "%";
      void tap.offsetWidth;
      tap.classList.add("go");
    }
  }
  function stage(i, tp, label) {
    imgs.forEach(function (im, k) {
      im.classList.toggle("on", k === i);
      im.classList.toggle("before", k < i);
    });
    if (cap) cap.textContent = label || "";
    var t = (tp || "").split(",");
    tap.classList.remove("go");
    if (t.length === 2) {
      tap.style.left = t[0] + "%"; tap.style.top = t[1] + "%";
      void tap.offsetWidth;
      tap.classList.add("go");
    }
  }
  var raw = ph.getAttribute("data-loop");
  if (raw) {
    var steps = JSON.parse(raw), n = 0;
    stage(steps[0][0], steps[0][1], steps[0][2]);
    if (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    setInterval(function () {
      if (document.hidden) return;
      n = (n + 1) % steps.length;
      stage(steps[n][0], steps[n][1], steps[n][2]);
    }, 3200);
    return;
  }
  show(0, secs[0]);
  var tick = false;
  function pick() {
    tick = false;
    var mid = window.innerHeight * 0.5, best = null, bd = 1e9;
    secs.forEach(function (s) {
      var r = s.getBoundingClientRect(), d = Math.abs((r.top + r.bottom) / 2 - mid);
      if (r.top < mid && r.bottom > mid) d = 0;
      if (d < bd) { bd = d; best = s; }
    });
    if (best) show(+best.getAttribute("data-screen"), best);
  }
  function onScroll() { if (!tick) { tick = true; requestAnimationFrame(pick); } }
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", onScroll);
  pick();
})();
