"use strict";
// Functions that turn the current state into HTML. They never call the API.

const state = {
  me: null, users: [], projects: [], members: [], tasks: [],
  scope: localStorage.getItem("tpms.scope") || "all", // dashboard: "all" | "mine"
  filter: { project: "", person: "", search: "" },    // board
};

const STATUSES = [
  { id: "todo", label: "To do" },
  { id: "in_progress", label: "In progress" },
  { id: "done", label: "Done" },
];

/* ---------- safe HTML ---------- */
// html`...` escapes every inserted value, so text typed by users can never become markup.
class SafeHtml { constructor(text) { this.text = text; } }
const escapeHtml = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const toHtml = (v) => v instanceof SafeHtml ? v.text
  : Array.isArray(v) ? v.map(toHtml).join("")
  : v === null || v === undefined || v === false ? "" : escapeHtml(v);
const html = (parts, ...values) =>
  new SafeHtml(parts.reduce((out, part, i) => out + toHtml(values[i - 1]) + part));

const ICONS = {
  dashboard: "M4 5h16v15H4zM4 10h16M8 3v4M16 3v4M8 14h3M14 14h2",
  board: "M4 4h4v16H4zM10 4h4v11h-4zM16 4h4v7h-4z",
  team: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M16 4.3a3.5 3.5 0 0 1 0 6.4M18 14.4c2.1.9 3.5 2.9 3.5 5.6",
  plus: "M12 5v14M5 12h14",
  left: "M14 6l-6 6 6 6",
  right: "M10 6l6 6-6 6",
  moon: "M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z",
  sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6L19 19M19 5l-1.4 1.4M6.4 17.6L5 19",
  out: "M10 4H5v16h5M15 8l4 4-4 4M19 12H9",
  close: "M6 6l12 12M18 6L6 18",
};
const icon = (name) => html`<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;

/* ---------- dates (YYYY-MM-DD, always the user's local day) ---------- */
const pad = (n) => String(n).padStart(2, "0");
const toIso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayIso = () => toIso(new Date());
function parseDate(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text || "");
  if (!m) return null;
  const d = new Date(+m[1], m[2] - 1, +m[3]);
  return toIso(d) === text ? d : null;
}
function addDays(n) {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}
// Days from today, or null when there is no valid date.
function daysLeft(text) {
  const d = parseDate(text);
  return d && Math.round((d - addDays(0)) / 864e5);
}
const formatDate = (d, options) => d.toLocaleDateString("en-GB", options);
function deadlineText(task) {
  const d = parseDate(task.deadline);
  if (!d) return task.deadline || "No deadline";
  const n = daysLeft(task.deadline);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  const date = formatDate(d, { day: "numeric", month: "short", year: sameYear ? undefined : "numeric" });
  if (task.status === "done") return date;
  if (n < 0) return `${date}, ${-n} ${n === -1 ? "day" : "days"} late`;
  if (n === 0) return `${date}, today`;
  if (n === 1) return `${date}, tomorrow`;
  return n < 7 ? `${date}, in ${n} days` : date;
}

/* ---------- lookups ---------- */
const byId = (items, id) => items.find((x) => x.id === Number(id));
const userName = (id) => byId(state.users, id)?.username ?? "Unknown user";
const projectName = (id) => byId(state.projects, id)?.name ?? "Unknown project";
const membersOf = (projectId) => {
  const seen = new Set();
  return state.members.filter((m) => m.project === Number(projectId) && !seen.has(m.user) && seen.add(m.user));
};
const isOverdue = (t) => t.status !== "done" && daysLeft(t.deadline) !== null && daysLeft(t.deadline) < 0;
const byDeadline = (a, b) =>
  (parseDate(a.deadline) ? a.deadline : "9999").localeCompare(parseDate(b.deadline) ? b.deadline : "9999") || a.id - b.id;
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

const avatar = (id) => {
  const name = userName(id);
  return html`<span class="avatar a${id % 5}" title="${name}" aria-hidden="true">${[...name].slice(0, 2).join("")}</span>`;
};

/* ---------- sign in ---------- */
function authView(mode, error, values = {}) {
  const isLogin = mode === "login";
  const err = error?.fields || {};
  const field = (name, label, type, autocomplete, extra) => html`
    <label class="field" for="auth-${name}">${label}
      <input id="auth-${name}" name="${name}" type="${type}" autocomplete="${autocomplete}" required
        value="${values[name]}" ${err[name] && new SafeHtml('aria-invalid="true"')} ${extra}>
      ${err[name] && html`<span class="error">${err[name]}</span>`}
    </label>`;
  const general = error && !["username", "email", "password"].some((f) => err[f]) && error.message;
  const cards = [["To do", [70, 90, 55]], ["In progress", [80, 60]], ["Done", [65]]];
  return html`
    <main class="auth">
      <section class="auth-side">
        <p class="brand">TPMS</p>
        <h1>One place for your group's tasks and deadlines</h1>
        <div class="mini" aria-hidden="true">${cards.map(([name, rows], i) => html`
          <div class="mini-col"><b>${name}</b>${rows.map((w) => html`<div class="mini-card m${i}"><i style="width:${w}%"></i><i></i></div>`)}</div>`)}
        </div>
      </section>
      <section class="auth-main">
        <form id="auth-form" data-mode="${mode}">
          <h2>${isLogin ? "Log in" : "Create an account"}</h2>
          ${general && html`<p class="alert" role="alert">${general}</p>`}
          ${field("username", "Username", "text", "username", new SafeHtml('maxlength="150" autocapitalize="none" spellcheck="false"'))}
          ${!isLogin && field("email", "Email", "email", "email")}
          ${field("password", "Password", "password", isLogin ? "current-password" : "new-password", !isLogin && new SafeHtml('minlength="8"'))}
          ${!isLogin && html`<p class="hint">Use at least 8 characters.</p>`}
          <button class="btn primary wide">${isLogin ? "Log in" : "Create account"}</button>
          <p class="switch">${isLogin ? "No account yet?" : "Already have an account?"}
            <a href="${isLogin ? "#/register" : "#/login"}">${isLogin ? "Create one" : "Log in"}</a></p>
        </form>
      </section>
    </main>`;
}

/* ---------- frame around every page ---------- */
function shell(route, content) {
  const dark = document.documentElement.dataset.theme === "dark";
  const links = [["dashboard", "Dashboard"], ["board", "Task board"], ["team", "Team"]];
  return html`
    <a class="skip" href="#main" data-action="skip">Skip to content</a>
    <header class="side">
      <a class="brand" href="#/dashboard">TPMS</a>
      <nav aria-label="Main">${links.map(([id, label]) => html`
        <a href="#/${id}" ${route === id && new SafeHtml('aria-current="page"')}>${icon(id)}<span>${label}</span></a>`)}
      </nav>
      <div class="account">
        <span class="who">${state.me && avatar(state.me.id)}<span class="who-name">${api.session?.username}</span></span>
        <button class="round" data-action="theme" data-k="theme" aria-label="${dark ? "Use light theme" : "Use dark theme"}" title="${dark ? "Light theme" : "Dark theme"}">${icon(dark ? "sun" : "moon")}</button>
        <button class="round" data-action="logout" data-k="logout" aria-label="Log out" title="Log out">${icon("out")}</button>
      </div>
    </header>
    <main id="main" tabindex="-1">${content}</main>`;
}

const pageHead = (title, actions) => html`<div class="page-head"><h1>${title}</h1><div class="actions">${actions}</div></div>`;
const newTaskButton = html`<button class="btn primary" data-action="new-task" data-k="new-task">${icon("plus")}New task</button>`;
const newProjectButton = html`<button class="btn" data-action="new-project" data-k="new-project">${icon("plus")}New project</button>`;

const loadingView = () => html`<div class="empty" role="status"><p>Loading your projects…</p></div>`;
const errorView = (message) => html`<div class="empty" role="alert"><h1>Could not load your data</h1><p>${message}</p>
  <button class="btn primary" data-action="retry">Try again</button></div>`;
const noProjectsView = () => html`<div class="empty">
  <h1>Start with a project</h1>
  <p>A project holds your group's members and tasks. Create one, or ask a teammate to add <b>${api.session?.username}</b> to theirs.</p>
  <button class="btn primary" data-action="new-project" data-k="new-project">${icon("plus")}New project</button></div>`;

/* ---------- dashboard ---------- */
function dashboardView() {
  if (!state.projects.length) return noProjectsView();
  const mine = state.scope === "mine";
  const tasks = state.tasks.filter((t) => !mine || t.assignedTo === state.me?.id);
  const open = tasks.filter((t) => t.status !== "done").sort(byDeadline);
  const overdue = open.filter(isOverdue);
  const week = open.filter((t) => { const n = daysLeft(t.deadline); return n !== null && n >= 0 && n < 7; });
  const nearest = open.filter((t) => parseDate(t.deadline)).slice(0, 5);
  const days = Array.from({ length: 14 }, (_, i) => {
    const date = addDays(i);
    return { date, i, tasks: open.filter((t) => t.deadline === toIso(date)) };
  });
  const title = week.length ? `${plural(week.length, "deadline")} in the next 7 days` : "No deadlines in the next 7 days";
  const scopeButton = (id, label) => html`<button data-action="scope" data-value="${id}" data-k="scope-${id}" aria-pressed="${String(state.scope === id)}">${label}</button>`;

  return html`
    ${pageHead(title, html`<div class="segment" role="group" aria-label="Whose tasks">${scopeButton("all", "All tasks")}${scopeButton("mine", "My tasks")}</div>${newTaskButton}`)}
    <dl class="figures">
      <div><dt>Pending</dt><dd>${open.length - overdue.length}</dd></div>
      <div class="${overdue.length ? "bad" : ""}"><dt>Overdue</dt><dd>${overdue.length}</dd></div>
      <div><dt>Completed</dt><dd>${tasks.length - open.length}</dd></div>
    </dl>
    <div class="dash">
      <section aria-labelledby="h-days">
        <h2 id="h-days">Next two weeks</h2>
        ${days.some((d) => d.tasks.length) ? "" : html`<p class="muted days-none">Nothing is due in the next two weeks.</p>`}
        <ol class="days">${days.map(({ date, i, tasks: due }) => html`
          <li class="day ${due.length > 1 ? "busy" : ""} ${due.length ? "" : "free"} ${i === 0 ? "today" : ""}">
            <span class="day-name"><b>${date.getDate()}</b> ${(i === 0 || date.getDate() === 1) && `${formatDate(date, { month: "short" })}, `}${formatDate(date, { weekday: "short" })}${i === 0 && html` <em>Today</em>`}</span>
            ${due.slice(0, 3).map((t) => html`<button class="chip" data-action="edit-task" data-id="${t.id}" data-k="day-${t.id}" title="${t.title}, ${projectName(t.project)}"><span>${t.title}</span></button>`)}
            ${due.length > 3 && html`<a class="more" href="#/board">${due.length - 3} more</a>`}
          </li>`)}</ol>
      </section>
      <section aria-labelledby="h-near">
        <h2 id="h-near">Nearest deadlines</h2>
        ${nearest.length ? html`<ul class="rows">${nearest.map((t) => html`<li>
            <button class="row" data-action="edit-task" data-id="${t.id}" data-k="near-${t.id}">
              <b>${t.title}</b>
              <span class="row-main"><span class="due ${isOverdue(t) ? "late" : ""}">${deadlineText(t)}</span><span class="muted">${projectName(t.project)}</span></span>
            </button></li>`)}</ul>`
          : html`<p class="muted">No open tasks with a deadline.</p>`}
      </section>
    </div>
    <section aria-labelledby="h-progress">
      <h2 id="h-progress">Project progress</h2>
      <ul class="progress-list">${state.projects.map((p) => {
        const all = tasks.filter((t) => t.project === p.id);
        const done = all.filter((t) => t.status === "done").length;
        const doing = all.filter((t) => t.status === "in_progress").length;
        const pct = (n) => all.length ? (n / all.length) * 100 : 0;
        return html`<li><a href="#/board?project=${p.id}">${p.name}</a>
          <span class="bar" aria-hidden="true"><i class="done" style="width:${pct(done)}%"></i><i class="doing" style="width:${pct(doing)}%"></i></span>
          <span class="muted">${all.length ? `${done} of ${all.length} done${doing ? `, ${doing} in progress` : ""}` : "No tasks yet"}</span></li>`;
      })}</ul>
    </section>`;
}

/* ---------- board ---------- */
function taskCard(t) {
  const at = STATUSES.findIndex((s) => s.id === t.status);
  const move = (to, name) => STATUSES[to] && html`<button class="round small" data-action="move" data-id="${t.id}" data-to="${STATUSES[to].id}" data-k="${name}-${t.id}"
    aria-label="Move ${t.title} to ${STATUSES[to].label}" title="Move to ${STATUSES[to].label}">${icon(name)}</button>`;
  return html`<li class="card" draggable="true" data-id="${t.id}">
    <button class="card-title" data-action="edit-task" data-id="${t.id}" data-k="card-${t.id}">${t.title}</button>
    <span class="muted">${projectName(t.project)}</span>
    <span class="due ${isOverdue(t) ? "late" : ""}">${deadlineText(t)}</span>
    <div class="card-foot">
      <span class="who">${t.assignedTo ? html`${avatar(t.assignedTo)}<span class="who-name">${userName(t.assignedTo)}</span>` : html`<span class="muted">Unassigned</span>`}</span>
      <span class="moves">${move(at - 1, "left")}${move(at + 1, "right")}</span>
    </div></li>`;
}

function boardColumns() {
  const { project, person, search } = state.filter;
  const query = search.trim().toLocaleLowerCase();
  const visible = state.tasks.filter((t) =>
    (!project || t.project === Number(project)) &&
    (!person || (person === "none" ? !t.assignedTo : t.assignedTo === Number(person))) &&
    (!query || t.title.toLocaleLowerCase().includes(query))).sort(byDeadline);
  const filtered = project || person || query;
  return html`${STATUSES.map((s) => {
    const items = visible.filter((t) => t.status === s.id);
    return html`<section class="col ${s.id}" data-status="${s.id}" aria-labelledby="col-${s.id}">
      <h2 id="col-${s.id}">${s.label} <span class="count">${items.length}</span></h2>
      ${items.length ? html`<ul>${items.map(taskCard)}</ul>` : html`<p class="muted col-empty">${filtered ? "No tasks match the filters." : "No tasks here."}</p>`}
      <button class="add" data-action="new-task" data-status="${s.id}" data-k="add-${s.id}">${icon("plus")}Add task</button>
    </section>`;
  })}`;
}

const option = (value, label, selected) =>
  html`<option value="${value}" ${String(value) === String(selected ?? "") && new SafeHtml("selected")}>${label}</option>`;

function boardView() {
  if (!state.projects.length) return noProjectsView();
  const { project, person, search } = state.filter;
  const people = [...new Set(state.members.filter((m) => !project || m.project === Number(project)).map((m) => m.user))]
    .sort((a, b) => userName(a).localeCompare(userName(b)));
  return html`
    ${pageHead("Task board", newTaskButton)}
    <div class="filters">
      <label for="f-project">Project
        <select id="f-project" data-filter="project">${option("", "All projects", project)}${state.projects.map((p) => option(p.id, p.name, project))}</select></label>
      <label for="f-person">Assigned to
        <select id="f-person" data-filter="person">${option("", "Anyone", person)}${option("none", "Nobody", person)}${people.map((id) => option(id, userName(id), person))}</select></label>
      <label for="f-search">Search
        <input id="f-search" data-filter="search" type="search" placeholder="Task title" value="${search}"></label>
    </div>
    <div class="board" id="columns">${boardColumns()}</div>`;
}

/* ---------- team ---------- */
function teamView() {
  if (!state.projects.length) return noProjectsView();
  return html`${pageHead("Team", newProjectButton)}
    <div class="projects">${state.projects.map((p) => {
      const isOwner = p.owner === state.me?.id;
      const members = membersOf(p.id).sort((a, b) => (b.user === p.owner) - (a.user === p.owner) || userName(a.user).localeCompare(userName(b.user)));
      const tasks = state.tasks.filter((t) => t.project === p.id).sort(byDeadline);
      const outsiders = state.users.filter((u) => !members.some((m) => m.user === u.id)).sort((a, b) => a.username.localeCompare(b.username));
      const unassigned = tasks.filter((t) => !t.assignedTo);
      const taskList = (items) => items.length
        ? html`<ul class="tags">${items.map((t) => html`<li><button class="tag ${t.status}" data-action="edit-task" data-id="${t.id}" data-k="team-${t.id}">${t.title}<span> ${STATUSES.find((s) => s.id === t.status)?.label}</span></button></li>`)}</ul>`
        : html`<span class="muted">No tasks</span>`;
      return html`<section class="project" aria-labelledby="p-${p.id}">
        <div class="project-head">
          <div><h2 id="p-${p.id}">${p.name}</h2><p class="muted">Owned by ${isOwner ? "you" : userName(p.owner)}, ${plural(members.length, "member")}, ${plural(tasks.length, "task")}</p></div>
          <div class="actions">
            <a class="btn" href="#/board?project=${p.id}">Open board</a>
            ${isOwner && html`<button class="btn" data-action="rename-project" data-id="${p.id}" data-k="ren-${p.id}" aria-label="Rename ${p.name}">Rename</button>
            <button class="btn danger" data-action="delete-project" data-id="${p.id}" data-k="del-${p.id}" aria-label="Delete ${p.name}">Delete</button>`}
          </div>
        </div>
        <ul class="members">${members.map((m) => html`<li>
            <span class="who">${avatar(m.user)}<span><b class="who-name">${userName(m.user)}</b><span class="muted">${m.user === p.owner ? "Owner" : "Member"}</span></span></span>
            ${taskList(tasks.filter((t) => t.assignedTo === m.user))}
            ${m.user !== p.owner && (isOwner || m.user === state.me?.id) ? html`<button class="btn quiet" data-action="remove-member" data-id="${m.id}" data-k="rm-${m.id}" aria-label="${m.user === state.me?.id ? `Leave ${p.name}` : `Remove ${userName(m.user)} from ${p.name}`}">${m.user === state.me?.id ? "Leave" : "Remove"}</button>` : html`<span></span>`}
          </li>`)}
          ${unassigned.length > 0 && html`<li><span class="who muted">Unassigned</span>${taskList(unassigned)}<span></span></li>`}
        </ul>
        ${isOwner && (outsiders.length ? html`<form class="invite" data-project="${p.id}">
            <label for="inv-${p.id}">Add a member</label>
            <select id="inv-${p.id}" name="user" required><option value="">Choose a user</option>${outsiders.map((u) => option(u.id, u.username))}</select>
            <button class="btn">Add</button></form>`
          : html`<p class="muted">Every registered user is already in this project.</p>`)}
      </section>`;
    })}</div>`;
}

/* ---------- dialogs ---------- */
const dialogFrame = (title, body, buttons) => html`<form method="dialog" novalidate>
  <div class="dialog-head"><h2 id="dialog-title">${title}</h2>
    <button type="button" class="round" data-action="close-dialog" aria-label="Close">${icon("close")}</button></div>
  <p class="alert" role="alert" hidden></p>${body}
  <div class="dialog-foot">${buttons}</div></form>`;

const cancelButton = html`<button type="button" class="btn" data-action="close-dialog">Cancel</button>`;
const fieldError = (name) => html`<span class="error" data-error="${name}"></span>`;

const assigneeOptions = (projectId, selected) => html`${option("", "Nobody", selected)}${membersOf(projectId)
  .sort((a, b) => userName(a.user).localeCompare(userName(b.user))).map((m) => option(m.user, userName(m.user), selected))}`;

function taskDialog(task) {
  const badDate = task.deadline && !parseDate(task.deadline);
  return dialogFrame(task.id ? "Edit task" : "New task", html`
    <label class="field" for="t-title">Title<input id="t-title" name="title" maxlength="100" value="${task.title}" autocomplete="off">${fieldError("title")}</label>
    <label class="field" for="t-project">Project<select id="t-project" name="project">${state.projects.map((p) => option(p.id, p.name, task.project))}</select>${fieldError("project")}</label>
    <div class="pair">
      <label class="field" for="t-status">Status<select id="t-status" name="status">${STATUSES.map((s) => option(s.id, s.label, task.status))}</select>${fieldError("status")}</label>
      <label class="field" for="t-deadline">Deadline<input id="t-deadline" name="deadline" type="date" min="1000-01-01" max="9999-12-31" value="${badDate ? "" : task.deadline}">${fieldError("deadline")}</label>
    </div>
    ${badDate && html`<p class="hint">The saved deadline “${task.deadline}” is not a valid date. Pick a new one.</p>`}
    <label class="field" for="t-assignee">Assigned to<select id="t-assignee" name="assignedTo">${assigneeOptions(task.project, task.assignedTo)}</select>${fieldError("assignedTo")}</label>`,
  html`${task.id && html`<button type="button" class="btn danger push" data-action="delete-task" data-id="${task.id}">Delete</button>`}
    ${cancelButton}<button class="btn primary">${task.id ? "Save changes" : "Add task"}</button>`);
}

const projectDialog = (project) => dialogFrame(project ? "Rename project" : "New project",
  html`<label class="field" for="p-name">Name<input id="p-name" name="name" maxlength="100" value="${project?.name}" autocomplete="off">${fieldError("name")}</label>`,
  html`${cancelButton}<button class="btn primary">${project ? "Save name" : "Create project"}</button>`);

const confirmDialog = (title, text, button) => dialogFrame(title, html`<p>${text}</p>`,
  html`${cancelButton}<button class="btn danger solid">${button}</button>`);
