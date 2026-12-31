# Tools

Each `.html` file in this folder is a tool: a page the owner asked for, shown beside the template's own sections. Read this before you write or change one.

## The file

- One complete HTML file, `<id>.html`, ending with `</html>`. The id is letters, digits and dashes. Keep it under 200 KB.
- `<title>` is the tool's name: two or three plain words, such as "Budget planner". It is the button in the menu and the title on the page, so do not write it again as a heading.
- CSS and JavaScript go inside the file. Nothing loads from the internet: no libraries, no outside pictures, no requests. Draw charts with SVG.
- Put scripts at the end of `<body>`.

## What it can use

```js
const { example, data } = await tool.data(); // the page's data, read now. example is true while the page shows made-up data
tool.get("rows")                             // something this tool saved earlier, or undefined
await tool.set("rows", rows)                 // saves for everyone who opens this page. Fails with a plain message
tool.canSave                                 // false for a person who may only look
```

- `data` has the shape of the page's data file. Look at that file first and use only fields that are there. Any list or field can be missing or empty, so check before you use it.
- A tool only reads the page's data. It cannot change it, send anything, spend anything or reach a connected service. When the owner asks for that, build the part that works (a list to copy, a message to paste, a file to download) and say what the tool leaves to them.
- `localStorage`, `alert`, `confirm`, `prompt` and links to other sites do not work here. Show messages on the page. Everything a tool saves together stays under 60 KB.
- Text from `data` or from a person goes in with `textContent`, or escaped, never raw into `innerHTML`.

## How it looks

A tool looks like the template's own pages. The page around it draws the menu, the title and the background, and everything below is already styled to match, in light and dark. Build the tool from these parts and write CSS only for a layout they do not cover.

```html
<div class="row">                       <!-- fields and buttons on one line, at the top -->
  <label>Total<input id="total" inputmode="decimal"></label>
  <label>Month<select id="month"></select></label>
  <button class="primary">Save</button>  <!-- one main action; every other button is plain -->
</div>
<div class="stats">                     <!-- the results that matter most, 2 to 4 -->
  <div class="stat"><small>Left to plan</small><b>$1,200</b></div>
</div>
<h2>By campaign</h2>
<div class="scroll"><table>...</table></div>      <!-- every table; numbers take class="num" in th and td -->
<div class="card">...</div>             <!-- a group of anything else -->
<span class="tag good">On goal</span>   <!-- a state: good, warn, bad, or none of them -->
<p class="muted">...</p>                <!-- quiet text -->
```

- No title, page background, top bar or outer margin of your own: the page has them.
- Do not set fonts, text sizes, corners, shadows or colours. Where a drawing needs a colour, take `var(--accent)`, `--text`, `--muted`, `--line`, `--soft`, `--good`, `--warn` or `--bad`, never a fixed one.
- Every field has a `<label>`. Few headings, short plain words, no icons, emoji or decoration.
- The tool is as tall as its content and scrolls with the page: no `vh` heights, nothing `fixed` or `sticky`.
- It must work at 360 px wide with nothing cut off: on a phone, hide a table's less useful columns or put them on a second line.

## Before you say it is done

- It does what was asked, with the real numbers where the page has them. When `example` is true, say on the page that the numbers are the example's. Never make a number up.
- It says something useful when there is nothing yet, when a field is empty and when a save fails.
- Work one case through by hand and check that the tool gives the same answer.

## Only for Hiring

- A tool never scores, ranks, rates or compares applicants, never says who to pick, and never sorts them by anything but the time they applied, their name or a date. When the owner asks for that, build the part that helps (each must-have with the applicant's own words, side by side in the order they applied) and say plainly that the choice stays theirs.
- A tool never asks for, shows or saves age, date of birth, family, health, religion, origin or a photo.
- A mark is `checks[<must-have id>].hand.mark` when the person set one, otherwise `checks[<must-have id>].mark`: `yes`, `no` or `unclear`. `unclear` means the applicant did not say. It is never a no.
