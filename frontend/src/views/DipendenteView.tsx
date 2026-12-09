import { useState, useEffect, useRef } from "react";
import { ProxyApi } from "../services/ProxyApi.js";
import { MieiDocumentiApi } from "../services/DocumentiApi.js";
import RoleSwitchMini from "../components/RoleSwitchMini.js";
import Logo from "../components/Logo.js";
import { NavIcons, TimbraIcons } from "../components/NavIcons.js";
import {
  CAUSALI_INGRESSO, CAUSALI_USCITA, CAUSALE_INGRESSO_DEFAULT, CAUSALE_USCITA_DEFAULT, MOTIVO_MAX,
  trovaCausale, descriviCausale, causaliDaNote
} from "../models/causaliTimbratura.js";
import TotpSetup from "../components/TotpSetup.js";

type DipTab = "Home" | "Ferie/ROL" | "Informazioni" | "Contatti" | "Avvisi" | "Documenti" | "segnalazione" | "timbra" | "turni" | "profilo";

interface Props {
  username: string;
  nome: string;
  mansione?: string;
  ruolo?: string;
  createdTime?: string | null;
  showRoleSwitch: boolean;
  onShowRoleChooser: () => void;
  onLogout: () => void;
}

function fmtDateIt(d: unknown) {
  let value: unknown = d;
  if (d && typeof d === "object" && "start" in (d as any)) value = (d as any).start;
  if (!value || typeof value !== "string") return "—";
  const datePart = value.split("T")[0];
  const parts = datePart.split("-");
  if (parts.length < 3) return "—";
  const [y, m, dd] = parts;
  return `${dd}/${m}/${y}`;
}
function distanzaMetri(lat1: number, lon1: number, lat2: number, lon2: number) {
  const R = 6371000;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
function timbraKey(username: string) { return `senca_timbra_${username}`; }
function salvaTimbraturaLocale(username: string, state: any) {
  try { localStorage.setItem(timbraKey(username), JSON.stringify(state)); } catch {}
}
function pulisciTimbraturaLocale(username: string) {
  try { localStorage.removeItem(timbraKey(username)); } catch {}
}
function caricaTimbraturaLocale(username: string): any {
  try { const raw = localStorage.getItem(timbraKey(username)); return raw ? JSON.parse(raw) : null; } catch { return null; }
}
function oggiISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function soloData(d: any): string {
  if (!d) return "";
  return String(d).slice(0, 10);
}
function calcOreSettimana(timbrature: any[]) {
  const oggi = new Date();
  const lunedi = new Date(oggi);
  lunedi.setDate(oggi.getDate() - (oggi.getDay() === 0 ? 6 : oggi.getDay() - 1));
  const lunediStr = lunedi.toISOString().split("T")[0];
  const oggiStr = oggi.toISOString().split("T")[0];
  return timbrature.filter((t: any) => {
    const d = soloData(t.data);
    return d >= lunediStr && d <= oggiStr;
  }).reduce((acc: number, t: any) => acc + (Number(t.oreTotali) || 0), 0);
}
function calcOreMese(timbrature: any[]) {
  const oggi = new Date();
  const meseStr = `${oggi.getFullYear()}-${String(oggi.getMonth() + 1).padStart(2, "0")}`;
  return timbrature.filter((t: any) => soloData(t.data).startsWith(meseStr)).reduce((acc: number, t: any) => acc + (Number(t.oreTotali) || 0), 0);
}
function calcOrePrevisteMese(turni: any[]) {
  const oggi = new Date();
  const meseStr = `${oggi.getFullYear()}-${String(oggi.getMonth() + 1).padStart(2, "0")}`;
  return turni.filter((t: any) => t.data && String(t.data).startsWith(meseStr)).reduce((acc: number, t: any) => {
    if (!t.oraInizio || !t.oraFine) return acc;
    const [hi, mi] = t.oraInizio.split(":").map(Number);
    const [hf, mf] = t.oraFine.split(":").map(Number);
    const ore = (hf * 60 + mf - hi * 60 - mi) / 60;
    return acc + (ore > 0 ? ore : 0);
  }, 0);
}

const SEG_DEFAULTS = {
  dataEvento: "", areaSede: "", descrizione: "", tipoViolazione: "", origine: "", causa: "",
  testimoni: "", infoAziendali: "No", infoDettaglio: "", datiPersonali: "No", asset: "",
  responsabileAsset: "", misure: "", dataBreach: "No", categoriaDb: "", categorieDati: "",
  quantita: "", interessati: "", danni: ""
};

export default function DipendenteView({ username, nome, mansione, ruolo, createdTime, showRoleSwitch, onShowRoleChooser, onLogout }: Props) {
  const [tab, setTab] = useState<DipTab>("Home");
  const [strutture, setStrutture] = useState<any[]>([]);
  const [turni, setTurni] = useState<any[]>([]);
  const [turniLoading, setTurniLoading] = useState(false);
  const [showPastTurni, setShowPastTurni] = useState(false);
  const [timbrature, setTimbrature] = useState<any[]>([]);
  const [ferieSaldo, setFerieSaldo] = useState<any>(null);
  const [ferieRichieste, setFerieRichieste] = useState<any[]>([]);
  const [comunicazioni, setComunicazioni] = useState<any[]>([]);
  const [comSel, setComSel] = useState<any>(null);
  const [docs, setDocs] = useState<any[]>([]);
  const [docsLoading, setDocsLoading] = useState(false);
  const [firmaBusy, setFirmaBusy] = useState<string | null>(null);
  const [firmaMsg, setFirmaMsg] = useState<{ pageId: string; text: string; ok: boolean } | null>(null);
  const [profilo, setProfilo] = useState<any>(null);
  const [contatti, setContatti] = useState<any[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const [timbraStruttura, setTimbraStruttura] = useState("");
  const [timbratoEntrata, setTimbratoEntrata] = useState<string | null>(null);
  const [timbraEntrataFull, setTimbraEntrataFull] = useState<string | null>(null);
  const [timbraMsg, setTimbraMsg] = useState<{ text: string; type: string } | null>(null);
  const [timbraStrutturaNome, setTimbraStrutturaNome] = useState<string | null>(null);
  const [timbraTurno, setTimbraTurno] = useState<any>(null);
  const [timbraFuoriTurno, setTimbraFuoriTurno] = useState(false);

  const [timbraCausale, setTimbraCausale] = useState(CAUSALE_INGRESSO_DEFAULT);
  const [timbraMotivo, setTimbraMotivo] = useState("");
  const [tbTab, setTbTab] = useState<"timbra" | "registro">("timbra");
  const [tbOra, setTbOra] = useState(() => new Date());
  const [sheet, setSheet] = useState<"ingresso" | "uscita" | null>(null);
  const [sheetCausale, setSheetCausale] = useState("");
  const [sheetMotivo, setSheetMotivo] = useState("");
  const [sheetErr, setSheetErr] = useState("");
  const sheetRef = useRef<HTMLDivElement>(null);

  const [dimOpen, setDimOpen] = useState(false);
  const [dimMsg, setDimMsg] = useState<{ text: string; type: string } | null>(null);
  const [dim, setDim] = useState({ data: "", struttura: "", entrata: "", uscita: "", motivo: "", causaleEntrata: CAUSALE_INGRESSO_DEFAULT, causaleUscita: CAUSALE_USCITA_DEFAULT });

  const [ferieForm, setFerieForm] = useState<"Ferie" | "ROL" | null>(null);
  const [ferieInput, setFerieInput] = useState({ inizio: "", fine: "", ore: "", note: "" });

  const [segInviata, setSegInviata] = useState(false);
  const [seg, setSeg] = useState({ ...SEG_DEFAULTS });
  const [segBusy, setSegBusy] = useState(false);

  const [ticketOpen, setTicketOpen] = useState(false);
  const [ticket, setTicket] = useState({ titolo: "", categoria: "Problema", descrizione: "" });
  const [ticketBusy, setTicketBusy] = useState(false);
  const [ticketMsg, setTicketMsg] = useState<string | null>(null);

  const firstName = (nome || "").split(" ")[0] || "utente";
  const nUnread = comunicazioni.filter((c: any) => !c.letto).length;

  // Filtra le comunicazioni scartando quelle inviate prima della creazione
  // dell'utenza — un dipendente non deve vedere avvisi storici antecedenti
  // al proprio accesso all'app.
  function loadComunicazioni(prof: any) {
    ProxyApi.comunicazioniLista({ username, struttura: prof?.struttura || "", ruolo: prof?.mansione || ruolo || "" }).then(r => {
      let list = (Array.isArray(r) ? r : []).map((item: any) => ({ ...item, id: item.id || item.pageId || "" }));
      if (createdTime) {
        const soglia = new Date(createdTime).getTime();
        list = list.filter((c: any) => {
          const invio = c.dataInvio ? new Date(c.dataInvio).getTime() : null;
          return invio === null || isNaN(invio) || invio >= soglia;
        });
      }
      setComunicazioni(list);
    });
  }

  function loadAll() {
    ProxyApi.strutture().then(r => setStrutture(Array.isArray(r) ? r : []));
    ProxyApi.timbratureRead(username).then(r => setTimbrature(Array.isArray(r) ? r : []));
    ProxyApi.ferieSaldo(username).then(r => setFerieSaldo(r));
    ProxyApi.ferieLettura(username).then(r => setFerieRichieste(Array.isArray(r) ? r : []));
    ProxyApi.profilo(username).then(r => { setProfilo(r); loadComunicazioni(r); });
    ProxyApi.contatti().then(r => setContatti(Array.isArray(r) ? r : []));
    loadTurni();
    loadDocs();
  }
  function loadTurni() {
    setTurniLoading(true);
    ProxyApi.turniRead(nome).then(r => { setTurni(Array.isArray(r) ? r : []); setTurniLoading(false); });
  }
  function loadDocs() {
    setDocsLoading(true);
    // Lettura diretta dal backend (porta anche stato firma e pageId); se non
    // disponibile si ripiega sul vecchio elenco via n8n, in sola lettura.
    MieiDocumentiApi.list()
      .catch(() => ProxyApi.documentiLista({ username }))
      .then(r => { setDocs(Array.isArray(r) ? r : []); setDocsLoading(false); })
      .catch(() => { setDocs([]); setDocsLoading(false); });
  }
  function caricaFirmato(pageId: string, e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 14 * 1024 * 1024) { setFirmaMsg({ pageId, text: "⚠️ File troppo grande (max 14MB).", ok: false }); return; }
    const reader = new FileReader();
    reader.onload = async () => {
      setFirmaBusy(pageId);
      setFirmaMsg(null);
      try {
        await MieiDocumentiApi.caricaFirmato(pageId, String(reader.result), file.name, file.type || "application/octet-stream");
        setFirmaMsg({ pageId, text: "✅ Documento firmato inviato: ora è in attesa di verifica.", ok: true });
        loadDocs();
      } catch (err: any) {
        setFirmaMsg({ pageId, text: `❌ ${err?.message || "Invio non riuscito."}`, ok: false });
      } finally {
        setFirmaBusy(null);
      }
    };
    reader.onerror = () => setFirmaMsg({ pageId, text: "❌ Lettura del file non riuscita.", ok: false });
    reader.readAsDataURL(file);
  }

  useEffect(() => {
    loadAll();
    const saved = caricaTimbraturaLocale(username);
    if (saved && saved.timbratoEntrata) {
      setTimbratoEntrata(saved.timbratoEntrata);
      setTimbraEntrataFull(saved.timbraEntrataFull);
      setTimbraStruttura(saved.timbraStruttura || "");
      setTimbraStrutturaNome(saved.timbraStrutturaNome || null);
      setTimbraTurno(saved.timbraTurno || null);
      setTimbraFuoriTurno(!!saved.timbraFuoriTurno);
      setTimbraCausale(saved.timbraCausale || CAUSALE_INGRESSO_DEFAULT);
      setTimbraMotivo(saved.timbraMotivo || "");
      setTimbraMsg({ text: `🔵 Hai un'entrata in corso dalle ${saved.timbratoEntrata}. Ricordati di timbrare l'uscita.`, type: "warn" });
    }
  }, [username, nome]);

  // Orologio della sezione Timbratura: aggiornato ogni secondo solo mentre la sezione è aperta.
  useEffect(() => {
    if (tab !== "timbra") return;
    setTbOra(new Date());
    const id = setInterval(() => setTbOra(new Date()), 1000);
    return () => clearInterval(id);
  }, [tab]);

  // Pannello causale: Esc per chiudere e focus sul campo selezionato all'apertura.
  useEffect(() => {
    if (!sheet) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setSheet(null); };
    document.addEventListener("keydown", onKey);
    sheetRef.current?.querySelector<HTMLInputElement>("input[type=radio]:checked")?.focus();
    return () => document.removeEventListener("keydown", onKey);
  }, [sheet]);

  function apriSheet(tipo: "ingresso" | "uscita") {
    setSheetCausale(tipo === "ingresso" ? CAUSALE_INGRESSO_DEFAULT : CAUSALE_USCITA_DEFAULT);
    setSheetMotivo(""); setSheetErr(""); setSheet(tipo);
  }
  function confermaSheet() {
    if (!sheet) return;
    const elenco = sheet === "ingresso" ? CAUSALI_INGRESSO : CAUSALI_USCITA;
    const c = trovaCausale(elenco, sheetCausale);
    if (!c) return;
    if (c.richiedeMotivo && !sheetMotivo.trim()) { setSheetErr("Per questa causale il motivo è obbligatorio."); return; }
    const motivo = sheetMotivo.trim();
    const tipo = sheet;
    setSheet(null);
    if (tipo === "ingresso") doTimbraEntrata(c.codice, motivo); else doTimbraUscita(c.codice, motivo);
  }

  function doRefresh() {
    setRefreshing(true);
    if (tab === "Ferie/ROL") { ProxyApi.ferieSaldo(username).then(setFerieSaldo); ProxyApi.ferieLettura(username).then(r => setFerieRichieste(Array.isArray(r) ? r : [])); }
    else if (tab === "Documenti") loadDocs();
    else if (tab === "Avvisi") loadComunicazioni(profilo);
    else if (tab === "turni") loadTurni();
    else if (tab === "timbra") ProxyApi.timbratureRead(username).then(r => setTimbrature(Array.isArray(r) ? r : []));
    else if (tab === "Home" || tab === "Informazioni") { loadTurni(); ProxyApi.timbratureRead(username).then(r => setTimbrature(Array.isArray(r) ? r : [])); }
    else if (tab === "profilo" || tab === "Contatti") { ProxyApi.profilo(username).then(setProfilo); ProxyApi.contatti().then(r => setContatti(Array.isArray(r) ? r : [])); }
    else ProxyApi.profilo(username).then(setProfilo);
    setTimeout(() => setRefreshing(false), 1000);
  }

  async function doTimbraEntrata(causale: string, motivo: string) {
    if (!timbraStruttura) { setTimbraMsg({ text: "⚠️ Seleziona una struttura prima di timbrare.", type: "warn" }); return; }
    const strut = strutture.find((s: any) => s.id === timbraStruttura);
    if (!strut) return;

    const now = new Date();
    const oggi = now.toISOString().split("T")[0];
    const turniOggi = turni.filter((t: any) => t.data === oggi);
    const minutiAttuali = now.getHours() * 60 + now.getMinutes();
    let turnoValido: any = null;
    let fuoriTurno = false;

    if (turniOggi.length > 0) {
      for (const t of turniOggi) {
        if (!t.oraInizio) continue;
        const [hi, mi] = t.oraInizio.split(":");
        const minutiInizio = parseInt(hi) * 60 + (parseInt(mi) || 0);
        let minutiFine = minutiInizio + 480;
        if (t.oraFine) {
          const [hf, mf] = t.oraFine.split(":");
          minutiFine = parseInt(hf) * 60 + (parseInt(mf) || 0);
        }
        if (minutiFine <= minutiInizio) minutiFine += 1440;
        const lo = minutiInizio - 29, hiLim = minutiFine + 29;
        if ((minutiAttuali >= lo && minutiAttuali <= hiLim) || (minutiAttuali + 1440 >= lo && minutiAttuali + 1440 <= hiLim)) { turnoValido = t; break; }
      }
      if (!turnoValido) fuoriTurno = true;
    } else {
      fuoriTurno = true;
    }

    if (fuoriTurno) {
      setTimbraFuoriTurno(true);
      setTimbraMsg({ text: "⚠️ Attenzione: stai timbrando fuori dal tuo turno previsto. Il turno dovrà essere approvato dall'ufficio del personale.", type: "warn" });
    } else {
      setTimbraFuoriTurno(false);
      setTimbraTurno(turnoValido);
    }

    if (!navigator.geolocation) { setTimbraMsg({ text: "❌ Il GPS non è disponibile su questo dispositivo.", type: "err" }); return; }
    setTimbraMsg({ text: "📡 Rilevamento posizione GPS...", type: "warn" });
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const dist = distanzaMetri(pos.coords.latitude, pos.coords.longitude, strut.lat, strut.lng);
        if (dist > strut.raggio) { setTimbraMsg({ text: `❌ GPS non autorizzato. Sei a ${Math.round(dist)}m dalla struttura (max ${strut.raggio}m).`, type: "err" }); return; }
        const n2 = new Date();
        const ora = `${String(n2.getHours()).padStart(2, "0")}:${String(n2.getMinutes()).padStart(2, "0")}`;
        setTimbratoEntrata(ora);
        setTimbraEntrataFull(n2.toISOString());
        setTimbraStrutturaNome(strut.nome);
        setTimbraCausale(causale);
        setTimbraMotivo(motivo);
        setTimbraMsg({ text: `✅ Entrata registrata alle ${ora} — sei a ${Math.round(dist)}m dalla struttura.`, type: "ok" });
        salvaTimbraturaLocale(username, {
          timbratoEntrata: ora, timbraEntrataFull: n2.toISOString(),
          timbraStruttura, timbraStrutturaNome: strut.nome,
          timbraTurno: turnoValido, timbraFuoriTurno: fuoriTurno,
          timbraCausale: causale, timbraMotivo: motivo
        });
      },
      () => setTimbraMsg({ text: "❌ Impossibile rilevare la posizione GPS. Controlla i permessi.", type: "err" }),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  async function doTimbraUscita(causaleUscita: string, motivoUscita: string) {
    if (!timbratoEntrata || !timbraEntrataFull) return;
    const strut = strutture.find((s: any) => s.id === timbraStruttura);
    if (!strut) return;
    setTimbraMsg({ text: "📡 Rilevamento posizione GPS...", type: "warn" });
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const dist = distanzaMetri(pos.coords.latitude, pos.coords.longitude, strut.lat, strut.lng);
        if (dist > strut.raggio) { setTimbraMsg({ text: `❌ GPS non autorizzato per l'uscita. Sei a ${Math.round(dist)}m.`, type: "err" }); return; }
        const now = new Date();
        const ora = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
        const oggi = now.toISOString().split("T")[0];
        const oreTotali = Math.round((now.getTime() - new Date(timbraEntrataFull).getTime()) / 36000) / 100;
        setTimbraMsg({ text: "⏳ Salvataggio in corso...", type: "warn" });
        const cIng = trovaCausale(CAUSALI_INGRESSO, timbraCausale);
        const cUsc = trovaCausale(CAUSALI_USCITA, causaleUscita);
        const serveApprovazioneCausale = !!(cIng?.richiedeApprovazione || cUsc?.richiedeApprovazione);
        const note = `Ingresso: ${descriviCausale(cIng, timbraMotivo)} · Uscita: ${descriviCausale(cUsc, motivoUscita)}`;
        try {
          await ProxyApi.timbra({
            nome, username, struttura: timbraStrutturaNome || strut.nome, data: oggi,
            oraEntrata: timbratoEntrata, oraUscita: ora, oreTotali,
            stato: timbraFuoriTurno ? "Fuori turno" : serveApprovazioneCausale ? "Causale da approvare" : "Regolare",
            approvazione: timbraFuoriTurno || serveApprovazioneCausale ? "Necessaria approvazione" : "Regolare",
            turno: timbraTurno ? timbraTurno.tipo : "",
            causaleEntrata: cIng?.etichetta || "", motivoEntrata: timbraMotivo,
            causaleUscita: cUsc?.etichetta || "", motivoUscita,
            note,
            lat: pos.coords.latitude, lng: pos.coords.longitude
          });
          setTimbraMsg({ text: `✅ Uscita registrata alle ${ora}. Ore lavorate: ${oreTotali.toFixed(2)}h`, type: "ok" });
          setTimbratoEntrata(null); setTimbraEntrataFull(null);
          setTimbraCausale(CAUSALE_INGRESSO_DEFAULT); setTimbraMotivo("");
          pulisciTimbraturaLocale(username);
          ProxyApi.timbratureRead(username).then(r => setTimbrature(Array.isArray(r) ? r : []));
        } catch {
          setTimbraMsg({ text: "⚠️ Errore nel salvataggio dell'uscita. L'entrata resta attiva: riprova a timbrare l'uscita.", type: "warn" });
        }
      },
      () => setTimbraMsg({ text: "❌ Impossibile rilevare la posizione GPS.", type: "err" }),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  function setDimField<K extends keyof typeof dim>(k: K, v: string) { setDim(d => ({ ...d, [k]: v })); }
  async function inviaTimbraturaDimenticata() {
    if (!dim.data || !dim.struttura || !dim.entrata || !dim.uscita) {
      setDimMsg({ text: "⚠️ Compila data, struttura, ora entrata e ora uscita.", type: "err" });
      return;
    }
    const [he, me] = dim.entrata.split(":").map(Number);
    const [hu, mu0] = dim.uscita.split(":").map(Number);
    const minEntrata = he * 60 + me;
    let minUscita = hu * 60 + mu0;
    if (minUscita <= minEntrata) minUscita += 1440;
    const oreTotali = Math.round((minUscita - minEntrata) / 60 * 100) / 100;

    const ora = new Date();
    const entrataDt = new Date(`${dim.data}T${dim.entrata}:00`);
    const uscitaDt = new Date(entrataDt.getTime() + (minUscita - minEntrata) * 60000);
    if (entrataDt > ora) { setDimMsg({ text: "⚠️ L'orario di entrata non può essere nel futuro.", type: "err" }); return; }
    if (uscitaDt > ora) { setDimMsg({ text: "⚠️ Non puoi registrare un'uscita nel futuro: il turno non è ancora terminato.", type: "err" }); return; }

    const cIng = trovaCausale(CAUSALI_INGRESSO, dim.causaleEntrata);
    const cUsc = trovaCausale(CAUSALI_USCITA, dim.causaleUscita);
    if ((cIng?.richiedeMotivo || cUsc?.richiedeMotivo) && !dim.motivo.trim()) {
      setDimMsg({ text: "⚠️ Per la causale scelta il motivo è obbligatorio.", type: "err" });
      return;
    }
    const motivo = dim.motivo.trim();
    const note = `Ingresso: ${descriviCausale(cIng, "")} · Uscita: ${descriviCausale(cUsc, "")} · Timbratura dimenticata${motivo ? ` - ${motivo}` : ""}`;

    setDimMsg({ text: "⏳ Invio in corso...", type: "warn" });
    try {
      await ProxyApi.timbra({
        nome, username, struttura: dim.struttura, data: dim.data,
        oraEntrata: dim.entrata, oraUscita: dim.uscita, oreTotali,
        stato: "Dimenticata", approvazione: "Necessaria approvazione", turno: "",
        causaleEntrata: cIng?.etichetta || "", causaleUscita: cUsc?.etichetta || "", motivoEntrata: motivo, motivoUscita: motivo,
        note,
        lat: null, lng: null
      });
      setDimOpen(false); setDimMsg(null);
      setDim({ data: "", struttura: "", entrata: "", uscita: "", motivo: "", causaleEntrata: CAUSALE_INGRESSO_DEFAULT, causaleUscita: CAUSALE_USCITA_DEFAULT });
      setTimbraMsg({ text: "✅ Timbratura inviata. In attesa di approvazione dell'ufficio del personale.", type: "ok" });
      ProxyApi.timbratureRead(username).then(r => setTimbrature(Array.isArray(r) ? r : []));
    } catch {
      setDimMsg({ text: "⚠️ Errore nell'invio. Riprova.", type: "err" });
    }
  }

  function setSegField<K extends keyof typeof SEG_DEFAULTS>(k: K, v: string) { setSeg(s => ({ ...s, [k]: v })); }
  async function inviaSegnalazione() {
    if (!seg.dataEvento || !seg.descrizione.trim() || !seg.tipoViolazione.trim()) {
      alert("Compila i campi obbligatori: data evento, descrizione, tipo di violazione.");
      return;
    }
    setSegBusy(true);
    await ProxyApi.segnalazione({
      numeroEvento: `AUTO-${Date.now()}`, ...seg, username, nome,
      areaSede: seg.areaSede || profilo?.struttura || ""
    });
    setSegBusy(false);
    setSegInviata(true);
    setSeg({ ...SEG_DEFAULTS });
  }

  async function submitTicket() {
    if (!ticket.titolo.trim() || !ticket.descrizione.trim()) { setTicketMsg("⚠️ Compila titolo e descrizione."); return; }
    setTicketBusy(true);
    setTicketMsg("⏳ Invio...");
    await ProxyApi.appTicket({ ...ticket, username, nome, ruolo: ruolo || "" });
    setTicketBusy(false);
    setTicketOpen(false);
    setTicket({ titolo: "", categoria: "Problema", descrizione: "" });
    alert("Segnalazione inviata. Grazie!");
  }

  const oggi = new Date().toISOString().split("T")[0];
  const turniFuturi = turni.filter((t: any) => t.data >= oggi).sort((a: any, b: any) => (a.data < b.data ? -1 : 1));
  const turniPassati = turni.filter((t: any) => t.data < oggi).sort((a: any, b: any) => (a.data > b.data ? -1 : 1));
  const prossimoTurno = turniFuturi[0];

  const oreSettimana = calcOreSettimana(timbrature);
  const oreMese = calcOreMese(timbrature);
  const orePreviste = calcOrePrevisteMese(turni);
  const oreResidue = Math.max(0, orePreviste - oreMese);

  const contattiPerStruttura: Record<string, any[]> = {};
  contatti.forEach((c: any) => {
    const s = c.struttura || "Tutte le strutture";
    if (!contattiPerStruttura[s]) contattiPerStruttura[s] = [];
    contattiPerStruttura[s].push(c);
  });

  function RefreshWheel() {
    return (
      <button onClick={doRefresh} aria-label="Aggiorna" style={{ background: "var(--white)", border: "1.5px solid var(--cyan-light)", borderRadius: "50%", width: 34, height: 34, minWidth: 34, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", padding: 0 }}>
        <svg viewBox="0 0 24 24" width={16} height={16} fill="none" stroke="var(--teal)" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" style={refreshing ? { animation: "spin 0.9s linear infinite", transformOrigin: "50% 50%" } : undefined}>
          <path d="M23 4v6h-6" /><path d="M1 20v-6h6" /><path d="M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15" />
        </svg>
      </button>
    );
  }

  const navTabItems: { id: DipTab; label: string }[] = [
    { id: "Home", label: "Home" },
    { id: "Ferie/ROL", label: "Ferie/ROL" },
    { id: "Informazioni", label: "Informazioni" },
  ];
  const bottomNavItems: { tab: DipTab; label: string; icon: keyof typeof NavIcons }[] = [
    { tab: "Home", label: "Home", icon: "home" },
    { tab: "timbra", label: "Timbra", icon: "timbra" },
    { tab: "turni", label: "Turni", icon: "turni" },
    { tab: "profilo", label: "Profilo", icon: "profilo" },
  ];

  return (
    <div className="app-screen">
      <div className="app-header">
        <div className="app-greeting">Buongiorno,<br />{firstName}</div>
        <div style={{ display: "flex", alignItems: "center", gap: "0.6rem" }}>
          <div onClick={() => { setTab("Avvisi"); setComSel(null); }} title="Comunicazioni" style={{ position: "relative", cursor: "pointer", color: "var(--teal)", display: "flex", alignItems: "center" }}>
            <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 8a6 6 0 00-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 01-3.46 0"/></svg>
            {nUnread > 0 && <span className="nav-badge" style={{ position: "absolute", top: -5, right: -7 }}>{nUnread}</span>}
          </div>
          {(mansione || profilo?.mansione) && <div style={{ fontSize: 12, fontWeight: 700, color: "var(--teal)" }}>{mansione || profilo?.mansione}</div>}
          <div className="app-logo" style={{ cursor: "pointer" }} onClick={() => setTab("Contatti")} title="Contatti utili"><Logo /></div>
        </div>
      </div>

      {tab !== "Contatti" ? (
        <div style={{ padding: "0 1rem" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
            <div className="nav-tabs" style={{ flex: 1 }}>
              {navTabItems.map(n => (
                <div key={n.id} className={`nav-tab ${tab === n.id ? "active" : "inactive"}`} onClick={() => setTab(n.id)}>{n.label}</div>
              ))}
            </div>
            <RefreshWheel />
          </div>
        </div>
      ) : (
        <div style={{ padding: "0.5rem 1rem", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <button onClick={() => setTab("Home")} style={{ background: "none", border: "none", fontSize: 14, fontWeight: 800, color: "var(--teal)", cursor: "pointer", fontFamily: "Satoshi,sans-serif" }}>← Torna alla home</button>
          <RefreshWheel />
        </div>
      )}

      <div className="app-content">
        <RoleSwitchMini visible={showRoleSwitch} onClick={onShowRoleChooser} />

        {tab === "Home" && (
          <div>
            <div className="timbra-card-big" style={{ cursor: "pointer" }} onClick={() => setTab("timbra")}>
              <div className="timbra-card-big-orb"></div>
              <div className="timbra-card-big-title">Timbra</div>
              <div className="timbra-card-big-sub">Entrata - uscita</div>
            </div>
            <div className="dip-half-cards">
              <div className="dip-half-card" style={{ background: "var(--cyan)", cursor: "pointer" }} onClick={() => setTab("turni")}>
                <div className="dip-half-orb"></div>
                <div className="dip-half-label">I miei</div>
                <div className="dip-half-value">Turni</div>
              </div>
              <div className="dip-half-card" style={{ background: "var(--teal)", cursor: "pointer" }} onClick={() => setTab("profilo")}>
                <div className="dip-half-orb"></div>
                <div className="dip-half-label">Il mio</div>
                <div className="dip-half-value">Profilo</div>
              </div>
            </div>
            <div className="timbra-card-big" style={{ background: "var(--teal-dark)", minHeight: 90, cursor: "pointer" }} onClick={() => setTab("Documenti")}>
              <div className="timbra-card-big-orb"></div>
              <div className="timbra-card-big-title" style={{ fontSize: 22 }}>📄 Documenti</div>
              <div className="timbra-card-big-sub">Contratti · Buste paga · Certificati</div>
            </div>
          </div>
        )}

        {tab === "Informazioni" && (
          <div>
            <div className="stat-card">
              <div className="stat-card-orb"></div>
              <div className="stat-label">Ore lavorate questa settimana</div>
              <div className="stat-number">{oreSettimana.toFixed(1)}</div>
              <div className="stat-sub">{oreMese.toFixed(1)} ore questo mese</div>
            </div>
            <div className="stat-card" style={{ background: "var(--cyan)" }}>
              <div className="stat-card-orb"></div>
              <div className="stat-label">Ore residue questo mese</div>
              <div className="stat-number">{oreResidue.toFixed(1)}</div>
              <div className="stat-sub">{orePreviste.toFixed(1)} ore previste totali</div>
            </div>
            <div className="stat-card" style={{ background: "var(--coral)" }}>
              <div className="stat-card-orb"></div>
              <div className="stat-label">Prossimo turno</div>
              {prossimoTurno ? (
                <>
                  <div className="stat-number" style={{ fontSize: 28 }}>{fmtDateIt(prossimoTurno.data)}</div>
                  <div className="stat-sub">{prossimoTurno.tipo} · {prossimoTurno.oraInizio} — {prossimoTurno.oraFine} · {prossimoTurno.struttura}</div>
                </>
              ) : (
                <>
                  <div className="stat-number" style={{ fontSize: 28 }}>—</div>
                  <div className="stat-sub">Nessun turno programmato</div>
                </>
              )}
            </div>
          </div>
        )}

        {tab === "Contatti" && (
          <div>
            {contatti.length === 0 ? (
              <div className="timbra-card"><div style={{ textAlign: "center", padding: "1rem", color: "var(--text-light)", fontWeight: 700 }}>Caricamento contatti...</div></div>
            ) : (
              <>
                <div className="section-label"><div className="section-title">Contatti utili</div></div>
                {Object.entries(contattiPerStruttura).map(([struttura, lista]) => (
                  <div key={struttura}>
                    {struttura !== "Tutte le strutture" && (
                      <div style={{ fontSize: 12, fontWeight: 800, color: "var(--text-light)", textTransform: "uppercase", letterSpacing: 0.5, margin: "1rem 0 0.5rem" }}>{struttura}</div>
                    )}
                    <div className="ana-card" style={{ marginBottom: "0.75rem" }}>
                      {lista.map((c: any, i: number) => (
                        <div key={i} style={{ padding: "1rem", borderBottom: "1px solid var(--bg)" }}>
                          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "0.5rem" }}>
                            <div>
                              <div style={{ fontSize: 15, fontWeight: 800, color: "var(--text-dark)" }}>{c.nome}</div>
                              <div style={{ fontSize: 12, color: "var(--text-light)", fontWeight: 600 }}>{c.ruolo || ""}</div>
                            </div>
                            <div style={{ display: "flex", gap: "0.5rem" }}>
                              {c.email && <a href={`mailto:${c.email}`} style={{ width: 36, height: 36, background: "var(--teal)", borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", textDecoration: "none", fontSize: 16 }}>✉️</a>}
                              {c.telefono && <a href={`tel:${c.telefono}`} style={{ width: 36, height: 36, background: "var(--cyan)", borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", textDecoration: "none", fontSize: 16 }}>📞</a>}
                            </div>
                          </div>
                          {c.email && <div style={{ fontSize: 12, color: "var(--teal)", fontWeight: 600 }}>{c.email}</div>}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </>
            )}
          </div>
        )}

        {tab === "timbra" && (() => {
          const giorniSett = ["domenica", "lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabato"];
          const mesi = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];
          const dataEstesa = `${giorniSett[tbOra.getDay()]}, ${tbOra.getDate()} ${mesi[tbOra.getMonth()]} ${tbOra.getFullYear()}`;
          const oraStr = `${String(tbOra.getHours()).padStart(2, "0")}:${String(tbOra.getMinutes()).padStart(2, "0")}`;
          const elencoSheet = sheet === "uscita" ? CAUSALI_USCITA : CAUSALI_INGRESSO;
          const causaleSheet = trovaCausale(elencoSheet, sheetCausale);
          const causaleInCorso = trovaCausale(CAUSALI_INGRESSO, timbraCausale);
          const registro = timbrature.slice().sort((a: any, b: any) => (soloData(a.data) > soloData(b.data) ? -1 : soloData(a.data) < soloData(b.data) ? 1 : 0)).slice(0, 30);
          const giorni: { data: string; items: any[] }[] = [];
          registro.forEach((tb: any) => {
            const d = soloData(tb.data);
            const g = giorni.find(x => x.data === d);
            if (g) g.items.push(tb); else giorni.push({ data: d, items: [tb] });
          });
          return (
          <div>
            <div className="tb-tabs" role="tablist">
              <button role="tab" aria-selected={tbTab === "timbra"} className={`tb-tab${tbTab === "timbra" ? " active" : ""}`} onClick={() => setTbTab("timbra")}>TIMBRA</button>
              <button role="tab" aria-selected={tbTab === "registro"} className={`tb-tab${tbTab === "registro" ? " active" : ""}`} onClick={() => setTbTab("registro")}>REGISTRO</button>
            </div>

            {tbTab === "timbra" && (
              <>
                <div className="tb-clock">
                  <div className="tb-clock-icon">{TimbraIcons.orologio}</div>
                  <div>
                    <div className="tb-clock-azienda">Senca Senior Care Srl</div>
                    <div className="tb-clock-data">{dataEstesa}</div>
                    <div className="tb-clock-ora">{oraStr}</div>
                  </div>
                </div>

                <label className="tb-field-label" htmlFor="tb-struttura">Struttura</label>
                <select id="tb-struttura" className="struttura-select" value={timbraStruttura} disabled={!!timbratoEntrata} onChange={e => setTimbraStruttura(e.target.value)}>
                  {strutture.length === 0
                    ? <option value="">⏳ Caricamento strutture...</option>
                    : <>
                      <option value="">-- Seleziona struttura --</option>
                      {strutture.map((s: any) => <option key={s.id} value={s.id}>{s.nome}</option>)}
                    </>
                  }
                </select>

                {timbratoEntrata && (
                  <div className="tb-servizio">
                    In servizio dalle {timbratoEntrata} · {timbraStrutturaNome || "—"} · {causaleInCorso?.etichetta || "—"}
                  </div>
                )}

                <div className="tb-section">
                  <div className="tb-section-head">{TimbraIcons.chevronGiu}<span>Presenze</span></div>
                  <button className="tb-row" disabled={!!timbratoEntrata} onClick={() => {
                    if (!timbraStruttura) { setTimbraMsg({ text: "⚠️ Seleziona una struttura prima di timbrare.", type: "warn" }); return; }
                    apriSheet("ingresso");
                  }}>
                    <span className="tb-row-icon ingresso">{TimbraIcons.ingresso}</span>
                    <span className="tb-row-label">Ingresso</span>
                    <span className="tb-row-chev">{TimbraIcons.chevron}</span>
                  </button>
                  <button className="tb-row" disabled={!timbratoEntrata} onClick={() => apriSheet("uscita")}>
                    <span className="tb-row-icon uscita">{TimbraIcons.uscita}</span>
                    <span className="tb-row-label">Uscita</span>
                    <span className="tb-row-chev">{TimbraIcons.chevron}</span>
                  </button>
                  <button className="tb-row" onClick={() => { setDimOpen(true); setDimMsg(null); setDim({ data: oggiISO(), struttura: "", entrata: "", uscita: "", motivo: "", causaleEntrata: CAUSALE_INGRESSO_DEFAULT, causaleUscita: CAUSALE_USCITA_DEFAULT }); }}>
                    <span className="tb-row-icon dim">{TimbraIcons.dimenticata}</span>
                    <span className="tb-row-label">Timbratura dimenticata</span>
                    <span className="tb-row-chev">{TimbraIcons.chevron}</span>
                  </button>
                </div>

                {timbraMsg && <div className={`timbra-status ${timbraMsg.type}`} role="status">{timbraMsg.text}</div>}

                {dimOpen && (
                  <div className="timbra-card" style={{ marginTop: "0.75rem" }}>
                    <div className="timbra-title">Timbratura dimenticata</div>
                    <div style={{ fontSize: 12, color: "var(--text-light)", fontWeight: 700, marginBottom: "0.75rem" }}>Inserisci gli orari reali. La timbratura verrà inviata all'ufficio del personale per l'approvazione.</div>
                    <label className="dim-lbl">Data</label>
                    <input type="date" className="dim-in" max={oggiISO()} value={dim.data} onChange={e => setDimField("data", e.target.value)} />
                    <label className="dim-lbl">Struttura</label>
                    <select className="dim-in" value={dim.struttura} onChange={e => setDimField("struttura", e.target.value)}>
                      <option value="">-- Seleziona struttura --</option>
                      {strutture.map((s: any) => <option key={s.id} value={s.nome}>{s.nome}</option>)}
                    </select>
                    <div style={{ display: "flex", gap: "0.5rem" }}>
                      <div style={{ flex: 1 }}><label className="dim-lbl">Ora entrata</label><input type="time" className="dim-in" value={dim.entrata} onChange={e => setDimField("entrata", e.target.value)} /></div>
                      <div style={{ flex: 1 }}><label className="dim-lbl">Ora uscita</label><input type="time" className="dim-in" value={dim.uscita} onChange={e => setDimField("uscita", e.target.value)} /></div>
                    </div>
                    <label className="dim-lbl">Causale ingresso</label>
                    <select className="dim-in" value={dim.causaleEntrata} onChange={e => setDimField("causaleEntrata", e.target.value)}>
                      {CAUSALI_INGRESSO.map(c => <option key={c.codice} value={c.codice}>{c.etichetta}</option>)}
                    </select>
                    <label className="dim-lbl">Causale uscita</label>
                    <select className="dim-in" value={dim.causaleUscita} onChange={e => setDimField("causaleUscita", e.target.value)}>
                      {CAUSALI_USCITA.map(c => <option key={c.codice} value={c.codice}>{c.etichetta}</option>)}
                    </select>
                    <label className="dim-lbl">Motivo{(trovaCausale(CAUSALI_INGRESSO, dim.causaleEntrata)?.richiedeMotivo || trovaCausale(CAUSALI_USCITA, dim.causaleUscita)?.richiedeMotivo) ? " (obbligatorio)" : " (facoltativo)"}</label>
                    <input type="text" className="dim-in" maxLength={MOTIVO_MAX} placeholder="Es. dimenticanza, problema GPS..." value={dim.motivo} onChange={e => setDimField("motivo", e.target.value)} />
                    {dimMsg && <div className={`timbra-status ${dimMsg.type}`}>{dimMsg.text}</div>}
                    <button className="timbra-btn entrata" style={{ marginTop: "0.5rem" }} onClick={inviaTimbraturaDimenticata}>📤 Invia per approvazione</button>
                    <button className="dim-cancel" onClick={() => { setDimOpen(false); setDimMsg(null); }}>Annulla</button>
                  </div>
                )}
              </>
            )}

            {tbTab === "registro" && (
              <>
                {giorni.length === 0
                  ? <div className="tb-vuoto">Nessuna timbratura recente</div>
                  : giorni.map(g => (
                    <div key={g.data}>
                      <div className="tb-giorno">{fmtDateIt(g.data)}</div>
                      {g.items.map((tb: any, i: number) => {
                        const isRifiutata = tb.approvazione === "Rifiutata" || tb.approvazione === "Rifiutato";
                        const appBg = tb.approvazione === "Necessaria approvazione" ? "#FEF3CD" : isRifiutata ? "#FCE4E4" : "#D5F0E0";
                        const appCol = tb.approvazione === "Necessaria approvazione" ? "#7A5800" : isRifiutata ? "#7A1A1A" : "#1A6B3A";
                        const appLabel = tb.approvazione === "Necessaria approvazione" ? "⏳ In attesa di approvazione" : tb.approvazione === "Approvata" ? "✅ Approvata" : isRifiutata ? "❌ Rifiutato" : "✅ Regolare";
                        const daNote = causaliDaNote(tb.note);
                        const cEnt = tb.causaleEntrata || daNote?.entrata || "";
                        const cUsc = tb.causaleUscita || daNote?.uscita || "";
                        return (
                          <div className="tb-reg-card" key={i}>
                            <div className="tb-reg-main">
                              <div className="tb-reg-orari">{tb.oraEntrata || "—"} → {tb.oraUscita || "—"}</div>
                              <div className="tb-reg-meta">{tb.struttura || "—"}</div>
                              {(cEnt || cUsc) && <div className="tb-reg-causali">{cEnt && <>Ingresso: {cEnt}</>}{cEnt && cUsc && " · "}{cUsc && <>Uscita: {cUsc}</>}</div>}
                              <div className="tb-badge" style={{ background: appBg, color: appCol }}>{appLabel}</div>
                            </div>
                            <div className="tb-reg-ore">{tb.oreTotali > 0 ? `${Number(tb.oreTotali).toFixed(2)}h` : "—"}</div>
                          </div>
                        );
                      })}
                    </div>
                  ))}
                <button className="tb-aggiorna" onClick={() => ProxyApi.timbratureRead(username).then(r => setTimbrature(Array.isArray(r) ? r : []))}>Aggiorna</button>
              </>
            )}

            {sheet && (
              <div className="tb-overlay" onClick={() => setSheet(null)}>
                <div className="tb-sheet" ref={sheetRef} role="dialog" aria-modal="true" aria-labelledby="tb-sheet-titolo" onClick={e => e.stopPropagation()}>
                  <div className="tb-sheet-title" id="tb-sheet-titolo">{sheet === "ingresso" ? "Causale ingresso" : "Causale uscita"}</div>
                  <div role="radiogroup" aria-labelledby="tb-sheet-titolo">
                    {elencoSheet.map(c => (
                      <label className="tb-causale" key={c.codice}>
                        <input type="radio" name="tb-causale" value={c.codice} checked={sheetCausale === c.codice} onChange={() => { setSheetCausale(c.codice); setSheetErr(""); }} />
                        <span>{c.etichetta}</span>
                      </label>
                    ))}
                  </div>
                  <input type="text" className="tb-motivo" maxLength={MOTIVO_MAX} aria-label="Motivo" placeholder={causaleSheet?.richiedeMotivo ? "Motivo (obbligatorio)" : "Motivo (facoltativo)"} value={sheetMotivo} onChange={e => { setSheetMotivo(e.target.value); setSheetErr(""); }} />
                  {causaleSheet?.richiedeApprovazione && <div style={{ fontSize: 12, color: "#7A5800", fontWeight: 700, marginTop: 6 }}>Questa causale richiede l'approvazione dell'ufficio del personale.</div>}
                  {sheetErr && <div className="tb-sheet-err" role="alert">{sheetErr}</div>}
                  <div className="tb-sheet-actions">
                    <button className="tb-annulla" onClick={() => setSheet(null)}>Annulla</button>
                    <button className={`timbra-btn ${sheet === "ingresso" ? "entrata" : "uscita"}`} onClick={confermaSheet}>{sheet === "ingresso" ? "Conferma ingresso" : "Conferma uscita"}</button>
                  </div>
                </div>
              </div>
            )}
          </div>
          );
        })()}

        {tab === "turni" && (
          turniLoading ? (
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "40vh", flexDirection: "column", gap: "1rem" }}>
              <div className="spinner" style={{ width: 32, height: 32, borderWidth: 3 }}></div>
              <div style={{ color: "#7A9999", fontWeight: 700, fontSize: 14 }}>Caricamento turni...</div>
            </div>
          ) : (
          <div>
            {turni.length === 0 ? (
              <div className="timbra-card"><div style={{ textAlign: "center", padding: "1rem", color: "var(--text-light)", fontWeight: 700 }}>Nessun turno trovato</div></div>
            ) : (
              <>
                {prossimoTurno && (
                  <div className="stat-card" style={{ background: "var(--coral)" }}>
                    <div className="stat-card-orb"></div>
                    <div className="stat-label">Prossimo turno</div>
                    <div style={{ fontSize: 22, fontWeight: 900, color: "white" }}>{fmtDateIt(prossimoTurno.data)} — {prossimoTurno.tipo}</div>
                    <div className="stat-sub">🕐 {prossimoTurno.oraInizio} — {prossimoTurno.oraFine} · {prossimoTurno.struttura}</div>
                  </div>
                )}
                <div className="section-label"><div className="section-title">Turni in programma</div></div>
                {turniFuturi.length === 0
                  ? <div className="timbra-card"><div style={{ textAlign: "center", padding: "1rem", color: "var(--text-light)", fontWeight: 700 }}>Nessun turno in programma</div></div>
                  : turniFuturi.map((t: any, i: number) => (
                    <div className="turno-card" key={i}>
                      <div className="turno-data">{fmtDateIt(t.data)}</div>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                        <div className="turno-tipo">{t.tipo}</div>
                        <span className={`turno-badge turno-${String(t.tipo).toLowerCase()}`}>{t.tipo}</span>
                      </div>
                      <div className="turno-orari">🕐 {t.oraInizio} — {t.oraFine}</div>
                      <div className="turno-struttura">📍 {t.struttura}</div>
                    </div>
                  ))
                }
                {turniPassati.length > 0 && (
                  <>
                    <button className="turni-past-btn" onClick={() => setShowPastTurni(s => !s)}>
                      {showPastTurni ? "▲ Nascondi turni passati" : `▼ Mostra turni passati (${turniPassati.length})`}
                    </button>
                    {showPastTurni && turniPassati.map((t: any, i: number) => (
                      <div className="turno-card" style={{ opacity: 0.6 }} key={i}>
                        <div className="turno-data">{fmtDateIt(t.data)}</div>
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                          <div className="turno-tipo">{t.tipo}</div>
                          <span className={`turno-badge turno-${String(t.tipo).toLowerCase()}`}>{t.tipo}</span>
                        </div>
                        <div className="turno-orari">🕐 {t.oraInizio} — {t.oraFine}</div>
                        <div className="turno-struttura">📍 {t.struttura}</div>
                      </div>
                    ))}
                  </>
                )}
              </>
            )}
          </div>
          )
        )}

        {tab === "Ferie/ROL" && (
          <div>
            <div className="dip-half-cards">
              <div className="dip-half-card" style={{ background: "var(--teal-dark)", minHeight: 130 }}>
                <div className="dip-half-orb"></div>
                <div className="dip-half-value" style={{ fontSize: 38 }}>{ferieSaldo?.ferieResidue ?? "—"}</div>
                <div className="dip-half-label">Ferie residue (ore)</div>
              </div>
              <div className="dip-half-card" style={{ background: "var(--teal)", minHeight: 130 }}>
                <div className="dip-half-orb"></div>
                <div className="dip-half-value" style={{ fontSize: 38 }}>{ferieSaldo?.rolResidue ?? "—"}</div>
                <div className="dip-half-label">ROL residue (ore)</div>
              </div>
            </div>

            {ferieSaldo && (
              <div className="ana-card" style={{ marginBottom: "0.75rem" }}>
                <div className="ana-row"><div className="ana-label">Ferie maturate</div><div className="ana-value">{ferieSaldo.ferieMaturate}h</div></div>
                <div className="ana-row"><div className="ana-label">Ferie godute</div><div className="ana-value">{ferieSaldo.ferieGodute}h</div></div>
                <div className="ana-row"><div className="ana-label">ROL maturate</div><div className="ana-value">{ferieSaldo.rolMaturate}h</div></div>
                <div className="ana-row"><div className="ana-label">ROL godute</div><div className="ana-value">{ferieSaldo.rolGodute}h</div></div>
                {(ferieSaldo.ferieMensile != null || ferieSaldo.rolMensile != null) && (
                  <div className="ana-row">
                    <div className="ana-label">Maturazione mensile</div>
                    <div className="ana-value" style={{ fontSize: 12 }}>
                      {ferieSaldo.ferieMensile != null ? `${ferieSaldo.ferieMensile}h ferie` : ""}
                      {ferieSaldo.rolMensile != null ? ` · ${ferieSaldo.rolMensile}h ROL` : ""}
                    </div>
                  </div>
                )}
                {ferieSaldo.percentuale != null && ferieSaldo.percentuale < 100 && (
                  <div className="ana-row">
                    <div className="ana-label">Contratto</div>
                    <div className="ana-value" style={{ fontSize: 12 }}>{ferieSaldo.oreSettimanali != null ? `${ferieSaldo.oreSettimanali}h/sett · ` : ""}{ferieSaldo.percentuale}% del full-time</div>
                  </div>
                )}
              </div>
            )}

            {!ferieForm
              ? <div className="dip-half-cards">
                <div className="dip-half-card" style={{ background: "var(--cyan)", cursor: "pointer" }} onClick={() => setFerieForm("Ferie")}>
                  <div className="dip-half-orb"></div><div className="dip-half-label">Nuova richiesta</div><div className="dip-half-value" style={{ fontSize: 22 }}>Ferie</div>
                </div>
                <div className="dip-half-card" style={{ background: "var(--coral)", cursor: "pointer" }} onClick={() => setFerieForm("ROL")}>
                  <div className="dip-half-orb"></div><div className="dip-half-label">Nuova richiesta</div><div className="dip-half-value" style={{ fontSize: 22 }}>ROL</div>
                </div>
              </div>
              : <div className="timbra-card">
                <div className="timbra-title">Nuova richiesta {ferieForm}</div>
                <label className="field-label">Data inizio</label>
                <input type="date" className="struttura-select" style={{ marginBottom: "0.75rem" }} value={ferieInput.inizio} onChange={e => setFerieInput(f => ({ ...f, inizio: e.target.value }))} />
                <label className="field-label">Data fine</label>
                <input type="date" className="struttura-select" style={{ marginBottom: "0.75rem" }} value={ferieInput.fine} onChange={e => setFerieInput(f => ({ ...f, fine: e.target.value }))} />
                <label className="field-label">Ore richieste</label>
                <input type="number" className="struttura-select" placeholder="Es: 8" style={{ marginBottom: "0.75rem" }} value={ferieInput.ore} onChange={e => setFerieInput(f => ({ ...f, ore: e.target.value }))} />
                <label className="field-label">Note (opzionale)</label>
                <input type="text" className="struttura-select" placeholder="Motivazione..." style={{ marginBottom: "1rem" }} value={ferieInput.note} onChange={e => setFerieInput(f => ({ ...f, note: e.target.value }))} />
                <button className="timbra-btn entrata" onClick={async () => { await ProxyApi.ferieRichiesta({ username, nome, tipo: ferieForm, dataInizio: ferieInput.inizio, dataFine: ferieInput.fine || ferieInput.inizio, oreRichieste: ferieInput.ore, note: ferieInput.note }); setFerieForm(null); setFerieInput({ inizio: "", fine: "", ore: "", note: "" }); ProxyApi.ferieLettura(username).then(r => setFerieRichieste(Array.isArray(r) ? r : [])); }}>📤 Invia richiesta</button>
                <button className="timbra-btn uscita" style={{ marginTop: "0.5rem" }} onClick={() => setFerieForm(null)}>Annulla</button>
              </div>
            }

            <div className="section-label"><div className="section-title">Le mie richieste</div></div>
            {ferieRichieste.length === 0 ? (
              <div className="ana-card" style={{ padding: "1.2rem", textAlign: "center", color: "var(--text-light)", fontWeight: 700 }}>Nessuna richiesta inviata</div>
            ) : (
              <div className="ana-card">
                {ferieRichieste.map((r: any, i: number) => (
                  <div key={i} style={{ padding: "1rem", borderBottom: "1px solid var(--bg)" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
                      <div style={{ fontSize: 14, fontWeight: 800, color: "var(--text-dark)" }}>{r.tipo} · {r.oreRichieste}h</div>
                      <div style={{ padding: "2px 10px", borderRadius: 10, fontSize: 10, fontWeight: 800, background: r.stato === "Approvata" ? "#D5F0E0" : r.stato === "Rifiutata" ? "#FCE4E4" : "#FEF3CD", color: r.stato === "Approvata" ? "#1A6B3A" : r.stato === "Rifiutata" ? "#7A1A1A" : "#7A5800" }}>{r.stato}</div>
                    </div>
                    <div style={{ fontSize: 12, color: "var(--text-light)", fontWeight: 600 }}>{fmtDateIt(r.dataInizio)}{r.dataFine && r.dataFine !== r.dataInizio ? ` → ${fmtDateIt(r.dataFine)}` : ""}</div>
                    {r.noteAdmin && <div style={{ fontSize: 12, color: "var(--teal)", fontWeight: 600, marginTop: 4 }}>📝 {r.noteAdmin}</div>}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === "Avvisi" && !comSel && (
          <div>
            <div className="section-label"><div className="section-title">Comunicazioni</div></div>
            {comunicazioni.length === 0
              ? <div className="ana-card" style={{ padding: "1.2rem", textAlign: "center", color: "var(--text-light)", fontWeight: 700 }}>Nessuna comunicazione</div>
              : comunicazioni.map((c: any, i: number) => (
                <div className="ana-card" key={i} style={{ padding: "0.85rem 1rem", marginBottom: "0.5rem", cursor: "pointer", borderLeft: !c.letto ? "4px solid var(--teal)" : "none" }}
                  onClick={() => {
                    setComSel(c);
                    if (!c.letto) ProxyApi.comunicazioneLetta(c.id, username, nome).then(() => loadComunicazioni(profilo));
                  }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
                    <div style={{ fontSize: 14, fontWeight: c.letto ? 700 : 900, color: "var(--text-dark)" }}>{!c.letto ? "🔵 " : ""}{c.titolo || "(senza titolo)"}</div>
                    <div style={{ fontSize: 11, color: "var(--text-light)" }}>{fmtDateIt(c.dataInvio)}</div>
                  </div>
                  <div style={{ fontSize: 12, color: "var(--text-mid)", marginTop: 3 }}>{(c.messaggio || "").slice(0, 80)}{(c.messaggio || "").length > 80 ? "…" : ""}</div>
                  {(c.allegatoNome || c.linkAllegato) && <div style={{ fontSize: 11, color: "var(--teal)", fontWeight: 700, marginTop: 3 }}>📎 Allegato</div>}
                </div>
              ))
            }
          </div>
        )}

        {tab === "Avvisi" && comSel && (
          <div>
            <button onClick={() => setComSel(null)} style={{ background: "none", border: "none", fontSize: 14, fontWeight: 800, color: "var(--teal)", cursor: "pointer", fontFamily: "Satoshi,sans-serif", marginBottom: "0.5rem" }}>← Indietro</button>
            <div className="ana-card" style={{ padding: "1rem" }}>
              <div style={{ fontSize: 18, fontWeight: 900, color: "var(--text-dark)" }}>{comSel.titolo || ""}</div>
              <div style={{ fontSize: 11, color: "var(--text-light)", margin: "4px 0 10px" }}>{fmtDateIt(comSel.dataInvio)} · da {comSel.mittente || "ufficio personale"}</div>
              <div style={{ fontSize: 14, color: "var(--text-mid)", whiteSpace: "pre-wrap", lineHeight: 1.5 }}>{comSel.messaggio || ""}</div>
              {comSel.allegatoUrl
                ? <div style={{ marginTop: 12 }}><a href={comSel.allegatoUrl} target="_blank" rel="noreferrer" className="ts-save" style={{ display: "inline-block", textDecoration: "none", padding: "0.6rem 1rem" }}>📎 Scarica {comSel.allegatoNome || "allegato"}</a></div>
                : comSel.allegatoNome && <div style={{ marginTop: 12, fontSize: 12, color: "var(--text-light)" }}>📎 {comSel.allegatoNome}</div>
              }
              {comSel.linkAllegato && <div style={{ marginTop: 10 }}><a href={comSel.linkAllegato} target="_blank" rel="noreferrer" style={{ color: "var(--teal)", fontWeight: 700 }}>🔗 Apri link allegato</a></div>}
            </div>
          </div>
        )}

        {tab === "Documenti" && (
          <div>
            <div className="section-label"><div className="section-title">I miei documenti</div></div>
            {docsLoading ? (
              <div className="ana-card" style={{ padding: "1.2rem", textAlign: "center", color: "var(--text-light)" }}>Caricamento...</div>
            ) : docs.length === 0 ? (
              <div className="ana-card" style={{ padding: "1.2rem", textAlign: "center", color: "var(--text-light)", fontWeight: 700 }}>Nessun documento disponibile</div>
            ) : docs.map((d: any, i: number) => {
              const titolo = d.titolo || d.tipo || "Documento";
              const link = d.allegatoUrl || d.linkAllegato;
              return (
                <div className="ana-card" key={i} style={{ padding: "0.85rem 1rem", marginBottom: "0.5rem" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
                    <div style={{ fontSize: 14, fontWeight: 800, color: "var(--text-dark)" }}>{titolo}</div>
                    <div style={{ fontSize: 11, color: "var(--text-light)" }}>{fmtDateIt(d.dataCaricamento)}</div>
                  </div>
                  {d.tipo && d.tipo !== titolo && <div style={{ fontSize: 11, color: "var(--text-light)", marginTop: 1 }}>{d.tipo}</div>}
                  {d.allegatoNome && <div style={{ fontSize: 12, color: "var(--text-mid)", marginTop: 2 }}>{d.allegatoNome}</div>}
                  {d.note && <div style={{ fontSize: 12, color: "var(--text-light)", marginTop: 2 }}>{d.note}</div>}
                  {link && <div style={{ marginTop: 6 }}><a href={link} target="_blank" rel="noreferrer" style={{ color: "var(--teal)", fontWeight: 700, fontSize: 13 }}>📎 Apri / scarica</a></div>}
                  {d.caricatoDa && <div style={{ fontSize: 10, color: "var(--text-light)", marginTop: 4 }}>Caricato da {d.caricatoDa}</div>}
                  {d.richiedeFirma && d.pageId && (() => {
                    const daFirmare = d.statoFirma === "Da firmare" || d.statoFirma === "Respinto";
                    const badge =
                      d.statoFirma === "Da firmare" ? { t: "✍️ Da firmare", bg: "#FEF3CD", c: "#7A5800" } :
                      d.statoFirma === "Respinto" ? { t: "❌ Firma respinta: ricarica il documento firmato", bg: "#FCE4E4", c: "#7A1A1A" } :
                      d.statoFirma === "In attesa di verifica" ? { t: "🔍 Firmato, in attesa di verifica", bg: "#DDEEFF", c: "#1A4A7A" } :
                      d.statoFirma === "Firmato" ? { t: "✅ Firmato", bg: "#D5F0E0", c: "#1A6B3A" } : null;
                    return (
                      <div style={{ marginTop: 8 }}>
                        {badge && <div style={{ display: "inline-block", padding: "2px 9px", borderRadius: 10, fontSize: 11, fontWeight: 800, background: badge.bg, color: badge.c }}>{badge.t}</div>}
                        {daFirmare && (
                          <>
                            <div style={{ fontSize: 11, color: "var(--text-light)", marginTop: 6 }}>Scarica il documento, firmalo e ricaricalo qui.</div>
                            <label className="update-btn" style={{ display: "block", textAlign: "center", marginTop: 6, background: "var(--teal)", cursor: firmaBusy ? "default" : "pointer", opacity: firmaBusy && firmaBusy !== d.pageId ? 0.5 : 1 }}>
                              {firmaBusy === d.pageId ? "Invio in corso..." : "📤 Carica documento firmato"}
                              <input type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx" style={{ display: "none" }} disabled={!!firmaBusy} onChange={e => caricaFirmato(d.pageId, e)} />
                            </label>
                          </>
                        )}
                        {firmaMsg && firmaMsg.pageId === d.pageId && (
                          <div style={{ fontSize: 12, fontWeight: 700, marginTop: 6, color: firmaMsg.ok ? "#1A6B3A" : "#7A1A1A" }}>{firmaMsg.text}</div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              );
            })}
          </div>
        )}

        {tab === "profilo" && (
          <div>
            <div className="stat-card">
              <div className="stat-card-orb"></div>
              <div className="stat-label">Nome completo</div>
              <div style={{ fontSize: 26, fontWeight: 900, color: "white" }}>{profilo ? `${profilo.nome} ${profilo.cognome}` : nome}</div>
              <div className="stat-sub">{profilo?.mansione || ruolo || "Dipendente"}</div>
            </div>
            {!profilo ? (
              <div className="timbra-card"><div style={{ textAlign: "center", padding: "1rem", color: "var(--text-light)", fontWeight: 700 }}>Caricamento profilo...</div></div>
            ) : (
              <>
                <div className="ana-card">
                  <div className="ana-row"><div className="ana-label">Mansione</div><div className="ana-value">{profilo.mansione || "—"}</div></div>
                  <div className="ana-row"><div className="ana-label">Tipo contratto</div><div className="ana-value">{profilo.contratto || "—"}</div></div>
                  <div className="ana-row"><div className="ana-label">Struttura</div><div className="ana-value">{profilo.struttura || "—"}</div></div>
                </div>
                <div className="ana-card">
                  <div className="ana-row"><div className="ana-label">Email</div><div className="ana-value" style={{ fontSize: 12 }}>{profilo.email || "—"}</div></div>
                  <div className="ana-row"><div className="ana-label">Telefono</div><div className="ana-value">{profilo.telefono || "—"}</div></div>
                </div>
                <div className="ana-card">
                  <div className="ana-row"><div className="ana-label">Codice fiscale</div><div className="ana-value" style={{ fontSize: 12 }}>{profilo.cf || "—"}</div></div>
                  <div className="ana-row"><div className="ana-label">Data di nascita</div><div className="ana-value">{profilo.nascita ? fmtDateIt(profilo.nascita) : "—"}</div></div>
                </div>
              </>
            )}
            <TotpSetup username={username} />
            <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.75rem" }}>
              <button onClick={() => setTicketOpen(true)} style={{ flex: 1, background: "white", border: "1.5px solid var(--cyan-light)", borderRadius: 12, padding: "0.6rem 0.4rem", fontSize: 12, fontWeight: 800, color: "var(--teal-dark)", cursor: "pointer", fontFamily: "Satoshi,sans-serif" }}>🛠️ Segnala un problema</button>
              <button onClick={() => setTab("segnalazione")} style={{ flex: 1, background: "white", border: "1.5px solid var(--coral)", borderRadius: 12, padding: "0.6rem 0.4rem", fontSize: 12, fontWeight: 800, color: "var(--coral)", cursor: "pointer", fontFamily: "Satoshi,sans-serif" }}>⚠️ Segnala evento</button>
            </div>
          </div>
        )}

        {tab === "segnalazione" && segInviata && (
          <div>
            <div className="stat-card" style={{ background: "var(--teal)" }}>
              <div className="stat-card-orb"></div>
              <div className="stat-label">Segnalazione inviata</div>
              <div style={{ fontSize: 28, fontWeight: 900, color: "white" }}>✅ Ricevuta</div>
              <div className="stat-sub">Il responsabile privacy è stato notificato. Conserva copia della segnalazione.</div>
            </div>
            <button className="update-btn" onClick={() => setSegInviata(false)}>Nuova segnalazione</button>
          </div>
        )}

        {tab === "segnalazione" && !segInviata && (
          <div className="timbra-card">
            <div style={{ background: "#FCE4E4", borderRadius: "var(--radius-sm)", padding: "0.75rem", marginBottom: "1rem", fontSize: 13, fontWeight: 700, color: "#7A1A1A" }}>
              ⚠️ Usa questo modulo per segnalare eventi, incidenti o data breach. La segnalazione sarà registrata nel sistema privacy aziendale.
            </div>

            <div style={{ fontSize: 15, fontWeight: 900, color: "var(--text-dark)", marginBottom: "0.75rem" }}>Sezione 1 — Segnalazione evento</div>
            <label className="field-label">Data in cui si è verificato l'evento *</label>
            <input type="date" className="struttura-select" style={{ marginBottom: "0.75rem" }} value={seg.dataEvento} onChange={e => setSegField("dataEvento", e.target.value)} />
            <label className="field-label">Area e sede</label>
            <input type="text" className="struttura-select" style={{ marginBottom: "0.75rem" }} placeholder={profilo?.struttura || "Es: Struttura 1"} value={seg.areaSede} onChange={e => setSegField("areaSede", e.target.value)} />
            <label className="field-label">Descrizione dell'evento *</label>
            <textarea className="struttura-select" rows={4} style={{ marginBottom: "0.75rem", resize: "none", height: 100 }} placeholder="Descrivi dettagliatamente l'evento, includendo documenti/dati coinvolti..." value={seg.descrizione} onChange={e => setSegField("descrizione", e.target.value)} />
            <label className="field-label">Tipo di violazione *</label>
            <input type="text" className="struttura-select" style={{ marginBottom: "0.75rem" }} placeholder="Es: accesso non autorizzato, perdita dati..." value={seg.tipoViolazione} onChange={e => setSegField("tipoViolazione", e.target.value)} />
            <label className="field-label">Origine dell'evento</label>
            <select className="struttura-select" style={{ marginBottom: "0.75rem" }} value={seg.origine} onChange={e => setSegField("origine", e.target.value)}>
              <option value="">-- Seleziona --</option><option>Interna</option><option>Esterna</option>
            </select>
            <label className="field-label">Causa della violazione</label>
            <select className="struttura-select" style={{ marginBottom: "0.75rem" }} value={seg.causa} onChange={e => setSegField("causa", e.target.value)}>
              <option value="">-- Seleziona --</option><option>Azione intenzionale</option><option>Azione accidentale</option><option>Sconosciuta</option><option>Altro</option>
            </select>
            <label className="field-label">Soggetti testimoni</label>
            <input type="text" className="struttura-select" style={{ marginBottom: "0.75rem" }} placeholder="Nessuno / Segnalante / Altri..." value={seg.testimoni} onChange={e => setSegField("testimoni", e.target.value)} />
            <label className="field-label">Informazioni aziendali coinvolte</label>
            <select className="struttura-select" style={{ marginBottom: "0.5rem" }} value={seg.infoAziendali} onChange={e => setSegField("infoAziendali", e.target.value)}>
              <option value="No">No</option><option value="Sì">Sì</option>
            </select>
            <input type="text" className="struttura-select" style={{ marginBottom: "0.75rem" }} placeholder="Se sì, specificare quali..." value={seg.infoDettaglio} onChange={e => setSegField("infoDettaglio", e.target.value)} />
            <label className="field-label">Dati personali coinvolti</label>
            <select className="struttura-select" style={{ marginBottom: "0.75rem" }} value={seg.datiPersonali} onChange={e => setSegField("datiPersonali", e.target.value)}>
              <option value="No">No</option><option value="Sì">Sì</option>
            </select>
            <label className="field-label">Soggetti, risorse e asset coinvolti</label>
            <input type="text" className="struttura-select" style={{ marginBottom: "0.75rem" }} placeholder="Es: PC, cartelle, sistemi IT..." value={seg.asset} onChange={e => setSegField("asset", e.target.value)} />
            <label className="field-label">Responsabile degli asset coinvolti</label>
            <input type="text" className="struttura-select" style={{ marginBottom: "0.75rem" }} placeholder="Nome responsabile..." value={seg.responsabileAsset} onChange={e => setSegField("responsabileAsset", e.target.value)} />
            <label className="field-label">Misure di sicurezza esistenti</label>
            <input type="text" className="struttura-select" style={{ marginBottom: "1rem" }} placeholder="Se note..." value={seg.misure} onChange={e => setSegField("misure", e.target.value)} />

            <div style={{ fontSize: 15, fontWeight: 900, color: "var(--text-dark)", marginBottom: "0.5rem" }}>Sezione Data Breach</div>
            <div style={{ fontSize: 12, color: "var(--text-light)", fontWeight: 600, marginBottom: "0.75rem" }}>Compila solo se l'evento ha coinvolto dati personali</div>
            <label className="field-label">È un data breach?</label>
            <select className="struttura-select" style={{ marginBottom: "0.75rem" }} value={seg.dataBreach} onChange={e => setSegField("dataBreach", e.target.value)}>
              <option value="No">No</option><option value="Sì">Sì</option>
            </select>
            <label className="field-label">Categoria data breach</label>
            <select className="struttura-select" style={{ marginBottom: "0.75rem" }} value={seg.categoriaDb} onChange={e => setSegField("categoriaDb", e.target.value)}>
              <option value="">-- Seleziona --</option><option>Confidentiality breach</option><option>Availability breach</option><option>Integrity breach</option>
            </select>
            <label className="field-label">Categorie di dati personali coinvolti</label>
            <input type="text" className="struttura-select" style={{ marginBottom: "0.75rem" }} placeholder="Es: anagrafici, sanitari, contatti..." value={seg.categorieDati} onChange={e => setSegField("categorieDati", e.target.value)} />
            <label className="field-label">Quantità di dati coinvolti</label>
            <input type="text" className="struttura-select" style={{ marginBottom: "0.75rem" }} placeholder="Se nota..." value={seg.quantita} onChange={e => setSegField("quantita", e.target.value)} />
            <label className="field-label">Categorie di interessati coinvolti</label>
            <input type="text" className="struttura-select" style={{ marginBottom: "0.75rem" }} placeholder="Es: pazienti, dipendenti..." value={seg.interessati} onChange={e => setSegField("interessati", e.target.value)} />
            <label className="field-label">Danni causati agli interessati</label>
            <input type="text" className="struttura-select" style={{ marginBottom: "1rem" }} placeholder="Se noti..." value={seg.danni} onChange={e => setSegField("danni", e.target.value)} />

            <button className="timbra-btn entrata" disabled={segBusy} onClick={inviaSegnalazione}>{segBusy ? "Invio..." : "📤 Invia segnalazione"}</button>
            <button className="timbra-btn uscita" style={{ marginTop: "0.5rem" }} onClick={() => setTab("Home")}>Annulla</button>
          </div>
        )}
      </div>

      {ticketOpen && (
        <div className="gpt-modal-bg" onClick={(e) => { if (e.target === e.currentTarget) setTicketOpen(false); }}>
          <div className="gpt-modal">
            <div className="gpt-modal-title">Segnala un problema dell'app</div>
            <div style={{ fontSize: 12, color: "var(--text-light)", marginBottom: "0.6rem" }}>Descrivi il bug o il problema: la segnalazione arriverà a chi gestisce l'applicazione.</div>
            <label className="dim-lbl">Titolo</label>
            <input className="gpt-mini-input" placeholder="es. Non riesco a timbrare" value={ticket.titolo} onChange={e => setTicket(t => ({ ...t, titolo: e.target.value }))} />
            <label className="dim-lbl">Categoria</label>
            <select className="gpt-mini-input" value={ticket.categoria} onChange={e => setTicket(t => ({ ...t, categoria: e.target.value }))}>
              <option>Bug</option><option>Problema</option><option>Suggerimento</option>
            </select>
            <label className="dim-lbl">Descrizione</label>
            <textarea className="gpt-mini-input" rows={4} placeholder="Cosa è successo, in quale schermata, cosa ti aspettavi..." value={ticket.descrizione} onChange={e => setTicket(t => ({ ...t, descrizione: e.target.value }))} />
            {ticketMsg && <div style={{ fontSize: 13, fontWeight: 700, color: "var(--coral)", margin: "4px 0" }}>{ticketMsg}</div>}
            <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.6rem" }}>
              <button className="ts-save" disabled={ticketBusy} onClick={submitTicket}>{ticketBusy ? "Invio..." : "Invia segnalazione"}</button>
              <button className="ts-cancel" onClick={() => setTicketOpen(false)}>Annulla</button>
            </div>
          </div>
        </div>
      )}

      <div className="bottom-nav">
        {bottomNavItems.map(n => (
          <div key={n.tab} className={`bnav-item ${tab === n.tab ? "active" : ""}`} onClick={() => { setTab(n.tab); setComSel(null); }}>
            <div className="bnav-icon">{NavIcons[n.icon]}</div>
            <div className="bnav-label">{n.label}</div>
          </div>
        ))}
        <div className="bnav-item" onClick={onLogout}><div className="bnav-icon">{NavIcons.logout}</div><div className="bnav-label">Esci</div></div>
      </div>
    </div>
  );
}
