/* Shared by the page (index.html) and the helper (lib.mjs), so both always agree: dates, where an applicant stands,
   the words of each email and of the job ad. No storage here. Days are "YYYY-MM-DD" and times "YYYY-MM-DDTHH:MM",
   the cabinet's own wall time, with no zone. */
(function (root, make) { if (typeof module === "object" && module.exports) module.exports = make(); else root.HiringCore = make(); })(typeof self !== "undefined" ? self : this, function () {
  const WD = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const MO = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const pad = (n) => String(n).padStart(2, "0");
  const ut = (d) => new Date(String(d).slice(0, 10) + "T12:00:00Z");
  const dayOf = (x) => { const d = new Date(x); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  /** A moment as wall time, in the person's own time zone when it is known: Cabinet can run far away from them. */
  const wallOf = (x, zone) => {
    const d = new Date(x);
    if (zone) try { const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(d).map((q) => [q.type, q.value])); return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`; } catch { /* a zone this computer does not know */ }
    return `${dayOf(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };
  /** When someone applied, always as wall time: what arrives with a zone is moved into the person's own. */
  const wallTime = (x, zone) => { const t = String(x || ""); return /^\d{4}-\d\d-\d\d$/.test(t) ? `${t}T12:00:00` : /(Z|[+-]\d\d:?\d\d)$/i.test(t) && !isNaN(Date.parse(t)) ? `${wallOf(t, zone)}:00` : t; };
  const plus = (d, n) => new Date(+ut(d) + n * 864e5).toISOString().slice(0, 10);
  const between = (a, b) => Math.round((ut(b) - ut(a)) / 864e5);
  const wdOf = (d) => ut(d).getUTCDay();
  const wd = (d) => WD[wdOf(d)];
  const md = (d) => `${MO[ut(d).getUTCMonth()]} ${ut(d).getUTCDate()}`;
  /** "14:30" is read as "2:30 PM". */
  const tm = (a) => { const [h, m] = String(a).slice(11, 16).split(":"); return `${+h % 12 || 12}:${m} ${+h < 12 ? "AM" : "PM"}`; };
  const full = (a) => `${wd(a)} ${md(a)} at ${tm(a)}`;
  const addMins = (a, n) => { const [h, m] = a.slice(11, 16).split(":").map(Number), t = h * 60 + m + n; return `${plus(a, Math.floor(t / 1440))}T${pad(Math.floor((t % 1440) / 60))}:${pad(t % 60)}`; };
  const first = (name) => String(name || "").trim().split(/\s+/)[0] || "there";
  // "Office manager" reads "office manager" in a sentence; "HR lead" keeps its capitals.
  // Names keep their capital: "English teacher", "Can work Sundays".
  const NAMED = /^(English|Spanish|French|German|Italian|Portuguese|Polish|Russian|Ukrainian|Arabic|Hebrew|Turkish|Hindi|Chinese|Mandarin|Cantonese|Japanese|Korean|Vietnamese|Dutch|Greek|Excel|(Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)days?|January|February|March|April|June|July|August|September|October|November|December)\b/;
  const small = (w) => (/[A-Z].*[A-Z]/.test(w) || NAMED.test(w) ? w : w.toLowerCase());
  const lower = (t) => String(t || "").split(" ").map(small).join(" ");
  const lowerFirst = (t) => String(t || "").replace(/^\S+/, small);

  // Job sites the page knows by name. Any other site is kept with the name of its address.
  const SITES = { indeed: "Indeed", linkedin: "LinkedIn", craigslist: "Craigslist", facebook: "Facebook", site: "Your website", other: "Another site" };
  const COLOURS = ["clay", "mist", "honey", "sea", "sand"];
  // Ticks are kept by their place in this list, so a new step goes at the end. TASK_ORDER is how they are shown.
  const TASKS = ["Signed offer filed", "Payroll details sent to the accountant", "Keys and uniform ready", "First day plan sent", "Check in after 30 days", "Form I-9 finished, within 3 business days of the first day (US)", "Form W-4 signed, and the hire reported to your state (US)"];
  const TASK_ORDER = [0, 3, 2, 5, 6, 1, 4];
  // Why someone is told no, when it is not a must-have. Kept in the records. The email says it only if the person asks.
  const WHY = { chose: ["I chose someone else", "We chose someone else for this job."], withdrew: ["They withdrew", ""], absent: ["They did not show up", ""] };
  const KIND = { cancel: "Interview cancelled", interview: "Interview invite", maybe: "Maybe later", no: "No, with thanks", closed: "Job closed", ask: "A question", offer: "Job offer", remind: "Offer reminder" };

  // Where an applicant stands, always worked out from what the person did, never stored.
  const stepOf = (c) => c.offer ? (c.offer.answer === "yes" ? "hired" : c.offer.answer === "no" ? "no" : "offer") : c.closed ? "no" : !c.choice ? "new" : c.choice.what === "hold" ? "maybe" : c.choice.what === "no" ? "no" : c.met ? "met" : "interview";

  // Questions for the must-haves the page suggests itself. The Hiring Assistant proposes the rest.
  const ASK = {
    "Two years of office work": "Which offices have you worked in, and for how long?", "Has sent invoices": "Tell me about the invoices you sent. How many a week, and with which program?", "Answers phones daily": "How many calls did you take on a normal day, and what were they about?", "Weekdays, 8 to 5": "The hours are weekdays, 8 to 5. Does that work for you?",
    "One year on a busy line": "Which station did you work, and how many covers on a busy night?", "Holds a food safety card": "Do you have a food safety card, and until when is it valid?", "Can work evenings": "Which evenings can you work?", "Can lift 40 pounds, with or without accommodation": "The job includes lifting boxes of up to 40 pounds. Can you do that, with or without accommodation?",
    "Has made coffee for customers": "Where have you made coffee for customers, and on which machine?", "Can work early mornings": "We open early. Which mornings can you work?", "Has taken card payments": "Which till or card reader have you used?", "Has worked a front desk": "Where did you work a front desk, and what did you do there?", "Has booked appointments": "How did you book appointments, and in which program?",
    "Has served customers": "Tell me about a customer you helped. What did you do?", "Can work weekends": "Which weekends can you work?", "Holds a valid driver’s license": "Do you have a valid driver’s license, and which class?", "Knows the area": "Which parts of the area have you driven?", "Can start work at 7": "The day starts at 7. Does that work for you?",
  };
  const question = (r, m) => ((r.guide || {})[m.id] || [])[0] || ASK[m.text] || `Can you tell me more about this: “${m.text}”?`;

  /** What an email about someone has to know of them: whether they met, and an interview they were told of that is still ahead. */
  const known = (c, now) => { const v = c.interview || {}; return { met: !!c.met || !!(c.past || []).length, cancel: !c.met && stepOf({ ...c, closed: null }) === "interview" && v.at && v.at > now && told(c) ? v.at : "" }; };
  const round = (c) => (c.past || []).length;
  /** An invite for this meeting has gone out. Someone met before was told about an earlier one. */
  const told = (c) => (c.mails || []).some((m) => m.kind === "interview" && m.sent && (m.round || 0) === round(c));

  /** The words of an email: { subject, body }. f holds the choice's details. The person edits it before approving. */
  function mailText(kind, c, r, f, me, today) {
    f = f || {}; me = me || {};
    const t = lower(r.title), a = r.ad || {}, thanks = f.met ? `Thank you for meeting me about the ${t} job.` : `Thank you for applying to be our ${t}.`;
    const off = f.cancel ? ` I need to cancel our interview on ${full(f.cancel)}.` : "";
    const sign = ["Best,", me.name, me.business].filter(Boolean).join("\n"), about = `Your application for ${t}`;
    const must = (id) => (r.mustHaves || []).find((m) => m.id === id);
    const where = f.video ? ", on a video call" : a.place ? `, at ${a.place}` : "";
    const texts = {
      interview: [`Interview for ${t}`, f.booking ? `${thanks} I would like to meet you${f.met ? " again" : ""}. Please pick the time that suits you best here:\n${f.booking}`
        : f.at ? `${f.changed ? "I need to change the time of our interview. Could we meet on" : f.invited ? "Let’s meet on" : `${thanks} I would like to meet you${f.met ? " again" : ""} on`} ${full(f.at)}${f.changed ? " instead" : ""}${where}${f.changed ? "?" : "."} It takes about ${f.mins || 45} minutes.${f.video ? `\n\nJoin here:\n${f.video}` : ""}\n\nIf that time does not suit you, reply and we will find another. If you need anything arranged for the interview, just tell me.`
          : `${thanks} I would like to meet you${f.met ? " again" : ""}. Could you send me two times that suit you this week or next?`],
      maybe: [about, `${thanks}${off} I am still meeting people for this job and will write to you with an answer by ${md(f.until || plus(today, 14))}.`],
      no: [about, `${thanks}${off}${f.why === "absent" ? " We missed you at the interview, so I will not be moving forward this time." : f.why === "withdrew" ? " I understand that you no longer want the job, and I have closed your application." : ` I will not be moving forward this time.${f.tell && must(f.must) ? ` The deciding point was “${must(f.must).text}”${f.met ? "" : ", and I could not see enough of that in your application"}.` : f.tell && WHY[f.why] ? ` ${WHY[f.why][1]}` : ""}`}\n\nThank you for the time you put into it. I wish you well.`],
      cancel: [`Our interview for ${t}`, `I need to cancel our interview on ${full(f.at || today + "T09:00")}. I am sorry for the change. I will write to you if I can offer another time.`],
      closed: [about, `${thanks}${off} We are no longer hiring for this job. Thank you for your time and patience, and I wish you well.`],
      ask: ["A question about your application", `${thanks} Before I decide, could you tell me a little more about this?\n\n${(f.musts || []).map(must).filter(Boolean).map((m) => question(r, m)).join("\n")}`],
      offer: [`Job offer: ${t}`, `It was good to meet you. I would like to offer you the job of ${t}${me.business ? ` at ${me.business}` : ""}.\n\n${[["Pay", f.pay], ["Hours", a.hours], ["Place", a.place], ["First day", f.start ? `${wd(f.start)} ${md(f.start)}` : ""]].filter((x) => x[1]).map((x) => x.join(": ")).join("\n")}\n\nPlease reply by ${wd(plus(today, 5))}, ${md(plus(today, 5))} to say yes. If you have a question, reply to this email.\n\nThis offer depends on you showing that you can legally work in the US (Form I-9). Employment is at will, so either of us can end it at any time.`],
      remind: ["Our offer to you", `I wanted to check that my offer for ${t} reached you, and whether you have any questions. Could you let me know by ${wd(plus(today, 3))}?`],
    };
    const [subject, body] = texts[kind];
    // No email address: a short message to send by text or read out.
    if (!c.email) return { subject, body: `Hi ${first(c.name)}, ${me.name || me.business ? `this is ${[me.name, me.business].filter(Boolean).join(" from ")}. ` : ""}${body.replace(/\s*reply to this email\.?/, " just reply.").replace(/\n\n/g, "\n")}` };
    return { subject, body: `Hi ${first(c.name)},\n\n${body}\n\n${sign}` };
  }

  /** What an interview email follows: an invite that named another time (changed), or one that asked for times (invited). */
  const invite = (c, at) => { const sent = !!at && stepOf(c) === "interview" && told(c), had = !!(c.interview && c.interview.at); return { changed: sent && had, invited: sent && !had }; };

  /** The job ad as plain text to paste on a job site, or as a page (md) for the file in the cabinet. */
  function adText(r, me, md2) {
    const a = r.ad || {}, h = (t) => (md2 ? `## ${t}` : t), out = [`${md2 ? "# " : ""}${r.title}${me.business ? ` at ${me.business}` : ""}`, ""];
    if (a.about) out.push(a.about, "");
    const ms = (r.mustHaves || []).filter((m) => m.text);
    if (ms.length) out.push(h("What the job needs"), ...ms.map((m) => `- ${m.text}`), "");
    const facts = [["Pay", a.pay], ["Hours", a.hours], ["Where", a.place]].filter((x) => x[1]);
    if (facts.length) out.push(...(md2 ? [h("Pay, hours and place")] : []), ...facts.map((x) => `${md2 ? "- " : ""}${x.join(": ")}`), "");
    out.push(h("How to apply"), `Send your resume to ${me.mail || "(your email address)"}. We answer everyone who applies.`);
    return out.join("\n") + "\n";
  }

  /** The example with every day moved by n days (n is whole weeks, so weekdays stay), also the days written in words:
      "February 1" is in 2027 and "December 24" in 2026, as the example was written. */
  const shift = (x, n) => JSON.parse(JSON.stringify(x).replace(/"(\d{4}-\d\d-\d\d)((?:T[^"]*)?)"/g, (_, d, t) => `"${plus(d, n)}${t}"`)
    .replace(new RegExp(`\\b(${MO.join("|")}) (\\d{1,2})(?!\\d)`, "g"), (_, m, d) => { const i = MO.indexOf(m); return md(plus(`${i < 6 ? 2027 : 2026}-${pad(i + 1)}-${pad(d)}`, n)); }));
  /** The example as it is this week. It keeps its own clock: Tuesday of this week (next week's from Saturday), 08:30. */
  const thisWeek = (x, today) => { const w = wdOf(today), tue = plus(today, w === 6 ? 3 : 2 - w); return shift(x, between(x.today, tue)); };

  /* Links in a CV. A web address in the words, with or without https://, but never the end of an email address. */
  const WEB = /(?<![\w@.\/-])(?:https?:\/\/[^\s<>"'()|,]+|(?:www\.|(?=[\w-]+(?:\.[\w-]+)*\.[a-z]{2,24}\/))[\w-]+(?:\.[\w-]+)*\.[a-z]{2,24}(?:\/[^\s<>"'()|,]*)?)/gi;
  const SITE_ONLY = /(?<![\w@.\/-])[\w-]+(?:\.[\w-]+)*\.(?:com|org|net|io|dev|me|co|design|portfolio|page|site)(?![\w@.-]*[\w@\/])/gi;
  /** Only a public web address opens: never a script, a file, or something on the person's own network. */
  function safeUrl(u) {
    let t = String(u || "").trim().replace(/[.,;:!?\u2026]+$/, "");
    if (!/^[a-z][a-z0-9+.-]*:/i.test(t)) t = "https://" + t;
    try { const x = new URL(t); return /^https?:$/.test(x.protocol) && !x.username && /\.[a-z][a-z0-9-]*$/i.test(x.hostname) && !/\.(local|internal|lan|home)$/i.test(x.hostname) && x.href.length <= 600 ? x.href : null; } catch { return null; }
  }
  const linkKey = (u) => u.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "").toLowerCase();
  /** The words cut into plain pieces and links: [{ t }, { t, url }]. */
  function linked(text) {
    const s = String(text || ""), hits = [...s.matchAll(WEB), ...s.matchAll(SITE_ONLY)].sort((a, b) => a.index - b.index || b[0].length - a[0].length), out = []; let at = 0;
    for (const m of hits) { if (m.index < at) continue; const t = m[0].replace(/[.,;:!?]+$/, ""), url = safeUrl(t); if (!url) continue; if (m.index > at) out.push({ t: s.slice(at, m.index) }); out.push({ t, url }); at = m.index + t.length; }
    if (at < s.length) out.push({ t: s.slice(at) });
    return out;
  }
  /** Every link once: first those behind words in the document, then those written out. */
  function cvLinks(text, given) {
    const seen = new Map();
    for (const l of [...(given || []), ...linked(text).filter((x) => x.url).map((x) => ({ url: x.url, label: "" }))]) {
      const url = safeUrl(l && l.url); if (!url) continue;
      const label = String((l && l.label) || "").replace(/\s+/g, " ").trim().slice(0, 60), k = linkKey(url), old = seen.get(k);
      if (old) { if (!old.label && label) old.label = label; } else if (seen.size < 20) seen.set(k, { url, label });
    }
    return [...seen.values()].map((l) => (l.label && !safeUrl(l.label.replace(/\s/g, "")) ? l : { url: l.url }));
  }

  /** Records from any version, or with something missing, made whole enough to show. The helper checks them before it saves. */
  function whole(l, today) {
    const rows = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === "object" && !Array.isArray(x)) : []), obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
    l.roles = rows(l.roles); l.candidates = rows(l.candidates);
    if ((l.schema || 0) < 4) {
      if (l.sample) return { roles: [], candidates: [] }; // the old example: the new one is shown instead
      // Schema 3 had one draft for each person, and the address inside the ad.
      for (const r of l.roles) if (r.ad && r.ad.apply) { l.mail = l.mail || (/[^\s@]+@[^\s@]+\.\w+/.exec(r.ad.apply) || [])[0]; delete r.ad.apply; }
      if (l.signs && !l.name) l.name = l.signs;
      for (const c of l.candidates) {
        if (c.draft) { const d = c.draft; c.mails = [{ id: "m1", kind: d.kind === "hold" ? "maybe" : d.kind, subject: d.subject, body: d.body, at: d.at, ...(d.sent ? { approved: d.sent, sent: d.sent } : {}) }]; delete c.draft; }
        if (c.notes && !c.met) c.met = (Object.values(c.notes)[0] || {}).on || today;
        delete c.asked;
      }
      l.schema = 4;
    }
    for (const r of l.roles) { r.title = String(r.title || "Job"); r.ad = obj(r.ad); r.guide = obj(r.guide); r.posts = rows(r.posts).filter((p) => SITES[p.site] && p.url); r.mustHaves = rows(r.mustHaves).filter((m) => m.id && m.text); }
    for (const c of l.candidates) {
      c.name = String(c.name || "Applicant"); c.from = c.from || "hand"; c.checks = obj(c.checks); if (!c.applied || isNaN(Date.parse(c.applied))) c.applied = `${today}T12:00:00`;
      if (c.notes) c.notes = obj(c.notes); if (c.choice && !(c.choice = obj(c.choice)).what) delete c.choice;
      for (const k of ["offer", "interview"]) if (c[k]) c[k] = obj(c[k]);
      if (c.offer) { c.offer.on = c.offer.on || today; c.offer.start = c.offer.start || today; }
      if (c.mails) c.mails = rows(c.mails).filter((m) => KIND[m.kind] && m.id).map((m) => ({ ...m, body: String(m.body || "") }));
    }
    return l;
  }
  /** A short mark of a job as it was shown, so that a change made from an old copy of it is noticed. */
  const print = (r) => { const s = JSON.stringify([r.title, r.ad || {}, r.by || "", r.need || 1, r.colour || "", r.mustHaves || []]); let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36); };

  return { TASK_ORDER, WHY, known, told, round, whole, print, wallTime, WD, MO, pad, dayOf, wallOf, plus, between, wdOf, wd, md, tm, full, addMins, first, lower, SITES, COLOURS, TASKS, KIND, stepOf, question, mailText, invite, adText, thisWeek, safeUrl, linked, cvLinks };
});
