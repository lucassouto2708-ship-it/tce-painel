// Painel TCE-MG — front estático (GitHub Pages) lendo o Supabase.
const SUPABASE_URL = "https://tnefsyowmyxpaokltzhn.supabase.co";
const SUPABASE_KEY = "sb_publishable_fiHJaBZyOUEMhuwwGCYOPg_nbzI0G_w"; // chave pública; quem protege é o RLS
const sb = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmtD = (d) => (d ? d.split("-").reverse().join("/") : "—");
const fmtTs = (t) => (t ? new Date(t).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "—");
const LINK = (n) => `https://www.tce.mg.gov.br/pesquisa_processo.asp?cod_processo=${encodeURIComponent(n)}`;
const DIA = 86400000;
const hojeMs = () => { const d = new Date(); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()); };
const diasDesde = (iso) => (iso ? Math.floor((hojeMs() - Date.parse(iso)) / DIA) : null);

const S = { perfil: null, processos: [], tram: [], execs: [], porNum: new Map() };
const limiar = () => Number(localStorage.getItem("limiarParado")) || 60;

// ---------------------------------------------------------------- dados
async function buscarTudo(tabela, colunas, ordem) {
  const out = [];
  for (let i = 0; ; i += 1000) {
    let q = sb.from(tabela).select(colunas).range(i, i + 999);
    for (const [c, asc] of ordem) q = q.order(c, { ascending: asc });
    const { data, error } = await q;
    if (error) throw error;
    out.push(...data);
    if (data.length < 1000) return out;
  }
}

async function carregar() {
  const [proc, tram, ex] = await Promise.all([
    buscarTudo("processos", "*", [["numero", true]]),
    buscarTudo("tramitacoes", "*", [["data_origem", false], ["guia", false]]),
    sb.from("execucoes").select("*").order("inicio", { ascending: false }).limit(30).then((r) => r.data || []),
  ]);
  S.processos = proc; S.tram = tram; S.execs = ex;
  S.porNum = new Map(proc.map((p) => [p.numero, Object.assign(p, { trams: [] })]));
  for (const t of tram) S.porNum.get(t.numero)?.trams.push(t);
  for (const p of proc) {
    p.ult = p.trams[0] || null;
    p.dias = p.ult ? diasDesde(p.ult.data_origem) : null;
    p.encerrado = /ARQUIV/i.test(p.situacao || "");
    p.parado = p.acompanhar && !p.encerrado && p.dias !== null && p.dias > limiar();
  }
}

// ---------------------------------------------------------------- helpers de tela
function tagProcesso(p) {
  if (p.encerrado) return '<span class="tag gray">Arquivado</span>';
  if (p.parado) return `<span class="tag warn">Parado há ${p.dias} d</span>`;
  if (p.dias !== null && p.dias <= 7) return '<span class="tag ok">Movimentou</span>';
  return "";
}
const linkProc = (p) => `<a class="num" href="#/proc/${encodeURIComponent(p.numero)}">${esc(p.numero)}</a>`;
const rotuloProc = (p) => (p.exercicio ? `Exercício ${esc(p.exercicio)}` : esc(p.descricao));
const prefeituras = () => [...new Set(S.processos.map((p) => p.prefeitura))].sort((a, b) => a.localeCompare(b, "pt-BR"));
const acompanhados = (pref) => S.processos.filter((p) => p.acompanhar && (!pref || p.prefeitura === pref));

function tabelaMov(trams, comPref = true) {
  if (!trams.length) return '<div class="empty">Nenhuma movimentação encontrada.</div>';
  const linhas = trams.map((t) => {
    const p = S.porNum.get(t.numero);
    return `<tr>
      <td>${fmtD(t.data_origem)}${t.leitura_inicial ? "" : ' <span class="tag new">nova</span>'}</td>
      ${comPref ? `<td>${esc(p?.prefeitura)}</td>` : ""}
      <td>${p ? linkProc(p) : esc(t.numero)}<br><small class="muted">${p ? rotuloProc(p) : ""}</small></td>
      <td><b>${esc(t.ocorrencia)}</b><br><small class="muted">${esc(t.origem)} ➜ ${esc(t.destino)}</small></td></tr>`;
  }).join("");
  return `<div class="tablewrap"><table><thead><tr><th>Data</th>${comPref ? "<th>Prefeitura</th>" : ""}<th>Processo</th><th>Movimentação</th></tr></thead><tbody>${linhas}</tbody></table></div>`;
}

// ---------------------------------------------------------------- telas
function telaHome() {
  const ac = acompanhados();
  const ult = S.execs[0];
  const horas = ult ? (Date.now() - new Date(ult.inicio)) / 3600000 : null;
  const erros = ult && Array.isArray(ult.erros) ? ult.erros : [];
  const mov7 = S.tram.filter((t) => { const d = diasDesde(t.data_origem); return d !== null && d <= 7 && S.porNum.get(t.numero)?.acompanhar; });
  const parados = ac.filter((p) => p.parado);
  const alerta = !ult ? "Nenhuma verificação registrada ainda."
    : horas > 20 ? `A última verificação foi há ${Math.floor(horas)} horas. O monitor pode estar parado.`
    : erros.length ? `A última verificação teve ${erros.length} erro(s): ${erros.map((e) => esc(e[0])).join(", ")}.` : "";

  const cards = prefeituras().map((nome) => {
    const ps = acompanhados(nome);
    const m7 = mov7.filter((t) => S.porNum.get(t.numero).prefeitura === nome).length;
    const par = ps.filter((p) => p.parado).length;
    const ultData = ps.map((p) => p.ult?.data_origem).filter(Boolean).sort().pop();
    return `<a class="card" href="#/pref/${encodeURIComponent(nome)}"><h4>${esc(nome)}</h4>
      <div class="row"><span>Processos acompanhados</span><b>${ps.length}</b></div>
      <div class="row"><span>Movimentações (7 dias)</span><b>${m7}</b></div>
      <div class="row"><span>Parados</span><b>${par ? `<span class="tag warn">${par}</span>` : "0"}</b></div>
      <div class="row"><span>Última movimentação</span><b>${fmtD(ultData)}</b></div></a>`;
  }).join("");

  return `<h2>Visão geral</h2><p class="sub">Natureza PCTAS Executivo Municipal, de 2021 em diante.</p>
  ${alerta ? `<div class="stale">⚠️ ${alerta}</div>` : ""}
  <div class="kpis">
    <div class="kpi"><b>${prefeituras().length}</b><span>prefeituras</span></div>
    <div class="kpi"><b>${ac.length}</b><span>processos acompanhados</span></div>
    <div class="kpi"><b>${mov7.length}</b><span>movimentações nos últimos 7 dias</span></div>
    <div class="kpi ${parados.length ? "alert" : ""}"><b>${parados.length}</b><span>parados há mais de ${limiar()} dias</span></div>
    <div class="kpi"><b style="font-size:17px">${fmtTs(ult?.fim || ult?.inicio)}</b><span>última verificação ${erros.length ? "(com erros)" : "sem erros"}</span></div>
  </div>
  <h3>Prefeituras</h3><div class="grid">${cards}</div>
  <h3>Últimas movimentações</h3><div class="panel">${tabelaMov(S.tram.filter((t) => S.porNum.get(t.numero)?.acompanhar).slice(0, 15))}</div>`;
}

function telaPref(nome) {
  const todos = $("#chkTodos")?.checked;
  const base = S.processos.filter((p) => p.prefeitura === nome && (todos || p.acompanhar));
  if (!S.processos.some((p) => p.prefeitura === nome)) return '<div class="empty">Prefeitura não encontrada.</div>';
  base.sort((a, b) => (b.data || "").localeCompare(a.data || ""));
  const linhas = base.map((p) => `<tr>
    <td>${linkProc(p)}<br><small class="muted"><a href="${LINK(p.numero)}" target="_blank" rel="noopener">abrir no TCE ↗</a></small></td>
    <td>${rotuloProc(p)}<br><small class="muted">Autuado em ${fmtD(p.data)}</small></td>
    <td>${esc(p.situacao) || "—"}<br><small class="muted">${esc(p.localizacao)}</small></td>
    <td>${p.ult ? `${fmtD(p.ult.data_origem)}<br><small class="muted">${esc(p.ult.ocorrencia)}</small>` : "—"}</td>
    <td>${tagProcesso(p)}${p.novo_processo ? ` <span class="tag bad">novo proc. ${esc(p.novo_processo)}</span>` : ""}${p.acompanhar ? "" : '<span class="tag gray">não acompanhado</span>'}</td></tr>`).join("");
  return `<div class="crumb"><a href="#/">Visão geral</a> › ${esc(nome)}</div>
  <h2>${esc(nome)}</h2><p class="sub">${acompanhados(nome).length} processos acompanhados</p>
  <div class="toolbar"><label><input type="checkbox" id="chkTodos" ${todos ? "checked" : ""}> mostrar também os não acompanhados (anteriores a 2021)</label></div>
  <div class="panel"><div class="tablewrap"><table><thead><tr><th>Processo</th><th>Descrição</th><th>Situação / localização</th><th>Última movimentação</th><th>Status</th></tr></thead><tbody>${linhas}</tbody></table></div></div>`;
}

async function telaProc(numero) {
  const p = S.porNum.get(numero);
  if (!p) return '<div class="empty">Processo não encontrado.</div>';
  const [{ data: hist }, { data: notas }] = await Promise.all([
    sb.from("historico_processo").select("*").eq("numero", numero).order("em", { ascending: false }),
    sb.from("notas").select("*").eq("numero", numero).order("criado_em", { ascending: false }),
  ]);
  const tl = p.trams.map((t) => `<li class="${t.leitura_inicial ? "" : "n"}"><div class="d">${fmtD(t.data_origem)} — ${esc(t.ocorrencia)} ${t.leitura_inicial ? "" : '<span class="tag new">nova</span>'}</div>
    <div class="o">${esc(t.origem)} ➜ ${esc(t.destino)} · guia ${esc(t.guia)}</div></li>`).join("");
  const eu = S.perfil;
  const ln = (notas || []).map((n) => `<div class="nota">${esc(n.texto).replace(/\n/g, "<br>")}<br><small>${esc(n.autor)} · ${fmtTs(n.criado_em)}
    ${n.autor === eu.email || eu.role === "admin" ? `· <a href="#" data-del-nota="${n.id}">apagar</a>` : ""}</small></div>`).join("");
  const lh = (hist || []).map((h) => `<tr><td>${fmtTs(h.em)}</td><td>${esc(h.situacao_antes) || "—"} ➜ ${esc(h.situacao_depois) || "—"}</td><td>${esc(h.localizacao_antes) || "—"} ➜ ${esc(h.localizacao_depois) || "—"}</td></tr>`).join("");
  return `<div class="crumb"><a href="#/">Visão geral</a> › <a href="#/pref/${encodeURIComponent(p.prefeitura)}">${esc(p.prefeitura)}</a> › ${esc(p.numero)}</div>
  <h2>Processo ${esc(p.numero)} ${tagProcesso(p)}</h2><p class="sub">${esc(p.descricao)}</p>
  <div class="panel"><div class="info">
    <div><small>Situação</small>${esc(p.situacao) || "—"}</div><div><small>Localização</small>${esc(p.localizacao) || "—"}</div>
    <div><small>Autuado em</small>${fmtD(p.data)}</div><div><small>Última movimentação</small>${p.ult ? fmtD(p.ult.data_origem) + (p.dias !== null ? ` (há ${p.dias} d)` : "") : "—"}</div>
    ${p.novo_processo ? `<div><small>Novo processo</small>${esc(p.novo_processo)}</div>` : ""}
    <div><small>No TCE</small><a href="${LINK(p.numero)}" target="_blank" rel="noopener">abrir página do processo ↗</a></div></div></div>
  <h3>Linha do tempo</h3><div class="panel">${p.trams.length ? `<ul class="timeline">${tl}</ul>` : '<div class="empty">Sem tramitações registradas (processo não acompanhado).</div>'}</div>
  ${lh ? `<h3>Mudanças de situação / localização</h3><div class="panel"><div class="tablewrap"><table><thead><tr><th>Quando</th><th>Situação</th><th>Localização</th></tr></thead><tbody>${lh}</tbody></table></div></div>` : ""}
  <h3>Notas internas</h3><div class="panel">${ln || '<div class="empty">Nenhuma nota.</div>'}
    <form class="form" id="formNota"><textarea id="nTexto" placeholder="Ex.: prazo de defesa até…" required></textarea><button class="btn primary">Adicionar nota</button></form></div>`;
}

function telaMov() {
  const prefs = prefeituras();
  const f = telaMov.f || (telaMov.f = { pref: "", dias: "30", so: "" });
  let l = S.tram.filter((t) => { const p = S.porNum.get(t.numero); return p && p.acompanhar; });
  if (f.pref) l = l.filter((t) => S.porNum.get(t.numero).prefeitura === f.pref);
  if (f.dias) l = l.filter((t) => { const d = diasDesde(t.data_origem); return d !== null && d <= Number(f.dias); });
  if (f.so) l = l.filter((t) => !t.leitura_inicial);
  return `<h2>Movimentações</h2><p class="sub">${l.length} resultado(s)</p>
  <div class="toolbar">
    <select id="fPref"><option value="">Todas as prefeituras</option>${prefs.map((n) => `<option ${n === f.pref ? "selected" : ""}>${esc(n)}</option>`).join("")}</select>
    <select id="fDias">${[["7", "Últimos 7 dias"], ["30", "Últimos 30 dias"], ["90", "Últimos 90 dias"], ["365", "Último ano"], ["", "Tudo"]].map(([v, r]) => `<option value="${v}" ${v === f.dias ? "selected" : ""}>${r}</option>`).join("")}</select>
    <label><input type="checkbox" id="fSo" ${f.so ? "checked" : ""}> só as detectadas pelo monitor (novas)</label>
    <button class="btn small" id="btnCsv">Exportar CSV</button></div>
  <div class="panel">${tabelaMov(l.slice(0, 300))}</div>${l.length > 300 ? '<p class="muted">Mostrando as 300 mais recentes; refine os filtros.</p>' : ""}`;
}
function exportarCsv() {
  const f = telaMov.f;
  const lin = S.tram.filter((t) => { const p = S.porNum.get(t.numero); return p && p.acompanhar && (!f.pref || p.prefeitura === f.pref) && (!f.dias || diasDesde(t.data_origem) <= Number(f.dias)) && (!f.so || !t.leitura_inicial); })
    .map((t) => [S.porNum.get(t.numero).prefeitura, t.numero, fmtD(t.data_origem), t.ocorrencia, t.origem, t.destino].map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(";"));
  const blob = new Blob(["﻿" + ["Prefeitura;Processo;Data;Ocorrência;Origem;Destino", ...lin].join("\r\n")], { type: "text/csv;charset=utf-8" });
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: "movimentacoes_tce.csv" });
  a.click(); URL.revokeObjectURL(a.href);
}

// ---- usuários (admin) via Edge Function
async function chamarAdmin(body) {
  const { data, error } = await sb.functions.invoke("admin-usuarios", { body });
  if (error) {
    let msg = error.message;
    try { msg = (await error.context.json()).erro || msg; } catch (_) {}
    throw new Error(msg);
  }
  if (data?.erro) throw new Error(data.erro);
  return data;
}
async function telaUsuarios() {
  if (S.perfil.role !== "admin") return '<div class="empty">Só administradores.</div>';
  const { usuarios } = await chamarAdmin({ acao: "listar" });
  const l = usuarios.map((u) => `<tr><td>${esc(u.nome)}<br><small class="muted">${esc(u.email)}</small></td>
    <td><span class="tag ${u.role === "admin" ? "new" : "gray"}">${u.role === "admin" ? "Administrador" : "Usuário"}</span></td>
    <td><span class="tag ${u.ativo ? "ok" : "bad"}">${u.ativo ? "Ativo" : "Inativo"}</span></td>
    <td style="white-space:nowrap">
      <button class="btn small" data-u="ativo" data-id="${u.id}" data-v="${!u.ativo}">${u.ativo ? "Desativar" : "Ativar"}</button>
      <button class="btn small" data-u="role" data-id="${u.id}" data-v="${u.role === "admin" ? "usuario" : "admin"}">${u.role === "admin" ? "Tornar usuário" : "Tornar admin"}</button>
      <button class="btn small" data-u="senha" data-id="${u.id}">Nova senha</button>
      <button class="btn small danger" data-u="excluir" data-id="${u.id}">Excluir</button></td></tr>`).join("");
  return `<h2>Usuários</h2><p class="sub">Só administradores veem esta tela e criam acessos.</p>
  <div class="panel"><div class="tablewrap"><table><thead><tr><th>Nome</th><th>Papel</th><th>Situação</th><th>Ações</th></tr></thead><tbody>${l}</tbody></table></div></div>
  <h3>Novo usuário</h3><div class="panel"><form class="form" id="formUser">
    <input id="uNome" placeholder="Nome" required><input id="uEmail" type="email" placeholder="E-mail" required>
    <input id="uSenha" type="password" placeholder="Senha (mín. 8)" minlength="8" required autocomplete="new-password">
    <select id="uRole"><option value="usuario">Usuário</option><option value="admin">Administrador</option></select>
    <button class="btn primary">Criar usuário</button></form><p id="uMsg" class="erro" style="padding:0 16px 12px"></p></div>`;
}

// ---------------------------------------------------------------- roteador
async function rotear() {
  if (!S.perfil) return;
  const [, rota = "", arg = ""] = location.hash.split("/");
  const a = decodeURIComponent(arg);
  document.querySelectorAll("[data-nav]").forEach((x) => x.classList.toggle("on",
    x.dataset.nav === ({ "": "home", mov: "mov", usuarios: "usuarios" }[rota] ?? "home")));
  const v = $("#view");
  try {
    v.innerHTML = rota === "pref" ? telaPref(a) : rota === "proc" ? await telaProc(a)
      : rota === "mov" ? telaMov() : rota === "usuarios" ? await telaUsuarios() : telaHome();
  } catch (e) { v.innerHTML = `<div class="empty">Erro: ${esc(e.message)}</div>`; }
  window.scrollTo(0, 0);
}

document.addEventListener("change", (e) => {
  if (e.target.id === "chkTodos") { const [, , arg] = location.hash.split("/"); $("#view").innerHTML = telaPref(decodeURIComponent(arg)); $("#chkTodos").checked = e.target.checked; }
  if (["fPref", "fDias", "fSo"].includes(e.target.id)) {
    telaMov.f = { pref: $("#fPref").value, dias: $("#fDias").value, so: $("#fSo").checked ? "1" : "" };
    $("#view").innerHTML = telaMov();
  }
});
document.addEventListener("click", async (e) => {
  if (e.target.id === "btnCsv") return exportarCsv();
  const del = e.target.closest("[data-del-nota]");
  if (del) { e.preventDefault(); if (confirm("Apagar esta nota?")) { await sb.from("notas").delete().eq("id", del.dataset.delNota); rotear(); } return; }
  const b = e.target.closest("[data-u]");
  if (!b) return;
  try {
    const id = b.dataset.id, k = b.dataset.u;
    if (k === "ativo") await chamarAdmin({ acao: "alterar", id, ativo: b.dataset.v === "true" });
    else if (k === "role") await chamarAdmin({ acao: "alterar", id, role: b.dataset.v });
    else if (k === "senha") { const s = prompt("Nova senha (mínimo 8 caracteres):"); if (!s) return; await chamarAdmin({ acao: "senha", id, senha: s }); alert("Senha alterada."); return; }
    else if (k === "excluir") { if (!confirm("Excluir este usuário definitivamente?")) return; await chamarAdmin({ acao: "excluir", id }); }
    rotear();
  } catch (err) { alert(err.message); }
});
document.addEventListener("submit", async (e) => {
  if (e.target.id === "formNota") {
    e.preventDefault();
    const [, , arg] = location.hash.split("/");
    const { error } = await sb.from("notas").insert({ numero: decodeURIComponent(arg), texto: $("#nTexto").value.trim(), autor: S.perfil.email });
    if (error) return alert(error.message);
    rotear();
  }
  if (e.target.id === "formUser") {
    e.preventDefault();
    try {
      await chamarAdmin({ acao: "criar", nome: $("#uNome").value, email: $("#uEmail").value, senha: $("#uSenha").value, role: $("#uRole").value });
      await rotear(); $("#uMsg").className = "erro ok-msg"; $("#uMsg").textContent = "Usuário criado.";
    } catch (err) { $("#uMsg").textContent = err.message; }
  }
});
$("#busca").addEventListener("keydown", (e) => {
  if (e.key !== "Enter") return;
  const q = e.target.value.trim().toLowerCase();
  if (!q) return;
  const p = S.processos.find((x) => x.numero.includes(q));
  const pref = prefeituras().find((n) => n.toLowerCase().includes(q));
  if (p) location.hash = "#/proc/" + p.numero;
  else if (pref) location.hash = "#/pref/" + encodeURIComponent(pref);
  else alert("Nada encontrado.");
  e.target.value = "";
});
window.addEventListener("hashchange", rotear);

// ---------------------------------------------------------------- tema (claro/escuro)
function temaAtual() {
  const t = document.documentElement.getAttribute("data-tema");
  return t || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
}
document.addEventListener("click", (e) => {
  if (!e.target.closest("[data-tema-btn]")) return;
  const novo = temaAtual() === "dark" ? "light" : "dark";
  document.documentElement.setAttribute("data-tema", novo);
  try { localStorage.setItem("tema", novo); } catch (_) {}
});

// ---------------------------------------------------------------- sessão
async function iniciar() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return mostrarLogin();
  const { data: perfil } = await sb.from("profiles").select("*").eq("id", session.user.id).single();
  if (!perfil || !perfil.ativo) { await sb.auth.signOut(); mostrarLogin("Sua conta está inativa. Fale com o administrador."); return; }
  S.perfil = perfil;
  $("#login").hidden = true; $("#app").hidden = false;
  $("#quem").textContent = perfil.nome || perfil.email;
  $("#navUsuarios").hidden = perfil.role !== "admin";
  $("#view").innerHTML = '<div class="empty">Carregando…</div>';
  try { await carregar(); } catch (e) { $("#view").innerHTML = `<div class="empty">Erro ao carregar: ${esc(e.message)}</div>`; return; }
  rotear();
}
function mostrarLogin(msg = "") { $("#app").hidden = true; $("#login").hidden = false; $("#lErro").textContent = msg; S.perfil = null; }
$("#loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("#lErro").textContent = "";
  const { error } = await sb.auth.signInWithPassword({ email: $("#lEmail").value.trim(), password: $("#lSenha").value });
  if (error) { $("#lErro").textContent = "E-mail ou senha incorretos."; return; }
  $("#lSenha").value = "";
  iniciar();
});
$("#sair").addEventListener("click", async () => { await sb.auth.signOut(); location.hash = ""; mostrarLogin(); });
iniciar();
