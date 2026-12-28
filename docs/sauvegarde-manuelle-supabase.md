# Sauvegarde manuelle de Supabase B

Supabase B est sur le forfait Free (constat PO du 28 décembre 2026) : **aucune sauvegarde automatique, aucun retour dans
le temps**. Supabase conseille alors d'[exporter soi-même la base](https://supabase.com/docs/guides/platform/backups).
Outil : `scripts/db/sauvegarde-supabase.mjs`, un seul fichier, sans abonnement ni paquet à installer.

Une sauvegarde n'est déclarée valide qu'après avoir été **restaurée pour de vrai** dans une base locale jetable et comparée
à l'originale : chaque ligne de chaque table, chaque règle, fonction et droit. Cette preuve se fait sur le poste de la PO :
aucune donnée de famille ne passe par l'agent, GitHub ou un autre service.

## Périmètre

| Contenu | Dans le fichier | Restauré par l'outil |
|---|---|---|
| Hommages, brouillons, copies publiées, messages, gestes, droits, paiements, réglages, suppressions | Oui | Oui, à l'identique |
| Structure, fonctions, règles d'accès, droits, protection C3, historique des migrations | Oui | Oui, à l'identique |
| Comptes des familles : adresse, mot de passe chiffré, moyens de connexion | Oui | Sur demande (`--comptes`) : rajoute les comptes disparus, ne touche pas aux autres |
| Sessions et codes en cours | Non, volontairement | Les familles se reconnectent |
| **Photographies** | **Leur liste seulement** | Non |
| Vidéos (Mux), journal Premium et registre des suppressions (Netlify) | Non, ils vivent ailleurs | Non |
| Réglages Supabase : e-mails, clés, adresses autorisées | Non | À la main |

Les cinq migrations du lot `c13` ne touchent aucune photographie, vidéo, session ni réglage : ce périmètre couvre tout ce
qu'elles peuvent modifier.

## Limites

- **Instantané unique.** Ce qui est écrit après la sauvegarde n'y est pas. La faire juste avant l'installation.
- **Pas de seconde copie des photographies.** Une photographie supprimée après la sauvegarde ne revient pas.
- **La phrase de chiffrement est irremplaçable** : sans elle, le fichier ne s'ouvre plus, pour personne.
- **Données personnelles.** Pendant la preuve (quelques secondes), une copie en clair existe dans le dossier temporaire du
  poste, puis elle est effacée. Le fichier contient aussi ce qu'une famille ferait supprimer ensuite : proposition,
  l'effacer trente jours après une publication stable.
- **Droits, paiements, suppressions.** Ils ont un double hors de la base. S'ils ont changé depuis la sauvegarde, l'outil
  refuse de restaurer seul : suivre `docs/11e-3-b-5-restauration.md` et `docs/s2-journal-premium.md` § 8.2.
- Une sauvegarde manuelle dépend d'une personne. Avant l'ouverture commerciale, une sauvegarde automatique reste à décider.

## Protection

- Connexion chiffrée, identité du serveur vérifiée avec le certificat public de Supabase. Supabase A et tout autre projet
  sont refusés avant connexion.
- Fichier chiffré (AES-256-GCM, clé dérivée par scrypt) : un octet modifié et il ne s'ouvre plus.
- Mots de passe saisis masqués, jamais en argument, dans un fichier ou à l'écran. Le compte rendu ne contient ni nom, ni
  texte, ni secret : il peut être transmis.

## Faire la sauvegarde (Windows, Node 24)

1. Télécharger l'archive **PostgreSQL 17, Windows x86-64** (`postgresql-17.x-…-windows-x64-binaries.zip`) sur
   [enterprisedb.com](https://www.enterprisedb.com/download-postgresql-binaries), l'extraire dans Téléchargements.
2. Supabase B, bouton **Connect**, **Session pooler** : garder l'adresse sous la main, telle quelle. Mot de passe de la base :
   celui choisi à la création. S'il est perdu, *Database Settings > Reset database password* : le site ne l'utilise pas
   (il passe par une clé d'API).
3. Créer dans le gestionnaire de mots de passe une phrase d'au moins 20 caractères.
4. Dans PowerShell, depuis le dossier où se trouve l'outil :

```powershell
node sauvegarde-supabase.mjs creer
```

5. Attendu : `SAUVEGARDE VALIDÉE`, et sur la ligne `Outil` l'empreinte du fichier fourni. Le fichier `.heritage` est dans
   `HERITAGE-sauvegardes`, dossier personnel. En garder une
   seconde copie sur un autre support. Un fichier `.non-validee` ne vaut rien : l'effacer.

## Revenir en arrière

Du plus léger au plus lourd. S'arrêter au premier qui suffit.

| Situation | Action | Ce qui est perdu |
|---|---|---|
| `01` affiche `STOP` ou une erreur | Rien : l'installation s'est annulée d'elle-même | Rien |
| Le nouveau site pose problème | Republier le déploiement précédent. La base reste migrée | Rien |
| Une migration pose problème, la base est saine | `R5` à `R1`, sur décision QG | Rien ; refus si un univers ou un geste culturel est déjà enregistré |
| **La base est abîmée** | `restaurer`, sur décision PO | Ce qui a été écrit depuis la sauvegarde |
| Le projet Supabase a disparu | Projet neuf, `restaurer --projet <référence> --comptes`, puis réglages, clés et adresses à refaire | Les photographies, et ce qui a été écrit depuis |

```powershell
node sauvegarde-supabase.mjs restaurer "C:\chemin\heritage-sauvegarde-….heritage"
```

Republier d'abord l'ancien site si le nouveau est en ligne. L'outil affiche ce qui a changé, fait et éprouve une **copie de
sécurité de l'état actuel**, demande de taper `RESTAURER nudqzb`, puis remplace tout en une seule opération. Un seul écart
avec la sauvegarde, ou une écriture arrivée entre-temps, et rien n'est modifié. Contrôle ensuite :
`00_etat_avant_installation.sql`, aucun `ECHEC`.

Sur le forfait Free, `restaurer --projet` remplace aussi la copie payante demandée par la répétition de restauration
(`docs/s2-journal-premium.md` § 8.4), à condition de disposer d'un projet neuf gratuit.

## Qualification (28 décembre 2026)

Banc : image officielle `supabase/postgres` 17.12, rôle ordinaire `postgres`, 97 migrations, données fictives, TLS vérifié.

| Épreuve | Résultat |
|---|---|
| Sauvegarde, puis preuve locale | 68 tables et 1 864 objets identiques, 3 s |
| Base entière en lecture seule | Réussit : l'outil n'écrit rien |
| Pendant que des familles écrivent | Réussit : instantané cohérent |
| 323 Mo de base (plafond Free : 500 Mo) | Réussit en 40 s |
| Cinq migrations installées, base abîmée, puis `restaurer` | Copie complète comparée hors de l'outil : identique, aux parenthèses de deux contraintes près, réécrites par PostgreSQL sans changer leur sens |
| `00`, `01`, `99` après restauration | Aucun `ECHEC`, cinq `OK` |
| Comptes, sessions, photographies, réglages de plateforme | Intacts |
| Projet neuf | Reconstruit à l'identique |
| Phrase ou mot de passe faux, fichier altéré, Supabase A, autre projet, mauvais port, serveur non reconnu, confirmation refusée, écriture tardive | Refus, rien de modifié |
| Programmes Windows (Node 24 et PostgreSQL 17), sous émulateur | Sauvegarde et restauration réussies |

La connexion réelle à Supabase B, la lecture, le chiffrement et la relecture ont réussi sur le poste de la PO (28 décembre).

### Premier essai réel : 319 écarts, corrigés

La première version (empreinte `B57524DC…644B`) a refusé sa propre preuve : 319 écarts. Sous Windows, la sortie standard
d'un programme est en mode texte : `pg_restore` y ajoutait un retour chariot à chaque ligne, donc dans le corps des
fonctions. Une base identique à B compte 321 fonctions, dont exactement 319 sur plusieurs lignes. Au banc, la base et le
fichier étaient intacts : seule la restauration d'essai était déformée.

Le premier banc ne pouvait pas le voir : son émulateur utilisait sa propre bibliothèque C, qui n'impose pas ce mode. Avec
celle de Microsoft, la panne se reproduit à l'identique. Correction : le SQL passe par un fichier, à l'octet près. La
comparaison n'a pas changé ; elle dit désormais de quoi les écarts sont faits.

| Épreuve de la correction, bibliothèque de Microsoft | Résultat |
|---|---|
| Première version | 319 écarts, comme sur le poste de la PO |
| Nouvelle version, même base | Validée |
| Fichier refusé par la première version, relu par la nouvelle | Validé : il était intact |
| Fonctions en fins de ligne Windows, mêlées, retours isolés | Validée, octets identiques |
| Cinq migrations installées ou base détruite, puis `restaurer --comptes` | Identique, contrôlé hors de l'outil |
| Une espace, une lettre, un seul retour chariot changés dans la copie | Refus à chaque fois |
| `restaurer` avec la première version | Refus avant toute écriture, base inchangée |

**À savoir avant l'installation c13.** Son collage `01` compare l'empreinte exacte de cinq fonctions existantes. Enregistrées
avec des fins de ligne Windows (cas déjà constaté sur B, `docs/chef14-t2-conversion-premium.md`), elles l'arrêtent, sans rien
modifier, et `00` ne l'annonce pas. Le compte rendu de la sauvegarde dit si c'est le cas.
