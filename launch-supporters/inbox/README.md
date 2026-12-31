# Inbox

`scripts/x-pull.mjs` writes one file here per post it reads. `scripts/ingest.mjs` merges
them into `people/` and the board, then moves them to `done/`. A file that cannot be read
moves to `failed/` with a warning. `node scripts/ingest.mjs --rebuild` builds the board
again from everything in `done/`.

One file per post and per pull. A field X did not send is `null`.

```json
{
  "platform": "x",
  "source": "cabinet-x",
  "pulledAt": "2026-12-01T09:00:00.000Z",
  "post": { "id": "1", "url": "https://x.com/you/status/1", "text": "Today we open the waitlist", "publishedAt": "2026-12-01T09:00:00.000Z" },
  "people": [
    {
      "name": "Dana Example",
      "handle": "dana_example",
      "profileUrl": "https://x.com/dana_example",
      "headline": "Founder at a small studio",
      "followers": 12000,
      "verified": true,
      "engagements": [
        { "type": "quote", "text": "This is the tool I wanted", "at": "2026-12-01T10:00:00.000Z", "url": "https://x.com/dana_example/status/2", "reaction": null }
      ]
    }
  ]
}
```

- `engagements[].type`: `like`, `reply`, `repost`, `quote` or `mention`.
- `engagements[].text`: their words, for a reply, a quote or a mention.
- The same engagement twice (same post, type and words) is kept once, so reading a post
  again is safe.
