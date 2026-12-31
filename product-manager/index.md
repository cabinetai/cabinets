---
title: Product Manager
created: '2026-11-26T00:00:00Z'
modified: '2026-11-26T00:00:00Z'
tags: [product, product management, feedback, roadmap, specs, release notes]
order: 1
---
# Product Manager

Open the [product page](product/) to see what your customers ask for and decide what to build.

- **Features**: a flower with one petal per feature, coloured by its status. Press a petal for its status, issues, the customers who asked and its 1-pager. The pencil renames it, merges it into another or removes it.
- **Inbox**: new requests, one at a time. Press the petal a request belongs to. Bugs and messages that were not requests are kept at the bottom.
- **Themes**: the problems behind the requests, with how many customers ask, whether it is growing, and their own words.
- **Roadmap**: Now, Next and Later, a ranking (impact divided by effort, up to double for what most customers ask for) with a line under what you have room for, and This week for your Monday review.
- **Shipped**: who asked for what shipped, with a note ready for each, and the week's release notes.

The Product Analyst reads Slack, Gmail and the support exports you drop into feedback/ (a CSV from your support tool, such as Intercom or Zendesk), keeps each feature's issues in step with Linear, and drafts 1-pagers. The Release Writer drafts the notes on Fridays. Notes to customers are copied, never sent for you, and no issue is created without your OK.

**Find or ask**, at the top of the page, finds a feature, a customer or their words, or puts a question to the Product Analyst.

**Add** holds the rest: a feature of your own, **Add a tool** (a page built from your description), **Add a connection** (another app where customers write to you) and **What the analyst reads** (your Slack channels and Gmail label).

## Where things are kept

- `feedback/`: one file per customer message. Every quote on the page is word for word from its file. Drop a support export, a saved email or a call note here to add your own.
- `issues/`: an export of closed issues from your tracker, when Linear is not connected.
- `product/tools/`: the pages you asked for, one file each.
- A request on the wrong feature? Press its quote under Customers, then Put back in the inbox. To change a 1-pager or a release note, type in it. Every change has an Undo.
