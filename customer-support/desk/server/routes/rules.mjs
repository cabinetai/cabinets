// Rules, reply targets and support hours: the owner's alone.
//   POST /rule   { op: toggle|remove|add, id, text }
//   POST /target { pri: urgent|normal|low, k: first|resolve, value: minutes }
//   POST /hours  { day: 0 (Sunday) to 6, value: "540-1080" | "closed" }
import { rule, setTarget, setHours } from "../lib.mjs";

export const routes = {
  "/rule": ({ b, cur }) => rule(cur, b),
  "/target": ({ b, cur }) => setTarget(cur, b.pri, b.k, b.value),
  "/hours": ({ b, cur }) => setHours(cur, b.day, b.value),
};
export const commands = {};
