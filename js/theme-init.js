// Applique le thème avant le premier affichage, pour éviter tout flash.
// Script classique, volontairement minuscule et sans dépendance.
// La clé et les identifiants doivent rester alignés avec js/data/themes.js.
// Les couleurs de fond (barre du navigateur sur mobile) doivent suivre --bg de css/themes.css :
// scripts/contrast.mjs (npm run smoke) vérifie que les deux fichiers concordent.
(function () {
  var IDS = ['electrik', 'feu', 'eau', 'plante', 'psy', 'tenebres', 'dragon', 'glace', 'fee'];
  var BG = {
    electrik: '#0a0c14',
    feu: '#130a07',
    eau: '#04111c',
    plante: '#07130c',
    psy: '#120819',
    tenebres: '#060607',
    dragon: '#0b0919',
    glace: '#eef6fb',
    fee: '#fdf3f8',
  };
  var root = document.documentElement;
  // Repère « JavaScript actif » : sans lui, l'écran d'attente est masqué et seul le message du <noscript> reste.
  root.classList.add('js');
  var theme = null;
  try {
    var saved = JSON.parse(localStorage.getItem('coffreo.theme.v1') || 'null');
    if (saved && IDS.indexOf(saved.id) !== -1) theme = saved.id;
  } catch (e) {
    theme = null;
  }
  if (!theme) {
    // Première visite : thème d'attente, le choix est proposé dès le chargement.
    root.setAttribute('data-theme-pending', '');
    theme = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'glace' : 'electrik';
  }
  root.setAttribute('data-theme', theme);
  // La barre du navigateur prend la couleur du thème dès le premier affichage (pas de flash sombre sur Glace et Fée).
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta && BG[theme]) meta.setAttribute('content', BG[theme]);
})();
