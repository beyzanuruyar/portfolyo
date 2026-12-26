"use strict";
// Routing, loading data and handling clicks, forms and drag and drop.

const $ = (selector, root = document) => root.querySelector(selector);
const app = $("#app"), dialog = $("#dialog"), toastBox = $("#toast");
const TITLES = { dashboard: "Dashboard", board: "Task board", team: "Team", login: "Log in", register: "Create an account" };

let loaded = false, loadError = "", authError = null, authValues = {}, loadNumber = 0;

function route() {
  const [path, query] = location.hash.replace(/^#\/?/, "").split("?");
  return { name: path || "dashboard", params: new URLSearchParams(query) };
}
const go = (hash) => { if (location.hash === hash) onRoute(); else location.hash = hash; };

/* ---------- drawing ---------- */
function render() {
  const { name } = route();
  document.title = `${TITLES[name] || "Dashboard"} · TPMS`;
  // Remember the focused control, because the page is redrawn from scratch.
  const active = document.activeElement;
  const key = app.contains(active) ? (active.id ? `#${active.id}` : active.dataset.k && `[data-k="${active.dataset.k}"]`) : "";
  const caret = active?.type === "search" ? active.selectionStart : null;
  const scroll = [$("#columns")?.scrollLeft || 0, window.scrollY];

  if (!api.session) {
    app.innerHTML = authView(name === "register" ? "register" : "login", authError, authValues).text;
  } else {
    const view = { dashboard: dashboardView, board: boardView, team: teamView }[name] || dashboardView;
    app.innerHTML = shell(name, loadError && !loaded ? errorView(loadError) : loaded ? view() : loadingView()).text;
    if ($("#columns")) $("#columns").scrollLeft = scroll[0];
    window.scrollTo(0, scroll[1]);
  }
  const again = key && $(key, app);
  if (again) {
    again.focus({ preventScroll: true });
    if (caret !== null) again.setSelectionRange(caret, caret);
  }
}

function toast(message, isError = false) {
  toastBox.textContent = message;
  toastBox.className = isError ? "show bad" : "show";
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { toastBox.className = ""; }, isError ? 7000 : 3500);
}

/* ---------- data ---------- */
async function load() {
  const number = ++loadNumber;
  try {
    const [users, projects, members, tasks] = await Promise.all(["/users/", "/projects/", "/members/", "/tasks/"].map(api.list));
    if (number !== loadNumber || !api.session) return; // a newer request has replaced this one
    const next = { users, projects: projects.sort((a, b) => a.id - b.id), members, tasks };
    const me = users.find((u) => u.username === api.session.username) || null;
    const changed = !loaded || JSON.stringify(next) !== JSON.stringify({ users: state.users, projects: state.projects, members: state.members, tasks: state.tasks });
    Object.assign(state, next, { me });
    if (state.filter.project && !byId(state.projects, state.filter.project)) state.filter.project = "";
    loaded = true; loadError = "";
    if (changed) render();
  } catch (error) {
    if (number !== loadNumber || !api.session) return;
    loadError = error.message;
    if (loaded) toast(error.message, true); else render();
  }
}

function resetData() {
  loadNumber++;
  toastBox.className = "";
  loaded = false; loadError = ""; authError = null; authValues = {};
  Object.assign(state, { me: null, users: [], projects: [], members: [], tasks: [], filter: { project: "", person: "", search: "" } });
  if (dialog.open) dialog.close();
}

function onRoute() {
  const { name, params } = route();
  if (location.hash === "#main") return;
  if (!api.session) {
    if (name !== "login" && name !== "register") return location.replace("#/login");
    authError = null;
    render();
    $("#auth-username").focus();
    return;
  }
  if (!["dashboard", "board", "team"].includes(name)) return location.replace("#/dashboard");
  if (name === "board" && params.has("project")) {
    state.filter = { project: params.get("project"), person: "", search: "" };
    history.replaceState(null, "", "#/board");
  }
  render();
  window.scrollTo(0, 0);
  load();
}

/* ---------- dialogs ---------- */
let submitDialog = null;

function openDialog(content, onSubmit) {
  submitDialog = onSubmit;
  dialog.innerHTML = content.text;
  if (!dialog.open) dialog.showModal();
  $("input, .dialog-foot .btn", dialog)?.focus();
}

function showDialogError(error) {
  let placed = false;
  for (const box of dialog.querySelectorAll("[data-error]")) {
    const message = error.fields?.[box.dataset.error] || "";
    box.textContent = message;
    const input = $(`[name="${box.dataset.error}"]`, dialog);
    if (message) input.setAttribute("aria-invalid", "true"); else input.removeAttribute("aria-invalid");
    if (message && !placed) { input.focus(); placed = true; }
  }
  const alert = $(".alert", dialog);
  alert.hidden = placed;
  alert.textContent = placed ? "" : error.message;
}

dialog.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (dialog.dataset.busy) return;
  const form = event.target, handler = submitDialog;
  dialog.dataset.busy = "1";
  form.querySelectorAll(".dialog-foot .btn").forEach((b) => { b.disabled = true; });
  try {
    await handler(Object.fromEntries(new FormData(form)), form);
    if (form.isConnected) dialog.close();
  } catch (error) {
    if (!(error instanceof ApiError)) console.error(error);
    if (form.isConnected) {
      form.querySelectorAll(".dialog-foot .btn").forEach((b) => { b.disabled = false; });
      showDialogError(error);
    }
  } finally {
    delete dialog.dataset.busy;
  }
});
dialog.addEventListener("change", (event) => {
  // The assignee must be a member of the chosen project.
  if (event.target.id === "t-project") {
    const select = $("#t-assignee");
    select.innerHTML = assigneeOptions(event.target.value, select.value).text;
  }
});
dialog.addEventListener("mousedown", (event) => {
  if (event.target === dialog && !$("input", dialog)) dialog.close(); // never lose typed text by a stray click
});

const required = (name, message) => new ApiError(400, message, { [name]: message });

function editTask(task) {
  openDialog(taskDialog(task), async (data, form) => {
    const title = data.title.trim();
    if (!title) throw required("title", "Enter a title.");
    if (!form.elements.deadline.validity.valid) throw required("deadline", "Enter a complete date, or clear it.");
    const body = {
      title, status: data.status, deadline: data.deadline,
      project: Number(data.project), assignedTo: data.assignedTo ? Number(data.assignedTo) : null,
    };
    if (task.id) await api.update("tasks", task.id, body);
    else await api.create("tasks", body);
    toast(task.id ? "Changes saved" : "Task added");
    await load();
  });
}

function editProject(project) {
  openDialog(projectDialog(project), async ({ name }) => {
    if (!name.trim()) throw required("name", "Enter a name.");
    if (project) await api.update("projects", project.id, { name: name.trim() });
    else await api.create("projects", { name: name.trim() });
    toast(project ? "Project renamed" : "Project created");
    await load();
  });
}

function confirmRemoval(title, text, button, resource, id, message) {
  openDialog(confirmDialog(title, text, button), async () => {
    await api.remove(resource, id);
    toast(message);
    await load();
  });
}

async function moveTask(id, status) {
  const task = byId(state.tasks, id);
  if (!task || task.status === status) return;
  const before = task.status;
  loadNumber++; // drop any list still on its way, it holds the old status
  task.status = status;
  render();
  // The arrow that was pressed may be gone at the end of the board: keep focus on the card.
  if (document.activeElement === document.body) $(`[data-k="card-${task.id}"]`)?.focus({ preventScroll: true });
  try {
    await api.update("tasks", id, { status });
    toast(`Moved to ${STATUSES.find((s) => s.id === status).label}`);
  } catch (error) {
    const current = byId(state.tasks, id);
    if (current?.status === status) current.status = before;
    if (api.session) { render(); toast(error.message, true); }
  }
}

/* ---------- clicks ---------- */
const actions = {
  skip: (el, event) => { event.preventDefault(); $("#main").focus(); },
  retry: () => { loadError = ""; render(); load(); },
  theme: () => {
    const root = document.documentElement;
    root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
    localStorage.setItem("tpms.theme", root.dataset.theme);
    render();
  },
  logout: () => { api.logout(); resetData(); go("#/login"); },
  scope: (el) => { state.scope = el.dataset.value; localStorage.setItem("tpms.scope", state.scope); render(); },
  "close-dialog": () => dialog.close(),
  "new-task": (el) => {
    const onBoard = route().name === "board";
    editTask({ title: "", status: el.dataset.status || "todo", deadline: "", assignedTo: null,
      project: Number(onBoard && state.filter.project) || state.projects[0].id });
  },
  "edit-task": (el) => { const task = byId(state.tasks, el.dataset.id); if (task) editTask(task); },
  "delete-task": (el) => {
    const task = byId(state.tasks, el.dataset.id);
    if (task) confirmRemoval("Delete this task?", `“${task.title}” will be deleted for everyone in ${projectName(task.project)}.`, "Delete task", "tasks", task.id, "Task deleted");
  },
  move: (el) => moveTask(Number(el.dataset.id), el.dataset.to),
  "new-project": () => editProject(null),
  "rename-project": (el) => editProject(byId(state.projects, el.dataset.id)),
  "delete-project": (el) => {
    const project = byId(state.projects, el.dataset.id);
    const count = state.tasks.filter((t) => t.project === project.id).length;
    confirmRemoval("Delete this project?", `“${project.name}” and its ${plural(count, "task")} will be deleted for every member.`, "Delete project", "projects", project.id, "Project deleted");
  },
  "remove-member": (el) => {
    const member = byId(state.members, el.dataset.id);
    const me = member.user === state.me?.id, project = projectName(member.project);
    confirmRemoval(me ? "Leave this project?" : "Remove this member?",
      me ? `You will no longer see ${project}. Your tasks in it become unassigned.`
        : `${userName(member.user)} will no longer see ${project}. Their tasks in it become unassigned.`,
      me ? "Leave project" : "Remove member", "members", member.id, me ? `You left ${project}` : "Member removed");
  },
};
document.addEventListener("click", (event) => {
  const el = event.target.closest("[data-action]");
  if (el) actions[el.dataset.action](el, event);
});

/* ---------- page forms and filters ---------- */
app.addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.target, button = $("button:not([type=button])", form);
  const data = Object.fromEntries(new FormData(form));
  button.disabled = true;
  try {
    if (form.id === "auth-form") {
      const username = data.username.trim();
      authValues = { username, email: data.email };
      if (form.dataset.mode === "register") await api.register({ username, email: data.email.trim(), password: data.password });
      await api.login(username, data.password);
      resetData();
      go("#/dashboard");
    } else {
      await api.create("members", { project: Number(form.dataset.project), user: Number(data.user) });
      toast(`${userName(data.user)} added`);
      await load();
    }
  } catch (error) {
    if (!(error instanceof ApiError)) console.error(error);
    if (form.id === "auth-form") {
      authError = error;
      render();
      ($("[aria-invalid]", app) || $("#auth-password")).focus();
    } else {
      button.disabled = false;
      toast(error.message, true);
    }
  }
});
app.addEventListener("input", (event) => {
  const name = event.target.dataset.filter;
  if (!name) return;
  state.filter[name] = event.target.value;
  if (name === "project") {
    // Drop a person filter that is not possible in the new project.
    const { project, person } = state.filter;
    if (project && Number(person) && !membersOf(project).some((m) => m.user === Number(person))) state.filter.person = "";
    render();
  } else {
    $("#columns").innerHTML = boardColumns().text;
  }
});

/* ---------- drag and drop on the board ---------- */
let dragged = null;
const clearDrop = () => document.querySelectorAll(".drop").forEach((el) => el.classList.remove("drop"));
app.addEventListener("dragstart", (event) => {
  const card = event.target.closest?.(".card");
  if (!card) return;
  dragged = Number(card.dataset.id);
  event.dataTransfer.effectAllowed = "move";
  event.dataTransfer.setData("text/plain", card.dataset.id); // Firefox needs data to start a drag
  card.classList.add("dragging");
});
app.addEventListener("dragover", (event) => {
  const column = dragged && event.target.closest?.(".col");
  if (!column) return;
  event.preventDefault();
  if (!column.classList.contains("drop")) { clearDrop(); column.classList.add("drop"); }
});
app.addEventListener("drop", (event) => {
  const column = dragged && event.target.closest?.(".col");
  if (!column) return;
  event.preventDefault();
  const id = dragged;
  dragged = null;
  clearDrop();
  $(".dragging")?.classList.remove("dragging");
  moveTask(id, column.dataset.status);
});
app.addEventListener("dragend", () => { dragged = null; clearDrop(); $(".dragging")?.classList.remove("dragging"); });

/* ---------- start ---------- */
window.addEventListener("hashchange", onRoute);
window.addEventListener("tpms:expired", () => {
  resetData();
  go("#/login");
  toast("Your session has ended. Log in again.", true);
});
// Another tab logged in or out.
window.addEventListener("storage", (event) => { if (event.key === "tpms.session") location.reload(); });
// Pick up changes made by teammates when the user comes back to this tab.
document.addEventListener("visibilitychange", () => { if (!document.hidden && api.session && loaded && !dragged) load(); });
onRoute();
