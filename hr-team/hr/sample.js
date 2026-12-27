// The example: one made-up company, built around today so nothing in it is ever out of date. It is stored on disk only
// when someone changes it (hr/server, POST /example), and the HR Partner drops all of it on the first real run (own).
// The company name carries [DEMO]; the page shows an Example label instead.
window.hrSample = function (t) {
  // t: today and day sums from hr.js. D(week, weekday) counts from this week's Monday; W(n) is n working days from today.
  const D = (w, d) => t.addDays(t.week, w * 7 + d), W = (n, from) => { let d = from || t.day; while (n) { d = t.addDays(d, Math.sign(n)); if (t.weekday(d) < 5) n -= Math.sign(n); } return d; };
  const plus = (d, n) => { d = t.addDays(d, n); while (t.weekday(d) > 4) d = t.addDays(d, 1); return d; };
  const ago = (h, m) => new Date(Date.now() - (h * 60 + (m || 0)) * 60000).toISOString();
  const book = "Your Google Drive: Employee handbook", slack = "Your Slack: #hr-help", mail = "Your Gmail: hr@ inbox";
  const years = (y, md) => Number(t.day.slice(0, 4)) - y + "-" + md;
  const roster = (rows) => rows.map(([name, role, team, manager, started, left]) => Object.assign({ name, role, team, email: name.toLowerCase().replace(" ", ".") + "@juniperloop.example", started, from: "Your Google Drive: HR export" }, manager ? { manager } : {}, left != null ? { left } : {}));
  // Two work anniversaries that always fall in the days ahead.
  const since = (y, d) => years(y, d.slice(5) === "02-29" ? "02-28" : d.slice(5)), next = W(1), soon = W(3);
  const hana = D(1, 0), luis = D(3, 0), diego = W(-1), wren = t.addDays(t.day, -29), ife = t.addDays(t.day, -57), carla = D(1, 4);
  // Steps: [words, who does it, the day it is due, done?]
  const steps = (list) => list.map(([text, owner, due, done], i) => Object.assign({ id: "step-" + (i + 1), text, owner, due }, done ? { done: true, by: owner, on: due < t.day ? due : t.day } : {}));
  const first = (day, who, done) => steps([["Contract signed", who, plus(day, -21), done > 0], ["Accounts ready", "IT", plus(day, -5), done > 1], ["Buddy picked", "The manager", plus(day, -10), done > 2], ["Laptop set up", "IT", plus(day, -3), done > 3], ["First week plan sent", "The manager", plus(day, -3), done > 4],
    ["ID papers checked", "HR", W(3, day), done > 5], ["Benefits explained", "HR", plus(day, 2), done > 6], ["30-day check-in", "The manager", t.addDays(day, 30), done > 7], ["60-day check-in", "The manager", t.addDays(day, 60), done > 8], ["90-day review", "The manager", t.addDays(day, 90), done > 9]]);
  return {
    sample: true, company: "Juniper Loop [DEMO]",
    handbook: [
      { id: "parental-leave", title: "Parental leave", from: book, text: "Every parent gets 16 weeks of parental leave after the birth or adoption of a child. You can start it up to two weeks before the due date.\n\nLeave can be taken in up to two blocks within 12 months of the birth or adoption. Tell your manager and HR at least 8 weeks before you plan to start, so cover can be planned." },
      { id: "vacation-and-time-off", title: "Vacation and time off", from: book, text: "Full-time employees get 20 vacation days a year, counted by calendar year. Up to 5 unused vacation days carry over into the next calendar year. Days beyond that lapse at the end of the year.\n\nBook time off at least two weeks ahead for anything longer than three days." },
      { id: "working-from-home", title: "Working from home and away", from: book, text: "Teams come to the office on Tuesdays, Wednesdays and Thursdays. Other days you can work from home.\n\nWorking from outside Texas for more than two weeks needs your manager's and HR's OK in advance, because of tax rules in other states." },
      { id: "jury-duty-and-voting", title: "Jury duty and voting", from: book, text: "Jury duty is paid at your normal salary and never uses vacation days. Send HR a copy of the summons and tell your manager the dates.\n\nYou get two paid hours to vote on any election day." },
      { id: "your-details", title: "Your details", from: book, text: "Update your address, bank details and emergency contact yourself in the HR system. For a change of name, send HR the new document and we update the rest." },
      { id: "leaving-the-company", title: "Leaving the company", for: "Managers", from: book, text: "Give your manager at least two weeks' notice in writing. On your last day, return your laptop and badge to IT. HR sends your benefits end letter in your last week." },
    ],
    changes: [
      { on: W(-4), by: "Elena Voss", section: "working-from-home", page: "Working from home and away", kind: "changed", note: "Mondays are now free for focus work.", was: "Teams come to the office on Mondays, Tuesdays, Wednesdays and Thursdays.", now: "Teams come to the office on Tuesdays, Wednesdays and Thursdays." },
      { on: W(-13), by: "Tom Becker", section: "leaving-the-company", page: "Leaving the company", kind: "changed", now: "HR sends your benefits end letter in your last week." },
      { on: W(-31), by: "HR Partner", page: "6 pages", kind: "imported", from: book },
    ],
    questions: [
      { id: "q-raj-address", who: "Raj Patel", team: "Engineering", via: "email", asked: ago(75), text: "I moved. Where do I change my address?", status: "answered", from: mail, answer: "Hi Raj, you can do it yourself. Update your address, bank details and emergency contact yourself in the HR system.", quote: { section: "your-details", words: "Update your address, bank details and emergency contact yourself in the HR system." }, askedOn: ago(52), askedBy: "Elena Voss", doneOn: ago(51), doneBy: "HR Partner", doneHow: "email" },
      { id: "q-jordan-leave", who: "Jordan Pike", team: "Engineering", via: "slack", asked: ago(20, 10), text: "How many weeks of parental leave do I get, and when should I tell my manager?", status: "drafted", from: slack, answer: "Hi Jordan, you get 16 weeks. The handbook says: Every parent gets 16 weeks of parental leave after the birth or adoption of a child. Please tell your manager and HR at least 8 weeks before you plan to start, so cover can be planned.", quote: { section: "parental-leave", words: "Every parent gets 16 weeks of parental leave after the birth or adoption of a child." } },
      { id: "q-aisha-blocks", who: "Aisha Karim", team: "Design", via: "slack", asked: ago(19, 25), text: "Can I take my parental leave in two parts?", status: "drafted", from: slack, answer: "Hi Aisha, yes, you can. The handbook says: Leave can be taken in up to two blocks within 12 months of the birth or adoption. Agree the dates with your manager and HR at least 8 weeks before the first block.", quote: { section: "parental-leave", words: "Leave can be taken in up to two blocks within 12 months of the birth or adoption." } },
      { id: "q-grace-away", who: "Grace Lindqvist", team: "Engineering", via: "email", asked: ago(2, 40), text: "Can I work from Colorado for three weeks in the spring?", status: "drafted", from: mail, answer: "Hi Grace, three weeks needs an OK first. The handbook says: Working from outside Texas for more than two weeks needs your manager's and HR's OK in advance, because of tax rules in other states. Send us the exact dates and we will look at it with Marcus.", quote: { section: "working-from-home", words: "Working from outside Texas for more than two weeks needs your manager's and HR's OK in advance, because of tax rules in other states." } },
      { id: "q-theo-jury", who: "Theo Grant", team: "Support", via: "slack", asked: ago(2, 5), text: "I got a jury summons. Does it use my vacation days?", status: "drafted", from: slack, answer: "Hi Theo, no, it does not. The handbook says: Jury duty is paid at your normal salary and never uses vacation days. Please send us a copy of the summons and tell your manager the dates.", quote: { section: "jury-duty-and-voting", words: "Jury duty is paid at your normal salary and never uses vacation days." } },
      { id: "q-omar-desk", who: "Omar Haddad", team: "Sales", via: "slack", asked: ago(1, 30), text: "Does the company pay for a standing desk at home?", status: "new", from: slack, gap: true, choices: [
        { label: "Yes, up to a limit", title: "Home office equipment", text: "The company pays for home office equipment up to a yearly limit. Ask HR for the current limit before you buy." },
        { label: "Case by case", title: "Home office equipment", text: "Ask your manager and HR before you buy home office equipment. Each request is decided on its own." },
        { label: "No", title: "Home office equipment", text: "The company provides equipment in the office. Equipment for your home is your own cost." }] },
    ],
    requests: [
      { id: "r-ben", who: "Ben Ochoa", team: "Support", via: "slack", asked: ago(22), first: D(2, 0), last: D(2, 4), status: "new", from: slack },
      { id: "r-lena", who: "Lena Park", team: "Design", via: "email", asked: ago(3, 10), first: D(1, 3), last: D(1, 4), status: "new", from: mail },
    ],
    roster: roster([
      ["Elena Voss", "Head of people", "People", "", years(9, "01-15"), 16], ["Tom Becker", "Office manager", "People", "Elena Voss", years(5, "03-01"), 9],
      ["Theo Grant", "Support lead", "Support", "Elena Voss", years(7, "02-04"), 13], ["Ben Ochoa", "Support specialist", "Support", "Theo Grant", years(3, "03-13"), 11], ["Nina Brooks", "Support specialist", "Support", "Theo Grant", years(4, "11-07"), 8], ["Rosa Diaz", "Support specialist", "Support", "Theo Grant", years(2, "02-12"), 12], ["Mika Tan", "Support specialist", "Support", "Theo Grant", since(2, soon), 17], ["Cole Reyes", "Support specialist", "Support", "Theo Grant", years(5, "09-20"), 6],
      ["Marcus Bell", "Engineering lead", "Engineering", "Elena Voss", years(7, "05-06"), 10], ["Jordan Pike", "Platform engineer", "Engineering", "Marcus Bell", years(4, "05-16"), 14], ["Grace Lindqvist", "Data engineer", "Engineering", "Marcus Bell", years(2, "09-09"), 7], ["Owen Lee", "Site reliability engineer", "Engineering", "Marcus Bell", years(5, "07-19"), 3], ["Raj Patel", "Frontend engineer", "Engineering", "Marcus Bell", years(3, "10-02"), 12], ["Ifeoma Obi", "Data analyst", "Engineering", "Marcus Bell", ife, 18],
      ["Aisha Karim", "Design lead", "Design", "Elena Voss", years(6, "01-20"), 15], ["Lena Park", "Brand designer", "Design", "Aisha Karim", years(5, "08-02"), 14], ["Noa Weiss", "Product designer", "Design", "Aisha Karim", years(4, "06-13"), 9], ["Wren Abbott", "Product designer", "Design", "Aisha Karim", wren, 19],
      ["Kofi Mensah", "Head of sales", "Sales", "Elena Voss", years(8, "04-09"), 5], ["Omar Haddad", "Account manager", "Sales", "Kofi Mensah", years(3, "06-19"), 10], ["Diego Morales", "Account executive", "Sales", "Kofi Mensah", diego, 20],
      ["Carla Jensen", "Product manager", "Product", "Elena Voss", years(6, "10-12"), 4], ["Maria Lopez", "Payroll analyst", "Finance", "Elena Voss", since(6, next), 11],
    ]),
    people: [
      { id: "p-hana", name: "Hana Suzuki", role: "Backend engineer", team: "Engineering", kind: "start", day: hana, items: first(hana, "Hana", 3) },
      { id: "p-luis", name: "Luis Ortega", role: "Support specialist", team: "Support", kind: "start", day: luis, items: first(luis, "Luis", 1) },
      { id: "p-diego", name: "Diego Morales", role: "Account executive", team: "Sales", kind: "start", day: diego, items: first(diego, "Diego", 5) },
      { id: "p-wren", name: "Wren Abbott", role: "Product designer", team: "Design", kind: "start", day: wren, items: first(wren, "Wren", 7) },
      { id: "p-ife", name: "Ifeoma Obi", role: "Data analyst", team: "Engineering", kind: "start", day: ife, items: first(ife, "Ifeoma", 8) },
      { id: "p-carla", name: "Carla Jensen", role: "Product manager", team: "Product", kind: "leave", day: carla, items: steps([["Last day agreed", "Carla", plus(carla, -14), true], ["Handover started", "Elena", plus(carla, -10), true], ["Final pay form to payroll", "HR", plus(carla, -3)], ["Exit chat", "HR", plus(carla, -1)], ["Laptop returned", "Carla", carla]]) },
    ],
    away: [
      { id: "a-nina", name: "Nina Brooks", team: "Support", kind: "time off", from: D(2, 0), to: D(2, 1) }, { id: "a-rosa", name: "Rosa Diaz", team: "Support", kind: "time off", from: D(2, 2), to: D(2, 4) },
      { id: "a-owen", name: "Owen Lee", team: "Engineering", kind: "on leave", from: D(0, 0), to: D(4, 4) }, { id: "a-grace", name: "Grace Lindqvist", team: "Engineering", kind: "time off", from: D(1, 0), to: D(1, 1) }, { id: "a-kofi", name: "Kofi Mensah", team: "Sales", kind: "time off", from: D(0, 0), to: D(0, 4) },
    ],
    papers: [
      { id: "d-diego-i9", name: "Diego Morales", kind: "i9", what: "ID papers for Form I-9", due: W(3, diego), from: "Your Google Drive: HR export" },
      { id: "d-mika-training", name: "Mika Tan", kind: "training", what: "Data privacy training", due: plus(t.day, 24), from: "Your Google Drive: Training list" },
      { id: "d-noa-visa", name: "Noa Weiss", kind: "visa", what: "O-1 work visa", due: plus(t.day, 47), from: "Your Google Drive: HR export" },
    ],
  };
};
