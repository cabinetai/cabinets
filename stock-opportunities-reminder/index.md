---
title: Stock Opportunities Reminder
created: '2026-11-23T00:00:00Z'
modified: '2026-11-23T00:00:00Z'
tags: [stocks, investing, opportunities, charts, alerts, swing-trading]
order: 1
---
# Stock Opportunities Reminder

A stock scout that works for you. On the days and at the time you choose, it reads the
market and about 100 large US stocks, and tells you if one is worth a look now: where a buyer would buy, the price where the
idea is wrong, and what it aims for. Most days it finds little. Some days it finds nothing,
and says so.

## What you get

- **A reminder when you want it.** Pick how often and at what time on the page: every
  weekday, every day, or one day a week. It starts as weekday mornings at 8:30. The answer
  is short: what the market is doing, and up to three stocks worth a look, or none.
- **Code finds the candidates, the Scout judges them.** The engine looks for five chart
  setups across about 100 large US stocks and works out each one's numbers. It also
  replays each setup over the last 14 months of those stocks, and holds a setup back once
  it has done worse there than buying on any day for no reason. That replay is small and
  leans one way (today's large companies, so the ones that failed are missing): it can
  rule a setup out, never prove it works. The Scout adds the judgement: which candidate,
  what the news changes, and when to say no.
- **Every opportunity is complete.** A buy zone, a stop (the price where the idea was
  wrong) and a target, each read off the chart and explained in plain words. No
  opportunity without a stop.
- **What it passed on, and why.** The Scout writes down the stocks that looked tempting
  and are not, with the reason, in the day's file in `opportunities/`. Ask the Scout and
  it tells you. This is where you learn the most.
- **An honest scorecard.** Every opportunity is followed by arithmetic, not by opinion:
  did the price reach the zone, and which came first, the stop or the target. The count is
  kept in `app/data/outcomes.json`, the losers too. Ask the Scout how its opportunities
  did and it reads you the numbers.
- **It learns.** Once a week the Scout reads its own results and writes down what it will
  do differently, in a page you can read.

## The page

One screen. It shows the stocks the Stock Scout found on its last run, each with a small
chart, the prices that matter and the reasons. Under each stock is a box to ask the Scout
about it. At the bottom you choose the days and the time the Scout looks.

## Turning on live prices

The first time you open this cabinet, Cabinet asks whether to allow the app to run its own
code. That code is a small script in `app/engine`: it reads public prices while the page is
open, costs no AI, and cannot buy or sell anything. Until you press Allow, the page shows
the prices saved the last time the Scout ran, and none before its first run.

## What it is not

It cannot place an order and it is not connected to any broker. It does not know your money
or your taxes, so it never says how much to buy. Its opportunities are ideas to look at, not
financial advice, and a good share of them will be wrong: that is what the stop is for.

## Where things are kept

| Where | What |
|---|---|
| `opportunities/` | One file for each day the Scout ran: that day's reminder, with its opportunities and what it passed on |
| `playbooks/method.md` | How the Scout finds an opportunity. Read it to see how it thinks |
| `playbooks/lessons.md` | What the Scout learned from its own opportunities. It rewrites this weekly |
| `app/data/` | The prices and charts the engine saved on this computer, and the scorecard. Empty until the first run: no prices come with the cabinet |

Prices come from public sources and can be late by minutes.
