(function () {
  var ph = document.querySelector(".gd-ph");
  if (!ph) return;
  var imgs = ph.querySelectorAll("img"), cap = ph.querySelector(".gd-cap");
  var secs = document.querySelectorAll(".gd-sec[data-screen]");
  function show(i, label) {
    imgs.forEach(function (im, k) { im.classList.toggle("on", k === i); });
    if (cap) cap.textContent = label || "";
  }
  show(0, secs[0] ? secs[0].getAttribute("data-cap") : "");
  if (!("IntersectionObserver" in window)) return;
  var io = new IntersectionObserver(function (es) {
    es.forEach(function (e) {
      if (e.isIntersecting) show(+e.target.getAttribute("data-screen"), e.target.getAttribute("data-cap"));
    });
  }, { rootMargin: "-35% 0px -55% 0px" });
  secs.forEach(function (s) { io.observe(s); });
})();
