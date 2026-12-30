/* Shared by the page (index.html) and the helper (lib.mjs), so both always agree: dates, where an applicant stands,
   the words of each email and of the job ad. No storage here. Days are "YYYY-MM-DD" and times "YYYY-MM-DDTHH:MM",
   the cabinet's own wall time, with no zone. */
(function (root, make) { if (typeof module === "object" && module.exports) module.exports = make(); else root.HiringCore = make(); })(typeof self !== "undefined" ? self : this, function () {
  const WD = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const MO = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const pad = (n) => String(n).padStart(2, "0");
  const ut = (d) => new Date(String(d).slice(0, 10) + "T12:00:00Z");
  const dayOf = (x) => { const d = new Date(x); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const wallOf = (x) => { const d = new Date(x); return `${dayOf(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const plus = (d, n) => new Date(+ut(d) + n * 864e5).toISOString().slice(0, 10);
  const between = (a, b) => Math.round((ut(b) - ut(a)) / 864e5);
  const wdOf = (d) => ut(d).getUTCDay();
  const wd = (d) => WD[wdOf(d)];
  const md = (d) => `${MO[ut(d).getUTCMonth()]} ${ut(d).getUTCDate()}`;
  const tm = (a) => String(a).slice(11, 16).replace(/^0/, "");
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
  const TASKS = ["Signed offer filed", "Payroll details sent to the accountant", "Keys and uniform ready", "First day plan sent", "Check in after 30 days"];
  const KIND = { interview: "Interview invite", maybe: "Maybe later", no: "No, with thanks", closed: "Job closed", ask: "A question", offer: "Job offer", remind: "Offer reminder" };

  // Where an applicant stands, always worked out from what the person did, never stored.
  const stepOf = (c) => c.offer ? (c.offer.answer === "yes" ? "hired" : c.offer.answer === "no" ? "no" : "offer") : c.closed ? "no" : !c.choice ? "new" : c.choice.what === "hold" ? "maybe" : c.choice.what === "no" ? "no" : c.met ? "met" : "interview";

  const question = (r, m) => ((r.guide || {})[m.id] || [])[0] || `Tell me about this: ${lowerFirst(m.text)}.`;

  /** The words of an email: { subject, body }. f holds the choice's details. The person edits it before approving. */
  function mailText(kind, c, r, f, me, today) {
    f = f || {}; me = me || {};
    const t = lower(r.title), a = r.ad || {}, thanks = `Thank you for applying to be our ${t}.`;
    const sign = ["Best,", me.name, me.business].filter(Boolean).join("\n"), about = `Your application for ${t}`;
    const must = (id) => (r.mustHaves || []).find((m) => m.id === id);
    const where = f.video ? ", on a video call" : a.place ? `, at ${a.place}` : "";
    const texts = {
      interview: [`Interview for ${t}`, f.booking ? `${thanks} I would like to meet you. Please pick the time that suits you best here:\n${f.booking}`
        : f.at ? `${f.changed ? "I need to change the time of our interview. Could we meet on" : f.invited ? "Let’s meet on" : `${thanks} I would like to meet you on`} ${full(f.at)}${f.changed ? " instead" : ""}${where}${f.changed ? "?" : "."} It takes about ${f.mins || 45} minutes.${f.video ? `\n\nJoin here:\n${f.video}` : ""}\n\nIf that time does not suit you, reply and we will find another.`
          : `${thanks} I would like to meet you. Could you send me two times that suit you this week or next?`],
      maybe: [about, `${thanks} I am still meeting people for this job and will write to you with an answer by ${md(f.until || plus(today, 14))}.`],
      no: [about, `${f.met ? `Thank you for meeting me about the ${t} job.` : thanks} I will not be moving forward this time.${must(f.must) ? ` The deciding point was “${must(f.must).text}”${f.met ? "" : ", and I could not see enough of that in your application"}.` : ""}\n\nThank you for the time you put into it. I wish you well.`],
      closed: [about, `${thanks} We are no longer hiring for this job. Thank you for your time and patience, and I wish you well.`],
      ask: ["A question about your application", `${thanks} Before I decide, could you tell me a little more about this?\n\n${(f.musts || []).map(must).filter(Boolean).map((m) => question(r, m)).join("\n")}`],
      offer: [`Job offer: ${t}`, `It was good to meet you. I would like to offer you the job of ${t}${me.business ? ` at ${me.business}` : ""}.\n\n${[["Pay", f.pay], ["Hours", a.hours], ["Place", a.place], ["First day", f.start ? `${wd(f.start)} ${md(f.start)}` : ""]].filter((x) => x[1]).map((x) => x.join(": ")).join("\n")}\n\nPlease reply to say yes. If you have a question, reply to this email.`],
      remind: ["Our offer to you", `I wanted to check that my offer for ${t} reached you, and whether you have any questions. Could you let me know by ${wd(plus(today, 3))}?`],
    };
    const [subject, body] = texts[kind];
    return { subject, body: `Hi ${first(c.name)},\n\n${body}\n\n${sign}` };
  }

  /** What an interview email follows: an invite that named another time (changed), or one that asked for times (invited). */
  const invite = (c, at) => { const told = !!at && stepOf(c) === "interview" && (c.mails || []).some((m) => m.kind === "interview" && m.sent), had = !!(c.interview && c.interview.at); return { changed: told && had, invited: told && !had }; };

  /** The job ad as plain text to paste on a job site, or as a page (md) for the file in the cabinet. */
  function adText(r, me, md2) {
    const a = r.ad || {}, h = (t) => (md2 ? `## ${t}` : t), out = [`${md2 ? "# " : ""}${r.title}${me.business ? ` at ${me.business}` : ""}`, ""];
    if (a.about) out.push(a.about, "");
    const ms = (r.mustHaves || []).filter((m) => m.text);
    if (ms.length) out.push(h("What the job needs"), ...ms.map((m) => `- ${m.text}`), "");
    const facts = [["Pay", a.pay], ["Hours", a.hours], ["Where", a.place]].filter((x) => x[1]);
    if (facts.length) out.push(...(md2 ? [h("Pay, hours and place")] : []), ...facts.map((x) => `${md2 ? "- " : ""}${x.join(": ")}`), "");
    out.push(h("How to apply"), `Send your CV to ${me.mail || "(your email address)"}. We answer everyone who applies.`);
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

  return { WD, MO, pad, dayOf, wallOf, plus, between, wdOf, wd, md, tm, full, addMins, first, lower, SITES, COLOURS, TASKS, KIND, stepOf, question, mailText, invite, adText, thisWeek, safeUrl, linked, cvLinks };
});
