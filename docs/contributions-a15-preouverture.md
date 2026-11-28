# A15 — contrôle avant ouverture

## Contributions éligibles

Le QG relance ce contrôle en lecture seule, avec un compte d'exploitation autorisé, après le traitement des données de recette et juste avant l'ouverture. Il réutilise le RPC de comptage de la page publique, qui applique la publication effective de l'hommage, les catégories ouvertes, le statut publié et, pour une photo, le média `ready` de type `contribution` dans le même hommage. La sortie ne contient que des compteurs globaux.

```sql
begin transaction read only;

select count(*) filter (
         where o.published_condolences + o.published_stories + o.published_photos > 0
       ) as eligible_memorials,
       coalesce(sum(o.published_condolences), 0) as eligible_condolences,
       coalesce(sum(o.published_stories), 0) as eligible_stories,
       coalesce(sum(o.published_photos), 0) as eligible_photos
  from public.memorials m
 cross join lateral public.read_public_contributions_overview_v1(m.slug) o;

rollback;
```

Le diagnostic du 28 novembre 2026 avait trouvé une condoléance, deux récits et une photo sur un même hommage. Le contrôle porte sur l'état courant, toutes offres confondues. Un résultat inattendu ou une erreur bloque le GO. Si des contributions légitimes sont conservées, la PO ou la famille habilitée valide explicitement leur exposition et le QG consigne la décision. Les contributions actuellement masquées par une catégorie fermée ou un hommage privé peuvent redevenir éligibles plus tard. Le traitement des données fictives doit donc aussi couvrir celles que le comptage courant ne voit pas.

## Sécurité directement liée à A15

- Le verrou applicatif couvre le premier affichage de la rubrique et les six actions publiques (dépôt, pagination et renouvellement des liens photo). Les actions s'arrêtent avant la construction du client privilégié. La modération familiale conserve ses contrôles de session et de propriété.
- `public_memorial_message_allowed_v1(uuid,text)` est une fonction historique `SECURITY DEFINER` à chemin de recherche fixé. Son droit d'exécution pour `anon` et `authenticated` est intentionnel dans C3. Elle renvoie un booléen sur l'éligibilité historique d'un type pour un hommage déjà visible, avec une exposition résiduelle de cette information dérivée. Elle ne lit ni messages ni médias et ne les écrit pas. E1 conserve la politique SQL historique, inerte sous les privilèges client de la table `messages`. Une révocation de cette fonction toucherait le contrat C3 et nécessite une décision séparée.
- Les RPC A15 de lecture, de dépôt et de modération sont réservés au serveur. Les règles réelles de dépôt et de lecture utilisent les fonctions M8, indépendamment du prédicat historique v1. Les tests de contrat PostgreSQL vérifient les ACL client et le comportement historique. Réexécuter ces tests et confirmer en contexte autorisé que les rôles client n'ont ni INSERT sur `messages`, ni EXECUTE sur les RPC A15 de lecture ou de mutation.

## Décisions et contrôles restants

1. Juridique et PO valident Q6 en FR, EN et ES, y compris le responsable du traitement, la base légale, la conservation, les droits et la procédure de retrait.
2. Le QG traite les contributions fictives sous son mandat séparé. La PO valide le périmètre des contributions existantes éligibles après le nouveau contrôle.
3. Le QG confirme les portées des variables requises sans afficher leurs valeurs, vérifie le comportement réel de la fonction en simulation et décide de la mise en service du nettoyage. Voir [photos abandonnées](contributions-medias-abandonnes.md).
4. Le QG valide les contrats PostgreSQL et la recette sur les offres gratuite et complète. L'ouverture du verrou relève d'un GO séparé.
