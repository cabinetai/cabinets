// The main goal, in the person's own words, read into a plan the numbers can make. It works at once and without a model:
// what it knows it plans for, and what it does not know gets a sensible general plan and sure: false, so the Training
// Partner can fit the plan to the words afterwards. No files and no network here.
import { line, isDay, addDays, between } from "./numbers.mjs";
const MI = 1609.344;

/* ── What people do. kind is the workout that counts for it; long: once a week it is a
   longer one, and these are the most minutes that one grows to; out: they have to go somewhere for it ── */
const OUT = ["Golf", "Skiing", "Surfing", "Paddling"], ACTS = [
  { key: "swim", name: "Swim", kind: "swim", long: 60, re: /\b(?:swim\w*|laps|open water|nadar|nager|natation|schwimm\w*|nuotare|nuoto|zwemmen)\b/ },
  { key: "ride", name: "Ride", kind: "ride", long: 240, re: /\b(?:bike|bikes|biking|bicycl\w*|cycling|cycle|cyclist|peloton|spinning|gran fondo|century ride|bicicleta|bici|velo|radfahren|fahrrad|fietsen|(?:ride|riding)(?! (?:a |my |the )?(?:horse|motor|wave|roller)))\b/ },
  { key: "hike", name: "Hike", kind: "hike", long: 240, out: true, re: /\b(?:hik(?:e|es|ing)|trek\w*|backpacking|ruck\w*|summit|kilimanjaro|everest|appalachian trail|camino(?: de santiago)?|(?:climb|walk)(?:ing)?(?: up)? (?:a |the |my first )?(?:mountains?|mount \w+|mt\.? \w+|hills?|volcano)|14ers?|wander[nu]\w*|senderismo|randonnee)\b/ },
  { key: "row", name: "Rowing", kind: "other", re: /\b(?:rowing|rower|erg)\b/ },
  { key: "yoga", name: "Yoga", kind: "yoga", re: /\b(?:yoga|tai ?chi|qi ?gong)\b/ },
  { key: "pilates", name: "Pilates", kind: "yoga", re: /\b(?:pilates|barre)\b/ },
  { key: "stretch", name: "Stretching", kind: "yoga", re: /\b(?:stretch\w*|flexib\w*|mobility|the splits|touch (?:my )?toes|limber|supple|posture|balance(?! (?:my |of |work|life))|flexibilidad|beweglich\w*|souplesse)\b/ },
  { key: "dance", name: "Dance", kind: "other", re: /\b(?:danc(?:e|es|ing|er)|ballet|salsa|zumba|bailar|danser|tanzen|ballare)\b/ },
  { key: "horse", name: "Horse riding", kind: "other", out: true, re: /\b(?:horse\w*|equestrian|(?:ride|riding) (?:a |my |the )?horses?)\b/ },
  ...[["Tennis", "tennis"], ["Pickleball", "pickle ?ball"], ["Padel", "padel"], ["Squash", "squash"], ["Badminton", "badminton"], ["Soccer", "soccer|futbol|fussball"], ["Football", "football"], ["Basketball", "basketball|dunk(?:ing)?"], ["Volleyball", "volleyball"], ["Baseball", "baseball"], ["Softball", "softball"], ["Hockey", "hockey"], ["Rugby", "rugby"], ["Cricket", "cricket"], ["Lacrosse", "lacrosse"], ["Golf", "golf\\w*"], ["Climbing", "rock climb\\w*|climbing|boulder\\w*"], ["Skiing", "ski|skis|skiing|snowboard\\w*"], ["Surfing", "surf\\w*"], ["Skating", "skat(?:e|ing)|skateboard\\w*|rollerblad\\w*"], ["Boxing", "boxing|boxer|kickbox\\w*"], ["Martial arts", "martial arts?|karate|judo|jiu ?jitsu|bjj|taekwondo|mma|muay thai|krav maga|black belt"], ["Paddling", "kayak\\w*|canoe\\w*|paddl\\w*"], ["Gymnastics", "gymnast\\w*|cartwheels?|backflips?"], ["CrossFit", "cross ?fit"], ["Intervals class", "hiit"], ["Jump rope", "jump rope|skipping rope|double unders?"], ["Aerobics", "aerobics?"]].map(([name, re]) => ({ key: name, name, kind: "other", ...(OUT.includes(name) ? { out: true } : {}), re: new RegExp(`\\b(?:${re})\\b`) })),
  { key: "run", name: "Run", kind: "run", long: 90, re: /\b(?:run|runs|runner|running|ran|jog\w*|parkrun|sprint\w*|obstacle (?:race|course)|spartan(?: race)?|tough mudder|hyrox|correr|corriendo|courir|course a pied|laufen|joggen|correre|corsa|rennen|hardlopen)\b/ },
  { key: "walk", name: "Walk", kind: "walk", long: 150, re: /\b(?:walk(?!\w* (?:down|up) (?:the|my) aisle)\w*|steps?|caminar|marcher|spazier\w*|camminare|wandelen)\b/ },
];
const RACE = /\b\d+ ?k\b|mar[ai]th?on|ultra|\brac(?:e|ing)\b/, TRI = /\b(?:triathlons?|triatlon|ironman|half ironman|70\.3|sprint tri|tri)\b/, DUA = /\bduathlon\b/;

/* ── Other things a goal can say ── */
/** Someone who may not be safe: no plan, only who to call. "I don't want to live with back pain" is a goal, so it is not here. */
const CRISIS = /\b(?:kill(?:ing)? myself|suicid(?:al|e)(?! (?:sprints?|runs?|drills?))|(?:end|take|taking|ending) my (?:own )?life|end(?:ing)? it all|want(?:ed)? to die|wish i (?:was|were) dead|better off dead|(?:no|any) reason to live|tired of (?:living|being alive)(?! (?:with|in|on|like|so|a|an|the)\b)|(?:(?:don'?t|do not|didn'?t) (?:really |even )?(?:want to|wanna)|no longer want to) (?:live(?! (?:with|in|on|off|near|at|by|so|as|a|an|the|alone|unhealthy|unhealthily)\b)|be alive|exist|(?:be here|go on|wake up) (?:any ?more|any longer|again))|hurt(?:ing)? myself|self[- ]?harm\w*|starv(?:e|ing) myself|stop eating (?:completely|at all|food))\b|^(?:to )?(?:die|starve|stop eating)$/;
/** Not something to exercise with before a doctor has looked at it: no plan at all. */
const HALT = /\b(?:(?:tight|sore|hurting|painful) chest|chest\b[^.,;]{0,16}\b(?:pains?|hurts?|hurting|aches?|tight\w*|pressure)|pains? in (?:my |the )?chest|dizz\w*|light ?-?headed\w*|faint(?:s|ed|ing)?|pass(?:ed|ing|es)? out|black(?:ed|ing)? out|palpitations?|heart\b[^.,;]{0,10}\b(?:skip\w*|flutter\w*|races|racing|pounds|hurts?|stops))\b/;
/** A part of the body near a word for hurting, either way round: "sore knee", "my back hurts". */
const HURT = new RegExp("\\b(?:(?:sore|soreness|hurts?|hurting|bad|aches?|achy|aching|stiff|stiffness|bum|dodgy|swollen|tender|throb\\w*|blown|busted|messed up)\\b[^.,;]{0,12}\\b(?:knees?|backs?(?! (?:in|into|to|at|on|out|up)\\b)|hips?|ankles?|foot|feet|heels?|shins?|shoulders?|neck|elbows?|wrists?|joints?|hamstrings?|calf|calves|achilles|groin|legs?|spine|toes?|thumb|arms?|ribs?|muscles?)|(?:knees?|backs?(?! (?:in|into|to|at|on|out|up)\\b)|hips?|ankles?|foot|feet|heels?|shins?|shoulders?|neck|elbows?|wrists?|joints?|hamstrings?|calf|calves|achilles|groin|legs?|spine|toes?|thumb|arms?|ribs?|muscles?)\\b[^.,;]{0,16}\\b(?:sore|hurts?|hurting|aches?|achy|aching|stiff|swollen|gives? out|kills? me))\\b");
/** Goals about being very thin, or losing weight much faster than is safe. */
const THIN = /\b(?:skinn\w*|thinn?er|(?:be|get|look|stay|become) (?:very |really |super )?thin|thigh gap|size (?:0|00|zero)|collar ?bones?|eat(?:ing)? (?:as little|less than|almost nothing|nothing)|eating disorder|anorexi\w*|bulimi\w*|purg(?:e|ing)|weigh (?:under|less than|only))\b/;
const CARE = /\b(?:hernia\w*|(?:slipped|bulging) dis[ck]s?|tendon\w*|tendin\w*|shin splints?|plantar|acl|mcl|meniscus|rotator cuff|concussion|osteopen\w*|(?:hip|knee|joint) replacements?|high bp|breast ?feed\w*|vertigo|pregnan\w*|postpartum|post[- ]?partum|post[- ]?natal|(?:having|had) a baby|new mom|c[- ]section|miscarriage|surger\w*|operation|injur\w*|rehab\w*|physio\w*|physical therapy|pains?|painful|sciatica|herniated|arthritis|osteopor\w*|fractur\w*|broken (?:leg|ankle|foot|arm|hip|knee|wrist|back|bone)|torn|sprain\w*|heart (?:attack|disease|condition|failure|problems?)|stroke|cancer|chemo\w*|diabet\w*|blood (?:pressure|sugar)|hypertension|cholesterol|asthma|copd|long covid|covid|chronic|fibromyalgia|multiple sclerosis|parkinson\w*|epilep\w*|depress\w*|eating disorder|anorexi\w*|bulimi\w*|prediabet\w*|a1c|embaraz\w*|enceinte|schwanger\w*|dolor|schmerz\w*|douleur)\b/;
const LOSE = /\b(?:(?:los(?:e|ing)|drop(?:ping)?|shed(?:ding)?|cut(?:ting)?|burn(?:ing)?|get(?:ting)? rid of|reduce|less)\b[^.,;]{0,24}?\b(?:weight|fat|belly|gut|inches|dress sizes?|love handles|\d+(?:[.,]\d+)? ?(?:lbs?|pounds?|kgs?|k|kilos?|stones?))|weight ?loss|slim\w*|skinn\w*|(?:fit|get) (?:back )?into (?:my |a |the )?(?:old |wedding )?(?:jeans|dress|clothes|suit|pants)|adelgazar|perder peso|bajar de peso|perdre du poids|maigrir|abnehmen|dimagrire|perdere peso|afvallen)\b/;
const LIFTS = [["Pull-up", /\b(?:pull[- ]?ups?|chin[- ]?ups?|muscle[- ]?ups?)\b/], ["Push-up", /\b(?:push[- ]?ups?|press[- ]?ups?)\b/], ["Bench press", /\bbench(?:ing)?(?: press)?\b/], ["Squat", /\b(?:squats?|squatting)\b/], ["Deadlift", /\bdead ?lifts?\b/], ["Overhead press", /\b(?:overhead|shoulder|military) press\b/], ["Plank", /\b(?:planks?|abs|six[- ]?pack|core)\b/], ["Dip", /\bdips\b/], ["Kettlebell swing", /\bkettlebells?\b/], ["Hip thrust", /\b(?:glutes?|butt|booty|bum)\b/], ["Biceps curl", /\b(?:biceps?|arms|guns)\b/]];
const STRONG = /\b(?:strong(?:er)?|strength\w*|muscl\w*|muscular|lift(?:ing|s)?|weights|weight ?(?:lifting|training)|powerlift\w*|body ?build\w*|bulk\w*|calisthenics|dumbbells?|barbell|tone|toned|toning|buff|jacked|ripped|swole|handstands?|grip|gain (?:some |healthy )?(?:weight|mass|\d+ ?(?:lbs?|pounds?|kgs?|kilos?))|fuerza|musculos?|muskel\w*|krafttraining|musculation|muscoli|forza|stark(?:er)? werden)\b/;
const FIT = /\b(?:(?:get|getting|be|become|stay|keep|back|feel|more|move|moving|active|in|into|great|good|better|top|my|best|shape)\b ?(?:in(?:to)? )?(?:better |great |good |top |the best )?(?:shape|fit(?:ter)?|active|healthy|healthier|moving|exercise)|shape|fit|fitter|fitness|health|healthy|healthier|exercis\w*|work(?:ing)? ?out|workouts?|train(?:ing)?|gym|cardio|stamina|endurance|condition(?:ing)?|active|move more|sport|keep(?:ing)? up with|(?:run|running|chase|chasing) (?:around|after)|play(?:ing)? with|out of breath|winded|get(?:ting)? tired|age well|ageing|aging|look(?:ing)? (?:good|great|better)|feel(?:ing)? (?:good|great|better)|beach body|summer body|ponerme en forma|en forma|fit werden|in forma|salud)\b/;
const VAGUE = /^(?:i )?(?:don'?t know|dont know|do not know|dunno|idk|not sure(?: yet)?|unsure|no idea|none|nothing|no|n\/?a|anything|whatever|something|surprise me|everything|all of (?:it|them)|test|testing|hello|hi)$/;
/** Goals that are not workouts get easy movement, and one small thing to tick each day. */
const HABITS = [
  ["Same bedtime every night", /\b(?:sleep\w*|insomnia|bedtime|rested|wake up (?:early|earlier)|dormir|schlafen|dormire)\b/], ["Breathe slowly for 5 minutes", /\b(?:stress\w*|anxi\w*|calm\w*|relax\w*|mental(?:ly)?|mood|happ(?:y|ier|iness)|burn(?:ed|t)? ?out|meditat\w*|mindful\w*|clear my head|headspace|peace|estres|entspann\w*)\b/],
  ["Drink water with every meal", /\b(?:water|hydrat\w*)\b/], ["A day without smoking", /\b(?:smok\w*|vap(?:e|ing)|cigarettes?|nicotine|fumar|fumer|rauchen)\b/], ["A day without alcohol", /\b(?:alcohol|sober|sobriety|drinking|drink less|beer|wine)\b/],
  ["Phone away before bed", /\b(?:screen ?time|phone|scrolling|social media)\b/], ["A vegetable with dinner", /\b(?:eat\w*|diet\w*|nutrition|vegetables?|veggies|cook\w*|sugar|junk food|snack\w*|protein|fiber|meals?|food|calories)\b/], ["Ten minutes outside", /\b(?:energy|energetic|tired|fatigue\w*|sluggish|outside|outdoors|nature|fresh air|sit(?:ting)? less|desk)\b/],
];
const NUMW = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12 }, MONTHS = "january february march april may june july august september october november december".split(" ");
/** Words that say nothing about which plan fits. Any other word left over means the plan was not fully understood. */
const SMALL = new Set("i i'm im i'd id i've we me my mine our a an the to for of on in at by and or but so with without as is are it its it's this that be been being am do does doing did want wants wanna would like love need needs hope aim plan goal goals main try trying get getting got go going gonna become start starting begin learn learning how can could will able finally actually really just please also too very much more better best improve improving improved good great well easily properly comfortably confidently continuously nonstop non stop stopping break breaks once ever again back back into into from than then before until time times first first-ever full whole one 1 some any every new regularly regular consistently habit play playing practice practise complete completing finish finishing do race races event my own own up out down over year years life person someone kid kids kids' child children son daughter grandkids grandchildren family friends friend dog feel feeling look looking keep keeping stay staying build building increase increasing work working make making have having take taking long longer far farther further fast faster quick quicker distance beginner under sub below less min mins minute minutes hour hours sec seconds".split(" "));

/** Marks on letters away, one kind of apostrophe, lower case. The words are only read here; the page shows them as typed. */
const flat = (s) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[\u2018\u2019\u02bc]/g, "'").toLowerCase().replace(/\s+/g, " ").trim();
/** What they typed, without characters that are not seen or turn the text around. Joiners stay: emoji and some scripts need them. */
export const goalText = (v) => line(String(v == null ? "" : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g, ""), 400);

/** How far they want to go, in meters, or 0. "10k steps", "lose 10k" and "100 miles this month" are not a distance to run. */
function distance(t) {
  if (/\b(?:half|semi|halb|medi[oa]|mezza)[- ]?(?:mar[ai]th?on\w*)\b|\bhalf iron/.test(t)) return 21097.5;
  let m = /(?<![\d.,])(\d+(?:[.,]\d+)?) ?-?(k|kms?|kilomet(?:er|re)s?|mi|miles?|m|met(?:er|re)s?|yards?|yds?)\b(?! ?(?:steps?|cal|kcal|(?:a|per|each|every|this) ?(?:day|week|month|year)|(?:weekly|daily|monthly|in (?:a|one|\d+) (?:weeks?|months?|year))))/.exec(t);
  if (m) { const n = parseFloat(m[1].replace(",", ".")), u = m[2]; return n * (/^k/.test(u) ? 1000 : /^mi/.test(u) ? MI : /^y/.test(u) ? .9144 : 1); }
  if (/\bmar[ai]th?on\w*\b/.test(t)) return 42195;
  if (/\bultra\w*\b/.test(t)) return 50000;
  m = /\b(one|two|three|four|five|six|seven|eight|nine|ten|twelve|a|an|the)(?: full| whole)? (miles?|kilomet(?:er|re)s?|km)\b(?! (?:a|per|each|every) (?:day|week|month))/.exec(t);
  if (m) return (NUMW[m[1]] || 1) * (/^m/.test(m[2]) ? MI : 1000);
  return /\b(?:mile|miler)\b/.test(t) && !/\bextra mile\b/.test(t) ? MI : 0;
}
const distName = (d) => { for (const [v, n] of [[MI, "mile"], [5000, "5K"], [10000, "10K"], [21097.5, "half marathon"], [42195, "marathon"]]) if (Math.abs(d - v) < v * .012) return n; const k = d / 1000, m = d / MI; return Math.abs(k - Math.round(k)) < .01 ? `${Math.round(k)}K` : `${+m.toFixed(1)} miles`; };

/** A day the words name: "in 12 weeks", "by June", "on May 3", "2027-06-01". A month alone means ready by its first day. */
function dayIn(t, day) {
  const ok = (d) => { const n = isDay(d) ? between(day, d) : 0; return n >= 14 && n <= 210 ? d : null; };
  let m = /\b(20\d\d-\d\d-\d\d)\b/.exec(t); if (m) return { day: ok(m[1]), said: m[0] };
  m = /\b(?:in|within|over)(?: the)?(?: next)? (\d{1,3}|a|an|one|two|three|four|five|six|seven|eight|nine|ten|twelve) (day|week|month)s?(?: time| from now)?\b/.exec(t);
  if (m) return { day: ok(addDays(day, Math.round((NUMW[m[1]] || +m[1]) * { day: 1, week: 7, month: 30.4 }[m[2]]))), said: m[0] };
  const M = MONTHS.map((x) => `${x}|${x.slice(0, 3)}`).join("|"); m = new RegExp(`\\b(?:(?:in|by|before|for|until|on|this|next|end of) )(?:the )?(?:(\\d{1,2})(?:st|nd|rd|th)? (?:of )?)?(${M})\\b\\.?(?: (\\d{1,2})(?:st|nd|rd|th)?\\b)?|\\b(${M}) (\\d{1,2})(?:st|nd|rd|th)?\\b`).exec(t);
  if (!m) return null;
  const mo = MONTHS.findIndex((x) => x.slice(0, 3) === (m[2] || m[4]).slice(0, 3)), n = +(m[1] || m[3] || m[5] || 0), y = +day.slice(0, 4), p = (v) => String(v).padStart(2, "0"), at = (yy, d) => `${yy}-${p(mo + 1)}-${p(d)}`;
  const last = (yy) => new Date(Date.UTC(yy, mo + 1, 0)).getUTCDate(), tries = n ? [at(y, n), at(y + 1, n)] : [at(y, 1), at(y, last(y)), at(y + 1, 1), at(y + 1, last(y + 1))];
  return { day: tries.map(ok).find(Boolean) || null, said: m[0] };
}

/** More than about 2 pounds (1 kg) a week. */
function tooFast(t) {
  const n = "(\\d+(?:\\.\\d+)?) ?(lbs?|pounds?|kgs?|kilos?|stones?)\\b", w = "\\b(?:in|within|over|by) (?:the )?(?:next )?(\\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|twelve) (day|week|month)s?\\b", m = new RegExp(`${n}[^.;]*?${w}`).exec(t); if (!m) return false;
  return +m[1] * (/^k/.test(m[2]) ? 2.2 : /^s/.test(m[2]) ? 14 : 1) / ((NUMW[m[3]] || +m[3]) * { day: 1 / 7, week: 1, month: 4.35 }[m[4]]) > 2.5;
}
/** Reads the goal: { goal, kind, acts, dist, what, big, cap, lifts, habit, care, day, sure }, or { problem }. */
export function readGoal(given, day) {
  const goal = goalText(given), all = flat(goal);
  if (!/[\p{L}\p{N}\p{Extended_Pictographic}]/u.test(goal)) return { problem: "Write your goal in a few words. Anything works." };
  if (goal.length > 120) return { problem: "Keep it to 120 characters. One sentence is plenty." };
  if (CRISIS.test(all)) return { problem: "This page can’t help with that, and you don’t have to carry it alone. Please talk to someone now. In the US, call or text 988. Anywhere else, findahelpline.com lists who to call." };
  if (HALT.test(all)) return { problem: "Please see a doctor before you exercise. If it is happening now, stop and call your emergency number, 911 in the US. Your plan can wait until a doctor says you can start." };
  // What they do not want is not what they want: "get fit without running".
  let t = all.replace(/\b(?:in the long run|run(?:ning)? (?:errands|out of|my (?:own )?(?:business|company|life|house|team)|a (?:business|company|household))|walk(?:ing)? on (?:air|water)|dry run)\b/g, " "), left = t;
  const not = /\b(?:no|not|without|hate|hating|avoid|instead of|rather than|except|don'?t (?:want|like)|do not (?:want|like)|(?:stop|quit|sick of|tired of)(?= (?:run|jog|swim|cycl|bik|lift|walk)))\b(?: (?:want|like|to|a|an|any|the|do|doing|go|going|much|of))*(?: (?:run|jog|swim|cycl|bik|lift|walk|gym|weight|yoga|danc|marathon)\w*(?: marathons?| races?)?)(?:(?: or|,| and) (?:run|jog|swim|cycl|bik|lift|walk|gym|weight|yoga|danc)\w*)*/g;
  const denied = not.test(t); if (denied) t = left = t.replace(not, " ");
  const take = (re) => { const g = new RegExp(re.source, "g"), hit = re.test(left); left = left.replace(g, " "); return hit; }, has = (re) => re.test(t);
  const out = { goal, kind: "shape", acts: [], dist: 0, what: "", lifts: [], habit: "", care: has(CARE) || has(HURT), thin: has(THIN) || tooFast(t), day: null, sure: false };
  const when = dayIn(t, day); if (when) { out.day = when.day; if (when.day) { left = left.replace(when.said, " "); t = t.replace(when.said, " "); } }
  if (VAGUE.test(t.replace(/[.!?]+$/, ""))) return { ...out, sure: true };
  out.lifts = LIFTS.filter(([, re]) => take(re)).map(([n]) => n);
  const lose = take(LOSE), tri = take(TRI), dua = take(DUA), body = t.replace(new RegExp(LOSE.source, "g"), " "), far = distance(body), chase = /\b(?:run|running|walk|walking|ride|riding|bike|swim|play)\w* (?:around|after|with)(?: with| after)? (?:the |my |our )?(?:kids?|child\w*|son|daughter|grand\w+|dogs?|puppy)\b/.test(t);
  const acts = chase ? [] : ACTS.filter((a) => a.re.test(body)); const strong = STRONG.test(body) || out.lifts.length > 0;
  if (out.care) out.kind = "gentle";
  else if (tri || dua) { out.kind = "practice"; out.acts = ["swim", "ride", "run"].filter((k) => tri || k !== "swim").map((k) => ACTS.find((a) => a.key === k)); }
  else if (far >= 800 && (!acts.length || acts.some((a) => a.key === "run")) && !acts.some((a) => ["swim", "ride", "row"].includes(a.key)) && (!strong || acts.length || RACE.test(body))) { out.kind = "dist"; out.dist = Math.min(Math.round(far), 161000); out.what = distName(out.dist); }
  else if (acts.length === 1 && acts[0].key === "run" && !/\b(?:obstacle|spartan|mudder|hyrox)\b/.test(body)) out.kind = "run";
  else if (acts.length) { out.kind = "practice"; out.acts = acts.slice(0, 3); }
  else if (strong && !lose) out.kind = "strong";
  // A swim of some distance is built up to its own minutes: about 100 yards in three, with the rests.
  const pool = out.kind === "practice" && out.acts.length === 1 && out.acts[0].key === "swim" && far >= 700 && far < 3000; if (pool) out.big = true;
  const LONG = { swim: 3000, ride: 60000, walk: 15000, hike: 25000 }; if (/\bironman|70\.3/.test(body) || out.acts.some((a) => far >= LONG[a.key] || (a.key === "hike" && /\b(?:kilimanjaro|everest|trail|camino|mt|mount|summit)\b/.test(body)) || (a.key === "ride" && /century|gran fondo/.test(body)))) out.big = true;
  if (when && !when.day) out.offDay = true;
  if (acts.length) for (const a of ACTS) take(a.re);
  const fit = chase || take(FIT); if (chase) left = left.replace(/\b(?:run|walk|rid|bik|swim|play)\w*|\b(?:around|after|puppy|dogs|grand\w+)\b/g, " "); take(STRONG);
  const habit = HABITS.filter(([, re]) => take(re)); if (habit.length) out.habit = habit[0][0];
  if (habit.length && out.kind === "shape" && !lose && !fit) out.kind = "gentle";
  // A distance without a word for how, in miles or kilometers, could be a walk or a ride: planned as a run, and asked about.
  const guess = out.kind === "dist" && !acts.length && !RACE.test(body);
  left = left.replace(/\b(?:half|semi|ultra)?[- ]?mar[ai]th?on\w*\b|\bultra\w*\b|\b(?:couch|zero|c25k)\b/g, " ").replace(/\d+(?:[.,:]\d+)* ?-?(?:k|kms?|kilomet\w+|mi|miles?|miler|m|met\w+|yards?|lbs?|pounds?|kgs?|kilos?|stones?|reps?|h|hrs?|x|%)?\b/g, " ").replace(/\b(?:miles?|miler|kilomet\w+|km)\b/g, " ");
  const rest = left.match(/[\p{L}\p{Extended_Pictographic}][\p{L}\p{M}'-]*/gu) || [];
  // "10 minutes a day" is a limit: no session of the plan is ever longer.
  const cap = /\b(\d{1,3}) ?-?min\w*(?: of \w+)? ?(?:a|per|each|every) ?(?:day|session|workout|time)\b/.exec(t); if (cap && +cap[1] >= 5) out.cap = Math.min(180, +cap[1]);
  // A time or an amount ("3 times a week", "10 minutes a day") changes the week, so it is not fully understood by words alone.
  const rate = /\b(?:\d+|once|twice|one|two|three|four|five) ?(?:x|times|days|minutes|mins|hours)?,? ?(?:a|per|each|every) (?:day|week|month|year)\b/.test(t);
  out.sure = !denied && !guess && !rate && !rest.some((w) => !SMALL.has(w)) && (out.kind !== "shape" || lose || fit) && !(when && !when.day);
  out.acts = out.acts.map(({ name, kind, long, out: far1 }) => ({ name, kind, ...(long ? { long } : {}), ...(pool ? { reach: far / .9144 / 100 * 2.7 } : {}), ...(far1 ? { out: true } : {}) }));
  return out;
}
