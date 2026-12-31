---
title: Launch Supporters
created: '2026-12-07T00:00:00Z'
modified: '2026-12-07T00:00:00Z'
tags: [x, twitter, launch, product-hunt, supporters, crm, outreach]
order: 1
---
# Launch Supporters

The people who liked, replied to, reposted or quoted your posts are the ones most likely to
help on launch day. X shows them once and then they are gone. This cabinet keeps every one
of them: a page per person, a tier, a stage, and a short personal message ready for you to
send.

It opens on **Pipeline**, a board with one column per stage. Press a person to see what
they did and said. Sort by influence, followers or how often they engaged, and press
**Download CSV** for a spreadsheet. Until the first pull it shows a made-up example.

## To start

1. **Connect X.** Open Integrations, X. Cabinet uses your own X app: the connect window
   walks you through making one and adding a few dollars of credits, in about five minutes.
2. **Tell it about your launch.** Say hi to the Launch Desk. It asks your name, what you
   are launching and which words mark a post as about it, and writes the answers in
   **About your launch** (`setup.md`). You can edit that page any time.
3. **Read your X.** Ask "Read who engaged with my launch posts". After that, the
   **Daily supporters pull** does it every morning at 9.

## Tiers

| Tier | Who |
|---|---|
| **Superfan** | Engaged 3 or more times, or shared a post and also replied |
| **Industry peer** | Their bio names the trade (founder, investor, VP, AI and so on), or their reach is high |
| **Prospective user** | Said something, or asked about access |
| **Other** | A quiet like |

Each person also gets an **influence** score from 0 to 100: followers (on a log scale), a
verified account, and their bio. To change the rules, ask the Launch Desk ("count designers
as industry peers"). To fix one person, ask ("Dana is a superfan").

## Stages

**Identified**, then **Outreach Drafted**, **Contacted** and **Confirmed Supporter**, or
**Not a fit**. The first two are automatic: a new person is Identified, and once their page
has a message they are Outreach Drafted. The rest change when you say so: "Mark @dana as
contacted", "Noa confirmed".

## Launch-day messages

Every new person gets a draft on their page, under **Launch DM**: their own words or the
post they shared, and one ask that fits their tier. On launch day, turn on the **Launch
day messages** routine: it fills in your link and date and lists every message, ready to
copy, in `daily/`.

**You send every message yourself.** The Launch Desk never sends, posts, likes, replies or
follows. X's rules forbid sending direct messages in bulk or by automation, and an account
that does can be limited. A personal message you send by hand is also the one people answer.

## What it costs

X charges your X app for what it reads: about **$0.01 for each person** and $0.005 for each
post it returns. A post with 80 likes, 5 reposts and 10 replies costs about $1 the first
time. A post whose numbers did not change is not read again. A run that would cost more
than your cap in **About your launch** ($3 at first) stops and says so.

These are X's pay-per-use prices as read on 6 Dec 2026. They may have changed: see
[X's price list](https://docs.x.com/x-api/getting-started/pricing).

## What X shows

- **Likes:** only the first 100 people who liked a post.
- **Replies:** only from the last 7 days, so the daily pull matters early on.
- **Reposts and quotes:** everyone, with the words of each quote.

The owner of a Cabinet can turn off reading who liked or reposted, in Integrations, X. The
pull then says so, and reads the rest.

## Inside

- **Pipeline**: the board, and `pipeline/supporters.json`, everything it shows.
- **people/**: one page per person. The top part is rewritten by every run; the
  **Launch DM** and **Notes** below it are yours.
- **About your launch** (`setup.md`): what you told the Launch Desk.
- **daily/**: a short note after each pull, and the launch-day list.
- **Launch Desk**: the agent. **Daily supporters pull**: every day at 9.
  **Launch day messages**: off until you turn it on.
