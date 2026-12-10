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
  show(0, secs[0]);
  if (!("IntersectionObserver" in window)) return;
  var io = new IntersectionObserver(function (es) {
    es.forEach(function (e) {
      if (e.isIntersecting) show(+e.target.getAttribute("data-screen"), e.target);
    });
  }, { rootMargin: "-35% 0px -55% 0px" });
  secs.forEach(function (s) { io.observe(s); });
})();
