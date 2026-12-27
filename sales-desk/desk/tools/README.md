# Tools

Each `.html` file in this folder is a tool: a page the owner asked for, shown beside the template's own sections. Read this before you write or change one.

## The file

- One complete HTML file, `<id>.html`, ending with `</html>`. The id is letters, digits and dashes. Keep it under 200 KB.
- `<title>` is the tool's name on the button: two or three plain words, such as "Budget planner". Start the page with an `<h1>` of the same words.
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

Fonts, colours, headings, fields, buttons and tables are already styled to match the page, in light and dark. Write plain HTML and add little CSS.

- Colours only from `var(--bg)`, `--text`, `--muted`, `--line`, `--soft`, `--accent` and `--on-accent`, so dark mode works.
- `<button class="primary">` for the one main action. `.muted` for quiet text, `.num` for right-aligned numbers, `.card` for a box, `.scroll` around a wide table.
- Every field has a `<label>`. It must work at 360 px wide with nothing cut off: on a phone, hide a table's less useful columns or put them on a second line.
- Few headings, short plain words, no decoration.

## Before you say it is done

- It does what was asked, with the real numbers where the page has them. When `example` is true, say on the page that the numbers are the example's. Never make a number up.
- It says something useful when there is nothing yet, when a field is empty and when a save fails.
- Work one case through by hand and check that the tool gives the same answer.
