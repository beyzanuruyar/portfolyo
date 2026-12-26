"use strict";
// Demo version of api.js for the portfolio site.
// The real app talks to the Django REST API. Here the same rules run in the
// browser, and the data is kept in this visitor's localStorage only.

class ApiError extends Error {
  constructor(status, message, fields = {}) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

const api = (() => {
  const KEY = "tpms.session";
  const DB = "tpms.demo.db.v1";

  function store(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode: keep it in memory */ }
  }
  function read(key) {
    try { return JSON.parse(localStorage.getItem(key) || "null"); } catch { return null; }
  }

  const day = (offset) => {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };

  function seed() {
    const users = [
      { id: 1, username: "demo", email: "demo@example.com", groups: [], password: "demo" },
      { id: 2, username: "elif", email: "elif@example.com", groups: [], password: "demo" },
      { id: 3, username: "mert", email: "mert@example.com", groups: [], password: "demo" },
      { id: 4, username: "zeynep", email: "zeynep@example.com", groups: [], password: "demo" },
      { id: 5, username: "can", email: "can@example.com", groups: [], password: "demo" },
    ];
    const projects = [
      { id: 1, name: "Database course project", owner: 1 },
      { id: 2, name: "Marketing presentation", owner: 2 },
    ];
    const members = [
      { id: 1, project: 1, user: 1 }, { id: 2, project: 1, user: 2 }, { id: 3, project: 1, user: 3 },
      { id: 4, project: 2, user: 2 }, { id: 5, project: 2, user: 1 }, { id: 6, project: 2, user: 4 },
    ];
    const tasks = [
      { id: 1, project: 1, title: "Draw the ER diagram", status: "done", deadline: day(-5), assignedTo: 1 },
      { id: 2, project: 1, title: "Write the SQL tables", status: "in_progress", deadline: day(2), assignedTo: 3 },
      { id: 3, project: 1, title: "Prepare test data", status: "todo", deadline: day(4), assignedTo: 2 },
      { id: 4, project: 1, title: "Write the report", status: "todo", deadline: day(9), assignedTo: 1 },
      { id: 5, project: 1, title: "Practice the demo", status: "todo", deadline: "", assignedTo: null },
      { id: 6, project: 2, title: "Market research", status: "done", deadline: day(-2), assignedTo: 4 },
      { id: 7, project: 2, title: "Design the slides", status: "in_progress", deadline: day(1), assignedTo: 1 },
      { id: 8, project: 2, title: "Rehearse the talk", status: "todo", deadline: day(6), assignedTo: 2 },
    ];
    return { users, projects, members, tasks, next: { users: 6, projects: 3, members: 7, tasks: 9 } };
  }

  let db = read(DB) || seed();
  let session = read(KEY);
  if (!session) { session = { token: "demo", username: "demo" }; store(KEY, session); }
  const save = () => store(DB, db);

  const me = () => db.users.find((u) => u.username === session?.username);
  const fail = (status, fields) => {
    const message = fields.detail || Object.values(fields)[0];
    throw new ApiError(status, message, fields);
  };
  const isMember = (projectId, userId) => db.members.some((m) => m.project === projectId && m.user === userId);
  const myProjects = () => db.projects.filter((p) => isMember(p.id, me()?.id)).map((p) => p.id);
  const publicUser = ({ password, ...u }) => u;
  const wait = () => new Promise((r) => setTimeout(r, 120)); // feel like a real request

  function auth() {
    if (!session || !me()) {
      session = null;
      store(KEY, null);
      window.dispatchEvent(new Event("tpms:expired"));
      fail(401, { detail: "Please log in again." });
    }
    return me();
  }

  function checkTask(data, current = {}) {
    const t = { ...current, ...data };
    if (!t.title || !String(t.title).trim()) fail(400, { title: "This field may not be blank." });
    if (String(t.title).length > 100) fail(400, { title: "Ensure this field has no more than 100 characters." });
    const project = Number(t.project);
    if (!myProjects().includes(project)) fail(400, { project: "Invalid project." });
    if (t.assignedTo !== null && t.assignedTo !== undefined && t.assignedTo !== "" && !isMember(project, Number(t.assignedTo))) {
      fail(400, { assignedTo: "The selected user is not a member of this project." });
    }
    return {
      ...t,
      title: String(t.title).trim(),
      project,
      status: ["todo", "in_progress", "done"].includes(t.status) ? t.status : "todo",
      deadline: t.deadline || "",
      assignedTo: t.assignedTo === "" || t.assignedTo === undefined || t.assignedTo === null ? null : Number(t.assignedTo),
    };
  }

  async function list(path) {
    await wait();
    const user = auth();
    const mine = myProjects();
    switch (path) {
      case "/users/": return db.users.map(publicUser);
      case "/projects/": return db.projects.filter((p) => mine.includes(p.id)).map((p) => ({ ...p }));
      case "/members/": return db.members.filter((m) => mine.includes(m.project)).map((m) => ({ ...m }));
      case "/tasks/": return db.tasks.filter((t) => mine.includes(t.project)).map((t) => ({ ...t }));
      default: fail(404, { detail: `Not found (${user && path}).` });
    }
  }

  async function create(resource, data) {
    await wait();
    const user = auth();
    let item;
    if (resource === "projects") {
      if (!data.name || !data.name.trim()) fail(400, { name: "This field may not be blank." });
      item = { id: db.next.projects++, name: data.name.trim().slice(0, 100), owner: user.id };
      db.projects.push(item);
      db.members.push({ id: db.next.members++, project: item.id, user: user.id });
    } else if (resource === "members") {
      const project = db.projects.find((p) => p.id === Number(data.project));
      if (!project || !isMember(project.id, user.id)) fail(404, { detail: "Not found." });
      if (project.owner !== user.id) fail(403, { detail: "Only the project owner can add members." });
      if (!db.users.some((u) => u.id === Number(data.user))) fail(400, { user: "Invalid user." });
      if (isMember(project.id, Number(data.user))) fail(400, { user: "This user is already a member of the project." });
      item = { id: db.next.members++, project: project.id, user: Number(data.user) };
      db.members.push(item);
    } else if (resource === "tasks") {
      item = { id: db.next.tasks++, ...checkTask(data) };
      db.tasks.push(item);
    } else fail(404, { detail: "Not found." });
    save();
    return { ...item };
  }

  async function update(resource, id, data) {
    await wait();
    const user = auth();
    const mine = myProjects();
    if (resource === "projects") {
      const p = db.projects.find((x) => x.id === Number(id) && mine.includes(x.id));
      if (!p) fail(404, { detail: "Not found." });
      if (p.owner !== user.id) fail(403, { detail: "Only the project owner can rename it." });
      if (!data.name || !data.name.trim()) fail(400, { name: "This field may not be blank." });
      p.name = data.name.trim().slice(0, 100);
      save();
      return { ...p };
    }
    if (resource === "tasks") {
      const i = db.tasks.findIndex((x) => x.id === Number(id) && mine.includes(x.project));
      if (i < 0) fail(404, { detail: "Not found." });
      db.tasks[i] = checkTask(data, db.tasks[i]);
      save();
      return { ...db.tasks[i] };
    }
    fail(404, { detail: "Not found." });
  }

  async function remove(resource, id) {
    await wait();
    const user = auth();
    const mine = myProjects();
    if (resource === "projects") {
      const p = db.projects.find((x) => x.id === Number(id) && mine.includes(x.id));
      if (!p) fail(404, { detail: "Not found." });
      if (p.owner !== user.id) fail(403, { detail: "Only the project owner can delete it." });
      db.projects = db.projects.filter((x) => x.id !== p.id);
      db.members = db.members.filter((m) => m.project !== p.id);
      db.tasks = db.tasks.filter((t) => t.project !== p.id);
    } else if (resource === "members") {
      const m = db.members.find((x) => x.id === Number(id) && mine.includes(x.project));
      if (!m) fail(404, { detail: "Not found." });
      const p = db.projects.find((x) => x.id === m.project);
      if (m.user === p.owner) fail(403, { detail: "The owner cannot leave the project." });
      if (p.owner !== user.id && m.user !== user.id) fail(403, { detail: "You cannot remove this member." });
      db.members = db.members.filter((x) => x.id !== m.id);
      db.tasks.forEach((t) => { if (t.project === m.project && t.assignedTo === m.user) t.assignedTo = null; });
    } else if (resource === "tasks") {
      const before = db.tasks.length;
      db.tasks = db.tasks.filter((t) => !(t.id === Number(id) && mine.includes(t.project)));
      if (db.tasks.length === before) fail(404, { detail: "Not found." });
    } else fail(404, { detail: "Not found." });
    save();
    return null;
  }

  async function login(username, password) {
    await wait();
    const user = db.users.find((u) => u.username === String(username).trim());
    if (!user || user.password !== password) fail(400, { non_field_errors: "Unable to log in with provided credentials. Try demo / demo." });
    session = { token: "demo", username: user.username };
    store(KEY, session);
  }

  async function register({ username, email, password }) {
    await wait();
    username = String(username || "").trim();
    const fields = {};
    if (!username) fields.username = "This field may not be blank.";
    else if (!/^[\w.@+-]{1,150}$/.test(username)) fields.username = "Use only letters, numbers and @/./+/-/_ characters.";
    else if (db.users.some((u) => u.username === username)) fields.username = "A user with that username already exists.";
    if (email && !/^\S+@\S+\.\S+$/.test(email)) fields.email = "Enter a valid email address.";
    if (!password) fields.password = "This field may not be blank.";
    if (Object.keys(fields).length) fail(400, fields);
    const user = { id: db.next.users++, username, email: email || "", groups: [], password };
    db.users.push(user);
    save();
    return publicUser(user);
  }

  function reset() {
    db = seed();
    save();
    session = { token: "demo", username: "demo" };
    store(KEY, session);
  }

  return {
    get session() { return session; },
    list, create, update, remove, login, register, reset,
    logout() { session = null; store(KEY, null); },
  };
})();
