/* Θέμα πριν από το πρώτο paint (αποφεύγει λευκό αναβόσβημα). Εξωτερικό αρχείο και όχι inline:
   το CSP δεν επιτρέπει inline scripts πέρα από το hash του index.html. Ίδια λογική με το src/lib/theme.ts. */
(function () {
  var theme = 'dark';
  try {
    var saved = localStorage.getItem('stocktracer_theme_v1');
    if (saved === 'light' || saved === 'dark') theme = saved;
    else if (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) theme = 'light';
  } catch (e) {}
  var root = document.documentElement;
  root.setAttribute('data-theme', theme);
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'light' ? '#f6f6f7' : '#000000');
})();
