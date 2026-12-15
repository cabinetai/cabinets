// Playbook's routes and commands. Owned by the Playbook section (desk/sections/playbook.js).
//   POST /play  { list: objections|questions|snippets, op: add|edit|remove, id?, title?, text? }
// An edit keeps the entry's place in its list and its use count. Agents only add and count uses, so a person's
// edit is never overwritten by an agent.
import { C, editPlay, dayOf } from "../lib.mjs";

/** The assistant drafted from an entry: one more use, on that day (today unless an earlier day is given). */
export function usePlay(cur, list, id, on, now = new Date()) {
  if (!cur) return { error: "Sales is empty", code: 404 };
  if (!C.PLAY_LISTS.includes(list)) return { error: "Use objections, questions or snippets.", code: 400 };
  const today = dayOf(now.getTime()), day = on || today;
  if (!C.DAY.test(String(day)) || day > today) return { error: "The day must be YYYY-MM-DD, today or earlier.", code: 400 };
  const items = ((cur.playbook && cur.playbook[list]) || []).slice(), i = items.findIndex((v) => v.id === id);
  if (i < 0) return { error: "That entry is not there. Run play " + list + " to see the ids.", code: 404 };
  const p = items[i];
  items[i] = { ...p, used: (p.used || 0) + 1, last: p.last && p.last > day ? p.last : day };
  cur.playbook = { ...cur.playbook, [list]: items };
  return { next: cur, message: `Used: ${p.title || p.text.slice(0, 40)}` };
}

export const routes = {
  "/play": ({ b, cur }) => editPlay(cur, b.list, b.op, b),
};

export const commands = {
  play: {
    help: 'play [objections|questions|snippets]   the playbook; play used <list> <id> [YYYY-MM-DD] after drafting from an entry; play add <list> "<title>" "<text>" adds one when the person asks',
    run: (a, { cur, fail, print, save, now }) => {
      if (!cur) fail("Sales is empty");
      if (a[0] === "add") { save(editPlay(cur, a[1], "add", { title: a[2], text: a[3] })); return; }
      if (a[0] === "used") { save(usePlay(cur, a[1], a[2], a[3], now)); return; }
      const lists = a[0] ? [a[0]] : C.PLAY_LISTS;
      if (a[0] && !C.PLAY_LISTS.includes(a[0])) fail("use objections, questions or snippets");
      print(lists.map((l) => C.PLAY_LABEL[l] + ":\n" + ((cur.playbook && cur.playbook[l]) || []).map((p) => `  ${p.id}: ${p.title ? p.title + ": " : ""}${p.text}${p.used ? ` (used ${p.used}x)` : ""}`).join("\n")).join("\n\n"));
    },
  },
};
