// Saved answers, help articles, what keeps coming back and the rating questions.
//   POST /ans-add { title, text }   /ans-edit { id, title, text }   /ans-publish { id }   (a saved answer the Customer
//                                   Manager drafted is used only once the owner publishes it)
//   POST /art-publish { id }        /art-reviewed { id }   /art-delete { id }   (a draft article)
//   POST /asktopic { name }         ask for a saved answer on a topic nothing covers (the Friday knowledge run)
//   POST /survey { id }             approve a rating question for a closed ticket
import { C, addAnswer, editAnswer, publishAnswer, publishArticle, reviewedArticle, deleteArticle, askTopic, approveSurvey } from "../lib.mjs";

export const routes = {
  "/ans-add": ({ b, cur }) => addAnswer(cur, b),
  "/ans-edit": ({ b, cur }) => editAnswer(cur, b.id, b),
  "/ans-publish": ({ b, cur }) => publishAnswer(cur, b.id),
  "/art-publish": ({ b, cur, now }) => publishArticle(cur, b.id, now),
  "/art-reviewed": ({ b, cur, now }) => reviewedArticle(cur, b.id, now),
  "/art-delete": ({ b, cur }) => deleteArticle(cur, b.id),
  "/asktopic": ({ b, cur }) => askTopic(cur, b.name),
  "/survey": ({ b, cur, now }) => approveSurvey(cur, b.id, now),
};

export const commands = {
  answers: {
    help: "answers   the saved answers and published articles, the only source for drafts (with their ids for draft.src), the drafts that wait for the owner, articles past review and what keeps coming back",
    run: (a, { cur, now, print }) => {
      if (!cur) { print("Nothing saved yet: no saved answers and no articles. Draft nothing you cannot source; escalate or mark it not drafted."); return; }
      const m = C.toModel(cur, now.getTime()), out = [];
      const live = m.answers.filter((x) => x.status !== "draft"), arts = m.articles.filter((x) => x.status === "published");
      out.push(`Saved answers (${live.length}; draft.src "a:<id>"). Placeholders: {first_name} {order_number} {tracking} {day} {signoff}`);
      for (const x of live) out.push(`  a:${x.id} | ${x.title} | used ${x.used} times\n    ${x.text.replace(/\n+/g, " / ")}`);
      out.push(`Published help articles (${arts.length}; draft.src "k:<id>"):`);
      for (const x of arts) out.push(`  k:${x.id} | ${x.title} | review ${x.review == null ? "not set" : x.review < 0 ? `${-x.review} days overdue` : `in ${x.review} days`}\n    ${x.body.join(" ")}`);
      const drafts = [...m.answers.filter((x) => x.status === "draft").map((x) => `a:${x.id} ${x.title}`), ...m.articles.filter((x) => x.status === "draft").map((x) => `k:${x.id} ${x.title}`)];
      out.push(`Drafts waiting for the owner to publish (never quote them): ${drafts.join("; ") || "none"}.`);
      const asked = [...m.topics.filter((x) => x.asked && !x.cov).map((x) => `topic "${x.name}"`), ...m.tickets.filter((t) => t.asked).map((t) => `ticket ${t.id} (${t.subj})`)];
      out.push(`The owner asked for a saved answer on: ${asked.join("; ") || "nothing"}.`);
      out.push(`What keeps coming back (last 14 days): ${m.topics.map((x) => `${x.name} ${x.n}${x.cov ? ` (${x.cov})` : " (nothing covers it)"}`).join("; ") || "not counted yet"}.`);
      print(out.join("\n"));
    },
  },
  surveys: {
    help: "surveys   marks a rating question as a draft for every ticket closed yesterday with a reply and no rating; the owner approves each on the page",
    run: (a, { cur, now, print, save }) => {
      if (!cur) { print("Customer support is empty. Nothing to ask."); return; }
      const next = C.clone(cur), m = C.toModel(cur, now.getTime());
      const ids = m.tickets.filter((t) => C.status(t) === "closed" && t.stAt != null && Math.floor(t.stAt / 1440) === -1 && t.msgs.some((x) => x[0] === "us") && !t.rating && !t.survey).map((t) => t.id);
      if (!ids.length) { print("No ticket closed yesterday needs a rating question."); return; }
      for (const t of next.tickets) if (ids.includes(t.id)) t.survey = "draft";
      save({ next, message: `${ids.length} rating ${ids.length === 1 ? "question waits" : "questions wait"} for the owner's OK: ${ids.join(", ")}.` });
    },
  },
};
