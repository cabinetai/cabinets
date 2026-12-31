#!/usr/bin/env node
// Reads who engaged with your posts about your launch on X, through X's official API v2,
// and writes one inbox file per post for scripts/ingest.mjs.
//
// It reads X only through Cabinet's X connection (X connected in Integrations). Inside a
// Cabinet run the daemon sets X_API_BASE to its read-only relay on 127.0.0.1,
// X_ACCESS_TOKEN to a key for that run (never X's own token) and X_USERNAME. There is no
// key to paste anywhere, and the owner's switches in Integrations, X hold for every read.
//
// A post counts when its text has one of the words in setup.md ("Words that mark a post as
// about it"). For each one: who liked it (X gives at most the first 100), who reposted it,
// who quoted it (with their words), and who replied (X's recent search sees 7 days only).
// X bills each person and post it returns, so the run says what it will cost first and
// refuses above the cap in setup.md unless run with --yes. A post whose numbers did not
// move since the last pull is skipped.
//
// Usage
//   node scripts/x-pull.mjs                     your recent posts about the launch
//   node scripts/x-pull.mjs --post <url-or-id>  one post, matching or not
//   node scripts/x-pull.mjs --dry-run           what it would read and cost, nothing else
//   node scripts/x-pull.mjs --yes               allow a run above the cost cap
//   node scripts/x-pull.mjs --force             pull posts even when their numbers did not move

import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { cabinetRoot, loadConfig, argValue, hasAny } from "./lib.mjs";

const USER_FIELDS = "description,public_metrics,verified,username,name";

/** Cabinet's relay refused a kind of reading because the owner turned it off. */
class OwnerOff extends Error {}

class RateLimited extends Error {
  constructor(reset) {
    super("rate limited");
    this.reset = reset;
  }
}

/** The post id in an address or bare digits. */
export function postIdFrom(value) {
  const text = String(value ?? "").trim();
  if (/^\d{4,25}$/.test(text)) return text;
  const m = text.match(/(?:x|twitter)\.com\/(?:[A-Za-z0-9_]{1,15}|i\/web|i)\/status(?:es)?\/(\d{1,25})/);
  return m ? m[1] : null;
}

function client(base, token, log) {
  return async function get(path, params = {}) {
    // Joined as text: a base with a path (Cabinet's relay, /x-api) keeps it.
    const url = new URL(base.replace(/\/$/, "") + path);
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
    let res;
    try {
      res = await fetch(url, { headers: { Authorization: `Bearer ${token}`, "User-Agent": "cabinet-launch-supporters" } });
    } catch (error) {
      throw new Error(`X could not be reached (${error.cause?.code ?? error.message}).`);
    }
    log.calls += 1;
    if (res.status === 429) {
      const reset = Number(res.headers.get("x-rate-limit-reset"));
      await res.body?.cancel().catch(() => {});
      throw new RateLimited(Number.isFinite(reset) && reset > 0 ? new Date(reset * 1000).toISOString() : null);
    }
    let body = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    if (!res.ok) {
      const why = body?.detail || body?.title || body?.errors?.[0]?.message || `status ${res.status}`;
      if (res.status === 401) throw new Error(`X refused the sign-in (${why}). Connect X again in Integrations.`);
      // Cabinet's relay says so itself when the owner turned a kind of reading off.
      if (res.status === 403 && /owner turned/i.test(why)) throw new OwnerOff(why);
      if (res.status === 402 || res.status === 403) throw new Error(`X refused this read (${why}). Your X app may be out of credits or lack access.`);
      throw new Error(`X answered ${res.status} on ${url.pathname} (${why}).`);
    }
    return body ?? {};
  };
}

/** Pages of a list endpoint until `cap` items or the end. `tokenParam` differs: search uses next_token. */
async function paged(get, path, params, cap, tokenParam = "pagination_token") {
  const items = [];
  const users = new Map();
  let next = null;
  do {
    const body = await get(path, { ...params, max_results: 100, [tokenParam]: next ?? undefined });
    for (const item of body.data ?? []) items.push(item);
    for (const u of body.includes?.users ?? []) users.set(u.id, u);
    next = body.meta?.next_token ?? null;
  } while (next && items.length < cap);
  return { items: items.slice(0, cap), users };
}

function personOf(user) {
  return {
    name: user.name ?? null,
    handle: user.username ?? null,
    profileUrl: user.username ? `https://x.com/${user.username}` : null,
    headline: user.description ?? null,
    followers: user.public_metrics?.followers_count ?? null,
    verified: typeof user.verified === "boolean" ? user.verified : null,
    engagements: [],
  };
}

function metricsKey(post) {
  const m = post.public_metrics ?? {};
  return [m.like_count, m.retweet_count, m.reply_count, m.quote_count].join("/");
}

/** People X returns for a post, before the cap: likes (at most 100), reposts, quotes, replies. */
function expectedPeople(post, cap) {
  const m = post.public_metrics ?? {};
  const n = Math.min(100, m.like_count ?? 0) + (m.retweet_count ?? 0) + (m.quote_count ?? 0) + (m.reply_count ?? 0);
  return Math.min(n, cap);
}

export async function run({ root, argv = [], env = process.env, now = () => new Date() } = {}) {
  const config = loadConfig(root);
  const xc = config.x ?? {};
  const maxPosts = Number(xc.maxPosts ?? 20);
  const cap = Number(xc.maxPeoplePerPost ?? 300);
  const maxDollars = Number(xc.maxDollarsPerRun ?? 3);
  const perUser = Number(xc.dollarsPerUser ?? 0.01);
  const perPost = Number(xc.dollarsPerPost ?? 0.005);
  const terms = config.match?.terms ?? [];
  const dry = argv.includes("--dry-run");
  const yes = argv.includes("--yes");
  const force = argv.includes("--force");
  const one = argValue(argv, "--post");
  const report = { ok: true, posts_checked: 0, posts_pulled: 0, skipped_unchanged: 0, people: 0, files: [], estimated_dollars: 0, calls: 0, warnings: [] };

  const pick = (name) => env[name] || process.env[name] || "";
  const relayBase = pick("X_API_BASE");
  const token = pick("X_ACCESS_TOKEN");
  const username = pick("X_USERNAME").replace(/^@/, "").trim();
  if (!token || !/^http:\/\/127\.0\.0\.1:\d+\/x-api\/2\/?$/.test(relayBase)) {
    report.ok = false;
    report.skipped = true;
    report.warnings.push("X is not connected, so X was skipped. Connect X in Integrations, X.");
    return report;
  }
  if (!username && !one) {
    report.ok = false;
    report.skipped = true;
    report.warnings.push("Cabinet did not say which X account is connected. Connect X again in Integrations, X.");
    return report;
  }
  if (!terms.length && !one) {
    report.ok = false;
    report.skipped = true;
    report.needs_setup = true;
    report.warnings.push('setup.md has no "Words that mark a post as about it", so no post counts yet. Fill it in, or tell the Launch Desk.');
    return report;
  }
  const base = relayBase.replace(/\/2\/?$/, "");
  const log = { calls: 0 };
  const get = client(base, token, log);
  const statePath = join(root, ".cabinet-state", "x-pull.json");
  let state = { posts: {} };
  try {
    if (existsSync(statePath)) state = JSON.parse(readFileSync(statePath, "utf8"));
  } catch {
    report.warnings.push(".cabinet-state/x-pull.json could not be read, so every post counts as changed.");
  }
  state.posts ??= {};

  try {
    let me = null;
    if (username) {
      me = (await get(`/2/users/by/username/${encodeURIComponent(username)}`, { "user.fields": "public_metrics" })).data;
      if (!me?.id) throw new Error(`X has no account named @${username}.`);
    }
    let posts;
    const tweetFields = "created_at,public_metrics,conversation_id,author_id,text";
    if (one) {
      const id = postIdFrom(one);
      if (!id) throw new Error(`"${one}" is not an X post address or id.`);
      const post = (await get(`/2/tweets/${id}`, { "tweet.fields": tweetFields })).data;
      if (!post) throw new Error(`X has no post ${id}, or it is not public.`);
      posts = [post];
      report.estimated_dollars += perPost;
    } else {
      const body = await get(`/2/users/${me.id}/tweets`, { max_results: 100, "tweet.fields": tweetFields, exclude: "retweets" });
      const all = body.data ?? [];
      report.estimated_dollars += all.length * perPost;
      posts = all.filter((p) => hasAny(p.text, terms)).slice(0, maxPosts);
    }
    report.posts_checked = posts.length;
    const todo = posts.filter((p) => {
      if (one || force) return true;
      const unchanged = state.posts[p.id]?.metrics === metricsKey(p);
      if (unchanged) report.skipped_unchanged += 1;
      return !unchanged;
    });
    const people = todo.reduce((n, p) => n + expectedPeople(p, cap), 0);
    const quotesAndReplies = todo.reduce((n, p) => n + (p.public_metrics?.quote_count ?? 0) + (p.public_metrics?.reply_count ?? 0), 0);
    const estimate = people * perUser + quotesAndReplies * perPost;
    report.estimated_dollars = Math.round((report.estimated_dollars + estimate) * 1000) / 1000;
    report.plan = todo.map((p) => ({ id: p.id, text: String(p.text).slice(0, 80), metrics: p.public_metrics, people: expectedPeople(p, cap) }));
    console.error(`[x-pull] ${todo.length} post(s) to read, about ${people} people, about $${estimate.toFixed(2)} at X's pay-per-use prices.`);
    if (dry) {
      report.dry_run = true;
      return report;
    }
    if (estimate > maxDollars && !yes) {
      report.ok = false;
      report.refused = true;
      report.warnings.push(`This pull would cost about $${estimate.toFixed(2)}, above your cap of $${maxDollars} a run in setup.md. Raise the cap there, or ask the Launch Desk to run it once anyway.`);
      return report;
    }

    const handle = (me?.username ?? username).toLowerCase();
    mkdirSync(join(root, "inbox"), { recursive: true });
    for (const post of todo) {
      const found = new Map();
      const add = (user, engagement) => {
        if (!user?.username || user.username.toLowerCase() === handle) return;
        const person = found.get(user.id) ?? personOf(user);
        person.engagements.push(engagement);
        found.set(user.id, person);
      };
      let complete = true;
      // Reading who liked, reposted or quoted can be off for the team: the replies still count.
      let partial = false;
      const unlessOff = async (read) => {
        try {
          return await read();
        } catch (error) {
          if (!(error instanceof OwnerOff)) throw error;
          partial = true;
          if (!report.warnings.includes(error.message)) report.warnings.push(error.message);
          return { items: [], users: new Map() };
        }
      };
      try {
        const likes = await unlessOff(() => paged(get, `/2/tweets/${post.id}/liking_users`, { "user.fields": USER_FIELDS }, Math.min(cap, 100)));
        for (const u of likes.items) add(u, { type: "like", text: null, at: null, url: null, reaction: null });
        const reposts = await unlessOff(() => paged(get, `/2/tweets/${post.id}/retweeted_by`, { "user.fields": USER_FIELDS }, cap));
        for (const u of reposts.items) add(u, { type: "repost", text: null, at: null, url: null, reaction: null });
        const quoteFields = { expansions: "author_id", "tweet.fields": "created_at,text,author_id", "user.fields": USER_FIELDS };
        const quotes = await unlessOff(() => paged(get, `/2/tweets/${post.id}/quote_tweets`, quoteFields, cap));
        for (const q of quotes.items) {
          const u = quotes.users.get(q.author_id);
          add(u, { type: "quote", text: q.text ?? null, at: q.created_at ?? null, url: u ? `https://x.com/${u.username}/status/${q.id}` : null, reaction: null });
        }
        const conversation = post.conversation_id ?? post.id;
        const replies = await paged(
          get,
          "/2/tweets/search/recent",
          { query: handle ? `conversation_id:${conversation} -from:${handle}` : `conversation_id:${conversation}`, ...quoteFields },
          cap,
          "next_token",
        );
        for (const r of replies.items) {
          const u = replies.users.get(r.author_id);
          add(u, { type: "reply", text: r.text ?? null, at: r.created_at ?? null, url: u ? `https://x.com/${u.username}/status/${r.id}` : null, reaction: null });
        }
      } catch (error) {
        if (!(error instanceof RateLimited)) throw error;
        complete = false;
        report.ok = false;
        report.warnings.push(`X's rate limit was reached on post ${post.id}. What was read is saved; run again after ${error.reset ?? "15 minutes"}.`);
      }
      if (found.size > 0) {
        const pulledAt = now().toISOString();
        const file = join(root, "inbox", `x-${post.id}-${pulledAt.replace(/[:.]/g, "-")}.json`);
        const out = {
          platform: "x",
          source: "cabinet-x",
          pulledAt,
          note: "Replies come from X's recent search, which sees the last 7 days only. Likes are X's first 100.",
          post: { id: post.id, url: handle ? `https://x.com/${handle}/status/${post.id}` : `https://x.com/i/web/status/${post.id}`, text: post.text ?? null, publishedAt: post.created_at ?? null },
          people: [...found.values()],
        };
        writeFileSync(file, JSON.stringify(out, null, 1) + "\n");
        report.files.push(file.slice(root.length + 1));
        report.people += found.size;
      }
      if (!complete) break;
      // A post read without its likes is read again once the owner turns them back on.
      if (!partial) state.posts[post.id] = { metrics: metricsKey(post), pulledAt: now().toISOString() };
      report.posts_pulled += 1;
    }
  } catch (error) {
    report.ok = false;
    report.warnings.push(error instanceof RateLimited ? `X's rate limit was reached. Run again after ${error.reset ?? "15 minutes"}.` : error.message);
  } finally {
    report.calls = log.calls;
    if (!dry) {
      mkdirSync(join(root, ".cabinet-state"), { recursive: true });
      writeFileSync(statePath, JSON.stringify(state, null, 1) + "\n");
    }
  }
  return report;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const argv = process.argv.slice(2);
  run({ root: cabinetRoot(argv), argv }).then((result) => {
    console.log(JSON.stringify(result, null, 2));
    process.exitCode = result.ok || result.skipped ? 0 : 1;
  });
}
