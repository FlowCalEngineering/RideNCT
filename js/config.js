// Réglages du site RideNCT : modifie ces valeurs à un seul endroit.
// Lancement : le site passe tout seul en mode « ouvert » à cette date (23/11/2026 à 00h00, heure de Paris).
var RN_LAUNCH_AT = "2026-11-22T23:00:00Z";
var RN_LAUNCH = Date.now() >= Date.parse(RN_LAUNCH_AT);
window.RIDENCT = {
  launched: RN_LAUNCH,
  launchAt: RN_LAUNCH_AT,
  playUrl: "https://play.google.com/store/apps/details?id=com.ridenct.android&hl=fr",
  email: "contact@ridenct.fr",          // adresse de contact 
  formEndpoint: "",                      // URL d'un service de formulaire (Formspree, Getform...). Vide = ouvre le mail de l'utilisateur.
  androidUrl: "https://play.google.com/store/apps/details?id=com.ridenct.android&hl=fr",   // fiche Google Play
  iosUrl: RN_LAUNCH ? "installer.html" : "",                            // PWA : pas de store
  payUrlYear: "https://pay.rev.cat/cfiqpvtkmqjbfuqt/",   // même lien que le mensuel (offre « default » : Monthly + Yearly) ; la formule est présélectionnée par payPkgYear   // lien d'achat RevenueCat de la formule annuelle (24,99 €/an). Vide = bouton annuel masqué.
  payUrl: "https://pay.rev.cat/cfiqpvtkmqjbfuqt/",   // lien d'achat RevenueCat (web). Vide = abonnement web masqué. Remplacer par le lien de PRODUCTION à la mise en vente.
  payPkg: "$rc_monthly",   // identifiant du package RevenueCat de la formule mensuelle (présélectionné : saute l'écran de choix)
  payPkgYear: "$rc_annual",   // idem pour l'annuelle
  payTest: false,                        // true = paiement en mode test (aucun vrai débit). Mettre false avec le lien de production.
  payTesters: [],   // comptes pour qui le paiement est ouvert même si payOpen est false (tests). Vider avant la mise en vente.
  payOpen: true,                         // false = abonnement masqué sur le site (avant la sortie). true = boutons « S'abonner » visibles.
  signupOpen: RN_LAUNCH,                      // false = création de compte fermée sur le site (phase sondage). true = ouverte.
  sondageUrl: "sondage.html",
  supabaseUrl: "https://jpawfdgfggtlqxpbrpnd.supabase.co",
  supabaseKey: "sb_publishable_9glJJ7YBqhQUhT42hQynDg_H_Rng3ac",   // clé publique : sans danger côté site
  editeur: "FlowCal Engineering",
  adresseEditeur: "La Furetais, 44130 Bouvron, France",
  hebergeur: "GitHub, Inc. (GitHub Pages), 88 Colin P. Kelly Jr. Street, San Francisco, CA 94107, États-Unis"
};
