# Integration template audit cleanup

The online Cabinet template visibility audit listed 33 integration templates. The update removed 32 entries whose `last_edit` in `templates.csv` was September 16, 2026. The comparison matched entries by slug.

**Notion Project Status** (`notion-project-status`) remains. Its last edit was September 27, 2026. It appears in Add Cabinet and Integrations → Notion → Ways to use.

The removal applies to the online audit list. Template source files and the Cabinet catalog are outside the scope of this change.

## Removed entries

| Template | Slug |
| --- | --- |
| Stripe Daily | `stripe-daily` |
| Money Morning | `money-morning` |
| Google Ads Brief | `google-ads-brief` |
| Meta Ads Brief | `meta-ads-brief` |
| StackAdapt Brief | `stackadapt-brief` |
| Email Delivery | `mailchimp-delivery` |
| Asana Tasks | `asana-tasks` |
| Jira Tasks | `jira-tasks` |
| monday.com Tasks | `monday-tasks` |
| Linear Cycle | `linear-cycle` |
| Figma Week | `figma-week` |
| Asset Library | `aws-s3-asset-library` |
| AWS S3 Contents | `aws-s3-contents` |
| Backblaze B2 Contents | `backblaze-b2-contents` |
| Cloudflare R2 Contents | `cloudflare-r2-contents` |
| DigitalOcean Spaces Contents | `digitalocean-spaces-contents` |
| Google Cloud Storage Contents | `google-cloud-storage-contents` |
| Wasabi Contents | `wasabi-contents` |
| Site Check | `chrome-site-check` |
| Playwright Site Check | `playwright-site-check` |
| Safari Site Check | `safari-site-check` |
| Bright Data Web Search | `brightdata-web-search` |
| Tavily Web Search | `tavily-web-search` |
| Gemini Image Studio | `gemini-image-studio` |
| OpenAI Image Studio | `openai-image-studio` |
| Higgsfield Studio | `higgsfield-studio` |
| GitHub Dev Brief | `github-dev-brief` |
| GitLab Dev Brief | `gitlab-dev-brief` |
| Snowflake Brief | `snowflake-brief` |
| How You Prompt | `claude-code-style` |
| How You Prompt — Codex | `codex-style` |
| How You Prompt — Gemini CLI | `gemini-cli-style` |

## Before and after

Published version 1 showed 33 entries. The screenshot captures the top of the list.

![Original audit showing 7 visible, 8 after setup, and 18 with missing connectors](before.jpg)

Published version 2 shows the remaining entry.

![Filtered audit showing only Notion Project Status](after.jpg)
