// The made-up fund the page shows before your own exists. Every day is counted from today, so it never looks old.
// vcSample(today) returns a desk shaped like fund/data/latest.json; vcMarks draws the example companies' logos.
(function () {
"use strict";
const add = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10), dow = (d) => (new Date(d + 'T12:00:00Z').getUTCDay() + 6) % 7;
const work = (d, by) => { while (dow(d) > 4) d = add(d, by); return d; }, monthAdd = (m, n) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5) - 1 + n, 15)).toISOString().slice(0, 7);
const slug = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
// Days below are written as if today were December 27.
const DEC = (t) => +t.replace('Dec ', '') - 27;
const DEALS=[
['lumaquill','Lumaquill','Contract review for hospital buying teams','Series A','$9M','partner','Priya Raman','Rachel Imani, Saltmarsh Foundation','Go to diligence?','Decide on Monday','m2 m4 c6 m6 m11 c17 m20 m26 c33 m40',[['Dec 25','New deck, version 3'],['Dec 23','Three customer references arrived'],['Dec 21','Second call with Priya, 45 minutes']],['Hospitals sign off a contract in nine days with us. It used to take forty.','Deck, page 4']],
['tallowbrook','Tallowbrook','Supply ordering for dental labs','Series A','$11M','partner','Ethan Brandt','Marcus Adeyemi, angel investor','Go to diligence?','Decide on Monday','m4 c10 m13 m21 c31 m35 m44',[['Dec 23','They answered the pricing question'],['Dec 22','Round moved from $10M to $11M']],['Four hundred labs order through us every week.','Deck, page 2']],
['ferrowind','Ferrowind','Drones that inspect wind turbine blades','Seed','$3M','partner','Nora Feld','Grace Liu, founder of Kelpwise','Go to diligence?','Decide on Monday','m1 m3 c5 m8 c19 m20 m22',[['Dec 26','Signed a second wind farm'],['Dec 22','Site visit with Nora']],['One flight finds what a rope team needs two days to find.','Call, 11:20']],
['pocketgrove','Pocketgrove','Payroll for seasonal farm crews','Seed','$2.5M','partner','Sam Whitley','Came in directly','Meet the founders again?','Write to the founders','m16 c17 m24 m29',[],['Our crews change every six weeks. Payroll tools assume they never do.','Deck, page 3']],
['driftmark','Driftmark','Carbon accounting for shipping lines','Seed','$4M','partner','Omar Haddad','Owen Tate, angel investor','Take a first partner call?','Book the partner call','m3 m9 m12',[['Dec 24','Sent the financial model']],['Two shipping lines asked for this before we had a product.','Deck, page 5']],
['saffron-kite','Saffron Kite','Bus routing for school districts','Seed','$2M','partner','Jun Park','Hannah Cole, angel investor','Pass or meet again?','Decide on Monday','m18 m25 c26 m30',[],['Every district we asked still plans routes on paper.','Deck, page 2']],
['corvane','Corvane','Sensors for vaccine cold chains','Series A','$8M','diligence','Luis Ferreira','Marcus Adeyemi, angel investor','','Get the IP assignments','m1 m5 c7 m11 c12 m19 c28 m36 m47',[['Dec 22','Founder references landed']]],
['nimbleroot','Nimbleroot','Scheduling for home care agencies','Seed','$3.5M','diligence','Tessa Morgan','Came in directly','','Ask for three documents','m2 c5 m9 m16 c22 m31',[['Dec 22','Bank statements landed']]],
['bramblecast','Bramblecast','Flood risk maps for city bond buyers','Series A','$12M','ic','Priya Raman','Helen Marsh, Linden Arch','','Partners read the memo','m1 c4 m6 c13 m15 c20 m27 c34 m41 m50',[['Dec 23','Memo drafted, four quotes']]],
['oxbow','Oxbow Thread','Sorting software for textile recyclers','Seed','$3M','term','Maya Okonkwo','Grace Liu, founder of Kelpwise','','Review the term sheet','m1 m2 c3 m7 c9 m14 c21 m28 c38 m45',[['Dec 24','Lawyers sent their comments']]],
['quarrytide','Quarrytide','Water use reports for golf courses','Seed','$1.5M','first','Omar Haddad','Came in directly','','Take the first call Jan 5','m6 m13',[]],
['mosslight','Mosslight','Lighting controls for greenhouses','Seed','$2M','first','Nora Feld','Kofi Mensah, founder of Sablefin','','Write to the founders','m21 c29 m32',[]],
['ember-fold','Ember Fold','Kitchen fire sensors for restaurants','Seed','$2.5M','first','Sam Whitley','Hannah Cole, angel investor','','Send the first questions','c4 m6 m11',[['Dec 23','First call with Sam']]],
['vellum-arc','Vellum Arc','Grant writing help for small museums','Seed','$1M','new','Jun Park','Came in directly','','Read the deck','m3',[['Dec 24','Deck arrived']]],
['pinecask','Pinecask','Barrel tracking for craft distillers','Seed','$2M','new','Tessa Morgan','Owen Tate, angel investor','','Read the deck','m5',[['Dec 22','Deck arrived']]]
];
const INTROS=[['cindertrack','Cindertrack','Wildfire smoke alerts for vineyards','Ana Ruiz, the founder','Dec 25'],['halberd','Halberd Health','Prior authorization for physical therapy','Rachel Imani, Saltmarsh Foundation','Dec 23'],['plumline','Plumline Freight','Booking for refrigerated trucks','Grace Liu, founder of Kelpwise','Dec 22']];
const DOCS={corvane:[['2025 profit and loss','Dec 15'],['Financial model','Dec 15'],['Cap table','Dec 16'],['Incorporation papers','Dec 16'],['IP assignments',''],['Founder references','Dec 22'],['Customer references',''],['Market size work','Dec 17']],nimbleroot:[['Bank statements','Dec 22'],['Financial model','Dec 20'],['Cap table',''],['Incorporation papers','Dec 21'],['Founder references',''],['Customer references','']],lumaquill:[['Cap table','Dec 18'],['Customer references','Dec 23'],['Financial model','']]};
const MEMO=[['What they do','Bramblecast sells flood risk maps of every bond issuing city and county to the desks that buy their bonds.','We map flood risk for every city and county that issues bonds in the United States.','Deck, page 2'],['Why now','Bond buyers are starting to ask about flood exposure, and the public maps are old.','Three of the five biggest bond funds asked us for coverage this year.','Call, 14:32'],['What we would need to believe','That bond desks keep paying every year, and that the model holds up outside the pilot states.','we have not proven it everywhere yet','Call, 27:40'],['Risks','A ratings agency could build the same maps itself.','A ratings agency could decide to do this in house, and that is the risk I think about most.','Call, 31:40']];
const W = 'funded', L = 'looking', B = 'bridge', O = 'out';
const COS=[
['Hollowpine Energy','Sales tools for home battery installers','Priya Raman',52,230,4,B,'Nov','We are talking to two funds about a bridge round.'],
['Cinderleaf','Inventory for independent restaurants','Luis Ferreira',61,190,5,L,'Nov','We plan to open a new round in January.'],
['Pebbleway','Ride planning for school transit','Maya Okonkwo',45,130,11,L,'Oct','We will start meeting investors after the holidays.'],
['Nettlebrook','Ordering for school food services','Luis Ferreira',84,170,12,L,'Nov','We are raising our Series A in the spring.'],
['Furrowbot','Weeding robots for vegetable farms','Ethan Brandt',88,420,13,W,'Nov',''],
['Lanternfield','Monitoring for city streetlights','Priya Raman',119,280,14,W,'Nov',''],
['Sablefin','Catch tracking for fisheries','Luis Ferreira',77,180,14,W,'Nov',''],
['Eastwater Bio','Scheduling for shared lab equipment','Maya Okonkwo',134,310,15,W,'Nov',''],
['Rookwood Data','Claims data for small insurers','Ethan Brandt',141,290,15,W,'Nov',''],
['Jetsam Labs','Marine debris data for ports','Luis Ferreira',39,110,16,W,'Oct',''],
['Orrin Systems','Labor planning for warehouses','Ethan Brandt',263,450,16,W,'Nov',''],
['Umberline','Permit filing for solar installers','Priya Raman',93,210,16,W,'Nov',''],
['Alderpath','Route planning for regional grocers','Ethan Brandt',148,260,17,W,'Nov',''],
['Isleway Freight','Ferry freight booking for island towns','Ethan Brandt',66,140,18,W,'Nov',''],
['Wickham Rail','Booking for short line rail freight','Luis Ferreira',128,260,18,W,'Nov',''],
['Basalt Health','Patient intake for outpatient clinics','Maya Okonkwo',212,340,19,W,'Nov',''],
['Quillmoor','Client intake for small law firms','Priya Raman',102,160,19,W,'Nov',''],
['Gristline','Wholesale ordering for bakeries','Luis Ferreira',73,120,20,W,'Nov',''],
['Marlowe Care','Billing for home care agencies','Ethan Brandt',176,300,21,W,'Nov',''],
['Dewmark','Food safety records for producers','Priya Raman',97,150,22,W,'Nov',''],
['Kelpwise','Farm data for seaweed growers','Maya Okonkwo',58,95,24,W,'Nov',''],
['Thistle Pay','Payroll for nonprofits','Maya Okonkwo',0,0,null,'','','']
];
const BOARDS=[['basalt-health','Tue','Dec 29','10:00 AM',['Help finding a VP of Engineering.'],['We signed Lakeshore Clinics, our third hospital group.']],['orrin-systems','Thu','Dec 31','2:00 PM',['Help pricing our new forecasting add on.','An intro to a warehouse robotics company.'],['We closed our largest deal yet, with a logistics firm in Memphis.']],['hollowpine-energy','Wed','Jan 6','11:00 AM',['Introductions to two funds that lead bridge rounds.','A partner on the call with our largest installer.'],['We paused hiring until the bridge closes.']],['sablefin','Tue','Jan 12','9:30 AM',['Help hiring a sales lead in the Gulf states.'],['We passed a traceability audit for our largest buyer.']]];
const LPS=[['Endowments',22,[['Halden University',14],['Merrow College',8]]],['Family offices',18,[['Tindall Family Office',7],['Aster Row',6],['Penhallow',5]]],['Fund of funds',15,[['Greywater Partners',15]]],['Foundations',12,[['Larkfield Foundation',8],['Osier Trust',4]]],['Individuals',8,[['14 people',8]]]];
const NEWS=[['orrin-systems','Dec 3','Closed its largest contract yet, with a logistics firm in Memphis','Orrin Systems closed its largest contract yet, with a logistics firm in Memphis.'],['basalt-health','Dec 3','Signed its third hospital group','Basalt Health signed its third hospital group.'],['furrowbot','Dec 8','Twelve robots now work on three farms','Furrowbot now has twelve robots working on three farms.'],['sablefin','Dec 2','Passed a traceability audit for its largest buyer','Sablefin passed a traceability audit for its largest buyer.'],['thistle-pay','Dec 1','Joined the fund','We invested in Thistle Pay, payroll for nonprofits.'],['lanternfield','Dec 10','Two more cities switched on','Lanternfield went live in two more cities.']];
const PROS=[['Linden Arch Family Office','Family office','Helen Marsh','Dec 21','Send the Q3 report they asked for'],['Saltmarsh Foundation','Foundation','Rachel Imani','Dec 23','Set a call with their committee chair'],['Corvid Hill Endowment','Endowment','Peter Lowell','Dec 10','Share the first close date'],['Bramblewood Capital','Fund of funds','Mei Tan','Dec 2','Reply to their questionnaire'],['Ostler Street Trust','Trust','Daniel Ahn','Dec 16','Answer the question on fees']];
const LM=['<circle cx="9.2" cy="12" r="5.2"/><circle cx="14.8" cy="12" r="5.2" opacity=".55"/>','<path d="M5.5 18.5V12a6.5 6.5 0 0 1 6.5-6.5h6.5V12a6.5 6.5 0 0 1-6.5 6.5z"/>','<rect x="5" y="12.5" width="3.8" height="6.5" rx="1.9"/><rect x="10.1" y="8.5" width="3.8" height="10.5" rx="1.9"/><rect x="15.2" y="5" width="3.8" height="14" rx="1.9"/>','<path d="M12 5a7 7 0 1 0 7 7h-3.6A3.4 3.4 0 1 1 12 8.600z"/><circle cx="16.800" cy="7.200" r="2.200"/>','<path d="M12 12C7 12 5 9.500 5 5c4.500 0 7 2 7 7zM12 12c0-5 2.500-7 7-7 0 4.500-2 7-7 7zM12 12c5 0 7 2.500 7 7-4.500 0-7-2-7-7zM12 12c0 5-2.500 7-7 7 0-4.500 2-7 7-7z"/>','<path d="M4.500 10c2.500-3.500 5-3.500 7.500-1s5 2.500 7.500-1v3.600c-2.500 3.500-5 3.500-7.500 1s-5-2.500-7.500 1zM4.500 16c2.500-3.500 5-3.500 7.500-1s5 2.500 7.500-1v2.600c-2.500 3.500-5 3.500-7.500 1s-5-2.500-7.500 1z"/>','<path d="M5 11.300a7 7 0 0 1 14 0z"/><path d="M8.500 13.200h10.500a5.250 5.250 0 0 1-10.500 0z" opacity=".6"/>','<path d="M4 18 10 7l6 11z"/><path d="M13.200 11 15 8l5.500 10h-3.600z" opacity=".6"/>','<path d="M5 19A14 14 0 0 1 19 5v3.800A10.200 10.200 0 0 0 8.800 19zM11.500 19a7.500 7.500 0 0 1 7.500-7.500V19z"/>','<path d="M9 5h4.500L9.500 19H5zM15 5h4l-4 14h-4z"/>','<path d="M12 4.500 19.500 12 12 19.500z"/><path d="M12 4.500V19.500L4.500 12z" opacity=".55"/>','<path d="M10.300 5h3.400v4.050l3.500-2.020 1.700 2.940L15.400 12l3.500 2.030-1.700 2.940-3.500-2.020V19h-3.400v-4.050l-3.500 2.020-1.700-2.940L8.600 12 5.100 9.970l1.700-2.940 3.500 2.020z"/>'];
const $k = (n) => n >= 1000 ? '$' + (n / 1000).toFixed(1) + 'M' : '$' + n + 'K';
const WOB = [.02, -.03, .04, -.02, .03, -.01, .01, 0];
window.vcSample = function (today) {
  const meet = add(today, (7 - dow(today)) % 7), since = add(meet, -7), near = (n) => { const d = add(today, Math.min(0, n)); return d < since ? since : d; }, month = monthAdd(today.slice(0, 7), -1), prev = monthAdd(month, -1);
  const stage = { first: 'first-call', term: 'term-sheet' }, pdf = (id) => `data-room/${id}/Deck [DEMO].pdf`, mail = (id, m) => `mail/${id} ${m} [DEMO].eml`;
  const deals = DEALS.map(([id, company, what, round, raising, st, broughtBy, introBy, decide, next, t, chg, q]) => Object.assign({ id, company, what, round, raising, stage: stage[st] || st, broughtBy, introBy, next, added: add(today, -50), via: 'gmail',
    touches: t.split(' ').map((x) => ({ day: x[0] === 'c' ? work(add(today, -x.slice(1)), -1) : add(today, -x.slice(1)), kind: x[0] === 'c' ? 'meeting' : 'mail' })), changes: chg.map(([d, text]) => ({ day: near(DEC(d)), text })) },
    decide ? { decide } : {}, q ? { quote: { text: q[0], file: pdf(id), at: q[1] } } : {}));
  const companies = COS.map(([name, what, partner, rev, burn, mo, status, asof, sq]) => {
    const id = slug(name), c = { id, name, what, partner }; if (mo == null) return c;
    const m = asof === 'Oct' ? prev : month, file = mail(id, m), cash = burn * mo, say = (n) => ({ value: $k(n), quote: `We have ${$k(n)} in the bank.` }), mrr = (n) => ({ value: `$${n}K`, quote: `MRR is $${n}K.` });
    c.update = { month: m, received: add(m === month ? month + '-28' : prev + '-28', 5) > today ? today : add(m + '-28', 5), file, via: 'gmail', revenue: mrr(rev), burn: { value: `$${burn}K`, quote: `Net burn was $${burn}K in ${MONTHS[+m.slice(5) - 1]}.` }, cash: say(cash), runway: { months: mo, quote: `That gives us ${mo} months of runway.` } };
    c.history = [7, 6, 5, 4, 3, 2, 1].map((k) => ({ month: monthAdd(m, -k), file: mail(id, monthAdd(m, -k)), cash: say(Math.round(cash + burn * k * (1 + WOB[(7 - k + name.length) % 8]))), revenue: mrr(Math.round(rev * (id === 'cinderleaf' ? 1 + k * .018 : Math.pow(.945, k)) * (1 + WOB[((7 - k) * 3 + name.length) % 8]))) }));
    if (status) c.funding = sq ? { status, quote: sq, file } : { status, hand: true, by: partner, on: add(today, -20) };
    return c;
  });
  const boardDays = [2, 4, 10, 16].map((n) => work(add(today, n), 1)), time = (t) => { const [, h, m, a] = /(\d+):(\d+) (AM|PM)/.exec(t); return String(h % 12 + (a === 'PM' ? 12 : 0)).padStart(2, '0') + ':' + m; };
  const nameOf = (id) => companies.find((c) => c.id === id).name, on = ['orrin-systems', 'basalt-health'];
  const news = NEWS.map(([company, d, text, line]) => Object.assign({ id: company, company, day: add(today, DEC(d)), text, line, quote: line, file: mail(company, month), via: 'gmail' }, on.includes(company) ? { in: true } : {}));
  const q = Math.floor((+add(today, -30).slice(5, 7) - 1) / 3) + 1, qy = +add(today, -30).slice(0, 4), quarter = (k) => { let a = qy * 4 + q - 1 + k; return `Q${a % 4 + 1} ${Math.floor(a / 4)}`; };
  const report = 'data-room/fund-admin/Report [DEMO].pdf', rows = (v) => [['tvpi', v[0], `TVPI ${v[0]}`], ['dpi', v[1], `DPI ${v[1]}`], ['irr', v[2], `Net IRR ${v[2]}`]].map(([key, value, quote]) => ({ key, value, quote }));
  return { sample: true, business: 'Copper Fern',
    meetings: [{ id: 'partner-1', kind: 'partner', day: meet, time: '09:00', title: 'Partner meeting', via: 'google-calendar' }, { id: 'partner-2', kind: 'partner', day: add(meet, 7), time: '09:00', title: 'Partner meeting', via: 'google-calendar' }].concat(BOARDS.map(([co, , , t], i) => ({ id: 'board-' + co, kind: 'board', company: co, day: boardDays[i], time: time(t), title: nameOf(co) + ' board meeting', via: 'google-calendar' }))),
    deals, companies, news,
    intros: INTROS.map(([id, company, what, from, d]) => ({ id: 'intro-' + id, company, what, from, day: add(today, DEC(d)), subject: 'Intro: ' + company, round: 'Seed', status: 'new', via: 'gmail' })),
    checks: [].concat(...Object.entries(DOCS).map(([deal, l]) => l.map(([doc, d]) => Object.assign({ id: deal + '-' + slug(doc), deal, area: /reference/i.test(doc) ? 'team' : /cap table|paper|assign/i.test(doc) ? 'legal' : /market/i.test(doc) ? 'market' : 'financial', doc }, d ? { file: `data-room/${deal}/${doc} [DEMO].pdf`, foundOn: add(today, DEC(d)), via: 'google-drive' } : {})))),
    memo: { deal: 'bramblecast', drafted: add(today, -4), by: 'Associate', sections: MEMO.map(([, text, qt, at], i) => ({ key: ['what', 'why-now', 'believe', 'risks'][i], text, quotes: [{ text: qt, file: /Deck/.test(at) ? pdf('bramblecast') : 'data-room/bramblecast/Call [DEMO].txt', at }] })) },
    boards: BOARDS.map(([co, , , , asks, chg]) => ({ id: 'brief-' + co, company: co, asks: asks.map((text, i) => ({ id: 'ask-' + (i + 1), text })), changed: chg.map((text) => ({ text })) })),
    metrics: { fund: 'Fund III', quarter: quarter(-1), admin: 'Harbor Gate', received: add(today, -40), file: report, via: 'gmail', rows: rows(['1.46x', '0.18x', '14.2%']), prior: { quarter: quarter(-2), rows: rows(['1.39x', '0.12x', '12.8%']) }, history: ['1.04x', '1.08x', '1.12x', '1.18x', '1.25x', '1.31x', '1.39x', '1.46x'].map((value, k) => ({ quarter: quarter(k - 8), value })) },
    letterPlan: { last: add(today, -29), due: add(today, 33) },
    letter: { quarter: quarter(0), drafted: add(today, -2), by: 'Portfolio analyst', paras: [{ id: 'hello', text: 'Dear partners,' }, { id: 'open', text: 'Thank you for another quarter with Copper Fern.' }].concat(news.filter((n) => n.in).map((n) => ({ id: 'news-' + n.id, text: n.line })), [{ id: 'numbers', text: `Fund numbers arrive with the ${quarter(0)} report.` }, { id: 'close', text: 'Thank you for your trust. Maya Okonkwo' }]) },
    prospects: PROS.map(([name, kind, contact, d, next]) => ({ id: slug(name), name, kind, contact, next, touch: { day: add(today, DEC(d)), subject: 'The next fund' }, via: 'gmail' })),
    lps: [].concat(...LPS.map(([type, , who]) => who.map(([name, amt]) => ({ id: slug(name), name, type: { Endowments: 'Endowment', 'Family offices': 'Family office', Foundations: 'Foundation', Individuals: 'Individual' }[type] || type, amount: `$${amt}M`, quote: `${name}, $${amt}M`, file: 'data-room/fund-admin/LPs [DEMO].csv', via: 'file' })))),
  };
};
const ORDER = DEALS.map((d) => d[0]).concat(COS.map((c) => slug(c[0])), INTROS.map((n) => n[0]));
/** The example company's mark, or "" for a company that is not the example's. */
window.vcMark = (id) => { const n = ORDER.indexOf(String(id).replace(/^(intro|deal)-/, '')); return n < 0 ? null : { tone: (n + (n / 6 | 0)) % 6, art: LM[n * 5 % 12] }; };
})();
