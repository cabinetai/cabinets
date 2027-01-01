# What `tool.data()` gives a tool on this page

`const { example, data } = await tool.data()`. `example` is true while the page shows its made-up shop, Lantern Goods. The page makes `data` from the same lines its own numbers are counted from, so a tool that follows this file agrees with the page. Days are written `YYYY-MM-DD`, money is a plain number in the shop's own currency, and every list can be empty.

| Field | What it holds |
| --- | --- |
| `company`, `currency`, `today` | The shop's name, its sign such as `$`, and today's date |
| `from`, `to` | The first and the last day in the lists below, at most 12 weeks. `to` is the day the page counts up to, often a day or more before `today`. One sales file can stop earlier: see `covers`. Both are `""` when there are no sales |
| `covers` | For each kind of file that is here, its first and last day: `payments`, `stores`, `googleAds`, `metaAds`, `books` |
| `days` | One line for each day: `day`, `revenue`, `orders`, `newBuyers`, `refunds`, `adSpend`. `null` means no file covers that day. It is not zero |
| `sales` | One line for each sale: `day`, `time` (`HH:MM` or `""`), `order` (its number), `receipt`, `kind`, `channel`, `product`, `store`, `amount`, `newBuyer` |
| `refunds` | `day` it was sent back, `order`, `channel`, `product`, `store`, `amount` |
| `ads` | `day`, `channel` (Google or Meta), `campaign`, `spend` |
| `books` | `day`, `amount`: online sales in the accounting export |
| `goals` | `number` (its name on the page), `month` (`YYYY-MM`), `target` |
| `limits` | `orders` (the most orders a day the shop can handle) and `ads` (the most to spend on ads in a month), when the owner set them |
| `decisions` | `question`, `status` (to decide, on the list, done, not now), `due` |

## Counting as the page does

- A total is complete only when every day in it has a number in `days`. A `null` there means a file stops short, even when `sales` has lines from another file: check `covers`, and say which days are missing before you show a total or compare two.
- Revenue is the sum of `amount` in `sales`, before refunds. After refunds, take the `refunds` of the same days off.
- `kind` is `sale`, `later payment` (more money for an order already counted) or `day total` (a till's whole day in one line).
- The number of orders is the number of different `receipt` values among lines with `kind` `sale`. Never count lines: one receipt can have several.
- An average order is the sum of `amount` without the `day total` lines, divided by that number of orders.
- `time` of an online sale is as the payments file writes it. Stripe writes UTC. Say so when a tool shows online hours.
- `channel` says where a buyer clicked, not that an ad made the sale.

## What is not here

Costs of goods, stock, margins, wages, rent, card fees, tax and buyers' names or emails. When a tool needs one of these, give it a field the owner fills in and keep it with `tool.set`. Never guess one, and never call sales profit.
