// Crea su Notion il database "Dispositivi", accanto al database Utenti.
// Da eseguire UNA SOLA VOLTA, dalla cartella backend:
//   npx tsx src/scripts/creaDatabaseDispositivi.ts
// Al termine stampa il valore da assegnare a NOTION_DB_DISPOSITIVI.
// Se il database Utenti non sta direttamente dentro una pagina, indica la pagina di
// destinazione con NOTION_PARENT_PAGE_ID.
import "dotenv/config";

const DB_UTENTI = "b08103dc-aafa-4d2e-b711-bc08aeb304d9";

async function notion(path: string, init?: RequestInit): Promise<any> {
  const res = await fetch(`https://api.notion.com/v1/${path}`, {
    ...init,
    headers: {
      "Authorization": `Bearer ${process.env.NOTION_TOKEN}`,
      "Notion-Version": "2022-06-28",
      "Content-Type": "application/json"
    }
  });
  if (!res.ok) throw new Error(`Notion ${res.status}: ${await res.text()}`);
  return res.json();
}

async function main() {
  if (!process.env.NOTION_TOKEN) throw new Error("NOTION_TOKEN mancante.");
  if (process.env.NOTION_DB_DISPOSITIVI) throw new Error("NOTION_DB_DISPOSITIVI è già impostata: il database esiste già.");

  const pagina = process.env.NOTION_PARENT_PAGE_ID || (await notion(`databases/${DB_UTENTI}`)).parent?.page_id;
  if (!pagina) throw new Error("Pagina di destinazione non trovata: imposta NOTION_PARENT_PAGE_ID.");

  const db = await notion("databases", {
    method: "POST",
    body: JSON.stringify({
      parent: { type: "page_id", page_id: pagina },
      title: [{ type: "text", text: { content: "Dispositivi" } }],
      properties: {
        "Dispositivo": { title: {} },
        "Username": { rich_text: {} },
        "Stato": {
          select: {
            options: [
              { name: "In attesa", color: "yellow" },
              { name: "Autorizzato", color: "green" },
              { name: "Rifiutato", color: "red" },
              { name: "Revocato", color: "gray" }
            ]
          }
        },
        "Approvazione automatica": { checkbox: {} },
        "Primo accesso": { date: {} },
        "Ultimo accesso": { date: {} },
        "Deciso da": { rich_text: {} },
        "Deciso il": { date: {} },
        "Hash identificativo": { rich_text: {} }
      }
    })
  });
  console.log(`Database creato: ${db.url}\n\nNOTION_DB_DISPOSITIVI=${db.id}`);
}
main().catch(e => { console.error(e?.message || e); process.exit(1); });
