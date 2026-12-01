"use client";
import { compareAdminUsers, isAdminUserOnline, type AdminUserOrder } from "@/lib/admin-user-order";
import { ActionTooltip } from "./ui/tooltip";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";
import { useEffect, useRef, useState } from "react";
import { GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut } from "firebase/auth";
import { Download, House, Play, RefreshCw, Users, Settings2, Tags, ScrollText, Wallet } from "lucide-react";
import type { ReferralWelcome as Welcome } from "@/lib/referrals";
import { AdminWelcomePreview, AdminWelcomeTools } from "./admin-welcome-preview";
import { authHeaders, browserAuth, firebaseEnabled } from "@/lib/firebase-client";
import { readApiResponse } from "@/lib/api-response";
import { featureLabels, type Feature, type PlatformConfig } from "@/lib/platform-config";
import type { AdminOverview, AdminDetail, AdminDocument, UsageSummary, AdminQuestion, UsageEvent, AdminStudyRank } from "@/lib/admin-types";
import type { SavedStudySession } from "@/lib/study-history";
import type { StudyDocument } from "@/lib/types";
import { NicknameSettings } from "./nickname-settings";
import { NicknamesProvider } from "./nicknames-provider";
import { Button } from "./ui/button";
import { SidebarProvider, Sidebar, SidebarHeader, SidebarContent, SidebarFooter, SidebarMenu, SidebarMenuItem, SidebarMenuButton, SidebarTrigger } from "./ui/sidebar";
import { SidebarProfile } from "./sidebar-profile";
import { StudyProfileProvider } from "./study-profile-provider";
import { AdminCosts } from "./admin-costs";
import styles from "./admin-dashboard.module.css";
import { BaristaLoading } from "./barista-loading";
import { MobileNavigation } from "./mobile-navigation";
import { usePlatformVisit } from "./use-platform-visit";
import { AdminUserCost, PricingNote } from "./admin-user-cost";
import { euroCost } from "@/lib/cost-budget";
import { AdminMonthlyCosts } from "./admin-monthly-costs";
import { estimateEventCost, estimateModelCost, estimateUserCost } from "@/lib/openai-pricing";

const number = (value: number) => new Intl.NumberFormat("it-IT").format(value);
const date = (value?: string | null) => value ? new Date(value).toLocaleString("it-IT") : "—";
const tokenCount = (usage: UsageSummary | null) => Object.values(usage?.models || {}).reduce((sum, model) => sum + model.total, 0);
const hours = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 3, style: "unit", unit: "hour" });
async function api<T>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  return readApiResponse<T>(await fetch(path, { method: body ? "PATCH" : "GET", headers: { ...await authHeaders(), ...(body ? { "Content-Type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}), signal, cache: "no-store" }));
}
function exportJson(value: unknown, name: string) { const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: "application/json" })); const link = document.createElement("a"); link.href = url; link.download = `${name}.json`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }

export default function AdminDashboard() {
  const [sidebar, setSidebar] = useState(false);
  const [welcomePreview, setWelcomePreview] = useState<Welcome | null>(null);
  const [ready, setReady] = useState(!firebaseEnabled), [signedIn, setSignedIn] = useState(!firebaseEnabled);
  const [sessionId, setSessionId] = useState("");
  usePlatformVisit(sessionId || undefined, firebaseEnabled);
  const [data, setData] = useState<AdminOverview | null>(null), [config, setConfig] = useState<PlatformConfig | null>(null);
  const [detail, setDetail] = useState<AdminDetail | null>(null), [document, setDocument] = useState<AdminDocument | null>(null);
  const [tab, setTab] = useState("users"), [search, setSearch] = useState(""), [modelName, setModelName] = useState("");
  const [error, setError] = useState(""), [status, setStatus] = useState(""), [busy, setBusy] = useState(false);
  const [userOrder, setUserOrder] = useState<AdminUserOrder>("lastVisit");
  const [presenceNow, setPresenceNow] = useState(() => Date.now());
  useEffect(() => { const timer = setInterval(() => setPresenceNow(Date.now()), 30000); return () => clearInterval(timer); }, []);
  const [confirmation, setConfirmation] = useState("");
  const [ranking, setRanking] = useState<AdminStudyRank[] | null>(null);
  const [sessionsCursor, setSessionsCursor] = useState<string | null>(null);
  const [sessionAction, setSessionAction] = useState<{ id: string; mode: "edit" | "delete" } | null>(null);
  const sessionsPanel = useRef<HTMLElement>(null);
  const selection = useRef(0), lock = useRef(false);
  useEffect(() => { if (!firebaseEnabled) return; return onAuthStateChanged(browserAuth(), user => { selection.current++; setSignedIn(!!user); setSessionId(user?.uid || ""); setReady(true); setData(null); setDetail(null); setDocument(null); setRanking(null); }); }, []);
  useEffect(() => {
    if (!ready || !signedIn) return;
    const controller = new AbortController();
    void api<AdminOverview>("/api/admin", undefined, controller.signal).then(value => { setData(value); setConfig(value.config); setError(""); }).catch(cause => { if (!controller.signal.aborted) setError(cause.message); });
    return () => controller.abort();
  }, [ready, signedIn, sessionId]);
  async function run(action: () => Promise<void>) { if (lock.current) return; lock.current = true; setBusy(true); setError(""); setStatus(""); try { await action(); } catch (cause) { setError((cause as Error).message); } finally { lock.current = false; setBusy(false); } }
  async function loadUsers(cursor?: string, order = userOrder) {
    const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : search.includes("@") ? `?email=${encodeURIComponent(search.trim())}` : "";
    const suffix = order === "lastVisit" ? "" : `${query ? "&" : "?"}sort=${order}`;
    const value = await api<AdminOverview>(`/api/admin${query}${suffix}`); setData(value); setConfig(value.config);
  }
  async function loadRanking() { setRanking(await api<AdminStudyRank[]>("/api/admin/study-ranking")); }
  async function selectUser(uid: string, showSessions = false) {
    const revision = ++selection.current;
    setDocument(null); setConfirmation(""); setSessionAction(null);
    const value = await api<AdminDetail>(`/api/admin/users/${encodeURIComponent(uid)}`);
    if (revision !== selection.current) return;
    setDetail(value);
    setSessionsCursor(value.sessions.length === 50 ? value.sessions.at(-1)!.id : null);
    if (showSessions) requestAnimationFrame(() => sessionsPanel.current?.focus());
  }
  async function moreSessions() {
    if (!detail || !sessionsCursor) return;
    const revision = selection.current;
    const result = await api<{ items: SavedStudySession[]; cursor: string | null }>(`/api/admin/users/${encodeURIComponent(detail.uid)}?view=studySessions&after=${encodeURIComponent(sessionsCursor)}`);
    if (revision !== selection.current) return;
    setDetail(current => current && { ...current, sessions: [...current.sessions, ...result.items] });
    setSessionsCursor(result.cursor);
  }
  async function updateSession(session: SavedStudySession, durationMs?: number) {
    if (!detail) return;
    const uid = detail.uid;
    const revision = selection.current;
    const deleting = durationMs === undefined;
    const { session: updated } = await api<{ session: SavedStudySession | null }>(`/api/admin/users/${encodeURIComponent(uid)}`, {
      action: deleting ? "study-session-delete" : "study-session-edit",
      id: session.id,
      previousDurationMs: session.durationMs,
      ...(deleting ? {} : { durationMs }),
    });
    if (deleting && sessionsCursor === session.id) {
      if (selection.current === revision) await selectUser(uid);
    } else if (selection.current === revision) {
      setDetail(current => current && { ...current, sessions: current.sessions.flatMap(item => item.id === session.id ? updated ? [updated] : [] : [item]) });
    }
    setSessionAction(null);
    setStatus(deleting ? "Sessione cancellata." : "Durata aggiornata.");
    if (ranking) await loadRanking();
  }
  async function manage(body: unknown) { if (!detail) return; await api(`/api/admin/users/${detail.uid}`, body); await selectUser(detail.uid); await loadUsers(); setStatus("Operazione completata."); }
  async function more(view: "documents" | "questions" | "usageEvents", cursor: string | null) {
    if (!detail || !cursor) return;
    const result = await api<{ items: StudyDocument[] | AdminQuestion[] | UsageEvent[]; cursor: string | null }>(`/api/admin/users/${detail.uid}?view=${view}&after=${encodeURIComponent(cursor)}`);
    if (view === "documents") setDetail({ ...detail, documents: [...detail.documents, ...result.items as StudyDocument[]], documentsCursor: result.cursor });
    if (view === "questions") setDetail({ ...detail, questions: [...detail.questions, ...result.items as AdminQuestion[]], questionsCursor: result.cursor });
    if (view === "usageEvents") setDetail({ ...detail, events: [...detail.events, ...result.items as UsageEvent[]], eventsCursor: result.cursor });
  }
  async function openDocument(id: string, after?: string) {
    if (!detail) return;
    const value = await api<AdminDocument>(`/api/admin/users/${detail.uid}?documentId=${id}${after ? `&after=${after}` : ""}`);
    setDocument(after && document ? { ...value, slides: [...document.slides, ...value.slides] } : value);
  }
  async function downloadPdf(id: string) {
    if (!detail) return;
    const response = await fetch(`/api/admin/users/${detail.uid}/documents/${id}/pdf`, { headers: await authHeaders() });
    if (!response.ok) await readApiResponse(response);
    const url = URL.createObjectURL(await response.blob()), link = window.document.createElement("a"); link.href = url; link.download = `${id}.pdf`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const visibleUsers = (data?.users.filter(user => search.includes("@") || `${user.name} ${user.email} ${user.uid}`.toLowerCase().includes(search.toLowerCase())) || []).sort((a, b) => compareAdminUsers(a, b, userOrder));
  const sections = [{ key: "users", label: "Utenti", icon: Users }, { key: "costs", label: "Costi", icon: Wallet }, { key: "monthly-costs", label: "Costi mensili utenti", icon: Wallet }, { key: "platform", label: "Piattaforma", icon: Settings2 }, { key: "nicknames", label: "Soprannomi", icon: Tags }, { key: "welcome", label: "Anteprima benvenuto", icon: Play }, { key: "audit", label: "Registro admin", icon: ScrollText }];
  const content = welcomePreview && data && signedIn ? <AdminWelcomePreview data={welcomePreview} onClose={() => setWelcomePreview(null)} /> : <SidebarProvider openMobile={sidebar} onOpenMobileChange={setSidebar}><div className={`app-shell admin-shell ${styles.shell}`}>
    <Sidebar>
      <SidebarHeader><a className="studio-brand" href="/" aria-label="Studio, pagina iniziale">studio<span>.</span></a></SidebarHeader>
      <SidebarContent><nav className="sidebar-study-nav" aria-label="Sezioni amministrazione"><SidebarMenu><SidebarMenuItem><SidebarMenuButton className="sidebar-session-link" asChild><a href="/"><House size={18} /><span>Home</span></a></SidebarMenuButton></SidebarMenuItem>{sections.map(({ key, label, icon: Icon }) => <SidebarMenuItem key={key}><SidebarMenuButton className="sidebar-session-link" isActive={tab === key} aria-current={tab === key ? "page" : undefined} onClick={() => { setTab(key); setSidebar(false); }}><Icon size={18} /><span>{label}</span></SidebarMenuButton></SidebarMenuItem>)}</SidebarMenu></nav></SidebarContent>
      <SidebarFooter>{ready && signedIn && <SidebarProfile admin onSignOut={() => void run(async () => { await signOut(browserAuth()); })} />}</SidebarFooter>
    </Sidebar>
    <main className="main-shell"><div className={`${styles.dashboard}${tab === "users" ? ` ${styles.users}` : ""}`}>
    <SidebarTrigger className={styles.menu} />
    {!ready ? <div className={styles.loadingPanel}><BaristaLoading name="Il tuo spazio admin" statusText="Verifico l'accesso alla dashboard." hint="Tony sta preparando il pannello." /></div> : !signedIn ? <Button onClick={() => void run(async () => { await signInWithPopup(browserAuth(), new GoogleAuthProvider()); window.location.replace("/"); })}>Accedi con Google</Button> : !data && !error ? <div className={styles.loadingPanel}><BaristaLoading name="Dashboard amministratore" statusText="Carico la dashboard." hint="Utenti, attività e impostazioni arrivano tra poco." /></div> : null}
    {error && <div className={styles.error}><p role="alert">{error}</p>{signedIn && <Button variant="outline" size="sm" disabled={busy} onClick={() => void run(() => loadUsers())}>Riprova</Button>}</div>}{status && <p className={styles.status} role="status">{status}</p>}
    {tab === "costs" && ready && signedIn && <AdminCosts key={sessionId} />}
    {tab === "monthly-costs" && ready && signedIn && <AdminMonthlyCosts key={sessionId} />}
    {tab !== "costs" && tab !== "monthly-costs" && data && config && <>
      <div className={styles.toolbar}><h2>{sections.find(section => section.key === tab)?.label}</h2><Button variant="outline" size="sm" disabled={busy} onClick={() => void run(() => loadUsers())}><RefreshCw size={14} /> Aggiorna</Button></div>
      {tab === "users" && <>
        <section className={`${styles.detail} ${styles.studyRanking}`} aria-label="Classifica globale di studio">
          <header><h3>Classifica globale di studio</h3><Button variant="outline" disabled={busy} onClick={() => void run(loadRanking)}>{ranking ? "Aggiorna classifica" : "Carica classifica"}</Button></header>
          {ranking && (ranking.length ? <div className={styles.tableScroll}><table>
            <thead><tr><th scope="col">Posizione</th><th scope="col">Utente</th><th scope="col">Ore di studio totali</th><th scope="col">Sessioni</th></tr></thead>
            <tbody>{ranking.map((user, index) => <tr key={user.uid}>
              <td>{index + 1}</td><td><strong>{user.name || user.email || user.uid}</strong>{user.name && user.email && <small>{user.email}</small>}</td>
              <td>{hours.format(user.durationMs / 3600000)}</td>
              <td><Button variant="outline" size="sm" disabled={busy} onClick={() => void run(() => selectUser(user.uid, true))}>Vedi sessioni</Button></td>
            </tr>)}</tbody>
          </table></div> : <p>Nessun utente registrato.</p>)}
        </section>
        <div className={styles.metrics}>{[["Utenti in questa pagina", data.users.length], ["File caricati", data.users.reduce((sum, user) => sum + user.files.count, 0)], ["Token registrati", data.users.reduce((sum, user) => sum + tokenCount(user.usage), 0)], ["Domande registrate", data.users.reduce((sum, user) => sum + (user.activity?.questions || 0), 0)]].map(([label, value]) => <div key={label}><span>{label}</span><strong>{number(Number(value))}</strong></div>)}</div>
        <p className={styles.hint}>Totali relativi agli utenti della pagina. I consumi e il registro domande iniziano dall'attivazione del monitoraggio; lo storico precedente non è ricostruibile. Le conversazioni ancora salvate sono consultabili nei file.</p>
        <PricingNote /><form className={styles.search} onSubmit={event => { event.preventDefault(); void run(() => loadUsers()); }}><label>Cerca per nome, UID o email<input value={search} onChange={event => setSearch(event.target.value)} placeholder="Email completa per cercare in tutti gli utenti" /></label><Button disabled={busy}>Cerca</Button><label className={styles.sort}>Ordina per<Select value={userOrder} onValueChange={value => { const order = value as AdminUserOrder; setUserOrder(order); void run(() => loadUsers(undefined, order)); }} disabled={busy}><SelectTrigger aria-label="Ordina utenti"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="lastVisit">Ultimo accesso</SelectItem><SelectItem value="oldestVisit">Accesso meno recente</SelectItem><SelectItem value="name">Nome</SelectItem><SelectItem value="created">Registrazione più recente</SelectItem></SelectContent></Select></label></form>
        <div className={styles.tableScroll}><table><thead><tr><th>Utente</th><th>Ultima visita</th><th>File / pagine</th><th>Token</th><th>Costo OpenAI stimato</th><th>Domande</th><th /></tr></thead><tbody>{visibleUsers.map(user => <tr key={user.uid}><td><strong>{user.name || "Senza nome"}</strong><small>{user.email}</small>{user.disabled && <small>Sospeso</small>}</td><td><span className={styles.lastVisit}>{user.lastVisitAt ? date(user.lastVisitAt) : "Visita non ancora registrata"}{isAdminUserOnline(user.lastVisitAt, presenceNow) && <ActionTooltip label="Online adesso"><span className={styles.onlineDot} role="img" aria-label="Online adesso" /></ActionTooltip>}</span></td><td>{user.files.count} / {number(user.files.pages)}<small>{(user.files.bytes / 1024 / 1024).toFixed(1)} MB</small></td><td>{user.usage ? number(tokenCount(user.usage)) : "Non disponibili"}</td><td><AdminUserCost usage={user.usage} rates={config.rates} /></td><td>{user.activity?.questions ?? "—"}</td><td><Button variant="outline" size="sm" disabled={busy} onClick={() => void run(() => selectUser(user.uid))}>Gestisci</Button></td></tr>)}</tbody></table></div>
        {!visibleUsers.length && <p>Nessun utente trovato.</p>}{data.cursor && <Button variant="outline" disabled={busy} onClick={() => void run(() => loadUsers(data.cursor!))}>Pagina utenti successiva</Button>}
        {detail && <section className={styles.detail} aria-label="Dettaglio utente"><header><div><h2>{detail.user.name || detail.user.email}</h2><p>{detail.user.email} · {detail.uid}</p></div><Button variant="ghost" onClick={() => { selection.current++; setDetail(null); setDocument(null); }}>Chiudi dettaglio</Button><Button variant="outline" onClick={() => exportJson(detail, `utente-${detail.uid}`)}><Download size={14} /> Esporta dati caricati</Button></header>
          <div className={styles.userMeta}><span>Registrazione: {date(detail.user.createdAt)}</span><span>Ultima visita: {detail.user.lastVisitAt ? date(detail.user.lastVisitAt) : "Non ancora registrata"}</span><span>Ultimo login: {date(detail.user.lastLoginAt)}</span><span>Email {detail.user.verified ? "verificata" : "non verificata"}</span><span>Percorso: {detail.profile.studyProgram || "Non indicato"}</span></div>
          <section ref={sessionsPanel} tabIndex={-1} aria-label="Sessioni di studio">
            <h3>Sessioni di studio</h3>
            {detail.sessions.length ? <div className={styles.tableScroll}><table>
              <thead><tr><th scope="col">Inizio</th><th scope="col">Fine</th><th scope="col">Durata</th><th scope="col">Pagine lette</th><th scope="col">Azioni</th></tr></thead>
              <tbody>{detail.sessions.map(session => <tr key={session.id}>
                <td>{date(session.startedAt)}</td><td>{date(session.endedAt)}</td>
                <td>{number(session.durationMs / 1000)} s</td>
                <td>{session.pagesRead}{session.documents.map(document => <small key={document.id}>{document.name} ({document.pagesRead})</small>)}</td>
                <td>{sessionAction?.id === session.id ? sessionAction.mode === "edit" ? (
                  <form className={styles.controls} onSubmit={event => {
                    event.preventDefault();
                    const seconds = Number(new FormData(event.currentTarget).get("seconds"));
                    void run(() => updateSession(session, Math.round(seconds * 1000)));
                  }}>
                    <label>Durata in secondi<input type="number" name="seconds" min="0" step="0.001" required defaultValue={session.durationMs / 1000} /></label>
                    {session.mergedCount && <small>La nuova durata verrà conteggiata come un unico intervallo fino all’ora di fine.</small>}
                    <Button size="sm" disabled={busy}>Salva</Button>
                    <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setSessionAction(null)}>Annulla</Button>
                  </form>
                ) : (
                  <div className={styles.controls}>
                    <span>Cancellare questa sessione?</span>
                    <Button size="sm" variant="destructive" disabled={busy} onClick={() => void run(() => updateSession(session))}>Conferma cancellazione</Button>
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => setSessionAction(null)}>Annulla</Button>
                  </div>
                ) : (
                  <div className={styles.controls}>
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => setSessionAction({ id: session.id, mode: "edit" })}>Modifica durata</Button>
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => setSessionAction({ id: session.id, mode: "delete" })}>Cancella</Button>
                  </div>
                )}</td>
              </tr>)}</tbody>
            </table></div> : <p>Nessuna sessione di studio registrata.</p>}
            {sessionsCursor && <Button variant="outline" disabled={busy} onClick={() => void run(moreSessions)}>Altre sessioni</Button>}
          </section>
          <UsagePanel usage={detail.usage} config={config} />
          <h3>Gestione account</h3><div className={styles.controls}><label>Nome visualizzato<input defaultValue={detail.user.name} key={`${detail.uid}-${detail.user.name}`} id="admin-user-name" maxLength={80} /></label><Button variant="outline" disabled={busy} onClick={() => void run(() => manage({ action: "name", name: (window.document.getElementById("admin-user-name") as HTMLInputElement).value }))}>Aggiorna nome</Button></div>
          <div className={styles.controls}><label>Conferma email per sospendere o revocare le sessioni<input value={confirmation} onChange={event => setConfirmation(event.target.value)} placeholder={detail.user.email} /></label><Button variant="outline" disabled={busy || confirmation !== detail.user.email || !confirmation} onClick={() => void run(() => manage({ action: "status", disabled: !detail.user.disabled }))}>{detail.user.disabled ? "Riattiva utente" : "Sospendi utente"}</Button><Button variant="outline" disabled={busy || confirmation !== detail.user.email || !confirmation} onClick={() => void run(() => manage({ action: "revoke" }))}>Revoca sessioni</Button></div>
          <h3>Funzionalità per questo utente</h3><p className={styles.hint}>Le disattivazioni globali prevalgono. Questi controlli vengono verificati dal server.</p><div className={styles.flags}>{Object.entries(featureLabels).map(([key, label]) => <label key={key}><input type="checkbox" checked={detail.controls.features?.[key as Feature] !== false} disabled={busy} onChange={event => setDetail({ ...detail, controls: { ...detail.controls, features: { ...detail.controls.features, [key]: event.target.checked } } })} />{label}</label>)}<label><input type="checkbox" checked={detail.controls.aiBlocked || false} onChange={event => setDetail({ ...detail, controls: { ...detail.controls, aiBlocked: event.target.checked } })} />Blocca tutte le generazioni AI</label></div>
          <label className={styles.field}>Nota amministrativa<textarea value={detail.controls.note || ""} maxLength={1000} onChange={event => setDetail({ ...detail, controls: { ...detail.controls, note: event.target.value } })} /></label><Button disabled={busy} onClick={() => void run(() => manage({ action: "controls", controls: detail.controls }))}>Salva controlli utente</Button>
          <h3>File caricati</h3><div className={styles.tableScroll}><table><thead><tr><th>File</th><th>Pagine</th><th>Dimensione</th><th>Caricato</th><th /></tr></thead><tbody>{detail.documents.map(file => <tr key={file.id}><td>{file.name}</td><td>{file.pages}</td><td>{(file.size / 1024 / 1024).toFixed(1)} MB</td><td>{date(file.createdAt)}</td><td><Button size="sm" variant="outline" disabled={busy} onClick={() => void run(() => openDocument(file.id))}>Conversazioni e analisi</Button><Button variant="ghost" size="sm" disabled={busy} onClick={() => void run(() => downloadPdf(file.id))}>Scarica PDF</Button></td></tr>)}</tbody></table></div>{detail.documentsCursor && <Button disabled={busy} onClick={() => void run(() => more("documents", detail.documentsCursor))}>Altri file</Button>}
          {document && <section className={styles.document} aria-label="Contenuti del documento"><h3>{document.document.name}</h3><p>{document.quizzes.length} quiz caricati</p>{document.slides.map(slide => <details key={slide.page}><summary>Pagina {slide.page} · {slide.chat?.filter(message => message.role === "user").length || 0} domande salvate{slide.explanation ? " · analizzata" : ""}</summary>{slide.notes && <p>Appunti: {slide.notes}</p>}{slide.explanation && <pre>{JSON.stringify(slide.explanation, null, 2)}</pre>}{slide.chat?.map((message, index) => <article key={index}><strong>{message.role === "user" ? "Utente" : "Tony"}</strong><p>{message.content}</p></article>)}</details>)}{document.cursor && <Button disabled={busy} onClick={() => void run(() => openDocument(document.document.id, document.cursor!))}>Altre pagine</Button>}</section>}
          <h3>Domande e richieste</h3>{detail.questions.map(question => <details key={question.id}><summary>{date(question.at)} · {question.kind} · pagina {question.page}</summary><p>{question.question}</p><small>Documento: {question.documentId}</small></details>)}{!detail.questions.length && <p className={styles.hint}>Nessuna richiesta registrata dall'attivazione del monitoraggio.</p>}{detail.questionsCursor && <Button disabled={busy} onClick={() => void run(() => more("questions", detail.questionsCursor))}>Altre domande</Button>}
          <h3>Richieste AI</h3><div className={styles.tableScroll}><table><thead><tr><th>Data</th><th>Funzione / modello</th><th>Input / cache / output</th><th>Esito</th><th>Stima EUR</th><th>Durata</th></tr></thead><tbody>{detail.events.map(event => <tr key={event.id}><td>{date(event.at)}</td><td>{event.feature}<small>{event.model}</small></td><td>{event.measured ? `${number(event.input)} / ${number(event.cached)} / ${number(event.output)}` : "Usage non disponibile"}</td><td>{event.status}</td><td><EventCost event={event} config={config} /></td><td>{(event.durationMs / 1000).toFixed(1)} s</td></tr>)}</tbody></table></div>{detail.eventsCursor && <Button disabled={busy} onClick={() => void run(() => more("usageEvents", detail.eventsCursor))}>Altre richieste AI</Button>}
          <h3>Corsi e referral</h3><p>{detail.folders.length} corsi caricati</p><details><summary>Visualizza dati aggiuntivi</summary><pre>{JSON.stringify({ corsi: detail.folders, referral: detail.referral }, null, 2)}</pre></details>
        </section>}
      </>}
      {tab === "platform" && <section className={styles.detail}><h2>Controllo della piattaforma</h2><label className={styles.toggle}><input type="checkbox" checked={config.maintenance} onChange={event => setConfig({ ...config, maintenance: event.target.checked })} />Modalità manutenzione</label><label className={styles.field}>Messaggio agli utenti<input value={config.message} maxLength={300} onChange={event => setConfig({ ...config, message: event.target.value })} /></label><h3>Funzionalità globali</h3><div className={styles.flags}>{Object.entries(featureLabels).map(([key, label]) => <label key={key}><input type="checkbox" checked={config.features[key as Feature]} onChange={event => setConfig({ ...config, features: { ...config.features, [key]: event.target.checked } })} />{label}</label>)}</div><h3>Tariffe stimate · USD per milione di token</h3><p className={styles.hint}>Inserisci le tariffe del tuo contratto OpenAI. La stima usa le tariffe attuali configurate e non include tasse o costi di storage. Per modelli immagine con prezzi diversi per modalità, lascia la tariffa non configurata: i token sono comunque registrati.</p>{Object.entries(config.rates).map(([model, rate]) => <div className={styles.rates} key={model}><strong>{model}</strong>{(["input", "cached", "output"] as const).map(key => <label key={key}>{key}<input type="number" step="any" min="0" max="10000" value={rate[key]} onChange={event => setConfig({ ...config, rates: { ...config.rates, [model]: { ...rate, [key]: Number(event.target.value) } } })} /></label>)}<Button variant="ghost" onClick={() => { const rates = { ...config.rates }; delete rates[model]; setConfig({ ...config, rates }); }}>Rimuovi</Button></div>)}<div className={styles.controls}><input aria-label="Modello da aggiungere" placeholder="Es. gpt-4.1-mini" value={modelName} onChange={event => setModelName(event.target.value)} maxLength={80} /><Button variant="outline" disabled={!/^[a-zA-Z0-9._-]{1,80}$/.test(modelName)} onClick={() => { setConfig({ ...config, rates: { ...config.rates, [modelName]: config.rates[modelName] || { input: 0, cached: 0, output: 0 } } }); setModelName(""); }}>Aggiungi tariffa</Button></div><Button disabled={busy} onClick={() => void run(async () => { const value = await api<PlatformConfig>("/api/admin", config); setConfig(value); setStatus("Impostazioni salvate."); })}>Salva impostazioni piattaforma</Button></section>}
      {tab === "nicknames" && <section className={styles.detail}><NicknamesProvider><NicknameSettings /></NicknamesProvider></section>}
      {tab === "welcome" && <AdminWelcomeTools onStart={setWelcomePreview} />}
      {tab === "audit" && <section className={styles.detail}><h2>Registro operazioni admin</h2><p className={styles.hint}>Ultime 50 operazioni. Le richieste e i completamenti vengono registrati separatamente.</p><div className={styles.tableScroll}><table><thead><tr><th>Data</th><th>Operazione</th><th>Destinatario</th><th>Amministratore</th></tr></thead><tbody>{data.audit.map(event => <tr key={event.id}><td>{date(event.at)}</td><td>{event.action}</td><td>{event.target}</td><td>{event.actor}</td></tr>)}</tbody></table></div></section>}
    </>}
  </div></main>{ready && signedIn && <MobileNavigation admin home={() => window.location.assign("/")} exams={() => window.location.assign("/esami")} sessions={() => window.location.assign("/sessioni")} friends={() => window.location.assign("/amici")} onSignOut={() => void run(async () => { await signOut(browserAuth()); })} />}</div></SidebarProvider>;
  return ready && signedIn ? <StudyProfileProvider key={sessionId} requireProfile={false}>{content}</StudyProfileProvider> : content;
}
function UsagePanel({ usage, config }: { usage: UsageSummary | null; config: PlatformConfig }) {
  if (!usage) return <p className={styles.hint}>Consumi non disponibili: nessuna chiamata registrata per questo utente.</p>;
  const total = estimateUserCost(usage, config.rates);
  return <section aria-label="Costi OpenAI dell'utente"><h3>Consumi AI</h3><p className={styles.hint}>Monitoraggio dal {date(usage.firstRecordedAt)} · {usage.calls} chiamate · {usage.errors} errori o interruzioni</p>
    <div className={styles.costTotals}><div><span>Costo OpenAI stimato totale</span><strong className={styles.costTotal}><AdminUserCost usage={usage} rates={config.rates} /></strong></div>{total.complete && total.usd !== null && usage.calls > 0 && <div><span>Costo medio per richiesta AI</span><strong className={styles.costTotal}>{euroCost(total.usd / usage.calls)}</strong></div>}</div>
    <PricingNote />
    <div className={styles.tableScroll}><table><thead><tr><th>Modello</th><th>Input</th><th>In cache</th><th>Output</th><th>Totale token</th><th>Stima EUR</th></tr></thead><tbody>{Object.values(usage.models).map(model => { const cost = estimateModelCost(model, config.rates); return <tr key={model.model}><td>{model.model}{model.unknown > 0 && <small>{model.unknown} chiamate senza usage</small>}{model.detailedCalls !== undefined && <small>Input testo: {number(model.textInput || 0)} · immagini: {number(model.imageInput || 0)}</small>}</td><td>{number(model.input)}</td><td>{number(model.cached)}</td><td>{number(model.output)}</td><td>{number(model.total)}</td><td>{cost.usd === null ? "Tariffa o consumi non disponibili" : `${cost.complete ? "" : "Almeno "}${euroCost(cost.usd)}`}{!cost.complete && <small>Stima incompleta</small>}</td></tr>; })}</tbody></table></div></section>;
}

function EventCost({ event, config }: { event: UsageEvent; config: PlatformConfig }) {
  const cost = estimateEventCost(event, config.rates);
  return <>{cost.usd === null ? "Non disponibile" : `${cost.complete ? "" : "Almeno "}${euroCost(cost.usd)}`}</>;
}
