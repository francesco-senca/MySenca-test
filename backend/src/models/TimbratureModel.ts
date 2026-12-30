import { notion } from "./notionClient.js";

// Lettura delle timbrature direttamente da Notion, per il backup. Tutte le altre
// operazioni sulle timbrature passano da n8n (vedi proxy.routes.ts).
export interface RecordTimbratura {
  id: string;
  created_time: string;
  last_edited_time: string;
  properties: Record<string, any>;
}
export type CampoTempo = "created_time" | "last_edited_time";

const LIMITE_QUERY = 10_000; // Notion tronca i risultati oltre questa soglia
const PAUSA_MS = 350;        // circa 3 richieste al secondo
const attendi = (ms: number) => new Promise(r => setTimeout(r, ms));

async function query(body: unknown): Promise<any> {
  const db = (process.env.NOTION_DB_TIMBRATURE || "").trim();
  if (!db) throw new Error("NOTION_DB_TIMBRATURE non impostata.");
  for (let tentativo = 1; ; tentativo++) {
    try {
      return await notion.queryDatabase(db, body);
    } catch (e: any) {
      const temporaneo = /error (429|5\d\d)|fetch failed/i.test(String(e?.message));
      if (!temporaneo || tentativo >= 5) throw e;
      await attendi(2 ** tentativo * 1000);
    }
  }
}

export const TimbratureModel = {
  async primaCreazione(): Promise<Date | null> {
    const res = await query({ page_size: 1, sorts: [{ timestamp: "created_time", direction: "ascending" }] });
    return res.results?.length ? new Date(res.results[0].created_time) : null;
  },

  // Tutti i record con `campo` in [da, a). Se la finestra supera il limite di Notion
  // viene divisa a metà, così nessun record resta fuori in silenzio.
  async finestra(campo: CampoTempo, da: Date, a: Date): Promise<RecordTimbratura[]> {
    const trovati: RecordTimbratura[] = [];
    let cursor: string | undefined;
    do {
      const res = await query({
        page_size: 100,
        filter: {
          and: [
            { timestamp: campo, [campo]: { on_or_after: da.toISOString() } },
            { timestamp: campo, [campo]: { before: a.toISOString() } }
          ]
        },
        ...(cursor ? { start_cursor: cursor } : {})
      });
      for (const p of res.results || []) {
        trovati.push({ id: p.id, created_time: p.created_time, last_edited_time: p.last_edited_time, properties: p.properties || {} });
      }
      cursor = res.has_more ? res.next_cursor : undefined;
      if (trovati.length >= LIMITE_QUERY) {
        const meta = new Date((da.getTime() + a.getTime()) / 2);
        if (a.getTime() - da.getTime() < 2 * 60_000) throw new Error("Troppe timbrature nello stesso minuto: lettura incompleta.");
        return [...await this.finestra(campo, da, meta), ...await this.finestra(campo, meta, a)];
      }
      if (cursor) await attendi(PAUSA_MS);
    } while (cursor);
    return trovati;
  }
};
