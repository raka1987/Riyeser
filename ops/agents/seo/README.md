# SEO agent: site audit

The first tool of Riyeser's SEO agent. It checks every public page of the built website for the basics search
engines rank on: title and description length, one h1, canonical address, social-share tags, structured data,
image alt text, thin content, the sitemap, and broken internal links. Standard library Python only.

```bash
node website/build-combined.mjs
python3 ops/agents/seo/audit.py website/public seo-audit.json
```

`seo-audit.json` lists every page with its issues, plus duplicate titles and descriptions. Redirect stubs
(faq.html, support.html, programs.html, programs/team.html, programs/desk-assistant.html, help/team.html,
help/desk-assistant.html) show as thin and untagged by design; ignore them.

The agent proposes fixes as pull requests. Nothing goes live until the owner merges and runs "Publish website".
