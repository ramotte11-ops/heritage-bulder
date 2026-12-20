import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pgBin, startHh1Database, type Hh1Database } from "./testing/hh1-pg-harness";

// Finalisation vague 4 — autorité unique (complément Chef 10, §3). MODÈLE de
// la bascule commerce → HH1, dans un schéma jetable de la base locale : ce
// n'est PAS la migration réelle (à écrire en mission dédiée), mais la preuve
// du protocole de verrous qu'elle devra suivre.
//
// Constat : un interrupteur monotone lu FOR SHARE ne suffit pas. Une commande
// attribuée par le commerce juste AVANT la bascule peut l'être de nouveau par
// HH1 juste APRÈS (les deux transactions ont raison chacune). Il faut aussi
// sérialiser par COMMANDE : les deux chemins verrouillent la ligne de la
// commande et ne l'attribuent que si elle ne l'est pas déjà.

const MODEL = `
create schema transition_model;
create table transition_model.settings (id int primary key, authority text not null check (authority in ('commerce','hh1')));
insert into transition_model.settings values (1, 'commerce');
create function transition_model.monotone() returns trigger language plpgsql as $$
begin
  if old.authority = 'hh1' and new.authority <> 'hh1' then raise exception 'authority switch is one-way' using errcode = 'HH409'; end if;
  return new;
end $$;
create trigger monotone before update on transition_model.settings for each row execute function transition_model.monotone();
create table transition_model.orders (id int primary key, granted_by text);
create table transition_model.grants (order_id int not null, source text not null);

-- Variante A : interrupteur seul.
create function transition_model.grant_switch_only(p_order int, p_source text, p_pause float8) returns text language plpgsql as $$
declare v text;
begin
  select authority into v from transition_model.settings where id = 1 for share;
  if v <> p_source then return 'not-authority'; end if;
  perform pg_sleep(p_pause);
  insert into transition_model.grants values (p_order, p_source);
  return 'granted';
end $$;

-- Variante B : verrou de la commande, puis interrupteur, puis état de la commande.
create function transition_model.grant_locked(p_order int, p_source text, p_pause float8) returns text language plpgsql as $$
declare v text; g text;
begin
  select granted_by into g from transition_model.orders where id = p_order for update;
  select authority into v from transition_model.settings where id = 1 for share;
  if v <> p_source then return 'not-authority'; end if;
  if g is not null then return 'already-granted'; end if;
  perform pg_sleep(p_pause);
  update transition_model.orders set granted_by = p_source where id = p_order;
  insert into transition_model.grants values (p_order, p_source);
  return 'granted';
end $$;
`;

describe.runIf(Boolean(pgBin))("Autorité unique — modèle de bascule sur PostgreSQL local (base jetable)", () => {
  let database: Hh1Database;
  beforeAll(async () => {
    database = await startHh1Database("hh1_transition");
  }, 480_000);
  afterAll(async () => { await database?.stop(); });

  const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  /** Base jetable recréée depuis son modèle, puis schéma de bascule installé. */
  const reset = async () => {
    await database.reset();
    await database.sql(MODEL);
  };
  const grants = async (order: number) => Number(await database.sql(`select count(*) from transition_model.grants where order_id = ${order}`));

  /**
   * Le commerce attribue (lent) ; la bascule est demandée pendant et attend
   * son verrou FOR SHARE ; HH1 traite la même commande dès la bascule validée.
   * Chaque transaction a raison isolément : c'est l'enchaînement qui double.
   * (Un HH1 lancé AVANT la validation de la bascule lit encore « commerce » :
   * des verrous FOR SHARE compatibles ne font pas la queue derrière l'UPDATE.)
   */
  async function straddle(fn: "grant_switch_only" | "grant_locked", order: number) {
    await database.sql(`insert into transition_model.orders values (${order}, null) on conflict do nothing`);
    const commerce = database.sql(`select transition_model.${fn}(${order}, 'commerce', 0.6)`);
    await delay(150);
    const flip = database.sql("update transition_model.settings set authority = 'hh1' where id = 1 and authority = 'commerce'");
    await flip;
    const hh1 = await database.sql(`select transition_model.${fn}(${order}, 'hh1', 0)`);
    return [await commerce, hh1] as const;
  }

  it("variante A, interrupteur seul : une commande à cheval sur la bascule est attribuée DEUX FOIS (défaut démontré)", async () => {
    await reset();
    const [commerce, hh1] = await straddle("grant_switch_only", 1);
    expect([commerce, hh1]).toEqual(["granted", "granted"]);
    expect(await grants(1)).toBe(2);
  }, 60_000);

  it("variante B, verrou de commande + interrupteur + état : jamais deux attributions, même à cheval sur la bascule", async () => {
    await reset();
    const [commerce, hh1] = await straddle("grant_locked", 1);
    expect(commerce).toBe("granted");
    expect(hh1).toBe("already-granted");
    expect(await grants(1)).toBe(1);
  }, 60_000);

  it("variante B, 40 commandes traitées concurremment par les deux chemins pendant une bascule : au plus une attribution chacune", async () => {
    await reset();
    const orders = Array.from({ length: 40 }, (_, i) => 100 + i);
    await database.sql(`insert into transition_model.orders select g, null from generate_series(100, 139) g`);
    const work = orders.flatMap((order) => [
      database.sql(`select transition_model.grant_locked(${order}, 'commerce', ${(order % 5) / 20})`),
      delay(order % 7 * 10).then(() => database.sql(`select transition_model.grant_locked(${order}, 'hh1', 0)`)),
    ]);
    const flip = delay(120).then(() => database.sql("update transition_model.settings set authority = 'hh1' where id = 1"));
    await Promise.all([...work, flip]);
    const counts = (await database.sql("select coalesce(string_agg(order_id || ':' || n, ','), '') from (select order_id, count(*) n from transition_model.grants group by order_id) t"))
      .split(",").filter(Boolean).map((pair) => Number(pair.split(":")[1]));
    expect(counts.every((n) => n === 1)).toBe(true);
    // Les commandes non attribuées avant la bascule le sont par HH1 lors d'une reprise : aucune n'est perdue.
    await Promise.all(orders.map((order) => database.sql(`select transition_model.grant_locked(${order}, 'hh1', 0)`)));
    for (const order of orders) expect(await grants(order)).toBe(1);
  }, 120_000);

  it("la bascule est à sens unique", async () => {
    await reset();
    await database.sql("update transition_model.settings set authority = 'hh1' where id = 1");
    await expect(database.sql("update transition_model.settings set authority = 'commerce' where id = 1")).rejects.toThrow();
  }, 30_000);
});
