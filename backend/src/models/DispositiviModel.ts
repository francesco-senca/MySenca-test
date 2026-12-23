import { notion, rt, title, sel, chk, dateStart } from "./notionClient.js";
import type { Dispositivo, StatoDispositivo } from "../types/domain.js";

// A differenza degli altri database l'ID non è scritto nel codice: il database va
// creato prima di attivare la funzione (vedi scripts/creaDatabaseDispositivi.ts).
function db(): string {
  const id = (process.env.NOTION_DB_DISPOSITIVI || "").trim();
  if (!id) throw new Error("NOTION_DB_DISPOSITIVI non impostata.");
  return id;
}

const testo = (v: string) => ({ rich_text: [{ text: { content: v } }] });
const adesso = () => ({ date: { start: new Date().toISOString() } });

function fromNotionPage(page: any): Dispositivo {
  const p = page.properties || {};
  return {
    pageId: page.id,
    nome: title(p["Dispositivo"]),
    username: rt(p["Username"]),
    hash: rt(p["Hash identificativo"]),
    stato: (sel(p["Stato"]) || "In attesa") as StatoDispositivo,
    automatico: chk(p["Approvazione automatica"]),
    primoAccesso: dateStart(p["Primo accesso"]),
    ultimoAccesso: dateStart(p["Ultimo accesso"]),
    decisoDa: rt(p["Deciso da"]),
    decisoIl: dateStart(p["Deciso il"])
  };
}

async function queryAll(filter?: unknown): Promise<Dispositivo[]> {
  const pagine: any[] = [];
  let cursor: string | undefined;
  do {
    const res: any = await notion.queryDatabase(db(), {
      page_size: 100,
      ...(filter ? { filter } : {}),
      ...(cursor ? { start_cursor: cursor } : {})
    });
    pagine.push(...(res.results || []));
    cursor = res.has_more ? res.next_cursor : undefined;
  } while (cursor);
  return pagine.map(fromNotionPage);
}

export const DispositiviModel = {
  list: () => queryAll(),

  listByUsername: (username: string) =>
    queryAll({ property: "Username", rich_text: { equals: username } }),

  async find(username: string, hash: string): Promise<Dispositivo | null> {
    const trovati = await queryAll({
      and: [
        { property: "Username", rich_text: { equals: username } },
        { property: "Hash identificativo", rich_text: { equals: hash } }
      ]
    });
    return trovati[0] || null;
  },

  async get(pageId: string): Promise<Dispositivo> {
    return fromNotionPage(await notion.getPageInDb(db(), pageId));
  },

  async create(d: { nome: string; username: string; hash: string; stato: StatoDispositivo; automatico: boolean }): Promise<void> {
    await notion.createPage({
      parent: { database_id: db() },
      properties: {
        "Dispositivo": { title: [{ text: { content: d.nome } }] },
        "Username": testo(d.username),
        "Hash identificativo": testo(d.hash),
        "Stato": { select: { name: d.stato } },
        "Approvazione automatica": { checkbox: d.automatico },
        "Primo accesso": adesso(),
        "Ultimo accesso": adesso()
      }
    });
  },

  async registraAccesso(pageId: string): Promise<void> {
    await notion.updatePageInDb(db(), pageId, { properties: { "Ultimo accesso": adesso() } });
  },

  // Decisione di un Admin: da qui in poi l'approvazione non è più "automatica".
  async decidi(pageId: string, stato: StatoDispositivo, admin: string): Promise<void> {
    await notion.updatePageInDb(db(), pageId, {
      properties: {
        "Stato": { select: { name: stato } },
        "Approvazione automatica": { checkbox: false },
        "Deciso da": testo(admin),
        "Deciso il": adesso()
      }
    });
  },

  async rimettiInAttesa(pageId: string): Promise<void> {
    await notion.updatePageInDb(db(), pageId, {
      properties: { "Stato": { select: { name: "In attesa" } }, "Approvazione automatica": { checkbox: false } }
    });
  },

  async archivia(pageId: string): Promise<void> {
    await notion.updatePageInDb(db(), pageId, { archived: true });
  }
};
