# What `tool.data()` gives a tool on this page

`const { example, data } = await tool.data()`. `example` is true while the page shows its made-up electrician, Riverbend Electric. The page makes `data` from the same list its own sums come from, so a tool that follows this file agrees with the page. Days are written `YYYY-MM-DD` and are `""` when nobody knows them, money is a plain number, and every list can be empty.

| Field | What it holds |
| --- | --- |
| `business`, `currency`, `today` | The business name, the main currency as a code such as `USD`, and today's date |
| `invoices` | Every invoice that went out: `number`, `customer`, `contact`, `email`, `work`, `lines` (`description`, `amount`), `amount` (the whole invoice), `owed` (what is still to pay), `salesTax` (part of `amount`), `partPayments` (`day`, `amount`), `currency`, `issued`, `due`, `state`, `daysLate`, `paidOn`, `promisedFor` |
| `drafts` | Invoices made and not sent yet: `number`, `customer`, `contact`, `email`, `lines`, `amount`, `currency`, `due` |
| `jobs` | Finished jobs nobody invoiced: `customer`, `contact`, `email`, `work`, `done` (the day), `lines`, `amount`. `amount` is `null` when no price was found. It is not zero |
| `bills` | `vendor`, `what`, `amount`, `currency`, `due`, `kind`, `state` (`late`, `to pay`, `later`, `paid`), `paidOn` |
| `receipts` | `vendor`, `what`, `amount`, `currency`, `day`, `kind`, `businessCost` (false when it does not count), `refund` (true for money a supplier gave back) |
| `regularCosts` | Costs that come back: `vendor`, `kind`, `amount`, `every` (`month` or `year`), `next` |
| `months` | The last six months, oldest first: `month` (`YYYY-MM`), `in`, `out`, `kept`, in the main currency. Sales tax is in `in` and not in `kept`. The last one is this month so far |
| `customers` | `customer`, `currency`, `invoicesPaid`, `usualDaysLate` (`null` when nobody knows yet), `lateNow` |
| `budgets` | This month: `kind`, `limit`, `spent` |
| `tax` | `percent`, `keepAside`, `due`, or `null` when the owner keeps no tax aside |
| `next90Days` | `in` and `out`, or `null` |

## Counting as the page does

- An invoice's `state` is `late`, `not due`, `promised` (they named a day), `disputed`, `not chasing` or `paid`. What is late on the page is every invoice in state `late`, and every `promised` one with `daysLate` above 0.
- What a customer owes is `owed`, not `amount`: part of it may be paid.
- Money came in on each day in `partPayments`, and the rest on `paidOn`, not on `issued`. A payment with no day counts in no month.
- Money went out on a receipt's `day` and on a bill's `paidOn`. Leave out receipts where `businessCost` is false, and take `refund` ones off.
- Never add two currencies together. Take the lines in `currency`, or show one sum for each.

## What is not here

Hours worked, hourly rates, wages, what the materials of one job cost, bank balances and tax returns. When a tool needs one of these, give it a field the owner fills in and keep it with `tool.set`. Never guess one, and never call money that came in profit.
