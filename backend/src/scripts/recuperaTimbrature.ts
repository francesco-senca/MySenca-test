// Recupera le timbrature dall'archivio dei backup, anche se Notion non è disponibile.
// Dalla cartella backend, con le variabili BACKUP_* nel file .env:
//   npx tsx src/scripts/recuperaTimbrature.ts cartella-di-destinazione
// Crea:
//   timbrature.csv            ultima versione di ogni timbratura (Excel, importabile in Notion)
//   timbrature_versioni.jsonl tutte le versioni conservate, una per riga
// Non scrive nulla su Notion.
import "dotenv/config";
import fs from "fs";
import path from "path";
import { ArchivioBackupService as Archivio, sha256 } from "../services/ArchivioBackupService.js";

function testo(p: any): string {
  const v = p?.[p?.type];
  if (v === null || v === undefined) return "";
  switch (p.type) {
    case "title": case "rich_text": return v.map((x: any) => x.plain_text ?? x.text?.content ?? "").join("");
    case "select": case "status": return v.name || "";
    case "multi_select": return v.map((x: any) => x.name).join(", ");
    case "date": return v.end ? `${v.start} → ${v.end}` : v.start || "";
    case "checkbox": return v ? "Sì" : "No";
    case "people": return v.map((x: any) => x.name || x.id).join(", ");
    case "relation": return v.map((x: any) => x.id).join(", ");
    case "created_by": case "last_edited_by": return v.name || v.id || "";
    case "formula": return String(v[v.type]?.start ?? v[v.type] ?? "");
    default: return typeof v === "object" ? JSON.stringify(v) : String(v);
  }
}
// Un testo che inizia con = + - @ verrebbe eseguito come formula da Excel.
const cella = (v: string) => `"${(/^[=+\-@\t\r]/.test(v) ? "'" + v : v).replace(/"/g, '""')}"`;

async function main() {
  const cartella = process.argv[2];
  if (!cartella) throw new Error("Indica la cartella di destinazione.");
  const problemi = Archivio.problemi();
  if (problemi.length) throw new Error(problemi.join("; "));
  const csv = path.join(cartella, "timbrature.csv");
  const jsonl = path.join(cartella, "timbrature_versioni.jsonl");
  if (fs.existsSync(csv) || fs.existsSync(jsonl)) throw new Error("La cartella contiene già un recupero: scegline un'altra.");

  const chiavi = await Archivio.elencoManifest();
  if (!chiavi.length) throw new Error("Nessun backup trovato.");
  fs.mkdirSync(cartella, { recursive: true });
  const out = fs.openSync(jsonl, "wx");
  const viste = new Set<string>();
  const ultime = new Map<string, any>();
  const errori: string[] = [];

  for (const k of chiavi) {
    try {
      for (const parte of (await Archivio.manifest(k)).parti) {
        try {
          for (const r of await Archivio.leggiParte(parte)) {
            // Notion arrotonda la data al minuto: conta anche il contenuto.
            const versione = JSON.stringify(r);
            const id = sha256(versione);
            if (!viste.has(id)) { viste.add(id); fs.writeSync(out, versione + "\n"); }
            const prec = ultime.get(r.id);
            if (!prec || r.last_edited_time >= prec.last_edited_time) ultime.set(r.id, r);
          }
        } catch (e: any) { errori.push(e.message); }
      }
    } catch (e: any) { errori.push(`${k}: ${e.message}`); }
  }
  fs.closeSync(out);

  const record = [...ultime.values()].sort((a, b) => a.created_time.localeCompare(b.created_time));
  const campi = [...new Set(record.flatMap(r => Object.keys(r.properties)))].sort();
  const righe = [["ID", "Creata il", "Modificata il", ...campi], ...record.map(r => [r.id, r.created_time, r.last_edited_time, ...campi.map(c => testo(r.properties[c]))])];
  fs.writeFileSync(csv, "\uFEFF" + righe.map(r => r.map(cella).join(",")).join("\r\n"), { flag: "wx" });

  console.log(`${chiavi.length} backup letti: ${record.length} timbrature, ${viste.size} versioni.`);
  if (errori.length) { console.error(`ATTENZIONE, ${errori.length} parti non leggibili:\n${errori.join("\n")}`); process.exitCode = 2; }
}
main().catch(e => { console.error(e?.message || e); process.exit(1); });
