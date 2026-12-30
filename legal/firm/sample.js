// The made-up firm the page shows until the first update: Okafor & Lind. Every day in it is counted from today, so a
// date that is due tomorrow is always due tomorrow. window.legalSample(h) returns { desk, papers, reading }:
//   desk     the same shape as data/latest.json; names carry [DEMO] so none of it ever mixes with the firm's own
//   papers   the words around each deadline's sentence (for a real desk the server reads them from the file)
//   reading  what the morning read found
window.legalSample = function (h) {
  "use strict";
  const T = h.today, add = h.addDays, due = (n) => h.courtDay(add(T, n)), ago = (n) => h.workdayBefore(add(T, -n));
  const at = (n, time) => { const t = new Date(ago(n) + "T" + time + ":00"); return new Date(Math.min(t.getTime(), Date.now() - 36e5)).toISOString(); };
  const long = h.longDate, year = (d) => long(d) + ", " + d.slice(0, 4);
  const answer = due(1), conf = due(8), oppose = due(11), mediate = due(17), expert = due(46), close = due(102), was = add(mediate, -2) > T ? add(mediate, -2) : mediate;
  const served = add(answer, -28), motion = add(oppose, -21), before = (d, n) => { const x = h.workdayBefore(add(d, -n)); return x > T ? x : due(1); };
  const prep = before(conf, 1), memo = before(oppose, 4), statement = before(mediate, 7), pick = due(12), clock = (d) => h.weekday(d) + ", " + h.shortDate(d) + ", " + d.slice(0, 4);
  const HALE = "hale-v-ferncastle", KESS = "kessler-v-northgate", RUIZ = "ruiz-v-pinecrest", TRAN = "tran-v-lakeshore", MERC = "mercer-v-calloway", DELG = "delgado-v-harmon";
  const AMA = "Ama Okafor", ERIK = "Erik Lind", SOFIA = "Sofia Reyes", MARCUS = "Marcus Webb", NINA = "Nina Cole";
  const P = (role, name, org, email) => Object.assign({ role, name }, org && { org }, email && { email });
  const file = (m, name) => `matters/${m}/${name} [DEMO].pdf`;
  const matter = (id, short, name, client, kind, court, caseNo, stage, opened, team, next, people, fee, update, more) => Object.assign({ id, short, name: name + " [DEMO]", client, kind, court, caseNo, lawyer: team[0][0], status: "open", stage, opened: ago(opened), people, team: team.map((t) => ({ name: t[0], role: t[1] })), next, fee, update: { text: update, status: "drafted" } }, more);
  const matters = [
    matter(HALE, "Hale", "Hale v. Ferncastle Logistics", "Ferncastle Logistics, Inc.", "Employment", "Marlow County Court of Common Pleas", "26CV-08812", "Pleadings", 7, [[AMA, "partner"], [SOFIA, "associate"], [NINA, "paralegal"]],
      `Ama reviews the answer, then it is filed and served by ${long(answer)}.`, [P("client", "Nora Vance", "Ferncastle Logistics", "nora.vance@ferncastle.example"), P("opposing party", "Dana Hale"), P("opposing counsel", "Rachel Moore", "Moore Employment Law", "rmoore@mooreemployment.example"), P("judge", "Helen Marsh")],
      { kind: "hourly", rate: 320, trust: 5000, unpaid: 0, paid: 0 }, `Hi Nora,\n\nWe have the summons and are preparing Ferncastle's answer. It is due on ${long(answer)}. Sofia has the personnel file, thank you for sending it.\n\nPlease tell us if your insurer has asked for anything.\n\nAma Okafor`),
    matter(KESS, "Kessler", "Kessler Family Bakery v. Northgate Plaza", "Kessler Family Bakery", "Commercial lease", "Marlow County Court of Common Pleas", "26CV-05521", "Pleadings", 98, [[ERIK, "partner"], [NINA, "paralegal"]],
      `Prepare Anna on ${long(prep)} for the conference.`, [P("client", "Anna Kessler", "Kessler Family Bakery", "anna@kesslerbakery.example"), P("opposing party", "Northgate Plaza Partners"), P("opposing counsel", "Leo Grant", "Grant Ferris", "lgrant@grantferris.example"), P("judge", "Paul Ortiz")],
      { kind: "hourly", rate: 320, trust: 600, unpaid: 2150, paid: 8400, dueOn: add(T, 9) }, `Hi Anna,\n\nThe court has set a status conference for ${long(conf)} at 9:30 in Courtroom 4B. I will call you on ${long(prep)} to prepare.\n\nErik Lind`),
    matter(RUIZ, "Ruiz", "Ruiz v. Pinecrest Ridge Senior Living", "Maria Ruiz", "Employment", "Marlow County Court of Common Pleas", "26CV-07310", "Motions", 140, [[SOFIA, "associate"], [AMA, "partner"], [NINA, "paralegal"]],
      `Finish the opposition draft by ${long(memo)}, then Ama reviews it.`, [P("client", "Maria Ruiz", "", "maria.ruiz@mail.example"), P("opposing party", "Pinecrest Ridge Senior Living, LLC"), P("opposing counsel", "Allison Park", "Park Beck LLP", "apark@parkbeck.example"), P("judge", "Helen Marsh")],
      { kind: "outcome" }, "Hi Maria,\n\nPinecrest has asked the judge to decide the case without a trial. We are writing our response, and your time sheets are part of it.\n\nSofia Reyes"),
    matter(TRAN, "Tran", "Tran v. Lakeshore Freight", "Linh Tran", "Employment", "Marlow County Court of Common Pleas", "26CV-04418", "Mediation", 200, [[AMA, "partner"], [NINA, "paralegal"]],
      `Clearwater confirms the room, then the statement goes out by ${long(statement)}.`, [P("client", "Linh Tran", "", "linh.tran@mail.example"), P("opposing party", "Lakeshore Freight Co."), P("opposing counsel", "Paul Grady", "Grady Weiss", "pgrady@gradyweiss.example"), P("other", "Clearwater Mediation Services", "", "office@clearwatermediation.example")],
      { kind: "outcome" }, `Hi Linh,\n\nMediation is now on ${long(mediate)} at 1:00 in Columbus. I will send you what to expect a few days before.\n\nAma Okafor`, { waiting: "The mediator" }),
    matter(MERC, "Mercer", "Mercer Tool & Die v. Calloway Supply", "Mercer Tool & Die Co.", "Commercial", "U.S. District Court, Central District of Ohio", "2:26-cv-01455", "Discovery", 145, [[ERIK, "partner"], [MARCUS, "associate"], [NINA, "paralegal"]],
      `Choose the machining expert by ${long(pick)}.`, [P("client", "Ray Mercer", "Mercer Tool & Die Co.", "ray@mercertool.example"), P("opposing party", "Calloway Supply Group, LLC"), P("opposing counsel", "Daniel Price", "Price & Hollis", "dprice@pricehollis.example"), P("judge", "Thomas Avery")],
      { kind: "hourly", rate: 320, trust: 7500, unpaid: 4480, paid: 18600, dueOn: add(T, -12) }, "Hi Ray,\n\nThe court has set the schedule. Our next step is choosing an expert on machining tolerances. I will send you two names.\n\nErik Lind"),
    matter(DELG, "Delgado", "Delgado Construction v. Harmon Steel", "Delgado Construction LLC", "Commercial contract", "", "", "Before filing", 46, [[MARCUS, "associate"], [ERIK, "partner"]],
      "Find the filing deadline, then reply to Irene Shaw.", [P("client", "Luis Delgado", "Delgado Construction LLC", "office@delgadoconstruction.example"), P("opposing party", "Harmon Steel Works"), P("opposing counsel", "Irene Shaw", "Shaw & Keane", "ishaw@shawkeane.example")],
      { kind: "hourly", rate: 240, trust: 2000, unpaid: 0, paid: 0 }, "Hi Luis,\n\nWe have Harmon Steel's letter and are drafting a reply. We will send it to you before it goes out.\n\nMarcus Webb"),
  ];
  const deadlines = [
    { id: "hale-answer", matter: HALE, what: "Answer to the complaint", short: "Answer", kind: "response", status: "proposed", found: at(7, "09:12"), from: "Email from Nora Vance", day: answer,
      source: { file: file(HALE, "Summons"), page: 2, label: "Summons", quote: "You are required to serve upon the plaintiff's attorney an answer to the complaint within twenty-eight days after service of this summons upon you, exclusive of the day of service." },
      served: { day: served, quote: `The summons and complaint were served on Ferncastle Logistics, Inc. on ${year(served)}.` }, rule: { n: 28, unit: "days" }, how: `Served ${clock(served)}. 28 days after is ${clock(answer)}.` },
    { id: "kessler-conference", matter: KESS, what: "Status conference", short: "Conference", kind: "hearing", status: "confirmed", confirmedBy: ERIK, confirmedOn: ago(13), calendar: "added", found: at(14, "07:32"), from: "Court filing system", day: conf,
      source: { file: file(KESS, "Notice of status conference"), page: 1, label: "Notice of status conference", quote: `A status conference is set for ${year(conf)} at 9:30 a.m. in Courtroom 4B.` }, how: `The date is written in the sentence: ${clock(conf)}.` },
    { id: "ruiz-opposition", matter: RUIZ, what: "Opposition to summary judgment", short: "Opposition", kind: "filing", status: "proposed", found: at(10, "07:32"), from: "Email from the court", day: oppose,
      source: { file: file(RUIZ, "Notice of motion"), page: 1, label: "Notice of motion", quote: "Under Local Rule 7.2, a memorandum in opposition is due within twenty-one days after service of the motion." },
      served: { day: motion, quote: `The motion was served electronically on all counsel of record on ${year(motion)}.` }, rule: { n: 21, unit: "days" }, how: `Served ${clock(motion)}. 21 days after is ${clock(oppose)}.` },
    { id: "tran-mediation", matter: TRAN, what: "Mediation", short: "Mediation", kind: "mediation", status: "confirmed", confirmedBy: AMA, confirmedOn: ago(12), found: at(12, "07:32"), from: "Email from Clearwater Mediation", day: mediate, hand: { day: true, by: AMA, on: ago(12), was, how: `The date is written in the sentence: ${clock(was)}.` },
      source: { file: file(TRAN, "Mediator's email"), page: 1, label: "Mediator's email", quote: `Mediation is scheduled for ${year(was)} at 1:00 p.m. at our Columbus office.` }, how: `Changed by hand by ${AMA}. The sentence gave ${clock(was)}.` },
    { id: "mercer-experts", matter: MERC, what: "Expert witnesses and reports", short: "Experts", kind: "discovery", status: "proposed", found: at(10, "07:32"), from: "Court filing system", day: expert,
      source: { file: file(MERC, "Scheduling order"), page: 3, label: "Scheduling order", quote: `Plaintiff shall disclose its expert witnesses and serve their written reports on or before ${year(expert)}.` }, how: `The date is written in the sentence: ${clock(expert)}.` },
    { id: "mercer-discovery", matter: MERC, what: "Discovery closes", short: "Discovery closes", kind: "discovery", status: "proposed", found: at(10, "07:32"), from: "Court filing system", day: close,
      source: { file: file(MERC, "Scheduling order"), page: 4, label: "Scheduling order", quote: `All discovery shall be completed by ${year(close)}.` }, how: `The date is written in the sentence: ${clock(close)}.` },
  ];
  const doc = (id, m, title, n, kind, from, more) => Object.assign({ id, matter: m, title, kind, day: ago(n), from, file: file(m, title) }, more), OURS = { draft: true, review: true }, NEW = { review: true };
  const documents = [
    doc("hale-draft", HALE, "Answer to the complaint", 1, "Pleading", SOFIA, OURS), doc("hale-insurer", HALE, "Notice to the insurer", 4, "Letter", SOFIA, OURS), doc("hale-personnel", HALE, "Personnel file", 6, "Record", "Nora Vance", NEW), doc("hale-return", HALE, "Return of service", 7, "Court notice", "the court"), doc("hale-summons", HALE, "Summons", 7, "Court paper", "Nora Vance", { day: served }), doc("hale-complaint", HALE, "Complaint", 32, "Pleading", "Nora Vance"),
    doc("kessler-notice", KESS, "Notice of status conference", 14, "Court notice", "the court"), doc("kessler-lease", KESS, "Lease, signed", 98, "Contract", "Anna Kessler"),
    doc("ruiz-draft", RUIZ, "Opposition to summary judgment", 5, "Motion paper", SOFIA, OURS), doc("ruiz-sheets", RUIZ, "2025 time sheets", 7, "Record", "Maria Ruiz", NEW), doc("ruiz-motion", RUIZ, "Notice of motion", 10, "Motion paper", "Allison Park"),
    doc("tran-statement", TRAN, "Mediation statement", 6, "Letter", NINA, OURS), doc("tran-email", TRAN, "Mediator's email", 12, "Email", "Clearwater Mediation"),
    doc("mercer-order", MERC, "Scheduling order", 10, "Court order", "the court"), doc("mercer-march", MERC, "March order and invoice", 6, "Record", "Ray Mercer", NEW),
    doc("delgado-letter", DELG, "Letter from Irene Shaw", 7, "Letter", "Irene Shaw", NEW), doc("delgado-contract", DELG, "Steel supply contract", 46, "Contract", "Luis Delgado"),
  ];
  const task = (id, m, text, day, more) => Object.assign({ id, matter: m, text, due: day }, more);
  const tasks = [
    task("task-insurer", HALE, "Tell Ferncastle's insurer about the suit", ago(3), { who: SOFIA }), task("task-answer", HALE, "Check the answer before it is filed", T, { who: AMA }), task("task-records", MERC, "Ask Calloway for the March shipping records", due(2), { who: MARCUS }), task("task-shaw", DELG, "Reply to Irene Shaw's letter", due(3), { who: MARCUS }),
    task("task-prepare", KESS, "Prepare Anna for the conference", prep, { who: ERIK }), task("task-opposition", RUIZ, "Finish the opposition draft", memo, { who: SOFIA }), task("task-statement", TRAN, "Send the mediation statement", statement, { who: NINA }), task("task-expert", MERC, "Choose the machining expert", pick, { who: ERIK }),
    task("task-personnel", HALE, "Get the personnel file from Ferncastle", ago(6), { done: true, by: SOFIA, on: ago(6) }), task("task-sheets", RUIZ, "Collect the 2025 time sheets", ago(7), { done: true, by: SOFIA, on: ago(7) }),
  ];
  let n = 0; const msg = (m, day, via, who, text, open) => Object.assign({ id: `msg-${++n}-demo`, matter: m, via, who, text, at: at(day, "10:" + String(59 - n).padStart(2, "0")) }, open && { status: "open" });
  const messages = [
    msg(HALE, 6, "email", "Nora Vance", "Dana Hale's personnel file"), msg(HALE, 6, "call", "Nora Vance", "Who worked with Dana Hale in October"), msg(HALE, 7, "email", "Nora Vance", "We were served with these papers", 1), msg(HALE, 7, "court", "The court", "Return of service filed"),
    msg(KESS, 7, "call", "Anna Kessler", "What happens at the conference"), msg(KESS, 13, "email", "Leo Grant", "Times for the conference"),
    msg(RUIZ, 7, "email", "Maria Ruiz", "My 2025 time sheets"), msg(RUIZ, 10, "court", "The court", "Motion for summary judgment served"), msg(RUIZ, 10, "text", "Maria Ruiz", "Is this bad news?", 1),
    msg(TRAN, 13, "call", "Clearwater Mediation", `The session moves to ${long(mediate)}`), msg(TRAN, 13, "email", "Clearwater Mediation", "Mediation is scheduled"), msg(TRAN, 18, "email", "Linh Tran", "Dates I am away"),
    msg(MERC, 6, "email", "Ray Mercer", "The March order", 1), msg(MERC, 10, "court", "The court", "Scheduling order entered"), msg(MERC, 11, "call", "Daniel Price", "Shipping records for March"),
    msg(DELG, 7, "email", "Irene Shaw", "Harmon Steel's position", 1), msg(DELG, 10, "call", "Luis Delgado", "What the steel delivery cost them"),
  ];
  let k = 0; const hour = (m, hours, text, day, by, from) => Object.assign({ id: `time-${++k}-demo`, matter: m, hours, text, day: ago(day), from: from || "Your calendar", status: by ? "approved" : "proposed" }, by && { by, on: ago(day) });
  const time = [
    hour(HALE, .5, "Call with Nora Vance", 6), hour(MERC, .75, "Read the scheduling order", 10, "", "Your mail"), hour(DELG, 1.25, "Read Irene Shaw's letter", 7, "", "Your mail"),
    hour(HALE, 4, "Read the complaint and outlined the answer", 5, SOFIA), hour(HALE, 2.5, "Went through the personnel file", 5, SOFIA), hour(KESS, 3.5, "Prepared for the status conference", 7, ERIK), hour(RUIZ, 31, "Work on the opposition", 5, SOFIA), hour(TRAN, 24.5, "Prepared the mediation statement", 6, AMA), hour(MERC, 9.25, "Prepared discovery requests", 11, MARCUS), hour(DELG, 2, "Read the steel supply contract", 12, MARCUS),
  ];
  time.forEach((t) => { while (t.hours > 24) { const more = Object.assign({}, t, { id: t.id + "-b", hours: t.hours - 20 }); t.hours = 20; time.push(more); } });
  const searched = { matters: 6, emails: 11, documents: 17 }, check = (names, hits) => ({ on: T, names, searched, hits: hits || [] });
  const inquiries = [
    { id: "inquiry-liu", who: "Grace Liu [DEMO]", email: "grace.liu@mail.example", got: at(7, "14:20"), topic: "Can someone review a non-compete before she signs?", text: "She has a new job offer that comes with a non-compete, and asks if we review these before someone signs. They would like it back soon.", status: "drafted", conflict: check(["Grace Liu"]), draft: "Hi Grace,\n\nThank you for writing to Okafor & Lind. Yes, we review non-compete agreements. Could you tell me the name of the new company and the date you are asked to sign?\n\nWe have to check for conflicts first and do not act for you yet, so please hold the papers until we have spoken.\n\nErik Lind" },
    { id: "inquiry-nandakumar", who: "Priya Nandakumar [DEMO]", email: "priya.n@mail.example", got: at(6, "11:05"), topic: "Let go two weeks after reporting a safety problem", text: "She reported a safety problem at work and was let go two weeks later. She asks if this is something we can help with.", status: "drafted", conflict: check(["Priya Nandakumar"]), draft: "Hi Priya,\n\nThank you for writing, and I am sorry to hear what happened. Could you tell me the names of the company and the people involved, and any date that is close?\n\nWe have to check for conflicts first and do not act for you yet, so please hold the details until we have spoken.\n\nSofia Reyes" },
    { id: "inquiry-bradley", who: "Tom Bradley [DEMO]", org: "Lakeview Fixtures", email: "tom@lakeviewfixtures.example", got: at(5, "16:40"), topic: "A supplier never delivered a large paid order", text: "Calloway Supply took payment for a large order and never delivered. He asks what it takes to send a demand letter.", status: "drafted", conflict: check(["Tom Bradley", "Lakeview Fixtures", "Calloway Supply"], [{ name: "Calloway Supply Group, LLC", matter: MERC, as: "opposing party" }]), draft: "Hi Tom,\n\nThank you for writing to Okafor & Lind. Could you tell me the names of the companies involved, and any date that is close?\n\nWe have to check for conflicts first and do not act for you yet, so please hold the papers until we have spoken.\n\nErik Lind" },
  ];
  const court = (m) => { const x = matters.find((y) => y.id === m); return { court: x.court, name: x.name.replace(" [DEMO]", ""), no: x.caseNo }; };
  return {
    desk: { firm: "Okafor & Lind [DEMO]", updated: null, matters, deadlines, documents, tasks, messages, time, inquiries, reviews: [], unread: [{ label: "Harmon Steel letter, page 3 [DEMO]", why: "The scan is too faint to read. A date in it would be missed.", matter: DELG }] },
    papers: {
      "hale-answer": { cap: court(HALE), before: ["To the defendant, Ferncastle Logistics, Inc.: you have been named defendant in a complaint filed in this court.", "A copy of the complaint is attached to this summons."], after: ["If you fail to do so, judgment by default will be entered against you for the relief demanded in the complaint."] },
      "kessler-conference": { cap: court(KESS), before: ["To all counsel of record:"], after: ["Counsel with authority to discuss scheduling and settlement shall attend in person. Requests to continue must be made in writing."] },
      "ruiz-opposition": { cap: court(RUIZ), before: ["Defendant Pinecrest Ridge Senior Living, LLC has moved for summary judgment on all counts.", `The motion was served electronically on all counsel of record on ${year(motion)}.`], after: ["Replies, if any, are due seven days after the opposition is served."] },
      "tran-mediation": { mail: { from: "Clearwater Mediation Services", to: "Ama Okafor and Paul Grady" }, before: ["Dear counsel,"], after: ["Please send your confidential statement one week before the session. Lunch is provided."] },
      "mercer-experts": { cap: court(MERC), before: ["Having conferred with counsel, the Court enters the following schedule."], after: ["Defendant shall disclose its expert witnesses within thirty days after Plaintiff's disclosure.", "Extensions will be granted only for good cause shown."] },
      "mercer-discovery": { cap: court(MERC), before: ["Written discovery shall be served early enough that answers fall due within the discovery period."], after: ["Motions to compel shall be filed no later than fourteen days after the close of discovery."] },
    },
    reading: { lines: ["41 emails in Gmail, intake and court notices.", "6 filings in the matter folders on Google Drive.", "3 inquiries, each with a conflict check."] },
  };
};
